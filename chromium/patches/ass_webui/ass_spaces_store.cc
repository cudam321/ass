// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_webui/ass_spaces_store.h"

#include <algorithm>
#include <cmath>
#include <set>
#include <unordered_map>
#include <utility>

#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/no_destructor.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/supports_user_data.h"
#include "chrome/browser/ass_webui/ass_theme_manager.h"
#include "chrome/browser/ass_webui/ass_webui_common.h"
#include "chrome/browser/ass_webui/ass_webui_controller.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/profile_browser_collection.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "components/prefs/pref_service.h"
#include "components/split_tabs/split_tab_id.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/security_principal.h"
#include "content/public/browser/site_instance.h"
#include "content/public/browser/storage_partition_config.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/referrer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/native_theme/native_theme.h"
#include "url/gurl.h"

namespace ass_webui {

namespace {

const void *const kSpaceTabUserDataKey = &kSpaceTabUserDataKey;
const void *const kPinTabUserDataKey = &kPinTabUserDataKey;
constexpr char kProfilePartitionDomain[] = "ass-profile";

struct PinTabUserData : public base::SupportsUserData::Data {
  explicit PinTabUserData(std::string id) : pin_id(std::move(id)) {}
  ~PinTabUserData() override = default;
  std::string pin_id;
};

struct SpaceTabUserData : public base::SupportsUserData::Data {
  explicit SpaceTabUserData(std::string id) : space_id(std::move(id)) {}
  ~SpaceTabUserData() override = default;
  std::string space_id;
  uint64_t last_active_seq = 0;
};

uint64_t &GlobalTabActiveSeq() {
  static uint64_t seq = 0;
  return seq;
}

bool ShouldUseDefaultPartition(const GURL &url) {
  if (!url.is_valid()) {
    return true;
  }
  return url.SchemeIs("chrome") || url.SchemeIs(kAssScheme) ||
         url.SchemeIs("chrome-extension") || url.SchemeIs("devtools");
}

bool PartitionConfigsMatch(
    const content::StoragePartitionConfig &current,
    const std::optional<content::StoragePartitionConfig> &desired) {
  if (!desired.has_value()) {
    return current.is_default();
  }
  return current == *desired;
}

} // namespace

std::string NormalizeSpaceId(std::string_view id) {
  std::string out;
  out.reserve(std::min<size_t>(id.size(), 24));
  for (char c : id) {
    if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' ||
        c == '_') {
      out.push_back(c);
    } else if (c >= 'A' && c <= 'Z') {
      out.push_back(static_cast<char>(c - 'A' + 'a'));
    }
    if (out.size() >= 24) {
      break;
    }
  }
  return out.empty() ? "personal" : out;
}

std::string NormalizeProfileId(std::string_view label) {
  std::string out;
  out.reserve(std::min<size_t>(label.size(), 32));
  for (char c : label) {
    if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' ||
        c == '_') {
      out.push_back(c);
    } else if (c >= 'A' && c <= 'Z') {
      out.push_back(static_cast<char>(c - 'A' + 'a'));
    } else if (c == ' ') {
      out.push_back('-');
    }
    if (out.size() >= 32) {
      break;
    }
  }
  return out.empty() ? "personal" : out;
}

base::ListValue DefaultSpacesList() {
  base::ListValue spaces;
  const struct {
    const char *id;
    const char *name;
    const char *icon;
    const char *profile;
  } kDefaults[] = {
      {"personal", "Personal", "circle", "Personal"},
      {"work", "Work", "briefcase", "Work"},
      {"research", "Research", "spark", "Personal"},
  };
  for (const auto &d : kDefaults) {
    base::DictValue sp;
    sp.Set("id", d.id);
    sp.Set("name", d.name);
    sp.Set("icon", d.icon);
    sp.Set("profileLabel", d.profile);
    sp.Set("themeId", "inherit");
    spaces.Append(std::move(sp));
  }
  return spaces;
}

base::ListValue LoadSpacesList(const PrefService *prefs) {
  if (!prefs) {
    return DefaultSpacesList();
  }
  const std::string raw = prefs->GetString(kPrefSpacesJson);
  if (raw.empty()) {
    return DefaultSpacesList();
  }
  auto parsed = base::JSONReader::Read(raw, base::JSON_PARSE_RFC);
  if (!parsed || !parsed->is_list() || parsed->GetList().empty()) {
    return DefaultSpacesList();
  }
  base::ListValue out;
  bool has_personal = false;
  for (const base::Value &item : parsed->GetList()) {
    if (!item.is_dict() || out.size() >= 12) {
      continue;
    }
    const base::DictValue &d = item.GetDict();
    const std::string *id_ptr = d.FindString("id");
    const std::string *name_ptr = d.FindString("name");
    if (!id_ptr || !name_ptr) {
      continue;
    }
    std::string id = NormalizeSpaceId(*id_ptr);
    std::string name = SanitizeSpaceLabel(*name_ptr, 24);
    if (name.empty()) {
      continue;
    }
    if (id == "personal") {
      has_personal = true;
    }
    base::DictValue clean;
    clean.Set("id", id);
    clean.Set("name", name);
    const std::string *icon = d.FindString("icon");
    clean.Set("icon", icon && !icon->empty() ? SanitizeChromeText(*icon, 20)
                                             : "circle");
    const std::string *prof = d.FindString("profileLabel");
    std::string prof_label =
        prof ? SanitizeSpaceLabel(*prof, 24) : std::string();
    clean.Set("profileLabel", prof_label.empty() ? "Personal" : prof_label);
    const std::string *theme_id = d.FindString("themeId");
    clean.Set("themeId", theme_id && !theme_id->empty()
                             ? SanitizeChromeText(*theme_id, 20)
                             : "inherit");
    if (const std::string *c_ink = d.FindString("customInk");
        c_ink && AssWebUIController::ParseHexColor(*c_ink)) {
      clean.Set("customInk", base::ToLowerASCII(*c_ink));
    }
    if (const std::string *c_ground = d.FindString("customGround");
        c_ground && AssWebUIController::ParseHexColor(*c_ground)) {
      clean.Set("customGround", base::ToLowerASCII(*c_ground));
    }
    if (const base::DictValue *art = d.FindDict("startArt")) {
      clean.Set("startArt", SanitizeStartArtDict(*art));
    }
    out.Append(std::move(clean));
  }
  if (!has_personal || out.empty()) {
    return DefaultSpacesList();
  }
  return out;
}

void SaveSpacesList(PrefService *prefs, const base::ListValue &spaces) {
  if (!prefs) {
    return;
  }
  base::ListValue clean;
  for (const base::Value &v : spaces) {
    const base::DictValue *sp = v.GetIfDict();
    if (!sp) {
      continue;
    }
    if (const std::string *sid = sp->FindString("id");
        sid && *sid == kDraftSpaceId) {
      continue;
    }
    if (sp->FindBool("isDraft").value_or(false)) {
      continue;
    }
    clean.Append(sp->Clone());
  }
  std::string encoded;
  if (base::JSONWriter::Write(clean, &encoded)) {
    prefs->SetString(kPrefSpacesJson, encoded);
  }
}

bool HasSpaceId(const base::ListValue &spaces, std::string_view id) {
  for (const base::Value &v : spaces) {
    if (const base::DictValue *d = v.GetIfDict()) {
      if (const std::string *s = d->FindString("id"); s && *s == id) {
        return true;
      }
    }
  }
  return false;
}

