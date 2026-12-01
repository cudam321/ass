// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_agent/ass_agent_bridge.h"

#include <algorithm>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/utf_string_conversions.h"
#include "base/values.h"
#include "chrome/browser/ass_agent/ass_agent_service.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "content/public/browser/browser_thread.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/referrer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "url/gurl.h"

namespace ass_agent {

namespace {

AssAgentService* ServiceFor(BrowserWindowInterface* browser) {
  if (!browser || !browser->GetProfile()) {
    return nullptr;
  }
  return AssAgentServiceFactory::GetForProfile(browser->GetProfile());
}

}  // namespace

ChromiumAgentBridge::ChromiumAgentBridge(BrowserWindowInterface* browser)
    : browser_(browser) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
}

ChromiumAgentBridge::~ChromiumAgentBridge() = default;

uint32_t ChromiumAgentBridge::OpenTab(uint64_t agent_id,
                                      const std::string& url) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  AssAgentService* service = ServiceFor(browser_);
  if (!service || !service->CheckAccess(agent_id, std::nullopt)) {
    return 0;
  }

  const GURL gurl(url);
  if (!AssAgentService::IsAllowedWebUrl(gurl)) {
    service->AppendAuditLog(agent_id, "tab_open", std::nullopt, std::string(),
                            "rejected_non_web_url");
    return 0;
  }
  if (!service->IsUrlAllowedForScope(gurl)) {
    service->AppendAuditLog(agent_id, "tab_open", std::nullopt, gurl.spec(),
                            "rejected_out_of_scope");
    return 0;
  }
  if (service->CountAgentTabs(agent_id) >= service->MaxTabsForScope()) {
    service->AppendAuditLog(agent_id, "tab_open", std::nullopt, gurl.spec(),
                            "too_many_tabs");
    return 0;
  }

  // Always open behind the human's active tab so agents never steal focus or
  // keystrokes from the foreground page.
  NavigateParams params(browser_, gurl, ui::PAGE_TRANSITION_AUTO_TOPLEVEL);
  params.disposition = WindowOpenDisposition::NEW_BACKGROUND_TAB;
  params.tabstrip_add_types = AddTabTypes::ADD_NONE;
  Navigate(&params);

  content::WebContents* contents = params.navigated_or_inserted_contents;
  if (!contents) {
    service->AppendAuditLog(agent_id, "tab_open", std::nullopt, gurl.spec(),
                            "failed");
    return 0;
  }

  uint32_t tab_id = service->TagTabForAgent(contents, agent_id);
  service->AppendAuditLog(agent_id, "tab_open", tab_id, gurl.spec(), "ok");
  return tab_id;
}

bool ChromiumAgentBridge::NavigateTab(uint64_t agent_id,
                                      uint32_t tab_id,
                                      const std::string& url) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  AssAgentService* service = ServiceFor(browser_);
  if (!service || !service->CheckAccess(agent_id, tab_id)) {
    return false;
  }

  const GURL gurl(url);
  if (!AssAgentService::IsAllowedWebUrl(gurl)) {
    service->AppendAuditLog(agent_id, "tab_navigate", tab_id, std::string(),
                            "rejected_non_web_url");
    return false;
  }
  if (!service->IsUrlAllowedForScope(gurl)) {
    service->AppendAuditLog(agent_id, "tab_navigate", tab_id, gurl.spec(),
                            "rejected_out_of_scope");
    return false;
  }

  content::WebContents* contents = service->FindWebContentsByTabId(tab_id);
  if (!contents ||
      browser_->tab_strip_model()->GetIndexOfWebContents(contents) ==
          TabStripModel::kNoTab) {
    service->AppendAuditLog(agent_id, "tab_navigate", tab_id, gurl.spec(),
                            "no_such_tab");
    return false;
  }

  content::NavigationController::LoadURLParams load_params(gurl);
  load_params.transition_type = ui::PAGE_TRANSITION_TYPED;
  load_params.referrer = content::Referrer();
  contents->GetController().LoadURLWithParams(load_params);

  service->AppendAuditLog(agent_id, "tab_navigate", tab_id, gurl.spec(), "ok");
  return true;
}

std::vector<TabSnapshot> ChromiumAgentBridge::ListTabs(uint64_t agent_id) const {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  std::vector<TabSnapshot> snapshots;
  AssAgentService* service = ServiceFor(browser_);
  if (!service || !service->CheckAccess(agent_id, std::nullopt) ||
      !browser_->tab_strip_model()) {
    return snapshots;
  }

  TabStripModel* model = browser_->tab_strip_model();
  for (int i = 0; i < model->count(); ++i) {
    content::WebContents* contents = model->GetWebContentsAt(i);
    if (!contents) {
      continue;
    }
    const auto* tag = AgentTabTag::FromWebContents(contents);
    if (!tag || tag->agent_id() != agent_id || tag->taken_over()) {
      continue;
    }
    const GURL committed_url = contents->GetLastCommittedURL();
    if (!service->IsUrlAllowedForScope(committed_url)) {
      continue;
    }
    TabSnapshot snap;
    snap.id = tag->tab_id();
    snap.address = committed_url.spec();
    snap.title = base::UTF16ToUTF8(contents->GetTitle());
    snap.loading = contents->IsLoading();
    snap.seen_on_screen = tag->seen_on_screen();
    snapshots.push_back(std::move(snap));
  }
  return snapshots;
}

