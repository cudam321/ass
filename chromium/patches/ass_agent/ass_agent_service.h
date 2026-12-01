// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#ifndef CHROME_BROWSER_ASS_AGENT_ASS_AGENT_SERVICE_H_
#define CHROME_BROWSER_ASS_AGENT_ASS_AGENT_SERVICE_H_

#include <cstddef>
#include <cstdint>
#include <memory>
#include <optional>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "base/files/file_descriptor_watcher_posix.h"
#include "base/files/file_path.h"
#include "base/files/scoped_file.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/no_destructor.h"
#include "base/observer_list.h"
#include "base/observer_list_types.h"
#include "base/scoped_observation.h"
#include "base/sequence_checker.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "chrome/browser/profiles/profile_keyed_service_factory.h"
#include "chrome/browser/ui/browser_window/public/browser_collection_observer.h"
#include "chrome/browser/ui/browser_window/public/profile_browser_collection.h"
#include "components/keyed_service/core/keyed_service.h"
#include "components/prefs/pref_change_registrar.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"

class BrowserWindowInterface;
class Profile;
class GURL;

namespace base {
class FileDescriptorWatcher;
}  // namespace base

namespace content {
class BrowserContext;
class DevToolsAgentHost;
class WebContents;
}  // namespace content

namespace user_prefs {
class PrefRegistrySyncable;
}  // namespace user_prefs