void UpdateActiveSpaceThemeColors(
    PrefService *prefs, const std::optional<std::string> &ink_hex,
    const std::optional<std::string> &ground_hex) {
  if (!prefs) {
    return;
  }
  const std::string active_space =
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace));
  if (active_space == kDraftSpaceId && HasDraftSpace(prefs)) {
    base::DictValue patch;
    if (ink_hex && ground_hex) {
      std::string matched = MatchPresetIdForColors(*ink_hex, *ground_hex);
      patch.Set("themeId", matched);
      if (matched == "custom") {
        patch.Set("customInk", base::ToLowerASCII(*ink_hex));
        patch.Set("customGround", base::ToLowerASCII(*ground_hex));
      }
    } else {
      patch.Set("themeId", "inherit");
    }
    UpdateDraftSpaceThemeColors(prefs, patch);
    return;
  }
  base::ListValue spaces = LoadSpacesList(prefs);
  bool changed = false;
  for (base::Value &v : spaces) {
    if (base::DictValue *sp = v.GetIfDict()) {
      if (const std::string *sid = sp->FindString("id");
          sid && *sid == active_space) {
        if (ink_hex && ground_hex) {
          std::string matched = MatchPresetIdForColors(*ink_hex, *ground_hex);
          sp->Set("themeId", matched);
          if (matched == "custom") {
            sp->Set("customInk", base::ToLowerASCII(*ink_hex));
            sp->Set("customGround", base::ToLowerASCII(*ground_hex));
          } else {
            sp->Remove("customInk");
            sp->Remove("customGround");
          }
        } else {
          sp->Set("themeId", "inherit");
          sp->Remove("customInk");
          sp->Remove("customGround");
        }
        changed = true;
        break;
      }
    }
  }
  if (changed) {
    SaveSpacesList(prefs, spaces);
  }
}

base::ListValue LoadProfilesList(const PrefService *prefs) {
  base::ListValue out;
  std::set<std::string> seen;
  auto add = [&](std::string_view raw) {
    std::string label = SanitizeSpaceLabel(raw, 24);
    if (!label.empty() && out.size() < 12 && seen.insert(label).second) {
      out.Append(label);
    }
  };
  if (prefs) {
    const std::string raw = prefs->GetString(kPrefProfilesJson);
    if (!raw.empty()) {
      if (auto parsed = base::JSONReader::Read(raw, base::JSON_PARSE_RFC);
          parsed && parsed->is_list()) {
        for (const base::Value &v : parsed->GetList()) {
          if (v.is_string()) {
            add(v.GetString());
          }
        }
      }
    }
    base::ListValue spaces = LoadSpacesList(prefs);
    for (const base::Value &v : spaces) {
      if (const base::DictValue *d = v.GetIfDict()) {
        if (const std::string *p = d->FindString("profileLabel")) {
          add(*p);
        }
      }
    }
  }
  if (out.empty()) {
    add("Personal");
    add("Work");
  }
  return out;
}

void SaveProfilesList(PrefService *prefs, const base::ListValue &profiles) {
  if (!prefs) {
    return;
  }
  std::string encoded;
  if (base::JSONWriter::Write(profiles, &encoded)) {
    prefs->SetString(kPrefProfilesJson, encoded);
  }
}

std::string AddProfileLabel(PrefService *prefs, std::string_view raw_label) {
  std::string label = SanitizeSpaceLabel(raw_label, 24);
  if (!prefs || label.empty()) {
    return std::string();
  }
  base::ListValue profiles = LoadProfilesList(prefs);
  for (const base::Value &v : profiles) {
    if (v.is_string() &&
        base::EqualsCaseInsensitiveASCII(v.GetString(), label)) {
      return v.GetString();
    }
  }
  if (profiles.size() < 12) {
    profiles.Append(label);
    SaveProfilesList(prefs, profiles);
  }
  return label;
}

std::string ResolveSpaceProfileLabel(const PrefService *prefs,
                                     std::string_view space_id) {
  const std::string target = NormalizeSpaceId(space_id);
  const base::ListValue spaces = LoadSpacesListWithDraft(prefs);
  for (const base::Value &item : spaces) {
    const base::DictValue *sp = item.GetIfDict();
    const std::string *sid = sp ? sp->FindString("id") : nullptr;
    if (sid && *sid == target) {
      if (const std::string *prof = sp->FindString("profileLabel");
          prof && !prof->empty()) {
        return *prof;
      }
      break;
    }
  }
  return "Personal";
}

std::optional<content::StoragePartitionConfig>
PartitionConfigForProfileLabel(Profile *profile,
                               std::string_view profile_label) {
  if (!profile || profile->IsOffTheRecord()) {
    return std::nullopt;
  }
  const std::string pid = NormalizeProfileId(profile_label);
  // Keep "Personal" on Chromium's default StoragePartition so standard profile
  // sessions and extensions behave as expected while secondary Ass Profiles get
  // genuine isolated StoragePartitions.
  if (pid.empty() || pid == "personal") {
    return std::nullopt;
  }
  return content::StoragePartitionConfig::Create(
      profile, kProfilePartitionDomain, pid, /*in_memory=*/false);
}

std::optional<content::StoragePartitionConfig>
PartitionConfigForSpace(Profile *profile, std::string_view space_id) {
  if (!profile || profile->IsOffTheRecord()) {
    return std::nullopt;
  }
  return PartitionConfigForProfileLabel(
      profile, ResolveSpaceProfileLabel(profile->GetPrefs(), space_id));
}

int FindSharedStartTab(TabStripModel *model) {
  if (!model) {
    return -1;
  }
  for (int i = 0; i < model->count(); ++i) {
    if (model->IsTabPinned(i)) {
      continue;
    }
    content::WebContents *wc = model->GetWebContentsAt(i);
    if (wc && (IsAssBlankStartUrl(wc->GetVisibleURL()) ||
               IsAssBlankStartUrl(wc->GetLastCommittedURL()))) {
      return i;
    }
  }
  return -1;
}

std::string GetOrAssignTabSpace(content::WebContents *wc,
                                std::string_view default_space) {
  if (!wc) {
    return NormalizeSpaceId(default_space);
  }
  if (auto *profile = Profile::FromBrowserContext(wc->GetBrowserContext());
      profile && profile->IsOffTheRecord()) {
    return "private";
  }
  if (auto *data = static_cast<SpaceTabUserData *>(
          wc->GetUserData(kSpaceTabUserDataKey))) {
    return data->space_id;
  }
  std::string assigned = NormalizeSpaceId(default_space);
  wc->SetUserData(kSpaceTabUserDataKey,
                  std::make_unique<SpaceTabUserData>(assigned));
  return assigned;
}

void SetTabSpace(content::WebContents *wc, std::string_view space_id) {
  if (!wc) {
    return;
  }
  if (auto *profile = Profile::FromBrowserContext(wc->GetBrowserContext());
      profile && profile->IsOffTheRecord()) {
    return;
  }
  std::string normalized = NormalizeSpaceId(space_id);
  if (auto *existing = static_cast<SpaceTabUserData *>(
          wc->GetUserData(kSpaceTabUserDataKey))) {
    existing->space_id = std::move(normalized);
    return;
  }
  wc->SetUserData(kSpaceTabUserDataKey,
                  std::make_unique<SpaceTabUserData>(std::move(normalized)));
}

void TouchTabSpaceActivity(content::WebContents *wc) {
  if (!wc) {
    return;
  }
  if (auto *data = static_cast<SpaceTabUserData *>(
          wc->GetUserData(kSpaceTabUserDataKey))) {
    data->last_active_seq = ++GlobalTabActiveSeq();
  }
}

void SetTabPinId(content::WebContents *wc, std::string_view pin_id) {
  if (!wc) {
    return;
  }
  if (pin_id.empty()) {
    wc->RemoveUserData(kPinTabUserDataKey);
    return;
  }
  wc->SetUserData(kPinTabUserDataKey,
                  std::make_unique<PinTabUserData>(std::string(pin_id)));
}

std::string GetTabPinId(content::WebContents *wc) {
  if (!wc) {
    return std::string();
  }
  if (auto *data =
          static_cast<PinTabUserData *>(wc->GetUserData(kPinTabUserDataKey))) {
    return data->pin_id;
  }
  return std::string();
}

