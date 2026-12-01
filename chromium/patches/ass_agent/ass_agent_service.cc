// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_agent/ass_agent_service.h"

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#include <algorithm>
#include <cstring>
#include <optional>
#include <utility>

#include "base/containers/span.h"
#include "base/files/file_descriptor_watcher_posix.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/logging.h"
#include "base/no_destructor.h"
#include "base/run_loop.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/string_view_util.h"
#include "base/strings/stringprintf.h"
#include "base/strings/utf_string_conversion_utils.h"
#include "base/task/single_thread_task_runner.h"
#include "base/task/thread_pool.h"
#include "base/timer/timer.h"
#include "base/values.h"
#include "build/build_config.h"
#include "chrome/browser/ass_agent/ass_agent_bridge.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/profile_browser_collection.h"
#include "components/pref_registry/pref_registry_syncable.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/browser_thread.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/devtools_agent_host_client.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "url/gurl.h"

#if BUILDFLAG(IS_MAC)
#include <libproc.h>
#include <sys/ucred.h>
#endif

namespace ass_agent {

namespace {

// Maximum bytes allowed in `sockaddr_un::sun_path` excluding NUL on macOS.
constexpr size_t kMaxSocketPathBytes = 103;
constexpr int kListenBacklog = 8;
constexpr base::TimeDelta kDenyCooldown = base::Seconds(10);
constexpr base::TimeDelta kCdpDefaultTimeout = base::Seconds(10);
constexpr base::TimeDelta kWriteTimeout = base::Milliseconds(250);
constexpr size_t kMaxAuditUrlBytes = 1024;
constexpr size_t kMaxPeerProgramBytes = 256;
constexpr char kJsonRpcVersion[] = "2.0";

bool IsUnsafeDisplayCodePoint(base_icu::UChar32 cp) {
  if (cp < 0x20 || cp == 0x7F) {
    return true;
  }
  if (cp >= 0x80 && cp <= 0x9F) {
    return true;
  }
  if (cp == 0x061C || cp == 0xFEFF) {
    return true;
  }
  if ((cp >= 0x200B && cp <= 0x200F) || (cp >= 0x2028 && cp <= 0x202E) ||
      (cp >= 0x2060 && cp <= 0x206F) || (cp >= 0xE0000 && cp <= 0xE007F)) {
    return true;
  }
  return false;
}

std::string SanitizePeerText(std::string_view raw, size_t max_bytes) {
  std::string out;
  out.reserve(std::min(raw.size(), max_bytes));
  for (size_t i = 0; i < raw.size(); ++i) {
    base_icu::UChar32 cp = 0;
    if (!base::ReadUnicodeCharacter(raw, &i, &cp) ||
        !base::IsValidCharacter(cp) || IsUnsafeDisplayCodePoint(cp)) {
      continue;
    }
    std::string encoded;
    base::WriteUnicodeCharacter(cp, &encoded);
    if (out.size() + encoded.size() > max_bytes) {
      break;
    }
    out.append(encoded);
  }
  return out;
}

std::string SanitizeAuditUrl(std::string_view raw) {
  if (raw.empty()) {
    return std::string();
  }
  std::string candidate;
  GURL parsed(raw);
  if (parsed.is_valid()) {
    GURL::Replacements rep;
    rep.ClearUsername();
    rep.ClearPassword();
    rep.ClearQuery();
    rep.ClearRef();
    candidate = parsed.ReplaceComponents(rep).spec();
  } else {
    candidate = std::string(raw);
  }
  std::string clean;
  clean.reserve(std::min(candidate.size(), kMaxAuditUrlBytes));
  for (size_t i = 0; i < candidate.size(); ++i) {
    base_icu::UChar32 cp = 0;
    if (!base::ReadUnicodeCharacter(candidate, &i, &cp) ||
        !base::IsValidCharacter(cp) || IsUnsafeDisplayCodePoint(cp)) {
      continue;
    }
    std::string encoded;
    base::WriteUnicodeCharacter(cp, &encoded);
    if (clean.size() + encoded.size() > kMaxAuditUrlBytes) {
      break;
    }
    clean.append(encoded);
  }
  return clean;
}

std::string FormatTimeIso8601(base::Time now) {
  base::Time::Exploded ex;
  now.UTCExplode(&ex);
  if (!ex.HasValidValues()) {
    return std::string();
  }
  return base::StringPrintf("%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", ex.year,
                            ex.month, ex.day_of_month, ex.hour, ex.minute,
                            ex.second, ex.millisecond);
}

bool VerifyPeerUid(int client_fd) {
#if BUILDFLAG(IS_MAC)
  uid_t euid = static_cast<uid_t>(-1);
  gid_t egid = static_cast<gid_t>(-1);
  if (getpeereid(client_fd, &euid, &egid) != 0) {
    return false;
  }
  return euid == geteuid();
#elif BUILDFLAG(IS_LINUX)
  ucred cred{};
  socklen_t len = sizeof(cred);
  if (getsockopt(client_fd, SOL_SOCKET, SO_PEERCRED, &cred, &len) != 0) {
    return false;
  }
  return cred.uid == geteuid();
#else
  return false;
#endif
}

bool SetCloexecAndNonBlocking(int fd) {
  int flags = fcntl(fd, F_GETFD);
  if (flags == -1 || fcntl(fd, F_SETFD, flags | FD_CLOEXEC) == -1) {
    return false;
  }
  int status_flags = fcntl(fd, F_GETFL);
  if (status_flags == -1 ||
      fcntl(fd, F_SETFL, status_flags | O_NONBLOCK) == -1) {
    return false;
  }
#if defined(SO_NOSIGPIPE)
  int on = 1;
  setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof(on));
#endif
  return true;
}

void RemoveSocketIfUnchanged(const base::FilePath& path,
                             uint64_t dev,
                             uint64_t ino) {
  if (path.empty()) {
    return;
  }
  struct stat st {};
  if (lstat(path.value().c_str(), &st) != 0) {
    return;
  }
  if (!S_ISSOCK(st.st_mode)) {
    return;
  }
  if (static_cast<uint64_t>(st.st_dev) == dev &&
      static_cast<uint64_t>(st.st_ino) == ino) {
    unlink(path.value().c_str());
  }
}

// Clears an unowned stale crash socket at `path`. Refuses symlinks, regular
// files, directories, or sockets that currently have an active listener.
bool PrepareSocketPath(const base::FilePath& path) {
  const std::string& raw = path.value();
  if (raw.size() > kMaxSocketPathBytes) {
    LOG(WARNING) << "AssAgent: socket path exceeds sun_path limit";
    return false;
  }

  struct stat st {};
  if (lstat(raw.c_str(), &st) != 0) {
    return errno == ENOENT;
  }
  if (!S_ISSOCK(st.st_mode)) {
    LOG(WARNING) << "AssAgent: non-socket exists at socket path";
    return false;
  }

  base::ScopedFD probe(socket(AF_UNIX, SOCK_STREAM, 0));
  if (!probe.is_valid()) {
    return false;
  }
  sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  base::as_writable_byte_span(addr.sun_path)
      .copy_prefix_from(base::as_byte_span(raw));
#if BUILDFLAG(IS_MAC)
  addr.sun_len = static_cast<uint8_t>(offsetof(sockaddr_un, sun_path) +
                                      raw.size() + 1);
#endif
  if (connect(probe.get(), reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) ==
      0) {
    LOG(WARNING) << "AssAgent: another process is listening on agent.sock";
    return false;
  }
  if (errno != ECONNREFUSED && errno != ENOENT) {
    return false;
  }
  if (unlink(raw.c_str()) != 0 && errno != ENOENT) {
    return false;
  }
  return true;
}

std::pair<int32_t, std::string> InspectPeerProcess(int client_fd) {
#if BUILDFLAG(IS_MAC)
  pid_t pid = 0;
  socklen_t len = sizeof(pid);
  if (getsockopt(client_fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &len) != 0 ||
      pid <= 0) {
    return {0, std::string()};
  }
  char path_buf[PROC_PIDPATHINFO_MAXSIZE]{};
  int path_len = proc_pidpath(pid, path_buf, sizeof(path_buf));
  if (path_len > 0) {
    std::string_view full_path = base::as_string_view(
        base::span(path_buf).first(static_cast<size_t>(path_len)));
    return {static_cast<int32_t>(pid),
            SanitizePeerText(full_path, kMaxPeerProgramBytes)};
  }
  return {static_cast<int32_t>(pid), std::string()};
#else
  return {0, std::string()};
#endif
}

// Sanitizes the client-supplied `clientInfo.name` to a short ASCII set so
// hostile clients cannot spoof UI copy in the sidebar approval card.
std::string CleanClientName(std::string_view raw) {
  std::string kept;
  kept.reserve(60);
  bool last_space = true;
  for (char c : raw) {
    const bool ok =
        base::IsAsciiAlpha(c) || base::IsAsciiDigit(c) || c == ' ' ||
        c == '-' || c == '_' || c == '.' || c == '(' || c == ')' || c == '/';
    if (!ok) {
      break;
    }
    if (c == ' ') {
      if (last_space) {
        continue;
      }
      last_space = true;
    } else {
      last_space = false;
    }
    kept.push_back(c);
    if (kept.size() >= 60) {
      break;
    }
  }
  while (!kept.empty() && kept.back() == ' ') {
    kept.pop_back();
  }
  return kept;
}

void WriteAuditLineOnPool(const base::FilePath& log_path,
                          const std::string& line) {
  int fd = open(log_path.value().c_str(),
                O_WRONLY | O_CREAT | O_APPEND | O_NOFOLLOW | O_CLOEXEC |
                    O_NONBLOCK,
                0600);
  if (fd < 0) {
    return;
  }
  base::ScopedFD scoped_fd(fd);
  struct stat st {};
  if (fstat(scoped_fd.get(), &st) != 0 || !S_ISREG(st.st_mode) ||
      st.st_nlink != 1 || st.st_uid != geteuid() ||
      (st.st_mode & 07777) != 0600) {
    LOG(WARNING) << "AssAgent: refusing audit write to tampered log file";
    return;
  }
  std::string payload = line + "\n";
  base::WriteFileDescriptor(scoped_fd.get(), payload);
}

std::string MakeRpcResult(const base::Value& id, base::DictValue result) {
  base::DictValue resp;
  resp.Set("jsonrpc", kJsonRpcVersion);
  resp.Set("id", id.Clone());
  resp.Set("result", std::move(result));
  std::string json;
  base::JSONWriter::Write(resp, &json);
  return json;
}

std::string MakeRpcError(const base::Value& id,
                         int code,
                         const std::string& message) {
  base::DictValue err;
  err.Set("code", code);
  err.Set("message", message);
  base::DictValue resp;
  resp.Set("jsonrpc", kJsonRpcVersion);
  resp.Set("id", id.Clone());
  resp.Set("error", std::move(err));
  std::string json;
  base::JSONWriter::Write(resp, &json);
  return json;
}

std::string MakeToolError(const base::Value& id, const std::string& message) {
  base::DictValue block;
  block.Set("type", "text");
  block.Set("text", message);
  base::ListValue content;
  content.Append(std::move(block));
  base::DictValue res;
  res.Set("content", std::move(content));
  res.Set("isError", true);
  return MakeRpcResult(id, std::move(res));
}

// Synchronous helper client attached briefly to `content::DevToolsAgentHost`
// for a single in-process CDP command on the UI thread.
class SyncCdpClient final : public content::DevToolsAgentHostClient {
 public:
  SyncCdpClient(scoped_refptr<content::DevToolsAgentHost> host, int command_id)
      : host_(std::move(host)), command_id_(command_id) {}

