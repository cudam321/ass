# ass — Architecture and Codebase Map

Updated whenever module structure, patch boundaries, or security invariants change.

Pinned Chromium base: `156.0.8078.100` (revision `46876a0c2df3492ed67a8846950ba6d37170b58c`, macOS `arm64`).

---

## Goals

- Deliver a fast, lightweight, open-source macOS browser built directly on Chromium 156 and Rust.
- Keep Chromium's multi-process sandbox enabled across all renderer, GPU, network, and storage helpers.
- Provide native workspace ergonomics: vertical/top/compact sidebar, single-gesture Space switching, persistent dormant pinned tabs, Link Peek, Split View, and Full-Browser Library.
- Build first-class, opt-in, authenticated, and audited MCP browser automation directly into the browser process without external extension shims.
- Support self-hosted end-to-end encrypted Spaces/Profile sync (`crates/ass-sync` + `deploy/`).

---

## Process & Sandbox Model

| Process | Binary | Sandboxed | Responsibility |
|---|---|---|---|
| Browser | `ass.app/Contents/MacOS/ass` | Unsandboxed by OS design | Window chrome, `TabStripModel`, Spaces/Pins state, WebUI handlers, `AssAgentService` (`agent.sock`), prefs & storage coordination. |
| Helpers | `ass.app/Contents/Frameworks/ass Helper*.app` | Yes (Chromium Seatbelt sandbox ON) | Blink/V8 renderers (isolated per-site/partition), GPU compositing, Network Service, Storage Service. |
| MCP CLI Bridge | `ass_mcp` (`crates/ass-mcp`) | Standard user process | Stdio-to-Unix-socket bridge connecting external MCP clients cleanly to `agent.sock`. |

ass never passes `--no-sandbox` in release builds, enforces `trusted-types 'none'` CSP across all `chrome://ass-*` / `ass://*` WebUI origins, and refuses unprivileged schemes where inappropriate.

---

## Repository Module Map

### 1. Chromium Integration (`chromium/`)
- `chromium/args.gn`, `chromium/VERSION`, `chromium/COMMIT`: Pinned release GN configuration (`target_os="mac"`, `target_cpu="arm64"`).
- `chromium/bootstrap.sh`: Initializes depot_tools and checks out the pinned Chromium 156 revision on an external SSD.
- `chromium/patches/apply.sh`: Idempotently installs `ass_agent`, `ass_sidebar`, and `ass_webui` into `chrome/browser/`, and symlinks `crates/ass-*`, `design/tokens.css`, and `webui/` into the Chromium source tree.
- `chromium/patches/wire_chromium.py`: Idempotent source-level hook installer into stock Chromium 156 C++/Obj-C++/GRD files:
  - Custom `ass://` scheme & `HandleAssURLRewrite` routing (`ass-start`, `ass-chrome`, `ass-cmdk`, `ass-library`, `ass-settings`, `ass-theme`, `ass-about`, `ass-agents`, `ass-welcome`, `ass-extensions`, `ass-history`, `ass-downloads`, `ass-popover`).
  - `BrowserView` & `BrowserViewTabbedLayoutImpl` hosting `AssSidebarView` (left/right/top/compact), `AssLibraryView` (edge-to-edge full-browser Library takeover), and inset rounded `MultiContentsView`.
  - Split View drag-and-drop support (`ass-*` origins, instant monochrome neutral half-viewport preview in `MultiContentsDropTargetView`).
  - `SessionServiceBase` pinned-tab skip so pinned tabs stay dormant on restart (`ass.tabs.pinned`) instead of spawning live renderers from `SNSS`.
  - Startup crash-loop prevention (`SessionCrashedBubble`, `AppMenuButton::GetAnchor()` null/drawn guards, `RelaunchRecommendedBubbleView`, `ScheduledRestartBubbleView`), suppression of stock Chromium/PDF/default-browser infobars, lowercase `ass` menubar/GRD branding, and ProfileKeyedService registration (`AssAgentServiceFactory`, prefs).
- `chromium/sign-mac.sh`: Inside-out ad-hoc/certificate macOS code signing and deep strict verification.
- `chromium/benchmark.py`: Compares bundle size, cold startup, idle RAM, and process count between builds.

### 2. Native Sidebar & Overlay Widgets (`chromium/patches/ass_sidebar/`)
- `ass_sidebar_view.{h,cc}`: Hosts `chrome://ass-chrome/`, keyboard accelerators, compact hover card (`CompactHoverOverlay`), palette updates, and delegates Library requests to `AssLibraryView`.
- `ass_library_view.{h,cc}`: Full-browser `BrowserView` takeover (`chrome://ass-library/?full=1`), preserving top-left 38 px macOS traffic lights caption hit-testing and `Esc` close accelerator.
- `ass_modal_widget.{h,cc}`, `ass_popover_widget.{h,cc}`, `ass_cmdk_widget.{h,cc}`, `ass_peek_widget.{h,cc}`, `ass_peek_mac.{h,mm}`: Floating native Views/Cocoa surfaces using `views::CreateRoundedRectBackground`, `views::CreateRoundedRectBorder`, and concentric `holder()->SetNativeViewCornerRadii`.
- `ass_chrome_web_delegate.{h,cc}` & `ass_popup_helpers.{h,cc}`: Navigation locking, zoom locking, modal/popover window binding.

