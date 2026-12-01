//! Zero-trust encrypted vault envelope and crash-safe atomic file store.
//!
//! Clients encrypt `SyncState` locally before uploading a `VaultEnvelope`, so a
//! self-hosted sync server only persists opaque ciphertext and enforces optimistic
//! revision checks (`expected_revision`) to prevent lost updates.

use crate::crypto::{b64_decode, random_bytes};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// Vault envelope format version.
pub const VAULT_FORMAT: u32 = 1;

/// Maximum accepted vault JSON payload (4 MiB).
pub const MAX_VAULT_BYTES: usize = 4 * 1024 * 1024;

/// Opaque client-encrypted vault payload stored on the sync server.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultEnvelope {
    pub format: u32,
    pub revision: u64,
    pub updated_ms: u64,
    pub device_id: String,
    /// Cipher suite identifier (e.g. `"chacha20-poly1305-rfc8439"`).
    pub cipher: String,
    /// Per-vault CSPRNG KDF salt (Base64-encoded), authenticated via AEAD AAD.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        alias = "kdf_salt_b64"
    )]
    pub salt_b64: Option<String>,
    /// PBKDF2-HMAC-SHA256 iteration count used to derive the vault key, authenticated via AEAD AAD.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kdf_iterations: Option<u32>,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

impl VaultEnvelope {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.format != VAULT_FORMAT {
            return Err("unsupported vault format");
        }
        if self.device_id.trim().is_empty()
            || self.device_id.len() > 128
            || self.device_id.chars().any(char::is_control)
        {
            return Err("invalid device_id");
        }
        if self.cipher.trim().is_empty()
            || self.cipher.len() > 64
            || self.cipher.chars().any(char::is_control)
        {
            return Err("invalid cipher");
        }
        if let Some(ref salt) = self.salt_b64 {
            if salt.is_empty() || salt.len() > 128 {
                return Err("invalid salt_b64");
            }
            let decoded = b64_decode(salt).map_err(|_| "invalid salt_b64")?;
            if decoded.is_empty() {
                return Err("invalid salt_b64");
            }
        }
        if let Some(iters) = self.kdf_iterations
            && iters == 0
        {
            return Err("invalid kdf_iterations");
        }
        if self.nonce_b64.is_empty() || self.ciphertext_b64.is_empty() {
            return Err("empty ciphertext or nonce");
        }
        Ok(())
    }
}

/// Request body for `PUT /v1/vault`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PutRequest {
    pub expected_revision: u64,
    pub envelope: VaultEnvelope,
}

#[derive(Debug)]
pub enum PutError {
    Invalid(&'static str),
    Conflict { current_revision: u64 },
    Io(io::Error),
}

/// Atomic single-file vault store (`vault.json` + unique CSPRNG temp rename, mode 0600 on Unix).
pub struct VaultStore {
    path: PathBuf,
}

impl VaultStore {
    pub fn new(dir: impl AsRef<Path>) -> io::Result<Self> {
        let dir = dir.as_ref();
        fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        }
        Ok(Self {
            path: dir.join("vault.json"),
        })
    }