  ~SyncCdpClient() override { Detach(); }

  std::string Run(const std::string& method,
                  const std::string& params_json,
                  base::TimeDelta timeout) {
    if (!host_) {
      return {};
    }
    host_->AttachClient(this);
    attached_ = true;

    base::DictValue req;
    req.Set("id", command_id_);
    req.Set("method", method);
    if (!params_json.empty()) {
      if (auto parsed = base::JSONReader::Read(params_json, base::JSON_PARSE_RFC);
          parsed && parsed->is_dict()) {
        req.Set("params", std::move(*parsed));
      }
    }
    std::string payload;
    base::JSONWriter::Write(req, &payload);

    base::OneShotTimer timer;
    timer.Start(FROM_HERE, timeout,
                base::BindOnce(&SyncCdpClient::OnTimeout,
                               weak_factory_.GetWeakPtr()));

    host_->DispatchProtocolMessage(this, base::as_byte_span(payload));
    if (!done_) {
      run_loop_.Run();
    }
    timer.Stop();
    Detach();
    return response_json_;
  }

  // content::DevToolsAgentHostClient:
  void DispatchProtocolMessage(content::DevToolsAgentHost* agent_host,
                               base::span<const uint8_t> message) override {
    std::string_view raw = base::as_string_view(message);
    std::optional<base::Value> parsed =
        base::JSONReader::Read(raw, base::JSON_PARSE_RFC);
    if (!parsed || !parsed->is_dict()) {
      return;
    }
    const base::DictValue& dict = parsed->GetDict();
    std::optional<int> id = dict.FindInt("id");
    if (!id || *id != command_id_) {
      return;
    }
    if (const base::DictValue* res = dict.FindDict("result")) {
      base::JSONWriter::Write(*res, &response_json_);
    }
    done_ = true;
    run_loop_.Quit();
  }

