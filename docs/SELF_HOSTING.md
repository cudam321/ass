# Self-Hosting & Agent Setup

ass supports self-hosted end-to-end encrypted state sync across devices and local MCP integration for external AI agents.

## 1. Self-Hosted Encrypted Sync (`ass_sync_server` & `ass_sync`)

`crates/ass-sync` compiles to zero-dependency Rust binaries (`ass_sync_server` and `ass_sync`). Browsers and the CLI encrypt your tabs, pins, spaces, and 2-color theme locally with RFC 8439 ChaCha20-Poly1305 before uploading, so the server never sees plaintext browsing data.

### Build & Run Server
```sh
cargo build --release --manifest-path crates/ass-sync/Cargo.toml --bins
ASS_SYNC_TOKEN="$(openssl rand -hex 24)" \
  crates/ass-sync/target/release/ass_sync_server \
  --bind 127.0.0.1:8787 \
  --data ./ass-vault
```

Put it behind Caddy, Nginx, or Tailscale for HTTPS across your Macs.

### CLI Sync & Cross-Browser Migration (`ass_sync`)
Pass `ASS_SYNC_TOKEN` and `ASS_SYNC_PASSPHRASE` via environment variables (never on CLI arguments):
```sh
# Import bookmarks from Chrome/Brave/Arc or Safari/Zen/Firefox
ass_sync import-chrome --bookmarks ~/Library/Application\ Support/Google/Chrome/Default/Bookmarks --state ./ass-state.json --workspace work
ass_sync import-html --file ./bookmarks.html --state ./ass-state.json --workspace reading

# E2EE pull, LWW merge, and push (atomic 0600 local state write)
ASS_SYNC_TOKEN="..." ASS_SYNC_PASSPHRASE="..." \
  ass_sync sync --server 127.0.0.1:8787 --state ./ass-state.json --device macbook-pro

# Inspect local state or export a portable ass bundle
ass_sync status --state ./ass-state.json
ass_sync export --state ./ass-state.json --out ./ass-bundle.json
```

### Endpoints
- `GET /healthz` — returns `{"ok":true}`.
- `GET /v1/vault` — returns the encrypted `VaultEnvelope` JSON (requires `Authorization: Bearer <token>`).
- `PUT /v1/vault` — atomic optimistic-concurrency update (`expected_revision`); returns `409 Conflict` with `current_revision` so devices merge deterministically and retry without losing edits.

## 2. Connecting Gemini CLI / Antigravity via MCP (`ass_mcp`)

1. Enable **ass > Allow Agents** in the menu bar.
2. Build the native stdio-to-Unix-socket bridge:
   ```sh
   cargo build --release --bin ass_mcp
   ```
3. Add ass to your MCP client configuration:
   ```json
   {
     "mcpServers": {
       "ass": {
         "command": "/path/to/ass/target/release/ass_mcp",
         "args": []
       }
     }
   }
   ```
4. Available MCP tools (opt-in, per-connection approval card, JSONL audited):
   `tab_open`, `tab_navigate`, `tab_wait`, `tab_read` (up to 200k chars), `tab_snapshot`, `tab_screenshot` (JPEG vision block), `tab_click`, `tab_type`, `tab_list`, `tab_close`.

## 3. Building the Direct Chromium 156 + Rust Fork

Requires macOS arm64 and an external SSD or volume with at least 160 GB free:
```sh
chromium/bootstrap.sh /Volumes/<SSD>/ass-chromium
```
See `chromium/PATCH_PLAN.md` and `chromium/args.gn` for the exact codec, extension, Rust, and telemetry-removal flags.