base::ListValue LoadPinnedItems(const PrefService *prefs) {
  base::ListValue out;
  if (!prefs) {
    return out;
  }
  const base::ListValue &raw = prefs->GetList(kPrefPinnedItems);
  std::set<std::string> seen;
  for (const base::Value &entry : raw) {
    const base::DictValue *d = entry.GetIfDict();
    if (!d) {
      continue;
    }
    const std::string *id = d->FindString("id");
    const std::string *url = d->FindString("url");
    if (!id || id->empty() || !url || url->empty() ||
        !seen.insert(*id).second) {
      continue;
    }
    base::DictValue item;
    item.Set("id", *id);
    item.Set("url", SanitizeChromeText(*url, 512));
    const std::string *title = d->FindString("title");
    item.Set("title", SanitizeChromeText(title ? *title : "Pinned tab", 120));
    const std::string *sp = d->FindString("spaceId");
    item.Set("spaceId", NormalizeSpaceId(sp ? *sp : "personal"));
    if (const std::string *fav = d->FindString("favicon");
        fav && !fav->empty() && fav->size() <= 16384 &&
        base::StartsWith(*fav, "data:image/", base::CompareCase::SENSITIVE)) {
      item.Set("favicon", *fav);
    }
    out.Append(std::move(item));
    if (out.size() >= 32) {
      break;
    }
  }
  return out;
}

void SavePinnedItems(PrefService *prefs, const base::ListValue &items) {
  if (!prefs) {
    return;
  }
  prefs->SetList(kPrefPinnedItems, items.Clone());
}

std::string UpsertPinnedItemForWebContents(PrefService *prefs,
                                           content::WebContents *wc,
                                           std::string_view space_id,
                                           std::string_view favicon_data_url) {
  if (!prefs || !wc) {
    return std::string();
  }
  base::ListValue items = LoadPinnedItems(prefs);
  std::string pin_id = GetTabPinId(wc);
  GURL visible = wc->GetVisibleURL();
  GURL ext_url = visible.is_valid() ? visible : GURL("ass://start");
  AssWebUIController::HandleAssURLReverse(&ext_url, nullptr);
  const std::string url_str = SanitizeChromeText(ext_url.spec(), 512);
  std::string title =
      SanitizeChromeText(base::UTF16ToUTF8(wc->GetTitle()), 120);
  if (title.empty()) {
    title = ext_url.has_host() ? SanitizeChromeText(ext_url.host(), 120)
                               : "Pinned tab";
  }
  const std::string sp = NormalizeSpaceId(space_id);

  base::DictValue *existing = nullptr;
  std::set<std::string> used_ids;
  for (base::Value &entry : items) {
    if (base::DictValue *d = entry.GetIfDict()) {
      const std::string *eid = d->FindString("id");
      if (eid) {
        used_ids.insert(*eid);
        if (!pin_id.empty() && *eid == pin_id) {
          existing = d;
        }
      }
    }
  }
  if (pin_id.empty()) {
    int seq = 1;
    do {
      pin_id = "pin-" + base::NumberToString(seq++);
    } while (used_ids.contains(pin_id));
  }
  SetTabPinId(wc, pin_id);

  if (existing) {
    existing->Set("url", url_str);
    existing->Set("title", title);
    existing->Set("spaceId", sp);
    if (!favicon_data_url.empty() && favicon_data_url.size() <= 16384 &&
        base::StartsWith(favicon_data_url, "data:image/",
                         base::CompareCase::SENSITIVE)) {
      existing->Set("favicon", favicon_data_url);
    }
  } else {
    base::DictValue item;
    item.Set("id", pin_id);
    item.Set("url", url_str);
    item.Set("title", title);
    item.Set("spaceId", sp);
    if (!favicon_data_url.empty() && favicon_data_url.size() <= 16384 &&
        base::StartsWith(favicon_data_url, "data:image/",
                         base::CompareCase::SENSITIVE)) {
      item.Set("favicon", favicon_data_url);
    }
    items.Append(std::move(item));
  }
  SavePinnedItems(prefs, items);
  return pin_id;
}

void SyncPinnedItemMetadata(PrefService *prefs, content::WebContents *wc,
                            std::string_view space_id,
                            std::string_view favicon_data_url) {
  if (!prefs || !wc) {
    return;
  }
  const std::string pin_id = GetTabPinId(wc);
  if (pin_id.empty()) {
    return;
  }
  base::ListValue items = LoadPinnedItems(prefs);
  GURL visible = wc->GetVisibleURL();
  GURL ext_url = visible.is_valid() ? visible : GURL("ass://start");
  AssWebUIController::HandleAssURLReverse(&ext_url, nullptr);
  const std::string next_url = SanitizeChromeText(ext_url.spec(), 512);
  std::string next_title =
      SanitizeChromeText(base::UTF16ToUTF8(wc->GetTitle()), 120);
  if (next_title.empty()) {
    next_title = ext_url.has_host() ? SanitizeChromeText(ext_url.host(), 120)
                                    : "Pinned tab";
  }
  const std::string next_sp = NormalizeSpaceId(space_id);
  const std::string next_fav =
      (!favicon_data_url.empty() && favicon_data_url.size() <= 16384 &&
       base::StartsWith(favicon_data_url, "data:image/",
                        base::CompareCase::SENSITIVE))
          ? std::string(favicon_data_url)
          : std::string();

  bool changed = false;
  for (base::Value &entry : items) {
    base::DictValue *d = entry.GetIfDict();
    const std::string *eid = d ? d->FindString("id") : nullptr;
    if (!eid || *eid != pin_id) {
      continue;
    }
    auto update_str = [&](const char *key, const std::string &val) {
      const std::string *cur = d->FindString(key);
      if (!cur || *cur != val) {
        d->Set(key, val);
        changed = true;
      }
    };
    update_str("url", next_url);
    update_str("title", next_title);
    update_str("spaceId", next_sp);
    if (!next_fav.empty()) {
      update_str("favicon", next_fav);
    }
    break;
  }
  if (changed) {
    SavePinnedItems(prefs, items);
  }
}

bool RemovePinnedItem(PrefService *prefs, std::string_view pin_id) {
  if (!prefs || pin_id.empty()) {
    return false;
  }
  base::ListValue items = LoadPinnedItems(prefs);
  base::ListValue next;
  bool removed = false;
  for (base::Value &entry : items) {
    const base::DictValue *d = entry.GetIfDict();
    const std::string *eid = d ? d->FindString("id") : nullptr;
    if (eid && *eid == pin_id) {
      removed = true;
      continue;
    }
    next.Append(entry.Clone());
  }
  if (removed) {
    SavePinnedItems(prefs, next);
  }
  return removed;
}

bool ReorderPinnedItem(PrefService *prefs, std::string_view pin_id,
                       int to_index) {
  if (!prefs || pin_id.empty()) {
    return false;
  }
  base::ListValue items = LoadPinnedItems(prefs);
  int from_idx = -1;
  for (int i = 0; i < static_cast<int>(items.size()); ++i) {
    const base::DictValue *d = items[i].GetIfDict();
    const std::string *eid = d ? d->FindString("id") : nullptr;
    if (eid && *eid == pin_id) {
      from_idx = i;
      break;
    }
  }
  if (from_idx < 0) {
    return false;
  }
  const int n = static_cast<int>(items.size());
  const int clamped = std::clamp(to_index, 0, std::max(0, n - 1));
  if (from_idx == clamped) {
    return true;
  }
  base::Value moved = items[from_idx].Clone();
  items.erase(items.begin() + from_idx);
  items.Insert(items.begin() + clamped, std::move(moved));
  SavePinnedItems(prefs, items);
  return true;
}

content::WebContents *FindWebContentsForPinId(TabStripModel *model,
                                              std::string_view pin_id) {
  if (!model || pin_id.empty()) {
    return nullptr;
  }
  for (int i = 0; i < model->count(); ++i) {
    content::WebContents *wc = model->GetWebContentsAt(i);
    if (wc && GetTabPinId(wc) == pin_id) {
      return wc;
    }
  }
  return nullptr;
}