  void AgentHostClosed(content::DevToolsAgentHost* agent_host) override {
    attached_ = false;
    done_ = true;
    run_loop_.Quit();
  }

 private:
  void Detach() {
    if (attached_ && host_) {
      attached_ = false;
      host_->DetachClient(this);
    }
  }

  void OnTimeout() {
    done_ = true;
    run_loop_.Quit();
  }

  scoped_refptr<content::DevToolsAgentHost> host_;
  int command_id_;
  bool attached_ = false;
  bool done_ = false;
  std::string response_json_;
  base::RunLoop run_loop_{base::RunLoop::Type::kNestableTasksAllowed};
  base::WeakPtrFactory<SyncCdpClient> weak_factory_{this};
};

}  // namespace

// -----------------------------------------------------------------------------
// AgentTabTag
// -----------------------------------------------------------------------------

WEB_CONTENTS_USER_DATA_KEY_IMPL(AgentTabTag);

AgentTabTag::AgentTabTag(content::WebContents* web_contents,
                         uint32_t tab_id,
                         uint64_t agent_id)
    : content::WebContentsUserData<AgentTabTag>(*web_contents),
      content::WebContentsObserver(web_contents),
      tab_id_(tab_id),
      agent_id_(agent_id),
      seen_on_screen_(web_contents->GetVisibility() ==
                      content::Visibility::VISIBLE) {}

AgentTabTag::~AgentTabTag() = default;

// static
void AgentTabTag::TagTab(content::WebContents* web_contents,
                         uint32_t tab_id,
                         uint64_t agent_id) {
  if (!web_contents) {
    return;
  }
  if (auto* existing = FromWebContents(web_contents)) {
    existing->tab_id_ = tab_id;
    existing->agent_id_ = agent_id;
    existing->taken_over_ = false;
    return;
  }
  CreateForWebContents(web_contents, tab_id, agent_id);
}

void AgentTabTag::ClearAgent() {
  agent_id_ = 0;
}

void AgentTabTag::MarkTakenOver() {
  taken_over_ = true;
  agent_id_ = 0;
}

void AgentTabTag::OnVisibilityChanged(content::Visibility visibility) {
  if (visibility == content::Visibility::VISIBLE) {
    seen_on_screen_ = true;
  }
}

void AgentTabTag::DidStartNavigation(
    content::NavigationHandle* navigation_handle) {
  if (navigation_handle && navigation_handle->IsInPrimaryMainFrame() &&
      !navigation_handle->IsSameDocument()) {
    seen_on_screen_ =
        web_contents()->GetVisibility() == content::Visibility::VISIBLE;
    if (!AssAgentService::IsAllowedWebUrl(navigation_handle->GetURL())) {
      ClearAgent();
    }
  }
}

void AgentTabTag::DidFinishNavigation(
    content::NavigationHandle* navigation_handle) {
  if (navigation_handle && navigation_handle->IsInPrimaryMainFrame() &&
      navigation_handle->HasCommitted() &&
      !AssAgentService::IsAllowedWebUrl(navigation_handle->GetURL())) {
    ClearAgent();
  }
}

void AgentTabTag::WebContentsDestroyed() {
  ClearAgent();
}

// -----------------------------------------------------------------------------
// AssAgentService::SocketConnection
// -----------------------------------------------------------------------------

struct AssAgentService::SocketConnection {
  uint64_t agent_id = 0;
  base::ScopedFD fd;
  std::unique_ptr<base::FileDescriptorWatcher::Controller> watcher;
  std::string read_buffer;
  std::string client_name;
  std::string peer_program;
  int32_t peer_pid = 0;
  bool initialized = false;
  bool approved = false;
  bool pending_approval = false;
  base::Time connected_at;
};

// -----------------------------------------------------------------------------
// AssAgentService
// -----------------------------------------------------------------------------

AssAgentService::AssAgentService(Profile* profile)
    : profile_(profile),
      log_task_runner_(base::ThreadPool::CreateSequencedTaskRunner(
          {base::MayBlock(), base::TaskPriority::BEST_EFFORT,
           base::TaskShutdownBehavior::BLOCK_SHUTDOWN})) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  if (profile_) {
    if (auto* collection = ProfileBrowserCollection::GetForProfile(profile_)) {
      browser_collection_observation_.Observe(collection);
    }
  }
  if (profile_ && profile_->GetPrefs()) {
    pref_registrar_.Init(profile_->GetPrefs());
    pref_registrar_.Add(
        kPrefAgentEnabled,
        base::BindRepeating(&AssAgentService::OnEnabledPrefChanged,
                            weak_factory_.GetWeakPtr()));
    if (profile_->GetPrefs()->FindPreference(kPrefAgentScope)) {
      pref_registrar_.Add(
          kPrefAgentScope,
          base::BindRepeating(&AssAgentService::OnScopePrefChanged,
                              weak_factory_.GetWeakPtr()));
    }
    if (IsEnabled()) {
      StartSocketListener();
    }
  }
}

AssAgentService::~AssAgentService() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  Shutdown();
}

// static
bool AssAgentService::IsAllowedWebUrl(const GURL& url) {
  return url.is_valid() && url.SchemeIsHTTPOrHTTPS() && !url.has_username() &&
         !url.has_password() && url.has_host();
}

// static
bool AssAgentService::IsLoopbackWebUrl(const GURL& url) {
  if (!IsAllowedWebUrl(url)) {
    return false;
  }
  const std::string_view host = url.host();
  return host == "localhost" || host == "127.0.0.1" || host == "[::1]";
}

// static
bool AssAgentService::IsAgentTab(content::WebContents* web_contents) {
  if (!web_contents) {
    return false;
  }
  const auto* tag = AgentTabTag::FromWebContents(web_contents);
  return tag != nullptr && tag->agent_id() != 0 && !tag->taken_over();
}

// static
std::optional<uint32_t> AssAgentService::GetTabId(
    content::WebContents* web_contents) {
  if (!web_contents) {
    return std::nullopt;
  }
  if (const auto* tag = AgentTabTag::FromWebContents(web_contents)) {
    return tag->tab_id();
  }
  return std::nullopt;
}

void AssAgentService::AddObserver(Observer* observer) {
  observers_.AddObserver(observer);
}

void AssAgentService::RemoveObserver(Observer* observer) {
  observers_.RemoveObserver(observer);
}

bool AssAgentService::IsEnabled() const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  return profile_ && profile_->GetPrefs() &&
         profile_->GetPrefs()->GetBoolean(kPrefAgentEnabled);
}

