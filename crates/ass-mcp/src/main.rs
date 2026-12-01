//! Native MCP stdio bridge to ass's local Unix domain socket (`agent.sock`).
//!
//! Replaces `/usr/bin/nc -U` so Gemini CLI, Antigravity, and other MCP hosts can connect
//! directly with clean process attribution (`ass_mcp`) and reliable EOF/half-close handling.
//!
//! Socket path resolution:
//! 1. First CLI argument (or `--socket <path>`)
//! 2. `ASS_AGENT_SOCK` environment variable
//! 3. `$HOME/Library/Application Support/ass/Default/agent.sock`
//!    (fallback: `$HOME/Library/Application Support/ass/agent.sock`)

use std::env;
use std::fs;
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::thread;

fn current_euid() -> u32 {
    // SAFETY: `geteuid` has no preconditions and always succeeds.
    unsafe { libc::geteuid() }
}

fn default_socket_path_from_home(home: &Path) -> PathBuf {
    let support = home.join("Library/Application Support/ass");
    let profile_sock = support.join("Default/agent.sock");
    if fs::symlink_metadata(&profile_sock).is_ok() {
        return profile_sock;
    }
    let legacy_sock = support.join("agent.sock");
    if fs::symlink_metadata(&legacy_sock).is_ok() {
        return legacy_sock;
    }
    // Check legacy capitalized folder too in case of case-sensitive filesystems.
    let legacy_support = home.join("Library/Application Support/Ass");
    let legacy_profile_sock = legacy_support.join("Default/agent.sock");
    if fs::symlink_metadata(&legacy_profile_sock).is_ok() {
        return legacy_profile_sock;
    }
    let legacy_top_sock = legacy_support.join("agent.sock");
    if fs::symlink_metadata(&legacy_top_sock).is_ok() {
        return legacy_top_sock;
    }
    profile_sock
}

fn resolve_socket_path() -> Result<PathBuf, String> {
    let mut args = env::args_os().skip(1);
    if let Some(first) = args.next() {
        if first == "--socket" {
            return args
                .next()
                .map(PathBuf::from)
                .ok_or_else(|| "missing path after --socket".to_owned());
        }
        return Ok(PathBuf::from(first));
    }
    if let Some(path) = env::var_os("ASS_AGENT_SOCK").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(path));
    }
    let home = env::var_os("HOME").ok_or_else(|| "HOME is not set".to_owned())?;
    Ok(default_socket_path_from_home(Path::new(&home)))
}

fn validate_socket_path(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|err| {
        format!(
            "cannot inspect socket {}: {err}\n\
             Make sure ass is running and ass > Allow Agents is enabled.",
            path.display()
        )
    })?;
    let ftype = meta.file_type();
    if ftype.is_symlink() {
        return Err(format!(
            "refusing to connect to symlink at {}",
            path.display()
        ));
    }
    if !ftype.is_socket() {
        return Err(format!(
            "refusing to connect to non-socket path {}",
            path.display()
        ));
    }
    let euid = current_euid();
    if meta.uid() != euid {
        return Err(format!(
            "refusing to connect to socket {} owned by uid {} (expected {})",
            path.display(),
            meta.uid(),
            euid
        ));
    }
    let mode = meta.mode() & 0o7777;
    if mode != 0o600 {
        return Err(format!(
            "refusing to connect to socket {} with unsafe mode {:04o} (expected 0600)",
            path.display(),
            mode
        ));
    }
    Ok(())
}

#[cfg(any(
    target_os = "macos",
    target_os = "freebsd",
    target_os = "openbsd",
    target_os = "netbsd",
    target_os = "dragonfly"
))]
fn peer_uid(stream: &UnixStream) -> Result<libc::uid_t, String> {
    let mut uid: libc::uid_t = libc::uid_t::MAX;
    let mut gid: libc::gid_t = libc::gid_t::MAX;
    // SAFETY: `stream` owns a valid open AF_UNIX fd; pointers are valid and aligned.
    let rc = unsafe { libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) };
    if rc != 0 {
        return Err(format!(
            "failed to verify peer credentials via getpeereid: {}",
            io::Error::last_os_error()
        ));
    }
    Ok(uid)
}

#[cfg(target_os = "linux")]
fn peer_uid(stream: &UnixStream) -> Result<libc::uid_t, String> {
    let mut cred = libc::ucred {
        pid: 0,
        uid: libc::uid_t::MAX,
        gid: libc::gid_t::MAX,
    };
    let mut len = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
    // SAFETY: `stream` owns a valid open AF_UNIX fd; `cred` and `len` outlive getsockopt.
    let rc = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&raw mut cred).cast::<libc::c_void>(),
            &raw mut len,
        )
    };
    if rc != 0 {
        return Err(format!(
            "failed to verify peer credentials via SO_PEERCRED: {}",
            io::Error::last_os_error()
        ));
    }
    if len as usize != std::mem::size_of::<libc::ucred>() {
        return Err(format!(
            "failed to verify peer credentials via SO_PEERCRED: unexpected ucred size {len}"
        ));
    }
    Ok(cred.uid)
}

#[cfg(not(any(
    target_os = "macos",
    target_os = "freebsd",
    target_os = "openbsd",
    target_os = "netbsd",
    target_os = "dragonfly",
    target_os = "linux"
)))]
fn peer_uid(_stream: &UnixStream) -> Result<libc::uid_t, String> {
    Err("peer credential verification is unsupported on this OS".to_owned())
}

