// ass — Native Chromium 156 <-> Rust MCP Agent Bridge (C++ Header Spec)
//
// Copied to `chrome/browser/ass_agent/ass_agent_bridge.h` by
// `chromium/patches/apply.sh`. Connects `crates/ass-agent` directly to
// Chromium's `TabStripModel` and `content::DevToolsAgentHost` via `cxx`.

#ifndef CHROME_BROWSER_ASS_AGENT_ASS_AGENT_BRIDGE_H_
#define CHROME_BROWSER_ASS_AGENT_ASS_AGENT_BRIDGE_H_

#include <cstdint>
#include <string>
#include <vector>

#include "base/memory/raw_ptr.h"

class BrowserWindowInterface;

namespace ass_agent {

struct TabSnapshot {
  uint32_t id;
  std::string address;
  std::string title;
  bool loading;
  bool seen_on_screen;
};

// Implemented on Chromium UI thread (`content::BrowserThread::UI`):
// - `OpenTab`: adds a background WebContents via `Navigate(&params)` tagged with `agent_id`.
// - `SendCdpCommand`: dispatches JSON CDP command via in-process `content::DevToolsAgentHost::GetOrCreateFor(web_contents)`.
// - `TakeOverTab`: clears agent tag on tab and notifies Rust `AgentController::take_over_tab`.
class ChromiumAgentBridge {
 public:
  explicit ChromiumAgentBridge(BrowserWindowInterface* browser);
  ~ChromiumAgentBridge();

  uint32_t OpenTab(uint64_t agent_id, const std::string& url);
  bool NavigateTab(uint64_t agent_id, uint32_t tab_id, const std::string& url);
  std::vector<TabSnapshot> ListTabs(uint64_t agent_id) const;
  bool CloseTab(uint64_t agent_id, uint32_t tab_id);
  std::string CaptureScreenshotJpegBase64(uint64_t agent_id, uint32_t tab_id, uint8_t quality);
  void TakeOverTab(uint32_t tab_id);

 private:
  raw_ptr<BrowserWindowInterface> browser_;  // Non-owning; outlives bridge via BrowserCollectionObserver.
};

}  // namespace ass_agent

#endif  // CHROME_BROWSER_ASS_AGENT_ASS_AGENT_BRIDGE_H_