void AssAgentService::SetEnabled(bool enabled) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (profile_ && profile_->GetPrefs()) {
    profile_->GetPrefs()->SetBoolean(kPrefAgentEnabled, enabled);
  }
}

AgentScope AssAgentService::GetScope() const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (!profile_ || !profile_->GetPrefs() ||
      !profile_->GetPrefs()->FindPreference(kPrefAgentScope)) {
    return AgentScope::kThisTab;
  }
  const std::string scope = profile_->GetPrefs()->GetString(kPrefAgentScope);
  if (scope == "localhost") {
    return AgentScope::kLocalhost;
  }
  if (scope == "full_session") {
    return AgentScope::kFullSession;
  }
  return AgentScope::kThisTab;
}

bool AssAgentService::IsUrlAllowedForScope(const GURL& url) const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (!IsAllowedWebUrl(url)) {
    return false;
  }
  if (GetScope() == AgentScope::kLocalhost) {
    return IsLoopbackWebUrl(url);
  }
  return true;
}

size_t AssAgentService::MaxTabsForScope() const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  return GetScope() == AgentScope::kThisTab ? 1 : kMaxTabsPerAgent;
}

base::WeakPtr<AssAgentService> AssAgentService::GetWeakPtr() {
  return weak_factory_.GetWeakPtr();
}

bool AssAgentService::CheckAccess(uint64_t agent_id,
                                  std::optional<uint32_t> tab_id) const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (!IsEnabled()) {
    return false;
  }
  auto it = connections_.find(agent_id);
  if (it == connections_.end() || !it->second->approved) {
    return false;
  }
  if (tab_id.has_value()) {
    if (taken_over_tabs_.contains(*tab_id)) {
      return false;
    }
    content::WebContents* wc = FindWebContentsByTabId(*tab_id);
    if (!wc) {
      return false;
    }
    const auto* tag = AgentTabTag::FromWebContents(wc);
    if (!tag || tag->agent_id() != agent_id || tag->taken_over()) {
      return false;
    }
  }
  return true;
}

bool AssAgentService::ApproveConnection(uint64_t agent_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (!IsEnabled()) {
    return false;
  }
  auto it = connections_.find(agent_id);
  if (it == connections_.end()) {
    return false;
  }
  it->second->approved = true;
  it->second->pending_approval = false;
  AppendAuditLog(agent_id, "connection_approved", std::nullopt,
                 it->second->client_name, "ok");
  for (Observer& observer : observers_) {
    observer.OnPendingApprovalChanged();
  }
  return true;
}

void AssAgentService::DenyConnection(uint64_t agent_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  deny_cooldown_until_ = base::TimeTicks::Now() + kDenyCooldown;
  AppendAuditLog(agent_id, "connection_denied", std::nullopt, std::string(),
                 "denied");
  CloseConnection(agent_id, /*keep_tabs=*/true);
  for (Observer& observer : observers_) {
    observer.OnPendingApprovalChanged();
  }
}

void AssAgentService::StopAgent(uint64_t agent_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  AppendAuditLog(agent_id, "agent_stopped", std::nullopt, std::string(),
                 "stopped");
  CloseConnection(agent_id, /*keep_tabs=*/true);
}

std::vector<AgentConnectionInfo> AssAgentService::ListConnections() const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  std::vector<AgentConnectionInfo> out;
  out.reserve(connections_.size());
  for (const auto& [id, conn] : connections_) {
    AgentConnectionInfo info;
    info.agent_id = id;
    info.client_name = conn->client_name;
    info.peer_program = conn->peer_program;
    info.peer_pid = conn->peer_pid;
    info.approved = conn->approved;
    info.pending_approval = conn->pending_approval;
    info.connected_at = conn->connected_at;
    out.push_back(std::move(info));
  }
  return out;
}

uint32_t AssAgentService::TagTabForAgent(content::WebContents* web_contents,
                                         uint64_t agent_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (!web_contents) {
    return 0;
  }
  uint32_t tab_id = next_tab_id_++;
  if (tab_id == 0) {
    tab_id = next_tab_id_++;
  }
  AgentTabTag::TagTab(web_contents, tab_id, agent_id);
  tab_index_[tab_id] = web_contents->GetWeakPtr();
  NotifyTabsChanged();
  return tab_id;
}

content::WebContents* AssAgentService::FindWebContentsByTabId(
    uint32_t tab_id) const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  auto it = tab_index_.find(tab_id);
  if (it == tab_index_.end()) {
    return nullptr;
  }
  return it->second.get();
}

size_t AssAgentService::CountAgentTabs(uint64_t agent_id) const {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  size_t count = 0;
  for (const auto& [tab_id, weak_wc] : tab_index_) {
    if (!weak_wc || taken_over_tabs_.contains(tab_id)) {
      continue;
    }
    const auto* tag = AgentTabTag::FromWebContents(weak_wc.get());
    if (tag && tag->agent_id() == agent_id && !tag->taken_over()) {
      ++count;
    }
  }
  return count;
}

void AssAgentService::TakeOverTab(uint32_t tab_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  taken_over_tabs_.insert(tab_id);
  if (content::WebContents* wc = FindWebContentsByTabId(tab_id)) {
    if (auto* tag = AgentTabTag::FromWebContents(wc)) {
      uint64_t prior_agent = tag->agent_id();
      tag->MarkTakenOver();
      AppendAuditLog(prior_agent, "take_over_tab", tab_id,
                     wc->GetVisibleURL().spec(), "taken_over");
    }
  }
  NotifyTabsChanged();
}

std::string AssAgentService::SendCdpCommandSync(
    content::WebContents* web_contents,
    const std::string& method,
    const std::string& params_json,
    base::TimeDelta timeout) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  if (!web_contents) {
    return {};
  }
  scoped_refptr<content::DevToolsAgentHost> host =
      content::DevToolsAgentHost::GetOrCreateFor(web_contents);
  if (!host) {
    return {};
  }

  base::WeakPtr<AssAgentService> weak_self = weak_factory_.GetWeakPtr();
  ++cdp_call_depth_;
  if (cdp_call_depth_ == 1) {
    PauseClientWatchers();
  }

  static int next_command_id = 1;
  SyncCdpClient client(std::move(host), next_command_id++);
  std::string result = client.Run(
      method, params_json,
      timeout.is_positive() ? timeout : kCdpDefaultTimeout);

  if (!weak_self) {
    return {};
  }
  --cdp_call_depth_;
  if (cdp_call_depth_ == 0) {
    ResumeClientWatchersAndDrain();
  }
  return result;
}