namespace ass_agent {

inline constexpr char kPrefAgentEnabled[] = "ass.agent.enabled";
inline constexpr char kPrefAgentScope[] = "ass.agent.scope";
inline constexpr char kAgentSocketFileName[] = "agent.sock";
inline constexpr char kAgentAuditLogFileName[] = "ass-agent-log.jsonl";
inline constexpr size_t kMaxTabsPerAgent = 8;
inline constexpr size_t kMaxConnections = 16;
inline constexpr size_t kMaxLineBytes = 1024 * 1024;

enum class AgentScope {
  kThisTab,
  kLocalhost,
  kFullSession,
};

// Per-WebContents tag binding a Chromium tab to an agent session until closed
// or taken over by the human. Also tracks whether the page was ever visible on
// screen since navigation started.
class AgentTabTag : public content::WebContentsUserData<AgentTabTag>,
                    public content::WebContentsObserver {
 public:
  ~AgentTabTag() override;

  AgentTabTag(const AgentTabTag&) = delete;
  AgentTabTag& operator=(const AgentTabTag&) = delete;

  static void TagTab(content::WebContents* web_contents,
                     uint32_t tab_id,
                     uint64_t agent_id);

  uint32_t tab_id() const { return tab_id_; }
  uint64_t agent_id() const { return agent_id_; }
  bool taken_over() const { return taken_over_; }
  bool seen_on_screen() const { return seen_on_screen_; }

  void ClearAgent();
  void MarkTakenOver();

  // content::WebContentsObserver:
  void OnVisibilityChanged(content::Visibility visibility) override;
  void DidStartNavigation(
      content::NavigationHandle* navigation_handle) override;
  void DidFinishNavigation(
      content::NavigationHandle* navigation_handle) override;
  void WebContentsDestroyed() override;

 private:
  friend class content::WebContentsUserData<AgentTabTag>;
  AgentTabTag(content::WebContents* web_contents,
              uint32_t tab_id,
              uint64_t agent_id);

  uint32_t tab_id_;
  uint64_t agent_id_;
  bool taken_over_ = false;
  bool seen_on_screen_ = false;

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

// Metadata for a connected local MCP client shown in the sidebar approval card.
struct AgentConnectionInfo {
  uint64_t agent_id = 0;
  std::string client_name;
  std::string peer_program;
  int32_t peer_pid = 0;
  bool approved = false;
  bool pending_approval = false;
  base::Time connected_at;
};

// Profile-scoped KeyedService owning:
// - The opt-in pref (`ass.agent.enabled`, default false).
// - The `0600` Unix domain socket (`<profile>/agent.sock`) lifecycle.
// - Per-connection approval, instant Stop, and human Take Over state.
// - Monotonic per-tab agent tagging and JSONL audit logging.
class AssAgentService : public KeyedService, public BrowserCollectionObserver {
 public:
  class Observer : public base::CheckedObserver {
   public:
    virtual void OnAgentAccessChanged(bool enabled) {}
    virtual void OnAgentTabsChanged() {}
    virtual void OnPendingApprovalChanged() {}
  };

  explicit AssAgentService(Profile* profile);
  ~AssAgentService() override;

  AssAgentService(const AssAgentService&) = delete;
  AssAgentService& operator=(const AssAgentService&) = delete;

  static bool IsAllowedWebUrl(const GURL& url);
  static bool IsLoopbackWebUrl(const GURL& url);
  static bool IsAgentTab(content::WebContents* web_contents);
  static std::optional<uint32_t> GetTabId(content::WebContents* web_contents);

  void AddObserver(Observer* observer);
  void RemoveObserver(Observer* observer);

  bool IsEnabled() const;
  void SetEnabled(bool enabled);
  AgentScope GetScope() const;
  bool IsUrlAllowedForScope(const GURL& url) const;
  size_t MaxTabsForScope() const;
  base::WeakPtr<AssAgentService> GetWeakPtr();

  // Per-connection approval & instant stop controls (Card #123).
  bool CheckAccess(uint64_t agent_id, std::optional<uint32_t> tab_id) const;
  bool ApproveConnection(uint64_t agent_id);
  void DenyConnection(uint64_t agent_id);
  void StopAgent(uint64_t agent_id);
  std::vector<AgentConnectionInfo> ListConnections() const;

  // Per-tab tagging and human takeover.
  uint32_t TagTabForAgent(content::WebContents* web_contents,
                          uint64_t agent_id);
  content::WebContents* FindWebContentsByTabId(uint32_t tab_id) const;
  size_t CountAgentTabs(uint64_t agent_id) const;
  void TakeOverTab(uint32_t tab_id);

  // Sends an in-process JSON CDP command to `web_contents` via
  // `content::DevToolsAgentHost::GetOrCreateFor` and returns the JSON result
  // string (empty on failure or timeout).
  std::string SendCdpCommandSync(content::WebContents* web_contents,
                                 const std::string& method,
                                 const std::string& params_json,
                                 base::TimeDelta timeout);

  void AppendAuditLog(uint64_t agent_id,
                      const std::string& tool,
                      std::optional<uint32_t> tab_id,
                      const std::string& url,
                      const std::string& outcome);

  // KeyedService:
  void Shutdown() override;

  // BrowserCollectionObserver:
  void OnBrowserCreated(BrowserWindowInterface* browser) override;
  void OnBrowserClosed(BrowserWindowInterface* browser) override;

 private:
  struct SocketConnection;

  void OnEnabledPrefChanged();
  void OnScopePrefChanged();
  void StartSocketListener();
  void StopSocketListener();
  void OnListenerReadable();
  void AcceptPendingConnections();
  void OnClientReadable(uint64_t agent_id);
  void ProcessBufferedLines(uint64_t agent_id);
  void PauseClientWatchers();
  void ResumeClientWatchersAndDrain();
  void HandleRpcLine(uint64_t agent_id, const std::string& line);
  void CloseConnection(uint64_t agent_id, bool keep_tabs);
  void WriteLineToClient(uint64_t agent_id, const std::string& line);
  void NotifyTabsChanged();

  raw_ptr<Profile> profile_;
  PrefChangeRegistrar pref_registrar_;
  base::ObserverList<Observer> observers_;
  base::ScopedObservation<ProfileBrowserCollection, BrowserCollectionObserver>
      browser_collection_observation_{this};

  // Unix domain socket state (`agent.sock`, mode 0600, verified by dev/ino).
  base::ScopedFD listen_fd_;
  base::FilePath socket_path_;
  uint64_t socket_dev_ = 0;
  uint64_t socket_ino_ = 0;
  std::unique_ptr<base::FileDescriptorWatcher::Controller> accept_watcher_;

  // Active client connections keyed by monotonic `agent_id`.
  std::unordered_map<uint64_t, std::unique_ptr<SocketConnection>> connections_;
  uint64_t next_agent_id_ = 1;

  // Monotonic tab IDs and taken-over tab registry (UI thread only).
  uint32_t next_tab_id_ = 1;
  std::unordered_map<uint32_t, base::WeakPtr<content::WebContents>> tab_index_;
  std::unordered_set<uint32_t> taken_over_tabs_;

  // Anti-nagging cooldown after "Don't allow".
  base::TimeTicks deny_cooldown_until_;

  // Re-entrancy guard while a nested SyncCdpClient RunLoop is executing.
  size_t cdp_call_depth_ = 0;

  // Ordered task runner for 0600 JSONL audit log writes.
  scoped_refptr<base::SequencedTaskRunner> log_task_runner_;

  SEQUENCE_CHECKER(sequence_checker_);
  base::WeakPtrFactory<AssAgentService> weak_factory_{this};
};

class AssAgentServiceFactory : public ProfileKeyedServiceFactory {
 public:
  static AssAgentService* GetForProfile(Profile* profile);
  static AssAgentServiceFactory* GetInstance();

  AssAgentServiceFactory(const AssAgentServiceFactory&) = delete;
  AssAgentServiceFactory& operator=(const AssAgentServiceFactory&) = delete;

 private:
  friend class base::NoDestructor<AssAgentServiceFactory>;
  AssAgentServiceFactory();
  ~AssAgentServiceFactory() override;

  // BrowserContextKeyedServiceFactory:
  std::unique_ptr<KeyedService> BuildServiceInstanceForBrowserContext(
      content::BrowserContext* context) const override;
  bool ServiceIsCreatedWithBrowserContext() const override;
  void RegisterProfilePrefs(
      user_prefs::PrefRegistrySyncable* registry) override;
};

}  // namespace ass_agent

#endif  // CHROME_BROWSER_ASS_AGENT_ASS_AGENT_SERVICE_H_
