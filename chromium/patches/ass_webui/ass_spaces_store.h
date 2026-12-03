// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#ifndef CHROME_BROWSER_ASS_WEBUI_ASS_SPACES_STORE_H_
#define CHROME_BROWSER_ASS_WEBUI_ASS_SPACES_STORE_H_

#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/values.h"

class BrowserWindowInterface;
class GURL;
class PrefService;
class Profile;
class TabStripModel;

namespace content {
class StoragePartitionConfig;
class WebContents;
}  // namespace content

namespace ass_webui {

std::string NormalizeSpaceId(std::string_view id);
std::string NormalizeProfileId(std::string_view label);

base::ListValue DefaultSpacesList();
inline constexpr char kDraftSpaceId[] = "__draft__";

base::ListValue LoadSpacesList(const PrefService* prefs);
base::ListValue LoadSpacesListWithDraft(const PrefService* prefs);
void SaveSpacesList(PrefService* prefs, const base::ListValue& spaces);
bool ReorderSpaces(PrefService* prefs,
                   const std::vector<std::string>& ordered_ids);
std::optional<base::DictValue> GetDraftSpace(const PrefService* prefs);
bool HasDraftSpace(const PrefService* prefs);
bool BeginDraftSpace(BrowserWindowInterface* browser);
bool UpdateDraftSpace(Profile* profile, const base::DictValue& patch);
bool UpdateDraftSpaceThemeColors(PrefService* prefs,
                                 const base::DictValue& patch);
bool UpdateDraftSpaceStartArt(PrefService* prefs,
                              const base::DictValue& start_art);
bool CommitDraftSpace(BrowserWindowInterface* browser,
                      const base::DictValue& final_patch,
                      std::string* created_id_out = nullptr);
bool CancelDraftSpace(BrowserWindowInterface* browser);
bool CancelDraftSpaceForProfile(Profile* profile);

bool HasSpaceId(const base::ListValue& spaces, std::string_view id);
void UpdateActiveSpaceThemeColors(
    PrefService* prefs,
    const std::optional<std::string>& ink_hex,
    const std::optional<std::string>& ground_hex);

base::ListValue LoadProfilesList(const PrefService* prefs);
void SaveProfilesList(PrefService* prefs, const base::ListValue& profiles);
std::string AddProfileLabel(PrefService* prefs, std::string_view raw_label);

std::string ResolveSpaceProfileLabel(const PrefService* prefs,
                                     std::string_view space_id);
std::optional<content::StoragePartitionConfig> PartitionConfigForProfileLabel(
    Profile* profile,
    std::string_view profile_label);
std::optional<content::StoragePartitionConfig> PartitionConfigForSpace(
    Profile* profile,
    std::string_view space_id);

int FindSharedStartTab(TabStripModel* model);
std::string GetOrAssignTabSpace(content::WebContents* wc,
                                std::string_view default_space);
void SetTabSpace(content::WebContents* wc, std::string_view space_id);
void TouchTabSpaceActivity(content::WebContents* wc);

// Dormant-capable persistent pinned tab metadata & helpers.
void SetTabPinId(content::WebContents* wc, std::string_view pin_id);
std::string GetTabPinId(content::WebContents* wc);
base::ListValue LoadPinnedItems(const PrefService* prefs);
void SavePinnedItems(PrefService* prefs, const base::ListValue& items);
std::string UpsertPinnedItemForWebContents(PrefService* prefs,
                                           content::WebContents* wc,
                                           std::string_view space_id,
                                           std::string_view favicon_data_url);
void SyncPinnedItemMetadata(PrefService* prefs,
                            content::WebContents* wc,
                            std::string_view space_id,
                            std::string_view favicon_data_url);
bool RemovePinnedItem(PrefService* prefs, std::string_view pin_id);
bool ReorderPinnedItem(PrefService* prefs,
                       std::string_view pin_id,
                       int to_index);
content::WebContents* FindWebContentsForPinId(TabStripModel* model,
                                              std::string_view pin_id);
content::WebContents* ActivateOrOpenPinnedItem(BrowserWindowInterface* browser,
                                               std::string_view pin_id);

bool ActivateExistingSpaceTab(BrowserWindowInterface* b, const GURL& target);
void SwitchBrowserToSpace(
    BrowserWindowInterface* b,
    std::string_view space_id,
    content::WebContents* preferred_active = nullptr);

}  // namespace ass_webui

#endif  // CHROME_BROWSER_ASS_WEBUI_ASS_SPACES_STORE_H_