bool ChromiumAgentBridge::CloseTab(uint64_t agent_id, uint32_t tab_id) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  AssAgentService* service = ServiceFor(browser_);
  if (!service || !service->CheckAccess(agent_id, tab_id) ||
      !browser_->tab_strip_model()) {
    return false;
  }

  content::WebContents* contents = service->FindWebContentsByTabId(tab_id);
  if (!contents) {
    return false;
  }
  int index = browser_->tab_strip_model()->GetIndexOfWebContents(contents);
  if (index == TabStripModel::kNoTab) {
    return false;
  }

  std::string url = contents->GetLastCommittedURL().spec();
  browser_->tab_strip_model()->CloseWebContentsAt(index,
                                                  TabCloseTypes::CLOSE_NONE);
  service->AppendAuditLog(agent_id, "tab_close", tab_id, url, "ok");
  return true;
}

std::string ChromiumAgentBridge::CaptureScreenshotJpegBase64(uint64_t agent_id,
                                                             uint32_t tab_id,
                                                             uint8_t quality) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  AssAgentService* service = ServiceFor(browser_);
  if (!service || !service->CheckAccess(agent_id, tab_id)) {
    return {};
  }

  content::WebContents* contents = service->FindWebContentsByTabId(tab_id);
  if (!contents ||
      browser_->tab_strip_model()->GetIndexOfWebContents(contents) ==
          TabStripModel::kNoTab) {
    return {};
  }
  const GURL committed_url = contents->GetLastCommittedURL();
  const GURL visible_url = contents->GetVisibleURL();
  if (!AssAgentService::IsAllowedWebUrl(committed_url) ||
      !AssAgentService::IsAllowedWebUrl(visible_url)) {
    service->AppendAuditLog(agent_id, "tab_screenshot", tab_id,
                            committed_url.spec(), "not_web_page");
    return {};
  }
  if (!service->IsUrlAllowedForScope(committed_url) ||
      !service->IsUrlAllowedForScope(visible_url)) {
    service->AppendAuditLog(agent_id, "tab_screenshot", tab_id,
                            committed_url.spec(), "out_of_scope");
    return {};
  }

  const uint8_t clamped_quality =
      quality == 0 ? 80 : std::clamp<uint8_t>(quality, 1, 100);
  base::DictValue params;
  params.Set("format", "jpeg");
  params.Set("quality", static_cast<int>(clamped_quality));
  std::string params_json;
  base::JSONWriter::Write(params, &params_json);

  base::WeakPtr<AssAgentService> weak_service = service->GetWeakPtr();
  std::string result_json = service->SendCdpCommandSync(
      contents, "Page.captureScreenshot", params_json, base::Seconds(10));
  if (!weak_service) {
    return {};
  }

  content::WebContents* post_wc = weak_service->FindWebContentsByTabId(tab_id);
  if (!weak_service->CheckAccess(agent_id, tab_id) || !post_wc) {
    weak_service->AppendAuditLog(agent_id, "tab_screenshot", tab_id,
                                 std::string(), "revoked");
    return {};
  }
  const GURL post_committed_url = post_wc->GetLastCommittedURL();
  if (!AssAgentService::IsAllowedWebUrl(post_committed_url) ||
      !weak_service->IsUrlAllowedForScope(post_committed_url)) {
    weak_service->AppendAuditLog(agent_id, "tab_screenshot", tab_id,
                                 post_committed_url.spec(),
                                 "out_of_scope_after_cdp");
    return {};
  }
  if (result_json.empty()) {
    weak_service->AppendAuditLog(agent_id, "tab_screenshot", tab_id,
                                 post_committed_url.spec(), "cdp_failed");
    return {};
  }

  std::optional<base::Value> parsed =
      base::JSONReader::Read(result_json, base::JSON_PARSE_RFC);
  if (!parsed || !parsed->is_dict()) {
    return {};
  }
  const std::string* data = parsed->GetDict().FindString("data");
  if (!data || data->empty()) {
    return {};
  }

  weak_service->AppendAuditLog(agent_id, "tab_screenshot", tab_id,
                               post_committed_url.spec(), "ok");
  return *data;
}

void ChromiumAgentBridge::TakeOverTab(uint32_t tab_id) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  if (AssAgentService* service = ServiceFor(browser_)) {
    service->TakeOverTab(tab_id);
  }
}

}  // namespace ass_agent