void AssAgentService::AppendAuditLog(uint64_t agent_id,
                                     const std::string& tool,
                                     std::optional<uint32_t> tab_id,
                                     const std::string& url,
                                     const std::string& outcome) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (!profile_ || !log_task_runner_) {
    return;
  }
  const base::Time now = base::Time::Now();
  base::DictValue entry;
  entry.Set("time", FormatTimeIso8601(now));
  entry.Set("ts_ms",
            static_cast<double>(now.InMillisecondsSinceUnixEpoch()));
  entry.Set("agent_id", base::NumberToString(agent_id));
  entry.Set("tool", tool);
  if (tab_id.has_value()) {
    entry.Set("tab", base::NumberToString(*tab_id));
    entry.Set("tab_id", static_cast<int>(*tab_id));
  }
  std::string sanitized_url = SanitizeAuditUrl(url);
  if (!sanitized_url.empty()) {
    entry.Set("url", std::move(sanitized_url));
  }
  entry.Set("outcome", outcome);
  std::string line;
  if (!base::JSONWriter::Write(entry, &line)) {
    return;
  }
  log_task_runner_->PostTask(
      FROM_HERE,
      base::BindOnce(&WriteAuditLineOnPool,
                     profile_->GetPath().AppendASCII(kAgentAuditLogFileName),
                     std::move(line)));
}

void AssAgentService::Shutdown() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  browser_collection_observation_.Reset();
  pref_registrar_.RemoveAll();
  StopSocketListener();
}

void AssAgentService::OnBrowserCreated(BrowserWindowInterface* browser) {}

void AssAgentService::OnBrowserClosed(BrowserWindowInterface* browser) {
  // Prune expired WebContents references when browser windows close.
  std::erase_if(tab_index_, [](const auto& pair) { return !pair.second; });
}

void AssAgentService::OnEnabledPrefChanged() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  const bool enabled = IsEnabled();
  if (enabled) {
    StartSocketListener();
  } else {
    StopSocketListener();
  }
  for (Observer& observer : observers_) {
    observer.OnAgentAccessChanged(enabled);
  }
}

void AssAgentService::OnScopePrefChanged() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  NotifyTabsChanged();
}

void AssAgentService::PauseClientWatchers() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  accept_watcher_.reset();
  for (auto& [id, conn] : connections_) {
    conn->watcher.reset();
  }
}

void AssAgentService::ResumeClientWatchersAndDrain() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (listen_fd_.is_valid() && !accept_watcher_) {
    accept_watcher_ = base::FileDescriptorWatcher::WatchReadable(
        listen_fd_.get(),
        base::BindRepeating(&AssAgentService::OnListenerReadable,
                            weak_factory_.GetWeakPtr()));
  }
  std::vector<uint64_t> ids;
  ids.reserve(connections_.size());
  for (auto& [id, conn] : connections_) {
    if (conn->fd.is_valid() && !conn->watcher) {
      conn->watcher = base::FileDescriptorWatcher::WatchReadable(
          conn->fd.get(),
          base::BindRepeating(&AssAgentService::OnClientReadable,
                              weak_factory_.GetWeakPtr(), id));
    }
    ids.push_back(id);
  }
  if (!ids.empty()) {
    auto runner = base::SingleThreadTaskRunner::GetCurrentDefault();
    for (uint64_t id : ids) {
      runner->PostTask(FROM_HERE,
                       base::BindOnce(&AssAgentService::OnClientReadable,
                                      weak_factory_.GetWeakPtr(), id));
    }
  }
}

void AssAgentService::StartSocketListener() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (listen_fd_.is_valid() || !profile_) {
    return;
  }
  base::FilePath path = profile_->GetPath().AppendASCII(kAgentSocketFileName);
  if (!PrepareSocketPath(path)) {
    return;
  }

  base::ScopedFD fd(socket(AF_UNIX, SOCK_STREAM, 0));
  if (!fd.is_valid() || !SetCloexecAndNonBlocking(fd.get())) {
    return;
  }

  sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  const std::string& raw = path.value();
  base::as_writable_byte_span(addr.sun_path)
      .copy_prefix_from(base::as_byte_span(raw));
#if BUILDFLAG(IS_MAC)
  addr.sun_len = static_cast<uint8_t>(offsetof(sockaddr_un, sun_path) +
                                      raw.size() + 1);
#endif
  if (bind(fd.get(), reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0) {
    PLOG(WARNING) << "AssAgent: failed to bind agent.sock";
    return;
  }

  // Enforce mode 0600 before calling listen() so no peer can connect first.
  if (fchmodat(AT_FDCWD, raw.c_str(), 0600, AT_SYMLINK_NOFOLLOW) != 0) {
    unlink(raw.c_str());
    return;
  }
  struct stat st {};
  if (lstat(raw.c_str(), &st) != 0 || !S_ISSOCK(st.st_mode) ||
      (st.st_mode & 07777) != 0600) {
    unlink(raw.c_str());
    return;
  }
  if (listen(fd.get(), kListenBacklog) != 0) {
    RemoveSocketIfUnchanged(path, st.st_dev, st.st_ino);
    return;
  }

  socket_path_ = path;
  socket_dev_ = static_cast<uint64_t>(st.st_dev);
  socket_ino_ = static_cast<uint64_t>(st.st_ino);
  listen_fd_ = std::move(fd);
  accept_watcher_ = base::FileDescriptorWatcher::WatchReadable(
      listen_fd_.get(),
      base::BindRepeating(&AssAgentService::OnListenerReadable,
                          weak_factory_.GetWeakPtr()));
}

void AssAgentService::StopSocketListener() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  accept_watcher_.reset();
  listen_fd_.reset();
  RemoveSocketIfUnchanged(socket_path_, socket_dev_, socket_ino_);
  socket_path_.clear();
  socket_dev_ = 0;
  socket_ino_ = 0;

  std::vector<uint64_t> ids;
  ids.reserve(connections_.size());
  for (const auto& [id, _] : connections_) {
    ids.push_back(id);
  }
  for (uint64_t id : ids) {
    CloseConnection(id, /*keep_tabs=*/true);
  }
  for (Observer& observer : observers_) {
    observer.OnPendingApprovalChanged();
  }
}

void AssAgentService::OnListenerReadable() {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  AcceptPendingConnections();
}