fn verify_peer_uid(stream: &UnixStream) -> Result<(), String> {
    let peer_uid = peer_uid(stream)?;
    let expected = current_euid();
    if peer_uid != expected {
        return Err(format!(
            "refusing peer with uid {} (expected {})",
            peer_uid, expected
        ));
    }
    Ok(())
}

fn connect_verified_socket(path: &Path) -> Result<UnixStream, String> {
    validate_socket_path(path)?;
    let stream = UnixStream::connect(path).map_err(|err| {
        format!(
            "failed to connect to {}: {err}\n\
             Make sure ass is running and ass > Allow Agents is enabled.",
            path.display()
        )
    })?;
    verify_peer_uid(&stream)?;
    Ok(stream)
}

fn forward(mut reader: impl Read, mut writer: impl Write) -> io::Result<()> {
    let mut buf = [0u8; 16 * 1024];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            return Ok(());
        }
        writer.write_all(&buf[..n])?;
        writer.flush()?;
    }
}

fn main() -> ExitCode {
    let path = match resolve_socket_path() {
        Ok(path) => path,
        Err(err) => {
            eprintln!("ass_mcp: {err}");
            return ExitCode::FAILURE;
        }
    };

    let mut sock_write = match connect_verified_socket(&path) {
        Ok(stream) => stream,
        Err(err) => {
            eprintln!("ass_mcp: {err}");
            return ExitCode::FAILURE;
        }
    };

    let sock_read = match sock_write.try_clone() {
        Ok(stream) => stream,
        Err(err) => {
            eprintln!("ass_mcp: failed to clone socket handle: {err}");
            return ExitCode::FAILURE;
        }
    };

    let sock_for_shutdown = sock_write.try_clone().ok();
    let reader_thread = thread::spawn(move || {
        let mut stdout = io::stdout().lock();
        let _ = forward(sock_read, &mut stdout);
    });

    let mut stdin = io::stdin().lock();
    let _ = forward(&mut stdin, &mut sock_write);
    let _ = sock_write.shutdown(Shutdown::Write);
    let _ = reader_thread.join();
    if let Some(sock) = sock_for_shutdown {
        let _ = sock.shutdown(Shutdown::Both);
    }

    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{PermissionsExt, symlink};
    use std::os::unix::net::UnixListener;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_ID: AtomicU64 = AtomicU64::new(1);

    fn temp_dir(label: &str) -> PathBuf {
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        let dir = env::temp_dir().join(format!(
            "ass_mcp_test_{}_{}_{}",
            label,
            std::process::id(),
            id
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn rejects_symlink_socket() {
        let dir = temp_dir("symlink");
        let real_sock = dir.join("real.sock");
        let link_sock = dir.join("link.sock");
        let _listener = UnixListener::bind(&real_sock).expect("bind real socket");
        fs::set_permissions(&real_sock, fs::Permissions::from_mode(0o600)).expect("chmod 0600");
        symlink(&real_sock, &link_sock).expect("create symlink");

        let err = validate_socket_path(&link_sock).expect_err("symlink must be rejected");
        assert!(err.contains("symlink"), "unexpected error: {err}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_unsafe_socket_mode() {
        let dir = temp_dir("mode0666");
        let sock = dir.join("agent.sock");
        let _listener = UnixListener::bind(&sock).expect("bind socket");
        fs::set_permissions(&sock, fs::Permissions::from_mode(0o666)).expect("chmod 0666");

        let err = validate_socket_path(&sock).expect_err("0666 socket must be rejected");
        assert!(err.contains("unsafe mode"), "unexpected error: {err}");

        fs::set_permissions(&sock, fs::Permissions::from_mode(0o644)).expect("chmod 0644");
        let err = validate_socket_path(&sock).expect_err("0644 socket must be rejected");
        assert!(err.contains("unsafe mode"), "unexpected error: {err}");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_regular_file() {
        let dir = temp_dir("regfile");
        let file = dir.join("agent.sock");
        fs::write(&file, b"not a socket").expect("write file");
        fs::set_permissions(&file, fs::Permissions::from_mode(0o600)).expect("chmod 0600");

        let err = validate_socket_path(&file).expect_err("regular file must be rejected");
        assert!(err.contains("non-socket"), "unexpected error: {err}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn accepts_mode_0600_socket_and_verifies_peer_uid() {
        let dir = temp_dir("valid0600");
        let sock = dir.join("agent.sock");
        let listener = UnixListener::bind(&sock).expect("bind socket");
        fs::set_permissions(&sock, fs::Permissions::from_mode(0o600)).expect("chmod 0600");

        let accept_thread = thread::spawn(move || {
            let _ = listener.accept();
        });

        let stream = connect_verified_socket(&sock).expect("valid 0600 socket should connect");
        drop(stream);
        let _ = accept_thread.join();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn default_socket_prefers_default_profile_over_legacy() {
        let home = temp_dir("default_path");
        let support = home.join("Library/Application Support/ass");
        let default_dir = support.join("Default");
        fs::create_dir_all(&default_dir).expect("create Default dir");

        // Neither exists: prefer Default/agent.sock.
        assert_eq!(
            default_socket_path_from_home(&home),
            default_dir.join("agent.sock")
        );

        // Only legacy exists: fall back to legacy path.
        let legacy = support.join("agent.sock");
        fs::write(&legacy, b"").expect("create legacy placeholder");
        assert_eq!(default_socket_path_from_home(&home), legacy);

        // Both exist: prefer Default/agent.sock.
        let profile = default_dir.join("agent.sock");
        fs::write(&profile, b"").expect("create profile placeholder");
        assert_eq!(default_socket_path_from_home(&home), profile);

        let _ = fs::remove_dir_all(&home);
    }
}