content::WebContents *ActivateOrOpenPinnedItem(BrowserWindowInterface *browser,
                                               std::string_view pin_id) {
  if (!browser || !browser->GetProfile() ||
      browser->GetProfile()->IsOffTheRecord() || !browser->GetTabStripModel() ||
      pin_id.empty()) {
    return nullptr;
  }
  Profile *profile = browser->GetProfile();
  PrefService *prefs = profile->GetPrefs();
  TabStripModel *model = browser->GetTabStripModel();
  if (!prefs) {
    return nullptr;
  }
  if (content::WebContents *existing = FindWebContentsForPinId(model, pin_id)) {
    const std::string space_id = GetOrAssignTabSpace(existing, "personal");
    if (!space_id.empty()) {
      SwitchBrowserToSpace(browser, space_id);
    }
    const int idx = model->GetIndexOfWebContents(existing);
    if (idx != TabStripModel::kNoTab) {
      model->ActivateTabAt(idx);
    }
    return existing;
  }

  base::ListValue items = LoadPinnedItems(prefs);
  const base::DictValue *found = nullptr;
  for (const base::Value &v : items) {
    const base::DictValue *d = v.GetIfDict();
    const std::string *id = d ? d->FindString("id") : nullptr;
    if (id && *id == pin_id) {
      found = d;
      break;
    }
  }
  if (!found) {
    return nullptr;
  }

  const std::string *raw_url = found->FindString("url");
  const std::string *raw_space = found->FindString("spaceId");
  GURL target = raw_url ? GURL(*raw_url) : GURL("ass://start");
  if (!target.is_valid()) {
    target = GURL("chrome://newtab/");
  }
  GURL internal_url = target;
  AssWebUIController::HandleAssURLRewrite(&internal_url, profile);

  const std::string space_id =
      NormalizeSpaceId(raw_space ? *raw_space : "personal");
  const std::optional<content::StoragePartitionConfig> cfg =
      ShouldUseDefaultPartition(internal_url)
          ? std::nullopt
          : PartitionConfigForSpace(profile, space_id);
  scoped_refptr<content::SiteInstance> si =
      cfg.has_value()
          ? content::SiteInstance::CreateForFixedStoragePartition(
                profile, internal_url, *cfg)
          : content::SiteInstance::CreateForURL(profile, internal_url);

  content::WebContents::CreateParams create_params(profile, si);
  std::unique_ptr<content::WebContents> created =
      content::WebContents::Create(create_params);
  content::WebContents *wc = created.get();
  SetTabSpace(wc, space_id);
  SetTabPinId(wc, pin_id);

  const int insert_at = model->IndexOfFirstNonPinnedTab();
  model->InsertWebContentsAt(insert_at, std::move(created),
                             AddTabTypes::ADD_ACTIVE | AddTabTypes::ADD_PINNED);
  wc->GetController().LoadURL(internal_url, content::Referrer(),
                              ui::PAGE_TRANSITION_AUTO_BOOKMARK, std::string());
  SwitchBrowserToSpace(browser, space_id);
  const int final_idx = model->GetIndexOfWebContents(wc);
  if (final_idx != TabStripModel::kNoTab) {
    model->ActivateTabAt(final_idx);
  }
  return wc;
}

bool ActivateExistingSpaceTab(BrowserWindowInterface *b, const GURL &target) {
  if (!b || !b->GetTabStripModel() || !target.is_valid()) {
    return false;
  }
  Profile *profile = b->GetProfile();
  if (!profile || profile->IsOffTheRecord()) {
    return false;
  }
  PrefService *prefs = profile->GetPrefs();
  if (!prefs || !prefs->GetBoolean(kPrefTabsDuplicateShield)) {
    return false;
  }
  const std::string active_space =
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace));
  TabStripModel *model = b->GetTabStripModel();
  for (int i = 0; i < model->count(); ++i) {
    content::WebContents *wc = model->GetWebContentsAt(i);
    if (!wc) {
      continue;
    }
    if (GetOrAssignTabSpace(wc, active_space) != active_space) {
      continue;
    }
    const GURL &cur = wc->GetVisibleURL();
    if (cur.is_valid() && cur == target) {
      model->ActivateTabAt(i);
      return true;
    }
  }
  return false;
}

void SwitchBrowserToSpace(BrowserWindowInterface *b, std::string_view space_id,
                          content::WebContents *preferred_active) {
  if (!b || !b->GetProfile() || !b->GetProfile()->GetPrefs() ||
      !b->GetTabStripModel() || b->GetProfile()->IsOffTheRecord()) {
    return;
  }
  PrefService *prefs = b->GetProfile()->GetPrefs();
  std::string target = NormalizeSpaceId(space_id);

  bool valid = false;
  base::ListValue spaces = LoadSpacesListWithDraft(prefs);
  for (const base::Value &item : spaces) {
    if (const base::DictValue *sp = item.GetIfDict()) {
      if (const std::string *id = sp->FindString("id"); id && *id == target) {
        valid = true;
        break;
      }
    }
  }
  if (!valid) {
    target = "personal";
  }

  prefs->SetString(kPrefActiveSpace, target);
  AssWebUIController::SyncThemeService(
      b->GetProfile(), AssThemeConfig::FromProfile(b->GetProfile()));
  NotifyStartPrefsChanged(b->GetProfile());
  NotifyMacSpacesMenuChanged();

  TabStripModel *model = b->GetTabStripModel();
  if (preferred_active) {
    const int pref_idx = model->GetIndexOfWebContents(preferred_active);
    if (pref_idx != TabStripModel::kNoTab) {
      model->ActivateTabAt(pref_idx);
      return;
    }
  }

  int target_idx = -1;
  int active_idx = model->active_index();
  if (active_idx >= 0 && active_idx < model->count()) {
    content::WebContents *cur = model->GetWebContentsAt(active_idx);
    if (cur && !model->IsTabPinned(active_idx) &&
        !IsAssBlankStartUrl(cur->GetVisibleURL())) {
      TouchTabSpaceActivity(cur);
      if (GetOrAssignTabSpace(cur, target) == target) {
        return;
      }
    }
  }
  uint64_t best_seq = 0;
  for (int i = 0; i < model->count(); ++i) {
    if (model->IsTabPinned(i)) {
      continue;
    }
    content::WebContents *wc = model->GetWebContentsAt(i);
    if (wc && !IsAssBlankStartUrl(wc->GetVisibleURL()) &&
        GetOrAssignTabSpace(wc, "personal") == target) {
      auto *data = static_cast<SpaceTabUserData *>(
          wc->GetUserData(kSpaceTabUserDataKey));
      const uint64_t seq = data ? data->last_active_seq : 0;
      if (target_idx < 0 || seq > best_seq) {
        target_idx = i;
        best_seq = seq;
      }
    }
  }
  if (target_idx >= 0) {
    TouchTabSpaceActivity(model->GetWebContentsAt(target_idx));
    model->ActivateTabAt(target_idx);
    return;
  }

  const SkColor page_bg = ResolveActiveSpacePageBackground(b->GetProfile());
  int start_idx = FindSharedStartTab(model);
  if (start_idx >= 0) {
    if (content::WebContents *start_wc = model->GetWebContentsAt(start_idx)) {
      start_wc->SetPageBaseBackgroundColor(page_bg);
      if (content::RenderWidgetHostView *rwhv =
              start_wc->GetRenderWidgetHostView()) {
        rwhv->SetBackgroundColor(page_bg);
      }
      if (content::RenderFrameHost *rfh = start_wc->GetPrimaryMainFrame()) {
        if (content::RenderWidgetHostView *rwhv = rfh->GetView()) {
          rwhv->SetBackgroundColor(page_bg);
        }
      }
    }
    model->ActivateTabAt(start_idx);
    return;
  }

  GURL start_url("chrome://newtab/");
  GURL internal_url = start_url;
  AssWebUIController::HandleAssURLRewrite(&internal_url, b->GetProfile());
  scoped_refptr<content::SiteInstance> si =
      content::SiteInstance::CreateForURL(b->GetProfile(), internal_url);
  content::WebContents::CreateParams create_params(b->GetProfile(), si);
  std::unique_ptr<content::WebContents> created_owned =
      content::WebContents::Create(create_params);
  content::WebContents *created = created_owned.get();
  if (!created) {
    return;
  }
  SetTabSpace(created, target);
  created->SetPageBaseBackgroundColor(page_bg);
  model->InsertWebContentsAt(model->count(), std::move(created_owned),
                             AddTabTypes::ADD_ACTIVE);
  if (content::RenderWidgetHostView *rwhv =
          created->GetRenderWidgetHostView()) {
    rwhv->SetBackgroundColor(page_bg);
  }
  if (content::RenderFrameHost *rfh = created->GetPrimaryMainFrame()) {
    if (content::RenderWidgetHostView *rwhv = rfh->GetView()) {
      rwhv->SetBackgroundColor(page_bg);
    }
  }
  created->GetController().LoadURL(internal_url, content::Referrer(),
                                   ui::PAGE_TRANSITION_TYPED, std::string());
}

