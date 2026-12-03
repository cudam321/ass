# ass

An open-source, self-hostable browser for macOS, built directly on Chromium 156 (`156.0.8078.100`, revision `46876a0c2df3492ed67a8846950ba6d37170b58c`) and Rust.

**Status:** Under active development on Apple Silicon macOS. Test builds always run isolated (`ASS_TEST_WINDOW=invisible`, temporary `--user-data-dir`, `--use-mock-keychain`) and keep Chromium's renderer, GPU, network, and storage sandboxes enabled.

---

## Architecture Overview

ass patches Chromium 156 directly and compiles native C++, Objective-C++, and Rust subsystems into `ass.app`:

- **Chromium Integration & Branding** (`chromium/patches/wire_chromium.py`, `chromium/args.gn`, `chromium/sign-mac.sh`):
  - De-bloated Apple Silicon macOS build (`dev.ass.browser`), lowercase `ass` user-facing strings across menubar and Chromium string tables, Chrome Web Store extension support, and suppression of Google-branded startup/PDF/default-browser prompts.
- **Native Shell Chrome & Full-Browser Views** (`chromium/patches/ass_sidebar/`):
  - `AssSidebarView` hosts the monochrome sidebar (`chrome://ass-chrome/`) with collapsible/top/compact modes and Link Peek (`AssPeekWidget`), rounded floating Command Bar (`AssCommandBarWidget`), Modal host (`AssModalWidget`), Popover (`AssPopoverWidget`), and Full-Browser Library takeover (`AssLibraryView`).
- **WebUI Controllers & Stores** (`chromium/patches/ass_webui/`):
  - `AssWebUIController`, `AssChromeMessageHandler`, `AssWebUIMessageHandler`, `AssSpacesStore` (Spaces, Profiles, persistent dormant pinned tabs in `ass.tabs.pinned`), `AssThemeManager`, and profile importer (`AssImporter`).
- **Unified WebUI Package** (`webui/` & `design/tokens.css`):
  - Strict two-color monochrome token system (`--ink` + `--ground` with 7.5:1 contrast floor), shared halftone dot-art engine (`webui/dot-art.js`), and pages for Start, Theme, Settings, Agents, Welcome, About, Chrome Sidebar, Command Bar, Extensions, History, Downloads, Full-Browser Library, and Popovers under strict CSP (`trusted-types 'none'`, zero inline scripts/styles).
- **Modular Rust Crates** (`crates/`):
  - `crates/ass-agent`: In-process JSON-RPC 2.0 MCP agent core, accessibility tree snapshotter, password/payment/picker guards, Unix domain socket server (`agent.sock`), and `0600` JSONL audit logger.
  - `crates/ass-mcp`: Standalone MCP stdio bridge (`ass_mcp`) for coding agents and desktop MCP clients.
  - `crates/ass-perf`: Rust core crate for bang resolution, clean-URL formatting, Space routing rules, plus unit-tested switch/sleeper modules (release builds enforce a 12-flag security strip list at startup in `chrome_main_delegate.cc`).
  - `crates/ass-sync`: Self-hostable encrypted sync core, Spaces/Profiles state merge (LWW), vault envelope, and standalone sync server (`deploy/`).

---

## Building & Installing (macOS arm64)

1. **Bootstrap Chromium 156** on an APFS SSD volume:
   ```sh
   chromium/bootstrap.sh /Volumes/<SSD>/ass-chromium
   ```
2. **Apply ass C++/Obj-C++/Rust patches** into Chromium `src/`:
   ```sh
   chromium/patches/apply.sh /Volumes/<SSD>/ass-chromium/chromium/src
   ```
3. **Compile Release bundle, re-sign, and install:**
   ```sh
   PATH="/Volumes/<SSD>/ass-chromium/depot_tools:$PATH" autoninja -C /Volumes/<SSD>/ass-chromium/chromium/src/out/Release chrome
   chromium/sign-mac.sh /Volumes/<SSD>/ass-chromium/chromium/src/out/Release/ass.app
   ASS_INSTALL_SRC=/Volumes/<SSD>/ass-chromium/chromium/src/out/Release/ass.app ./scripts/install.sh
   ```
4. **Build the MCP stdio bridge (`target/release/ass_mcp`):**
   ```sh
   cargo build --release --locked --bin ass_mcp
   ```

---

## Verification

Run the repository verification suite (Rust formatting/clippy/tests across all four crates, shell/Python/JSON/JS syntax checks, WebUI token & CSP checks, `apply.sh --dry-run`, and offline script tests):

```sh
./scripts/verify-all.sh
```

Run standalone WebUI token, contrast, and CSP checks:

```sh
python3 -I -B scripts/check-webui-tokens.py
```

---

## Documentation & License

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — module map, Chromium patch points, process/sandbox model, and security boundaries.
- [docs/DESIGN.md](docs/DESIGN.md) — monochrome token architecture, dot-art geometry, turned mark spec, and UI rules.
- [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) and [deploy/](deploy/) — self-hosted encrypted sync setup.
- **License:** BSD 3-Clause (`LICENSE`). Chromium components remain under their respective upstream licenses.