void AssAgentService::AcceptPendingConnections() {
  while (listen_fd_.is_valid()) {
    int raw_client = accept(listen_fd_.get(), nullptr, nullptr);
    if (raw_client < 0) {
      if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) {
        break;
      }
      break;
    }
    base::ScopedFD client_fd(raw_client);
    if (connections_.size() >= kMaxConnections ||
        !SetCloexecAndNonBlocking(client_fd.get())) {
      continue;
    }
    if (!VerifyPeerUid(client_fd.get())) {
      LOG(WARNING) << "AssAgent: rejected peer with mismatched UID";
      continue;
    }
    auto [pid, prog] = InspectPeerProcess(client_fd.get());
    if (pid <= 0) {
      LOG(WARNING) << "AssAgent: rejected peer with unverifiable PID";
      continue;
    }

    auto conn = std::make_unique<SocketConnection>();
    conn->agent_id = next_agent_id_++;
    conn->peer_pid = pid;
    conn->peer_program = std::move(prog);
    conn->connected_at = base::Time::Now();
    conn->fd = std::move(client_fd);
    if (cdp_call_depth_ == 0) {
      conn->watcher = base::FileDescriptorWatcher::WatchReadable(
          conn->fd.get(),
          base::BindRepeating(&AssAgentService::OnClientReadable,
                              weak_factory_.GetWeakPtr(), conn->agent_id));
    }
    uint64_t id = conn->agent_id;
    connections_[id] = std::move(conn);
    AppendAuditLog(id, "connected", std::nullopt, std::string(),
                   "pid=" + base::NumberToString(pid));
  }
}

void AssAgentService::OnClientReadable(uint64_t agent_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  if (cdp_call_depth_ > 0) {
    return;
  }
  auto it = connections_.find(agent_id);
  if (it == connections_.end()) {
    return;
  }
  SocketConnection* conn = it->second.get();
  char buf[8192];
  for (;;) {
    ssize_t n = recv(conn->fd.get(), buf, sizeof(buf), 0);
    if (n > 0) {
      conn->read_buffer.append(buf, static_cast<size_t>(n));
      if (conn->read_buffer.size() > kMaxLineBytes + 1) {
        CloseConnection(agent_id, /*keep_tabs=*/true);
        return;
      }
      continue;
    }
    if (n == 0) {
      CloseConnection(agent_id, /*keep_tabs=*/true);
      return;
    }
    if (errno == EINTR) {
      continue;
    }
    if (errno == EAGAIN || errno == EWOULDBLOCK) {
      break;
    }
    CloseConnection(agent_id, /*keep_tabs=*/true);
    return;
  }

  ProcessBufferedLines(agent_id);
}

void AssAgentService::ProcessBufferedLines(uint64_t agent_id) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  while (cdp_call_depth_ == 0) {
    auto it = connections_.find(agent_id);
    if (it == connections_.end()) {
      return;
    }
    SocketConnection* conn = it->second.get();
    size_t nl = conn->read_buffer.find('\n');
    if (nl == std::string::npos) {
      return;
    }
    // Extract and erase the line BEFORE dispatching HandleRpcLine so a nested
    // RunLoop or re-entrant callback can never re-dispatch or corrupt the
    // buffer.
    std::string line = conn->read_buffer.substr(0, nl);
    conn->read_buffer.erase(0, nl + 1);
    if (!line.empty() && line.back() == '\r') {
      line.pop_back();
    }
    base::WeakPtr<AssAgentService> weak_self = weak_factory_.GetWeakPtr();
    HandleRpcLine(agent_id, line);
    if (!weak_self) {
      return;
    }
  }
}