std::optional<content::StoragePartitionConfig>
GetActiveSpacePartitionConfig(BrowserWindowInterface *browser) {
  if (!browser || !browser->GetProfile() ||
      browser->GetProfile()->IsOffTheRecord()) {
    return std::nullopt;
  }
  PrefService *prefs = browser->GetProfile()->GetPrefs();
  if (!prefs) {
    return std::nullopt;
  }
  return PartitionConfigForSpace(browser->GetProfile(),
                                 prefs->GetString(kPrefActiveSpace));
}

scoped_refptr<content::SiteInstance>
ResolveSiteInstanceForAssNavigation(BrowserWindowInterface *browser,
                                    content::WebContents *source_contents,
                                    const GURL &target_url) {
  if (!browser || !browser->GetProfile() ||
      browser->GetProfile()->IsOffTheRecord() ||
      ShouldUseDefaultPartition(target_url)) {
    return nullptr;
  }
  Profile *profile = browser->GetProfile();
  PrefService *prefs = profile->GetPrefs();
  if (!prefs) {
    return nullptr;
  }
  std::string space_id = NormalizeSpaceId(prefs->GetString(kPrefActiveSpace));
  if (source_contents) {
    space_id = GetOrAssignTabSpace(source_contents, space_id);
  }
  std::optional<content::StoragePartitionConfig> cfg =
      PartitionConfigForSpace(profile, space_id);
  if (!cfg.has_value()) {
    return nullptr;
  }
  return content::SiteInstance::CreateForFixedStoragePartition(
      profile, target_url, *cfg);
}

content::WebContents *MoveOrAssignTabToSpace(BrowserWindowInterface *browser,
                                             int tab_index,
                                             std::string_view target_space_id,
                                             const GURL *override_navigate_url,
                                             bool switch_space) {
  if (!browser || !browser->GetTabStripModel() || !browser->GetProfile() ||
      browser->GetProfile()->IsOffTheRecord()) {
    return nullptr;
  }
  Profile *profile = browser->GetProfile();
  TabStripModel *model = browser->GetTabStripModel();
  if (tab_index < 0 || tab_index >= model->count()) {
    return nullptr;
  }

  content::WebContents *wc = model->GetWebContentsAt(tab_index);
  if (!wc) {
    return nullptr;
  }

  const std::string normalized_target = NormalizeSpaceId(target_space_id);
  const std::string prev_space = GetOrAssignTabSpace(wc, normalized_target);

  if (prev_space != normalized_target) {
    if (model->IsTabPinned(tab_index)) {
      model->SetTabPinned(tab_index, false);
      tab_index = model->GetIndexOfWebContents(wc);
      if (tab_index == TabStripModel::kNoTab) {
        return nullptr;
      }
    }
    if (std::optional<split_tabs::SplitTabId> split =
            model->GetSplitForTab(tab_index)) {
      model->RemoveSplit(*split);
      tab_index = model->GetIndexOfWebContents(wc);
      if (tab_index == TabStripModel::kNoTab) {
        return nullptr;
      }
    }
  }

  GURL dest_url =
      override_navigate_url && override_navigate_url->is_valid()
          ? *override_navigate_url
          : (wc->GetVisibleURL().is_valid() ? wc->GetVisibleURL()
                                            : wc->GetLastCommittedURL());

  const std::optional<content::StoragePartitionConfig> target_cfg =
      PartitionConfigForSpace(profile, normalized_target);

  content::WebContents *result_wc = wc;
  if (!ShouldUseDefaultPartition(dest_url) && wc->GetSiteInstance() &&
      !PartitionConfigsMatch(wc->GetSiteInstance()
                                 ->GetSecurityPrincipal()
                                 .GetStoragePartitionConfig(),
                             target_cfg)) {
    scoped_refptr<content::SiteInstance> new_si =
        target_cfg.has_value()
            ? content::SiteInstance::CreateForFixedStoragePartition(
                  profile, dest_url, *target_cfg)
            : content::SiteInstance::CreateForURL(profile, dest_url);
    content::WebContents::CreateParams create_params(profile, new_si);
    std::string existing_pin = GetTabPinId(wc);
    std::unique_ptr<content::WebContents> fresh =
        content::WebContents::Create(create_params);
    content::WebContents *fresh_raw = fresh.get();
    SetTabSpace(fresh_raw, normalized_target);
    if (!existing_pin.empty()) {
      SetTabPinId(fresh_raw, existing_pin);
    }
    const bool was_active = (model->active_index() == tab_index);
    const bool was_pinned = model->IsTabPinned(tab_index);
    const int add_flags =
        ((was_active && switch_space) ? AddTabTypes::ADD_ACTIVE : 0) |
        (was_pinned ? AddTabTypes::ADD_PINNED : 0);
    const int inserted_idx =
        model->InsertWebContentsAt(tab_index, std::move(fresh), add_flags);
    fresh_raw->GetController().LoadURL(dest_url, content::Referrer(),
                                       override_navigate_url
                                           ? ui::PAGE_TRANSITION_TYPED
                                           : ui::PAGE_TRANSITION_LINK,
                                       std::string());
    // Detach and delete the old WebContents synchronously so cross-profile
    // Space drops never leave an async-unloading duplicate tab behind.
    const int old_idx = model->GetIndexOfWebContents(wc);
    if (old_idx != TabStripModel::kNoTab && old_idx != inserted_idx) {
      model->DetachAndDeleteWebContentsAt(old_idx);
    }
    result_wc = fresh_raw;
  } else {
    SetTabSpace(wc, normalized_target);
    if (override_navigate_url && override_navigate_url->is_valid()) {
      wc->GetController().LoadURL(*override_navigate_url, content::Referrer(),
                                  ui::PAGE_TRANSITION_TYPED, std::string());
    }
  }

  if (switch_space) {
    SwitchBrowserToSpace(browser, normalized_target, result_wc);
  }
  return result_wc;
}

bool SelectSpaceByIndex(BrowserWindowInterface *browser, int zero_based_index) {
  if (!browser || !browser->GetProfile() ||
      !browser->GetProfile()->GetPrefs() || zero_based_index < 0 ||
      browser->GetProfile()->IsOffTheRecord()) {
    return false;
  }
  base::ListValue spaces =
      LoadSpacesListWithDraft(browser->GetProfile()->GetPrefs());
  if (static_cast<size_t>(zero_based_index) >= spaces.size()) {
    return false;
  }
  const base::DictValue *sp = spaces[zero_based_index].GetIfDict();
  const std::string *sid = sp ? sp->FindString("id") : nullptr;
  if (!sid) {
    return false;
  }
  SwitchBrowserToSpace(browser, *sid);
  return true;
}

bool SelectAdjacentSpace(BrowserWindowInterface *browser, bool forward) {
  if (!browser || !browser->GetProfile() ||
      !browser->GetProfile()->GetPrefs() ||
      browser->GetProfile()->IsOffTheRecord()) {
    return false;
  }
  PrefService *prefs = browser->GetProfile()->GetPrefs();
  base::ListValue spaces = LoadSpacesList(prefs);
  if (spaces.size() < 2) {
    return false;
  }
  const std::string active =
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace));
  size_t cur = 0;
  for (size_t i = 0; i < spaces.size(); ++i) {
    const base::DictValue *sp = spaces[i].GetIfDict();
    const std::string *sid = sp ? sp->FindString("id") : nullptr;
    if (sid && *sid == active) {
      cur = i;
      break;
    }
  }
  const size_t next_idx = forward ? (cur + 1) % spaces.size()
                                  : (cur + spaces.size() - 1) % spaces.size();
  const base::DictValue *next_sp = spaces[next_idx].GetIfDict();
  const std::string *next_id = next_sp ? next_sp->FindString("id") : nullptr;
  if (!next_id) {
    return false;
  }
  SwitchBrowserToSpace(browser, *next_id);
  return true;
}