    pub fn load(&self) -> io::Result<Option<VaultEnvelope>> {
        match fs::read(&self.path) {
            Ok(bytes) => {
                let env: VaultEnvelope = serde_json::from_slice(&bytes)
                    .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
                Ok(Some(env))
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Atomically replaces the vault when `expected_revision` matches the current revision
    /// (0 when no vault exists yet). Increments `revision` monotonically on success.
    pub fn put(&self, req: PutRequest) -> Result<VaultEnvelope, PutError> {
        req.envelope.validate().map_err(PutError::Invalid)?;
        let current = self.load().map_err(PutError::Io)?;
        let current_rev = current.as_ref().map_or(0, |v| v.revision);
        if req.expected_revision != current_rev {
            return Err(PutError::Conflict {
                current_revision: current_rev,
            });
        }
        let next_rev = current_rev
            .checked_add(1)
            .ok_or(PutError::Invalid("revision overflow"))?;
        let mut stored = req.envelope;
        stored.revision = next_rev;
        let bytes = serde_json::to_vec(&stored)
            .map_err(|e| PutError::Io(io::Error::new(io::ErrorKind::InvalidData, e)))?;
        if bytes.len() > MAX_VAULT_BYTES {
            return Err(PutError::Invalid("vault exceeds size limit"));
        }
        self.write_atomic(&bytes).map_err(PutError::Io)?;
        Ok(stored)
    }

    fn write_atomic(&self, bytes: &[u8]) -> io::Result<()> {
        let rand = random_bytes::<8>()?;
        let mut hex = String::with_capacity(16);
        for b in rand {
            use std::fmt::Write as _;
            let _ = write!(&mut hex, "{b:02x}");
        }
        let tmp = self
            .path
            .with_file_name(format!("vault.json.{}.{hex}.tmp", std::process::id()));

        let mut opts = OpenOptions::new();
        // O_CREAT | O_EXCL: atomically fails if path exists and never follows symlinks on POSIX.
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }

        let write_res = (|| -> io::Result<()> {
            let mut file = opts.open(&tmp)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                file.set_permissions(fs::Permissions::from_mode(0o600))?;
            }
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&tmp, &self.path)?;
            Ok(())
        })();

        if let Err(err) = write_res {
            let _ = fs::remove_file(&tmp);
            return Err(err);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(device: &str, ct: &str) -> VaultEnvelope {
        VaultEnvelope {
            format: VAULT_FORMAT,
            revision: 0,
            updated_ms: 1_700_000_000_000,
            device_id: device.into(),
            cipher: "chacha20-poly1305-rfc8439".into(),
            salt_b64: None,
            kdf_iterations: None,
            nonce_b64: "AAAAAAAAAAAAAAAA".into(),
            ciphertext_b64: ct.into(),
        }
    }

    #[test]
    fn optimistic_concurrency_and_atomic_persistence() {
        let dir = std::env::temp_dir().join(format!("ass-sync-vault-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let store = VaultStore::new(&dir).unwrap();
        assert_eq!(store.load().unwrap(), None);

        let rev1 = store
            .put(PutRequest {
                expected_revision: 0,
                envelope: sample("mac-1", "Y2lwaGVyMQ=="),
            })
            .unwrap();
        assert_eq!(rev1.revision, 1);

        // Stale writer is rejected with Conflict(1).
        let err = store
            .put(PutRequest {
                expected_revision: 0,
                envelope: sample("mac-2", "c3RhbGU="),
            })
            .unwrap_err();
        assert!(matches!(
            err,
            PutError::Conflict {
                current_revision: 1
            }
        ));

        // Fresh writer succeeds and advances revision to 2.
        let rev2 = store
            .put(PutRequest {
                expected_revision: 1,
                envelope: sample("mac-2", "Y2lwaGVyMg=="),
            })
            .unwrap();
        assert_eq!(rev2.revision, 2);
        assert_eq!(store.load().unwrap(), Some(rev2));
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn write_atomic_resists_symlink_and_0644_mode_bypass_and_sets_dir_0700() {
        use std::os::unix::fs::{PermissionsExt, symlink};

        let dir = std::env::temp_dir().join(format!(
            "ass-sync-vault-symlink-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let store = VaultStore::new(&dir).unwrap();

        // Vault directory must be 0700.
        let dir_mode = fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);

        // Pre-create predictable vault.json.tmp as a symlink to a target file.
        let target = dir.join("sensitive_target.txt");
        fs::write(&target, b"ORIGINAL_SENSITIVE_CONTENT").unwrap();
        let predictable_tmp = dir.join("vault.json.tmp");
        symlink(&target, &predictable_tmp).unwrap();

        store
            .put(PutRequest {
                expected_revision: 0,
                envelope: sample("mac-1", "Y2lwaGVyMQ=="),
            })
            .unwrap();

        // Target file must remain untouched and vault.json must not be a symlink.
        assert_eq!(fs::read(&target).unwrap(), b"ORIGINAL_SENSITIVE_CONTENT");
        let vault_path = dir.join("vault.json");
        assert!(
            !fs::symlink_metadata(&vault_path)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(
            fs::metadata(&vault_path).unwrap().permissions().mode() & 0o777,
            0o600
        );

        // Pre-create predictable vault.json.tmp as a 0644 file.
        let _ = fs::remove_file(&predictable_tmp);
        fs::write(&predictable_tmp, b"decoy").unwrap();
        fs::set_permissions(&predictable_tmp, fs::Permissions::from_mode(0o644)).unwrap();

        store
            .put(PutRequest {
                expected_revision: 1,
                envelope: sample("mac-1", "Y2lwaGVyMg=="),
            })
            .unwrap();
        assert_eq!(
            fs::metadata(&vault_path).unwrap().permissions().mode() & 0o777,
            0o600
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