void AssAgentService::HandleRpcLine(uint64_t agent_id,
                                    const std::string& line) {
  auto it = connections_.find(agent_id);
  if (it == connections_.end()) {
    return;
  }
  SocketConnection* conn = it->second.get();
  if (line.empty() || line.front() != '{') {
    WriteLineToClient(agent_id, MakeRpcError(base::Value(), -32700, "parse error"));
    CloseConnection(agent_id, /*keep_tabs=*/true);
    return;
  }
  std::optional<base::Value> msg =
      base::JSONReader::Read(line, base::JSON_PARSE_RFC);
  if (!msg || !msg->is_dict()) {
    WriteLineToClient(agent_id, MakeRpcError(base::Value(), -32700, "parse error"));
    CloseConnection(agent_id, /*keep_tabs=*/true);
    return;
  }
  const base::DictValue& dict = msg->GetDict();
  const std::string* jsonrpc = dict.FindString("jsonrpc");
  const std::string* method = dict.FindString("method");
  const base::Value* id = dict.Find("id");
  if (!jsonrpc || *jsonrpc != kJsonRpcVersion || !method) {
    WriteLineToClient(agent_id,
                      MakeRpcError(base::Value(), -32600, "invalid request"));
    CloseConnection(agent_id, /*keep_tabs=*/true);
    return;
  }
  if (!id) {
    return;  // Notification.
  }
  const base::DictValue* params = dict.FindDict("params");

  if (*method == "ping") {
    WriteLineToClient(agent_id, MakeRpcResult(*id, base::DictValue()));
    return;
  }

  if (*method == "initialize") {
    if (conn->initialized) {
      WriteLineToClient(agent_id,
                        MakeRpcError(*id, -32600, "already initialized"));
      return;
    }
    const base::DictValue* info =
        params ? params->FindDict("clientInfo") : nullptr;
    const std::string* raw_name = info ? info->FindString("name") : nullptr;
    std::string cleaned = raw_name ? CleanClientName(*raw_name) : std::string();
    if (cleaned.empty()) {
      WriteLineToClient(
          agent_id,
          MakeRpcError(*id, -32602,
                       "the client must give its name in clientInfo.name"));
      return;
    }
    conn->initialized = true;
    conn->client_name = std::move(cleaned);
    base::DictValue result;
    result.Set("protocolVersion", "2025-11-25");
    base::DictValue caps;
    caps.Set("tools", base::DictValue());
    result.Set("capabilities", std::move(caps));
    base::DictValue server;
    server.Set("name", "ass");
    server.Set("version", "156.0.8078.100");
    result.Set("serverInfo", std::move(server));
    WriteLineToClient(agent_id, MakeRpcResult(*id, std::move(result)));
    return;
  }

  if (*method == "tools/list") {
    base::ListValue tools;
    for (const char* name : {"tab_open", "tab_navigate", "tab_read",
                             "tab_screenshot", "tab_list", "tab_close"}) {
      base::DictValue spec;
      spec.Set("name", name);
      tools.Append(std::move(spec));
    }
    base::DictValue res;
    res.Set("tools", std::move(tools));
    WriteLineToClient(agent_id, MakeRpcResult(*id, std::move(res)));
    return;
  }

  if (*method != "tools/call") {
    WriteLineToClient(agent_id,
                      MakeRpcError(*id, -32601, "method not found"));
    return;
  }
  if (!conn->initialized) {
    WriteLineToClient(agent_id, MakeToolError(*id, "call initialize first"));
    return;
  }
  if (!conn->approved) {
    if (base::TimeTicks::Now() >= deny_cooldown_until_ &&
        !conn->pending_approval) {
      conn->pending_approval = true;
      for (Observer& observer : observers_) {
        observer.OnPendingApprovalChanged();
      }
    }
    WriteLineToClient(
        agent_id,
        MakeToolError(
            *id,
            "the person has not allowed this agent; they answer in the sidebar of ass"));
    return;
  }

  const std::string* tool = params ? params->FindString("name") : nullptr;
  const base::DictValue* args =
      params ? params->FindDict("arguments") : nullptr;
  if (!tool) {
    WriteLineToClient(agent_id, MakeRpcError(*id, -32602, "unknown tool"));
    return;
  }

  BrowserWindowInterface* browser = nullptr;
  if (profile_) {
    if (auto* collection = ProfileBrowserCollection::GetForProfile(profile_)) {
      browser = collection->FindTabbedBrowser(/*match_original_profiles=*/false);
    }
  }
  if (!browser) {
    WriteLineToClient(agent_id, MakeToolError(*id, "no window is open"));
    return;
  }

  ChromiumAgentBridge bridge(browser);
  if (*tool == "tab_list") {
    base::ListValue list;
    for (const TabSnapshot& t : bridge.ListTabs(agent_id)) {
      base::DictValue item;
      item.Set("id", static_cast<int>(t.id));
      item.Set("address", t.address);
      item.Set("title", t.title);
      item.Set("loading", t.loading);
      item.Set("seen_on_screen", t.seen_on_screen);
      list.Append(std::move(item));
    }
    base::DictValue payload;
    payload.Set("tabs", std::move(list));
    std::string payload_json;
    base::JSONWriter::Write(payload, &payload_json);
    base::DictValue block;
    block.Set("type", "text");
    block.Set("text", payload_json);
    base::ListValue content;
    content.Append(std::move(block));
    base::DictValue res;
    res.Set("content", std::move(content));
    res.Set("isError", false);
    AppendAuditLog(agent_id, "tab_list", std::nullopt, std::string(), "ok");
    WriteLineToClient(agent_id, MakeRpcResult(*id, std::move(res)));
    return;
  }

  if (*tool == "tab_open" && args) {
    const std::string* addr = args->FindString("address");
    if (!addr) {
      WriteLineToClient(agent_id, MakeToolError(*id, "invalid arguments"));
      return;
    }
    uint32_t tab_id = bridge.OpenTab(agent_id, *addr);
    if (tab_id == 0) {
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "the tab could not be opened"));
      return;
    }
    base::DictValue payload;
    payload.Set("id", static_cast<int>(tab_id));
    std::string payload_json;
    base::JSONWriter::Write(payload, &payload_json);
    base::DictValue block;
    block.Set("type", "text");
    block.Set("text", payload_json);
    base::ListValue content;
    content.Append(std::move(block));
    base::DictValue res;
    res.Set("content", std::move(content));
    res.Set("isError", false);
    WriteLineToClient(agent_id, MakeRpcResult(*id, std::move(res)));
    return;
  }

  if (*tool == "tab_navigate" && args) {
    std::optional<int> tid = args->FindInt("id");
    const std::string* addr = args->FindString("address");
    if (!tid || *tid <= 0 || !addr ||
        !bridge.NavigateTab(agent_id, static_cast<uint32_t>(*tid), *addr)) {
      WriteLineToClient(agent_id, MakeToolError(*id, "no such tab"));
      return;
    }
    WriteLineToClient(agent_id, MakeRpcResult(*id, base::DictValue()));
    return;
  }

  if (*tool == "tab_close" && args) {
    std::optional<int> tid = args->FindInt("id");
    if (!tid || *tid <= 0 ||
        !bridge.CloseTab(agent_id, static_cast<uint32_t>(*tid))) {
      WriteLineToClient(agent_id, MakeToolError(*id, "no such tab"));
      return;
    }
    WriteLineToClient(agent_id, MakeRpcResult(*id, base::DictValue()));
    return;
  }

  if (*tool == "tab_read" && args) {
    std::optional<int> tid = args->FindInt("id");
    if (!tid || *tid <= 0 ||
        !CheckAccess(agent_id, static_cast<uint32_t>(*tid))) {
      AppendAuditLog(agent_id, "tab_read",
                     tid && *tid > 0
                         ? std::optional<uint32_t>(static_cast<uint32_t>(*tid))
                         : std::nullopt,
                     std::string(), "no_such_tab");
      WriteLineToClient(agent_id, MakeToolError(*id, "no such tab"));
      return;
    }
    const uint32_t tab_id = static_cast<uint32_t>(*tid);
    content::WebContents* wc = FindWebContentsByTabId(tab_id);
    if (!wc) {
      AppendAuditLog(agent_id, "tab_read", tab_id, std::string(),
                     "no_such_tab");
      WriteLineToClient(agent_id, MakeToolError(*id, "no such tab"));
      return;
    }
    const GURL committed_url = wc->GetLastCommittedURL();
    const GURL visible_url = wc->GetVisibleURL();
    if (!IsAllowedWebUrl(committed_url) || !IsAllowedWebUrl(visible_url)) {
      AppendAuditLog(agent_id, "tab_read", tab_id, committed_url.spec(),
                     "not_web_page");
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "that tab is not showing a web page"));
      return;
    }
    if (!IsUrlAllowedForScope(committed_url) ||
        !IsUrlAllowedForScope(visible_url)) {
      AppendAuditLog(agent_id, "tab_read", tab_id, committed_url.spec(),
                     "out_of_scope");
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "outside allowed agent scope"));
      return;
    }
    int max_chars = std::clamp(args->FindInt("max").value_or(20000), 1, 200000);
    base::DictValue eval_params;
    eval_params.Set("expression",
                    "document.body ? document.body.innerText : ''");
    eval_params.Set("returnByValue", true);
    std::string params_json;
    base::JSONWriter::Write(eval_params, &params_json);

    base::WeakPtr<AssAgentService> weak_self = weak_factory_.GetWeakPtr();
    std::string raw_res = SendCdpCommandSync(wc, "Runtime.evaluate", params_json,
                                             kCdpDefaultTimeout);
    if (!weak_self) {
      return;
    }
    content::WebContents* post_wc = FindWebContentsByTabId(tab_id);
    if (!CheckAccess(agent_id, tab_id) || !post_wc) {
      AppendAuditLog(agent_id, "tab_read", tab_id, std::string(), "revoked");
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "access to that tab was revoked"));
      return;
    }
    const GURL post_committed_url = post_wc->GetLastCommittedURL();
    if (!IsAllowedWebUrl(post_committed_url) ||
        !IsUrlAllowedForScope(post_committed_url)) {
      AppendAuditLog(agent_id, "tab_read", tab_id, post_committed_url.spec(),
                     "out_of_scope_after_cdp");
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "that tab is outside allowed scope"));
      return;
    }
    if (raw_res.empty()) {
      AppendAuditLog(agent_id, "tab_read", tab_id, post_committed_url.spec(),
                     "cdp_failed");
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "the page could not be read"));
      return;
    }
    std::string text;
    if (auto parsed = base::JSONReader::Read(raw_res, base::JSON_PARSE_RFC);
        parsed && parsed->is_dict()) {
      if (const base::DictValue* r = parsed->GetDict().FindDict("result")) {
        if (const std::string* val = r->FindString("value")) {
          text = *val;
        }
      }
    }
    const size_t total = text.size();
    if (text.size() > static_cast<size_t>(max_chars)) {
      size_t cut = static_cast<size_t>(max_chars);
      while (cut > 0 &&
             (static_cast<unsigned char>(text[cut]) & 0xC0) == 0x80) {
        --cut;
      }
      text.resize(cut);
    }
    base::DictValue payload;
    payload.Set("id", *tid);
    payload.Set("text", text);
    payload.Set("total", static_cast<int>(total));
    payload.Set("more", total > text.size());
    std::string payload_json;
    base::JSONWriter::Write(payload, &payload_json);
    base::DictValue block;
    block.Set("type", "text");
    block.Set("text", payload_json);
    base::ListValue content;
    content.Append(std::move(block));
    base::DictValue res;
    res.Set("content", std::move(content));
    res.Set("isError", false);
    AppendAuditLog(agent_id, "tab_read", tab_id, post_committed_url.spec(),
                   "ok");
    WriteLineToClient(agent_id, MakeRpcResult(*id, std::move(res)));
    return;
  }

  if (*tool == "tab_screenshot" && args) {
    std::optional<int> tid = args->FindInt("id");
    if (!tid || *tid <= 0) {
      WriteLineToClient(agent_id, MakeToolError(*id, "invalid arguments"));
      return;
    }
    int q = args->FindInt("quality").value_or(80);
    uint8_t quality = static_cast<uint8_t>(std::clamp(q, 1, 100));
    base::WeakPtr<AssAgentService> weak_self = weak_factory_.GetWeakPtr();
    std::string b64 = bridge.CaptureScreenshotJpegBase64(
        agent_id, static_cast<uint32_t>(*tid), quality);
    if (!weak_self) {
      return;
    }
    if (b64.empty()) {
      WriteLineToClient(agent_id,
                        MakeToolError(*id, "the page could not be captured"));
      return;
    }
    base::DictValue img;
    img.Set("type", "image");
    img.Set("mimeType", "image/jpeg");
    img.Set("data", std::move(b64));
    base::ListValue content;
    content.Append(std::move(img));
    base::DictValue res;
    res.Set("content", std::move(content));
    res.Set("isError", false);
    WriteLineToClient(agent_id, MakeRpcResult(*id, std::move(res)));
    return;
  }

  WriteLineToClient(agent_id, MakeToolError(*id, "unsupported or invalid tool"));
}