namespace {

std::vector<int>
CollectVisibleSpaceTabIndices(BrowserWindowInterface *browser) {
  std::vector<int> indices;
  if (!browser || !browser->GetProfile() || !browser->GetTabStripModel()) {
    return indices;
  }
  TabStripModel *model = browser->GetTabStripModel();
  const bool is_private = browser->GetProfile()->IsOffTheRecord();
  std::string active_space = "personal";
  if (!is_private && browser->GetProfile()->GetPrefs()) {
    active_space = NormalizeSpaceId(
        browser->GetProfile()->GetPrefs()->GetString(kPrefActiveSpace));
  }
  for (int pass = 0; pass < 2; ++pass) {
    const bool want_pinned = (pass == 0);
    for (int i = 0; i < model->count(); ++i) {
      if (model->IsTabPinned(i) != want_pinned) {
        continue;
      }
      content::WebContents *wc = model->GetWebContentsAt(i);
      if (!wc || IsAssBlankStartUrl(wc->GetVisibleURL())) {
        continue;
      }
      if (!is_private && GetOrAssignTabSpace(wc, "personal") != active_space) {
        continue;
      }
      indices.push_back(i);
    }
  }
  return indices;
}

bool CollectOtherClosableTabsInSpace(const BrowserWindowInterface *browser,
                                     int keep_index,
                                     std::vector<int> *out_indices) {
  if (!browser || !browser->GetProfile() || !browser->GetTabStripModel()) {
    return false;
  }
  const TabStripModel *model = browser->GetTabStripModel();
  if (keep_index < 0) {
    keep_index = model->active_index();
  }
  if (keep_index < 0 || keep_index >= model->count()) {
    return false;
  }
  const Profile *profile = browser->GetProfile();
  const bool is_private = profile->IsOffTheRecord();
  std::string target_space = "personal";
  if (!is_private) {
    const std::string active_space =
        profile->GetPrefs()
            ? NormalizeSpaceId(profile->GetPrefs()->GetString(kPrefActiveSpace))
            : "personal";
    content::WebContents *keep_wc = model->GetWebContentsAt(keep_index);
    if (keep_wc && !IsAssBlankStartUrl(keep_wc->GetVisibleURL())) {
      if (const auto *data = static_cast<const SpaceTabUserData *>(
              keep_wc->GetUserData(kSpaceTabUserDataKey))) {
        target_space = data->space_id;
      } else {
        target_space = active_space;
      }
    } else {
      target_space = active_space;
    }
  }
  bool found = false;
  for (int i = model->count() - 1; i >= 0; --i) {
    if (i == keep_index || model->IsTabPinned(i)) {
      continue;
    }
    content::WebContents *wc = model->GetWebContentsAt(i);
    if (!wc || IsAssBlankStartUrl(wc->GetVisibleURL())) {
      continue;
    }
    std::string tab_space = target_space;
    if (!is_private) {
      if (const auto *data = static_cast<const SpaceTabUserData *>(
              wc->GetUserData(kSpaceTabUserDataKey))) {
        tab_space = data->space_id;
      }
    }
    if (is_private || tab_space == target_space) {
      found = true;
      if (out_indices) {
        out_indices->push_back(i);
      } else {
        return true;
      }
    }
  }
  return found;
}

} // namespace

bool SelectSpaceTabBySlot(BrowserWindowInterface *browser, int slot,
                          bool last) {
  if (!browser || !browser->GetProfile() || !browser->GetTabStripModel()) {
    return false;
  }
  if (!browser->GetProfile()->IsOffTheRecord() &&
      !browser->GetProfile()->GetPrefs()) {
    return false;
  }
  std::vector<int> indices = CollectVisibleSpaceTabIndices(browser);
  if (indices.empty()) {
    if (browser->GetProfile()->IsOffTheRecord()) {
      return browser->GetTabStripModel()->count() > 0;
    }
    return true;
  }
  if (last) {
    browser->GetTabStripModel()->ActivateTabAt(indices.back());
    return true;
  }
  if (slot >= 0 && static_cast<size_t>(slot) < indices.size()) {
    browser->GetTabStripModel()->ActivateTabAt(indices[slot]);
    return true;
  }
  return true;
}

bool SelectAdjacentSpaceTab(BrowserWindowInterface *browser, bool forward) {
  if (!browser || !browser->GetTabStripModel()) {
    return false;
  }
  TabStripModel *model = browser->GetTabStripModel();
  std::vector<int> indices = CollectVisibleSpaceTabIndices(browser);
  if (indices.empty()) {
    return false;
  }
  const int active = model->active_index();
  auto it = std::find(indices.begin(), indices.end(), active);
  if (it == indices.end()) {
    model->ActivateTabAt(forward ? indices.front() : indices.back());
    return true;
  }
  if (indices.size() == 1) {
    return true;
  }
  const size_t pos = static_cast<size_t>(it - indices.begin());
  const size_t next_pos = forward ? (pos + 1) % indices.size()
                                  : (pos + indices.size() - 1) % indices.size();
  model->ActivateTabAt(indices[next_pos]);
  return true;
}

bool ToggleTabPinnedAt(BrowserWindowInterface *browser, int tab_index) {
  if (!browser || !browser->GetTabStripModel()) {
    return false;
  }
  TabStripModel *model = browser->GetTabStripModel();
  if (tab_index < 0 || tab_index >= model->count()) {
    return false;
  }
  content::WebContents *wc = model->GetWebContentsAt(tab_index);
  if (!wc || IsAssBlankStartUrl(wc->GetVisibleURL())) {
    return false;
  }
  const bool pinned = model->IsTabPinned(tab_index);
  Profile *profile = browser->GetProfile();
  if (profile && !profile->IsOffTheRecord() && profile->GetPrefs()) {
    if (!pinned) {
      const std::string sp = GetOrAssignTabSpace(wc, "personal");
      UpsertPinnedItemForWebContents(profile->GetPrefs(), wc, sp,
                                     EncodeFaviconDataUrl(wc));
    } else {
      const std::string pid = GetTabPinId(wc);
      if (!pid.empty()) {
        RemovePinnedItem(profile->GetPrefs(), pid);
      }
      SetTabPinId(wc, "");
    }
  }
  model->SetTabPinned(tab_index, !pinned);
  return true;
}

bool CanCloseOtherTabsInSpace(const BrowserWindowInterface *browser,
                              int keep_index) {
  return CollectOtherClosableTabsInSpace(browser, keep_index, nullptr);
}

bool CloseOtherTabsInSpace(BrowserWindowInterface *browser, int keep_index) {
  if (!browser || !browser->GetTabStripModel()) {
    return false;
  }
  std::vector<int> indices;
  if (!CollectOtherClosableTabsInSpace(browser, keep_index, &indices)) {
    return false;
  }
  TabStripModel *model = browser->GetTabStripModel();
  for (int idx : indices) {
    model->CloseWebContentsAt(idx, TabCloseTypes::CLOSE_USER_GESTURE);
  }
  return true;
}

void PrepareCloseActiveTabInSpace(BrowserWindowInterface *browser) {
  if (!browser ||
      browser->GetType() != BrowserWindowInterface::Type::TYPE_NORMAL ||
      !browser->GetProfile() || browser->GetProfile()->IsOffTheRecord() ||
      !browser->GetProfile()->GetPrefs() || !browser->GetTabStripModel()) {
    return;
  }
  TabStripModel *model = browser->GetTabStripModel();
  const int active_idx = model->active_index();
  content::WebContents *active_wc = model->GetWebContentsAt(active_idx);
  if (!active_wc || IsAssBlankStartUrl(active_wc->GetVisibleURL())) {
    return;
  }
  const std::string active_space = NormalizeSpaceId(
      browser->GetProfile()->GetPrefs()->GetString(kPrefActiveSpace));
  int remaining_in_space = 0;
  for (int i = 0; i < model->count(); ++i) {
    if (i == active_idx || model->IsTabPinned(i)) {
      continue;
    }
    content::WebContents *wc = model->GetWebContentsAt(i);
    if (wc && GetOrAssignTabSpace(wc, active_space) == active_space) {
      ++remaining_in_space;
    }
  }
  if (remaining_in_space > 0) {
    return;
  }
  const int shared_start = FindSharedStartTab(model);
  if (shared_start >= 0 && shared_start != active_idx) {
    SetTabSpace(model->GetWebContentsAt(shared_start), active_space);
    return;
  }
  NavigateParams params(browser, GURL("chrome://newtab/"),
                        ui::PAGE_TRANSITION_TYPED);
  params.disposition = WindowOpenDisposition::kNewBackgroundTab;
  Navigate(&params);
  if (content::WebContents *created = params.navigated_or_inserted_contents) {
    SetTabSpace(created, active_space);
  }
}