### 3. WebUI Handlers & State Stores (`chromium/patches/ass_webui/`)
- `ass_webui_controller.{h,cc}`: Registers per-host WebUI controllers with strict CSP (`script-src 'self'`, `style-src 'self'`, `trusted-types 'none'`), registers `ass.*` profile prefs (`ass.tabs.pinned`, Spaces, Profiles, Theme).
- `ass_chrome_handler.{h,cc}`: Real-time `TabStripModel` / `ActiveTabSecurityObserver` / Split View / audio / download / RAM observer pushing state to `ass-chrome` and `ass-popover`, reading real `NavigationEntry::GetSSL()` (`content::SSLStatus`, BoringSSL `SSL_get_group_name` / `SSL_get_signature_algorithm_name`, cert/mixed-content status), handling Space switching, Split drag/creation, and dormant pinned tab lifecycle (`activatePin`, `unloadPin`, `unpinPin`, `reorderPin`).
- `ass_pages_handler.{h,cc}`: Message handlers for `ass://start`, `ass://settings`, `ass://theme`, `ass://about`, `ass://library` (Spaces, dormant pins, History, Bookmarks, Downloads, Extensions), `ass://agents`, and `ass://welcome`. Enforces UAF-safe callback resolution before widget dismissal (`PostTask` / `DismissModalIfBound`).
- `ass_spaces_store.{h,cc}`: Persistence and `StoragePartition` mapping for Spaces, Profiles, and ordered dormant pinned items (`ass.tabs.pinned`), preserving zero renderer processes for dormant pins until clicked.
- `ass_theme_manager.{h,cc}`, `ass_data_sources.{h,cc}`, `ass_importer.{h,cc}`, `ass_importer_mac.mm`, `ass_webui_common.{h,cc}`, `gen_assets.py`.

### 4. In-Process Agent Bridge (`chromium/patches/ass_agent/` + `crates/ass-agent/`)
- `AssAgentServiceFactory` (`ProfileKeyedService`) initializes the Rust MCP server when opt-in access is enabled (`agent.sock`, mode `0600`), bridges `content::DevToolsAgentHost` and `TabStripModel` actions over clean FFI, enforces per-tab sensitivity guards (passwords/payments/file choosers), requires dead-time-protected human approval when needed, and appends sanitized events to `ass-agent-log.jsonl`.

### 5. Unified Frontend & Design Tokens (`webui/` + `design/`)
- Canonical 2-color tokens (`design/tokens.css` <-> `webui/tokens.css`): all UI surfaces, borders, text, hovers, and elevation shadows compute from `--ink` and `--ground` (minimum 7.5:1 contrast floor).
- Shared dot-art canvas library & lightweight image converter (`webui/dot-art.js`, CLI `scripts/dot-art-gen.mjs`) renders the cushion-lit turned mark, halftone/stipple/grid dot-art conversions (`image_grid`, bounds 16–72 × 10–48 with `look`, `contrast`, `invert`, `cutout`), and optional Space `startArt.imageDataUrl` backgrounds (WebP/JPEG/PNG capped at 750,000 chars, sent only to `custom-photo` or `{ photo: true }` pages with `has_photo` metadata and stripped from sidebar state pushes). Animated start-page scenes rest 8 s after the last pointer move (`0` idle rAF/frames); `custom-image`, `custom-photo`, and `still` draw one static frame.
- Modular WebUI apps under `webui/` (`chrome/`, `library/`, `start/`, `cmdk/`, `popover/`, `settings/`, `theme/`, `about/`, `agents/`, `welcome/`, `extensions/`, `history/`, `downloads/`).

### 6. Rust Crates (`crates/`) & Self-Hosting (`deploy/`)
- `crates/ass-agent`: Protocol, accessibility snapshot, audit logger, Unix socket server.
- `crates/ass-mcp`: Stdio MCP client bridge binary (`ass_mcp`).
- `crates/ass-perf`: Bang resolver, clean URL helpers, Space routing, and offline switch/sleeper policy crate (release builds enforce the 12-flag security strip list at `ChromeMainDelegate::BasicStartupComplete`).
- `crates/ass-sync`: E2EE vault envelope, LWW sync merge, standalone sync binary; container manifests under `deploy/`.

---

## Key Security & Stability Boundaries

1. **Callback / Widget Lifetime Safety**: WebUI handlers that trigger modal replacement or dismissal resolve callbacks strictly before scheduling asynchronous widget teardown via `PostTask` or `DismissModalIfBound`.
2. **Startup & Crash Recovery**: Native stock toolbar bubbles anchored to stripped views (`AppMenuButton`) are disabled or guarded on `IsDrawn()`, ensuring unclean exits never crash-loop startup.
3. **Test Isolation**: Verification harnesses use invisible/isolated `NSWindow` or temp `ASS_PROFILE_DIR` + `CFFIXED_USER_HOME` + `MAC_CHROMIUM_TMPDIR` + `--use-mock-keychain`, targeting localhost loopback (`127.0.0.1`) only.
4. **Honest Post-Quantum Transport Inspection**: Page security state (`isInsecure`, protocol, cipher, `keyExchange`, `identity`) reads directly from `NavigationEntry::GetSSL()` rather than URL schemes, and the Site Popover displays Key Exchange (`X25519MLKEM768` / `ML-KEM-1024` vs classical) independently from Site Identity (classical ECDSA/RSA vs future ML-DSA), captioned `Main page connection`.