void AssAgentService::CloseConnection(uint64_t agent_id, bool keep_tabs) {
  DCHECK_CALLED_ON_VALID_SEQUENCE(sequence_checker_);
  connections_.erase(agent_id);
  for (auto& [tab_id, weak_wc] : tab_index_) {
    if (!weak_wc) {
      continue;
    }
    if (auto* tag = AgentTabTag::FromWebContents(weak_wc.get());
        tag && tag->agent_id() == agent_id) {
      if (keep_tabs) {
        tag->ClearAgent();
      }
    }
  }
  NotifyTabsChanged();
}

void AssAgentService::WriteLineToClient(uint64_t agent_id,
                                        const std::string& line) {
  auto it = connections_.find(agent_id);
  if (it == connections_.end() || !it->second->fd.is_valid()) {
    return;
  }
  const int fd = it->second->fd.get();
  std::string framed = line + "\n";
  base::span<const uint8_t> remaining = base::as_byte_span(framed);
  const base::TimeTicks deadline = base::TimeTicks::Now() + kWriteTimeout;
  while (!remaining.empty()) {
    ssize_t n = write(fd, remaining.data(), remaining.size());
    if (n > 0) {
      remaining = remaining.subspan(static_cast<size_t>(n));
      continue;
    }
    if (n < 0 && errno == EINTR) {
      continue;
    }
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      base::TimeDelta left = deadline - base::TimeTicks::Now();
      if (!left.is_positive()) {
        LOG(WARNING) << "AssAgent: timed out writing response to agent "
                     << agent_id;
        return;
      }
      pollfd pfd{};
      pfd.fd = fd;
      pfd.events = POLLOUT;
      int wait_ms = static_cast<int>(std::max<int64_t>(1, left.InMilliseconds()));
      int pr = poll(&pfd, 1, wait_ms);
      if (pr > 0 && (pfd.revents & POLLOUT)) {
        continue;
      }
      if (pr < 0 && errno == EINTR) {
        continue;
      }
      return;
    }
    return;
  }
}

void AssAgentService::NotifyTabsChanged() {
  for (Observer& observer : observers_) {
    observer.OnAgentTabsChanged();
  }
}

// -----------------------------------------------------------------------------
// AssAgentServiceFactory
// -----------------------------------------------------------------------------

// static
AssAgentService* AssAgentServiceFactory::GetForProfile(Profile* profile) {
  return static_cast<AssAgentService*>(
      GetInstance()->GetServiceForBrowserContext(profile, true));
}

// static
AssAgentServiceFactory* AssAgentServiceFactory::GetInstance() {
  static base::NoDestructor<AssAgentServiceFactory> instance;
  return instance.get();
}

AssAgentServiceFactory::AssAgentServiceFactory()
    : ProfileKeyedServiceFactory(
          "AssAgentService",
          ProfileSelections::Builder()
              .WithRegular(ProfileSelection::kOriginalOnly)
              .WithGuest(ProfileSelection::kNone)
              .Build()) {}

AssAgentServiceFactory::~AssAgentServiceFactory() = default;

std::unique_ptr<KeyedService>
AssAgentServiceFactory::BuildServiceInstanceForBrowserContext(
    content::BrowserContext* context) const {
  return std::make_unique<AssAgentService>(
      Profile::FromBrowserContext(context));
}

bool AssAgentServiceFactory::ServiceIsCreatedWithBrowserContext() const {
  return true;
}

void AssAgentServiceFactory::RegisterProfilePrefs(
    user_prefs::PrefRegistrySyncable* registry) {
  registry->RegisterBooleanPref(kPrefAgentEnabled, false);
}

}  // namespace ass_agent