namespace {

struct DraftSpaceEntry {
  std::string previous_space_id;
  base::DictValue draft;
};

std::unordered_map<const PrefService *, DraftSpaceEntry> &DraftEntries() {
  static base::NoDestructor<
      std::unordered_map<const PrefService *, DraftSpaceEntry>>
      entries;
  return *entries;
}

Profile *FindProfileForPrefs(const PrefService *prefs) {
  // Resolved via owning browser at write entry points; notifications use
  // passed Profile*.
  (void)prefs;
  return nullptr;
}

std::string PickUnusedDraftIcon(const base::ListValue &spaces) {
  static constexpr const char *kIcons[] = {
      "circle", "briefcase", "sparkle", "code",  "book",   "globe",
      "layers", "terminal",  "compass", "flame", "star",   "folder",
      "home",   "heart",     "bolt",    "music", "camera", "pen",
      "shield", "rocket",    "leaf",    "sun",   "moon",   "cloud",
  };
  std::set<std::string> used;
  for (const base::Value &v : spaces) {
    if (const base::DictValue *d = v.GetIfDict()) {
      if (const std::string *ico = d->FindString("icon")) {
        used.insert(*ico);
      }
    }
  }
  for (const char *cand : kIcons) {
    if (!used.contains(cand)) {
      return cand;
    }
  }
  return "sparkle";
}

void ApplyDraftPatch(base::DictValue *draft, const base::DictValue &patch) {
  if (!draft) {
    return;
  }
  if (const std::string *raw_name = patch.FindString("name")) {
    std::string clean_name = SanitizeSpaceLabel(*raw_name, 24);
    if (!clean_name.empty()) {
      draft->Set("name", clean_name);
    }
  }
  if (const std::string *icon = patch.FindString("icon");
      icon && !icon->empty()) {
    draft->Set("icon", SanitizeChromeText(*icon, 20));
  }
  if (const std::string *prof = patch.FindString("profileLabel");
      prof && !prof->empty()) {
    std::string clean_prof = SanitizeSpaceLabel(*prof, 24);
    if (!clean_prof.empty()) {
      draft->Set("profileLabel", clean_prof);
    }
  }
  if (const std::string *tid = patch.FindString("themeId");
      tid && !tid->empty()) {
    std::string clean_tid = SanitizeChromeText(*tid, 20);
    draft->Set("themeId", clean_tid);
    if (clean_tid == "custom") {
      const std::string *ci = patch.FindString("customInk");
      const std::string *cg = patch.FindString("customGround");
      if (ci && cg) {
        auto ink = AssWebUIController::ParseHexColor(*ci);
        auto ground = AssWebUIController::ParseHexColor(*cg);
        if (ink && ground &&
            AssWebUIController::ContrastRatio(*ink, *ground) >=
                kContrastFloor) {
          draft->Set("customInk", base::ToLowerASCII(*ci));
          draft->Set("customGround", base::ToLowerASCII(*cg));
        }
      }
    } else {
      draft->Remove("customInk");
      draft->Remove("customGround");
    }
  }
  if (const base::DictValue *start_art = patch.FindDict("startArt")) {
    base::DictValue merged = start_art->Clone();
    if (!merged.Find("imageDataUrl")) {
      if (const base::DictValue *prev_art = draft->FindDict("startArt")) {
        if (const std::string *prev_photo =
                prev_art->FindString("imageDataUrl")) {
          merged.Set("imageDataUrl", *prev_photo);
        }
      }
    }
    draft->Set("startArt", SanitizeStartArtDict(merged));
  }
}

std::string GetAssignedTabSpace(const content::WebContents *wc) {
  auto *data = wc ? static_cast<const SpaceTabUserData *>(
                        wc->GetUserData(kSpaceTabUserDataKey))
                  : nullptr;
  return data ? data->space_id : std::string();
}

void CleanupDraftTabsInProfile(Profile *profile,
                               std::string_view fallback_space) {
  if (!profile) {
    return;
  }
  auto *collection = ProfileBrowserCollection::GetForProfile(profile);
  if (!collection) {
    return;
  }
  collection->ForEach([&](BrowserWindowInterface *b) {
    TabStripModel *model = b ? b->GetTabStripModel() : nullptr;
    if (!model) {
      return true;
    }
    for (int i = model->count() - 1; i >= 0; --i) {
      content::WebContents *wc = model->GetWebContentsAt(i);
      if (!wc) {
        continue;
      }
      if (GetAssignedTabSpace(wc) == kDraftSpaceId) {
        if (IsAssBlankStartUrl(wc->GetVisibleURL()) && model->count() > 1) {
          model->CloseWebContentsAt(i, TabCloseTypes::CLOSE_USER_GESTURE);
        } else {
          SetTabSpace(wc, fallback_space);
        }
      }
    }
    return true;
  });
}

void ReassignDraftTabsInProfile(Profile *profile, std::string_view target_id) {
  if (!profile) {
    return;
  }
  auto *collection = ProfileBrowserCollection::GetForProfile(profile);
  if (!collection) {
    return;
  }
  collection->ForEach([&](BrowserWindowInterface *b) {
    TabStripModel *model = b ? b->GetTabStripModel() : nullptr;
    if (!model) {
      return true;
    }
    for (int i = 0; i < model->count(); ++i) {
      if (content::WebContents *wc = model->GetWebContentsAt(i)) {
        if (GetAssignedTabSpace(wc) == kDraftSpaceId) {
          SetTabSpace(wc, target_id);
        }
      }
    }
    return true;
  });
}

} // namespace

base::ListValue LoadSpacesListWithDraft(const PrefService *prefs) {
  base::ListValue list = LoadSpacesList(prefs);
  if (auto draft = GetDraftSpace(prefs)) {
    list.Append(std::move(*draft));
  }
  return list;
}

bool ReorderSpaces(PrefService *prefs,
                   const std::vector<std::string> &ordered_ids) {
  if (!prefs) {
    return false;
  }
  base::ListValue existing = LoadSpacesList(prefs);
  if (existing.size() < 2) {
    return false;
  }
  std::unordered_map<std::string, base::DictValue> by_id;
  std::vector<std::string> original_order;
  for (base::Value &v : existing) {
    base::DictValue *sp = v.GetIfDict();
    const std::string *sid = sp ? sp->FindString("id") : nullptr;
    if (!sid || sid->empty() || by_id.contains(*sid)) {
      continue;
    }
    original_order.push_back(*sid);
    by_id.emplace(*sid, sp->Clone());
  }

  base::ListValue reordered;
  std::set<std::string> seen;
  for (const std::string &raw : ordered_ids) {
    std::string norm = NormalizeSpaceId(raw);
    if (norm == kDraftSpaceId || seen.contains(norm)) {
      continue;
    }
    auto it = by_id.find(norm);
    if (it != by_id.end()) {
      reordered.Append(it->second.Clone());
      seen.insert(norm);
    }
  }
  for (const std::string &sid : original_order) {
    if (!seen.contains(sid)) {
      reordered.Append(by_id[sid].Clone());
    }
  }
  if (reordered.empty()) {
    return false;
  }
  SaveSpacesList(prefs, reordered);
  NotifyMacSpacesMenuChanged();
  return true;
}

std::optional<base::DictValue> GetDraftSpace(const PrefService *prefs) {
  if (!prefs) {
    return std::nullopt;
  }
  auto it = DraftEntries().find(prefs);
  if (it == DraftEntries().end()) {
    return std::nullopt;
  }
  return it->second.draft.Clone();
}

bool HasDraftSpace(const PrefService *prefs) {
  return prefs && DraftEntries().contains(prefs);
}

bool BeginDraftSpace(BrowserWindowInterface *browser) {
  Profile *profile = browser ? browser->GetProfile() : nullptr;
  PrefService *prefs = profile ? profile->GetPrefs() : nullptr;
  if (!profile || profile->IsOffTheRecord() || !prefs) {
    return false;
  }
  if (DraftEntries().contains(prefs)) {
    SwitchBrowserToSpace(browser, kDraftSpaceId);
    return true;
  }
  base::ListValue existing = LoadSpacesList(prefs);
  if (existing.size() >= 12) {
    return false;
  }
  std::string prev_space = NormalizeSpaceId(prefs->GetString(kPrefActiveSpace));
  if (!HasSpaceId(existing, prev_space)) {
    prev_space = "personal";
  }
  const std::string prof_label = ResolveSpaceProfileLabel(prefs, prev_space);

  base::DictValue draft;
  draft.Set("id", kDraftSpaceId);
  draft.Set("name", "New Space");
  draft.Set("icon", PickUnusedDraftIcon(existing));
  draft.Set("profileLabel", prof_label);
  draft.Set("themeId", "inherit");
  base::DictValue art;
  art.Set("style", "mark");
  art.Set("motion", "gentle");
  draft.Set("startArt", std::move(art));
  draft.Set("isDraft", true);

  DraftEntries()[prefs] = DraftSpaceEntry{prev_space, std::move(draft)};
  SwitchBrowserToSpace(browser, kDraftSpaceId);
  NotifyStartPrefsChanged(profile);
  NotifySpacesChanged(profile);
  NotifyMacSpacesMenuChanged();
  (void)&FindProfileForPrefs;
  return true;
}

bool UpdateDraftSpace(Profile *profile, const base::DictValue &patch) {
  PrefService *prefs = profile ? profile->GetPrefs() : nullptr;
  if (!profile || profile->IsOffTheRecord() || !prefs) {
    return false;
  }
  auto it = DraftEntries().find(prefs);
  if (it == DraftEntries().end()) {
    return false;
  }
  const bool theme_changed = patch.contains("themeId") ||
                             patch.contains("customInk") ||
                             patch.contains("customGround");
  const bool art_changed = patch.contains("startArt");
  ApplyDraftPatch(&it->second.draft, patch);
  if (theme_changed &&
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace)) == kDraftSpaceId) {
    AssWebUIController::SyncThemeService(profile,
                                         AssThemeConfig::FromProfile(profile));
  }
  if (art_changed &&
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace)) == kDraftSpaceId) {
    NotifyStartPrefsChanged(profile);
  }
  NotifySpacesChanged(profile);
  NotifyMacSpacesMenuChanged();
  return true;
}

bool UpdateDraftSpaceThemeColors(PrefService *prefs,
                                 const base::DictValue &patch) {
  if (!prefs) {
    return false;
  }
  auto it = DraftEntries().find(prefs);
  if (it == DraftEntries().end()) {
    return false;
  }
  ApplyDraftPatch(&it->second.draft, patch);
  return true;
}

bool UpdateDraftSpaceStartArt(PrefService *prefs,
                              const base::DictValue &start_art) {
  if (!prefs) {
    return false;
  }
  auto it = DraftEntries().find(prefs);
  if (it == DraftEntries().end()) {
    return false;
  }
  it->second.draft.Set("startArt", SanitizeStartArtDict(start_art));
  return true;
}

bool CommitDraftSpace(BrowserWindowInterface *browser,
                      const base::DictValue &final_patch,
                      std::string *created_id_out) {
  Profile *profile = browser ? browser->GetProfile() : nullptr;
  PrefService *prefs = profile ? profile->GetPrefs() : nullptr;
  if (!profile || profile->IsOffTheRecord() || !prefs) {
    return false;
  }
  base::ListValue spaces = LoadSpacesList(prefs);
  if (spaces.size() >= 12) {
    CancelDraftSpace(browser);
    return false;
  }

  base::DictValue candidate;
  auto it = DraftEntries().find(prefs);
  if (it != DraftEntries().end()) {
    candidate = it->second.draft.Clone();
    DraftEntries().erase(it);
  } else {
    candidate.Set("name", "New Space");
    candidate.Set("icon", PickUnusedDraftIcon(spaces));
    candidate.Set("profileLabel", "Personal");
    candidate.Set("themeId", "inherit");
    base::DictValue art;
    art.Set("style", "mark");
    art.Set("motion", "gentle");
    candidate.Set("startArt", std::move(art));
  }

  ApplyDraftPatch(&candidate, final_patch);
  candidate.Remove("isDraft");

  std::string name;
  if (const std::string *s = candidate.FindString("name")) {
    name = SanitizeChromeText(*s, 24);
  }
  if (name.empty()) {
    name = "New Space";
  }
  candidate.Set("name", name);

  std::string base_id = NormalizeSpaceId(name);
  if (base_id == kDraftSpaceId) {
    base_id = "space";
  }
  std::string real_id = base_id;
  int suffix = 2;
  while ((HasSpaceId(spaces, real_id) || real_id == kDraftSpaceId) &&
         suffix < 100) {
    real_id = base_id.substr(0, 20) + "-" + base::NumberToString(suffix++);
  }
  candidate.Set("id", real_id);

  if (const std::string *prof = candidate.FindString("profileLabel");
      prof && !prof->empty()) {
    AddProfileLabel(prefs, *prof);
  } else {
    candidate.Set("profileLabel", "Personal");
  }

  spaces.Append(std::move(candidate));
  SaveSpacesList(prefs, spaces);
  ReassignDraftTabsInProfile(profile, real_id);
  if (created_id_out) {
    *created_id_out = real_id;
  }
  SwitchBrowserToSpace(browser, real_id);
  NotifyStartPrefsChanged(profile);
  NotifySpacesChanged(profile);
  NotifyMacSpacesMenuChanged();
  return true;
}

bool CancelDraftSpace(BrowserWindowInterface *browser) {
  Profile *profile = browser ? browser->GetProfile() : nullptr;
  PrefService *prefs = profile ? profile->GetPrefs() : nullptr;
  if (!profile || profile->IsOffTheRecord() || !prefs) {
    return false;
  }
  auto it = DraftEntries().find(prefs);
  if (it == DraftEntries().end()) {
    return false;
  }
  std::string prev = it->second.previous_space_id;
  DraftEntries().erase(it);
  base::ListValue existing = LoadSpacesList(prefs);
  if (!HasSpaceId(existing, prev)) {
    prev = "personal";
  }
  const bool was_on_draft =
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace)) == kDraftSpaceId;
  if (was_on_draft) {
    SwitchBrowserToSpace(browser, prev);
    NotifyStartPrefsChanged(profile);
  }
  CleanupDraftTabsInProfile(profile, prev);
  NotifySpacesChanged(profile);
  NotifyMacSpacesMenuChanged();
  return true;
}

bool CancelDraftSpaceForProfile(Profile *profile) {
  if (!profile) {
    return false;
  }
  BrowserWindowInterface *b = nullptr;
  if (auto *collection = ProfileBrowserCollection::GetForProfile(profile)) {
    b = collection->GetLastActiveBrowser();
  }
  if (b) {
    return CancelDraftSpace(b);
  }
  PrefService *prefs = profile->GetPrefs();
  if (!prefs) {
    return false;
  }
  auto it = DraftEntries().find(prefs);
  if (it == DraftEntries().end()) {
    return false;
  }
  std::string prev = it->second.previous_space_id;
  DraftEntries().erase(it);
  const bool was_on_draft =
      NormalizeSpaceId(prefs->GetString(kPrefActiveSpace)) == kDraftSpaceId;
  if (was_on_draft) {
    prefs->SetString(kPrefActiveSpace, prev);
    AssWebUIController::SyncThemeService(profile,
                                         AssThemeConfig::FromProfile(profile));
    NotifyStartPrefsChanged(profile);
  }
  CleanupDraftTabsInProfile(profile, prev);
  NotifySpacesChanged(profile);
  NotifyMacSpacesMenuChanged();
  return true;
}

} // namespace ass_webui
