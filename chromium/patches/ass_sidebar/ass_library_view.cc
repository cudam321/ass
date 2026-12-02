// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_sidebar/ass_library_view.h"

#include <algorithm>
#include <cmath>
#include <memory>
#include <string>
#include <utility>

#include "base/functional/bind.h"
#include "base/strings/string_util.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/ass_sidebar/ass_cmdk_widget.h"
#include "chrome/browser/ass_sidebar/ass_modal_widget.h"
#include "chrome/browser/ass_sidebar/ass_peek_widget.h"
#include "chrome/browser/ass_sidebar/ass_popover_widget.h"
#include "chrome/browser/ass_sidebar/ass_popup_helpers.h"
#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"
#include "chrome/browser/ass_webui/ass_webui_controller.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/events/keycodes/keyboard_codes.h"
#include "ui/gfx/geometry/insets.h"
#include "ui/native_theme/native_theme.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "ui/views/background.h"
#include "ui/views/border.h"
#include "ui/views/controls/native/native_view_host.h"
#include "ui/views/controls/webview/webview.h"
#include "ui/views/focus/focus_manager.h"
#include "ui/views/widget/widget.h"
#include "url/gurl.h"

namespace ass_sidebar {

namespace {

// Zen Library spring parameters (`ZenLibrary.mjs`).
constexpr float kSpringStiffness = 720.0f;
constexpr float kSpringDamping = 47.0f;
constexpr float kSpringMass = 1.2f;
constexpr float kSwipeSuccessThreshold = 0.25f;
constexpr float kSwipeVelocityContribution = 0.5f;
constexpr float kRubberBandDimension = 0.2f;
constexpr float kRubberBandConstant = 0.08f;

}  // namespace

BEGIN_METADATA(AssLibraryView)
END_METADATA

AssLibraryView::AssLibraryView(BrowserWindowInterface* browser)
    : browser_(browser) {
  SetVisible(false);
  SetID(0);
  GetViewAccessibility().SetName(u"Library");
}

AssLibraryView::~AssLibraryView() {
  spring_timer_.Stop();
  Observe(nullptr);
  if (web_view_) {
    views::WebView* old_wv = web_view_;
    web_view_ = nullptr;
    RemoveChildViewT(old_wv);
  }
}

void AssLibraryView::RegisterAccelerators(views::FocusManager* focus_manager) {
  if (registered_focus_manager_ && registered_focus_manager_ != focus_manager) {
    registered_focus_manager_->UnregisterAccelerators(this);
  }
  registered_focus_manager_ = focus_manager;
  if (focus_manager) {
    focus_manager->RegisterAccelerator(
        ui::Accelerator(ui::VKEY_ESCAPE, ui::EF_NONE),
        ui::AcceleratorManager::kNormalPriority, this);
  }
}

void AssLibraryView::SetSidebarView(AssSidebarView* sidebar) {
  sidebar_view_ = sidebar;
}

bool AssLibraryView::IsRightSide() const {
  return sidebar_view_ && sidebar_view_->IsRightSide();
}

content::WebContents* AssLibraryView::GetWebContents() const {
  return web_view_ ? web_view_->GetWebContents() : nullptr;
}

// static
float AssLibraryView::RubberBand(float offset, float dimension, float constant) {
  if (offset == 0.0f || dimension == 0.0f) {
    return 0.0f;
  }
  const float sign = offset >= 0.0f ? 1.0f : -1.0f;
  return dimension *
         (1.0f - std::exp(-(std::abs(offset) * constant) / dimension)) * sign;
}

// static
std::string AssLibraryView::ExtractTabFromQuery(const std::string& query) {
  if (query.empty()) {
    return "";
  }
  std::string q = query;
  if (q.starts_with("?") || q.starts_with("#")) {
    q = q.substr(1);
  }
  size_t pos = 0;
  while (pos < q.size()) {
    size_t amp = q.find('&', pos);
    std::string part =
        (amp == std::string::npos) ? q.substr(pos) : q.substr(pos, amp - pos);
    if (part.starts_with("tab=")) {
      std::string tab = base::ToLowerASCII(part.substr(4));
      if (tab == "spaces" || tab == "history" || tab == "bookmarks" ||
          tab == "downloads" || tab == "extensions") {
        return tab;
      }
    }
    if (amp == std::string::npos) {
      break;
    }
    pos = amp + 1;
  }
  return "";
}

void AssLibraryView::EnsureLoaded(const std::string& initial_tab) {
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  if (!browser_ || !profile) {
    return;
  }
  if (loaded_ && web_view_) {
    return;
  }

  auto wv = std::make_unique<views::WebView>(profile);
  web_view_ = AddChildView(std::move(wv));
  content::WebContents* wc = web_view_->GetWebContents();
  if (views::Widget* w = GetWidget()) {
    RegisterAccelerators(w->GetFocusManager());
    web_delegate_.set_focus_manager(w->GetFocusManager());
  }
  wc->SetDelegate(&web_delegate_);
  AssChromeWebDelegate::LockZoom(wc);
  Observe(wc);
  ass_webui::AttachBrowserToChromeWebContents(wc, browser_);
  ass_webui::SetModalCloseCallback(
      wc, base::BindRepeating(&AssLibraryView::PostClose,
                              weak_factory_.GetWeakPtr()));
  ass_webui::SetLibraryLayoutModeCallback(
      wc, base::BindRepeating(&AssLibraryView::SetLayoutMode,
                              weak_factory_.GetWeakPtr()));
  ass_webui::SetLibrarySwipeCallback(
      wc, base::BindRepeating(&AssLibraryView::HandleSwipe,
                              weak_factory_.GetWeakPtr()));

  std::string url = "chrome://ass-library/?full=1";
  if (!initial_tab.empty()) {
    url += "&tab=" + initial_tab;
  }
  RefreshPalette();
  web_view_->LoadInitialURL(GURL(url));
  ApplyWebBackground();
  loaded_ = true;
}

void AssLibraryView::Open(const std::string& query) {
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  if (!browser_ || !profile) {
    return;
  }
  closing_ = false;
  is_swiping_ = false;
  AssModalWidget::CloseForBrowser(browser_);
  AssPopoverWidget::CloseForBrowser(browser_);
  AssCommandBarWidget::CloseForBrowser(browser_);
  AssPeekWidget::CloseForBrowser(browser_);

  const std::string tab = ExtractTabFromQuery(query);
  if (!tab.empty()) {
    full_width_mode_ = (tab == "spaces");
  }
  const bool was_loaded = loaded_;
  EnsureLoaded(tab.empty() ? (full_width_mode_ ? "spaces" : "history") : tab);
  ApplyBorderForMode();

  if (was_loaded && web_view_ && web_view_->GetWebContents()) {
    ass_webui::NotifyLibraryShow(web_view_->GetWebContents(), tab);
  }

  is_open_ = true;
  SetVisible(true);
  if (open_progress_ < 0.02f) {
    open_progress_ = 0.02f;
  }
  ApplyProgressVisuals();
  AnimateTo(1.0f);

  if (web_view_) {
    web_view_->RequestFocus();
    if (content::WebContents* wc = web_view_->GetWebContents()) {
      wc->Focus();
    }
  }
}

void AssLibraryView::Close() {
  if (!GetVisible() && open_progress_ <= 0.001f) {
    return;
  }
  closing_ = false;
  is_swiping_ = false;
  is_open_ = false;
  AnimateTo(0.0f);
}

void AssLibraryView::CloseImmediate() {
  spring_timer_.Stop();
  is_swiping_ = false;
  is_open_ = false;
  closing_ = false;
  open_progress_ = 0.0f;
  spring_target_ = 0.0f;
  spring_velocity_ = 0.0f;
  SetID(0);
  RestoreSidebarVisuals();
  const bool was_visible = GetVisible();
  SetVisible(false);
  if (was_visible && parent()) {
    parent()->InvalidateLayout();
  }
}

void AssLibraryView::PostClose() {
  if (closing_ || (!GetVisible() && !is_open_)) {
    return;
  }
  closing_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&AssLibraryView::Close, weak_factory_.GetWeakPtr()));
}

void AssLibraryView::SetLayoutMode(const std::string& mode) {
  const bool want_full = (mode == "full");
  if (full_width_mode_ == want_full) {
    return;
  }
  full_width_mode_ = want_full;
  ApplyBorderForMode();
  ApplyProgressVisuals();
}

void AssLibraryView::HandleSwipe(const std::string& action,
                                 double progress,
                                 double velocity) {
  if (action == "start") {
    spring_timer_.Stop();
    closing_ = false;
    swipe_started_open_ = is_open_ && GetVisible() && open_progress_ > 0.5f;
    is_swiping_ = true;
    AssModalWidget::CloseForBrowser(browser_);
    AssPopoverWidget::CloseForBrowser(browser_);
    AssCommandBarWidget::CloseForBrowser(browser_);
    AssPeekWidget::CloseForBrowser(browser_);

    const bool was_loaded = loaded_;
    EnsureLoaded(full_width_mode_ ? "spaces" : "history");
    ApplyBorderForMode();
    if (was_loaded && !swipe_started_open_ && web_view_ &&
        web_view_->GetWebContents()) {
      // Refresh active Library snapshot silently as it slides in.
      ass_webui::NotifyLibraryShow(web_view_->GetWebContents(), "");
    }
    SetVisible(true);
    open_progress_ = swipe_started_open_ ? 1.0f : 0.02f;
    ApplyProgressVisuals();
    return;
  }

  if (action == "progress") {
    if (!is_swiping_) {
      HandleSwipe("start", progress, velocity);
    }
    float p = static_cast<float>(progress);
    if (p < 0.0f) {
      p = RubberBand(p, kRubberBandDimension, kRubberBandConstant);
    } else if (p > 1.0f) {
      p = 1.0f + RubberBand(p - 1.0f, kRubberBandDimension, kRubberBandConstant);
    }
    open_progress_ = p;
    ApplyProgressVisuals();
    return;
  }

  if (action == "end") {
    if (!is_swiping_) {
      return;
    }
    is_swiping_ = false;
    const float vel = std::clamp(static_cast<float>(velocity), -8.0f, 8.0f);
    float target = swipe_started_open_ ? 1.0f : 0.0f;
    if (!swipe_started_open_) {
      // Opening from Space 0: velocity > 0 means moving further open.
      if (open_progress_ + vel * kSwipeVelocityContribution >=
          kSwipeSuccessThreshold) {
        target = 1.0f;
      } else {
        target = 0.0f;
      }
    } else {
      // Closing from Library: velocity < 0 means moving further closed.
      const float close_amount = 1.0f - open_progress_;
      const float close_vel = -vel;
      if (close_amount + close_vel * kSwipeVelocityContribution >=
          kSwipeSuccessThreshold) {
        target = 0.0f;
      } else {
        target = 1.0f;
      }
    }
    is_open_ = (target >= 0.5f);
    AnimateTo(target, vel);
    return;
  }

  if (action == "cancel") {
    if (!is_swiping_) {
      return;
    }
    is_swiping_ = false;
    const float target = swipe_started_open_ ? 1.0f : 0.0f;
    is_open_ = (target >= 0.5f);
    AnimateTo(target, 0.0f);
  }
}

void AssLibraryView::AnimateTo(float target, float initial_velocity) {
  spring_target_ = std::clamp(target, 0.0f, 1.0f);
  spring_velocity_ = initial_velocity;
  if (std::abs(open_progress_ - spring_target_) < 0.002f &&
      std::abs(spring_velocity_) < 0.05f) {
    open_progress_ = spring_target_;
    FinishSettledState();
    return;
  }
  SetVisible(true);
  last_spring_tick_ = base::TimeTicks::Now();
  spring_timer_.Start(
      FROM_HERE, base::Milliseconds(8),
      base::BindRepeating(&AssLibraryView::StepSpring,
                          weak_factory_.GetWeakPtr()));
  ApplyProgressVisuals();
}

void AssLibraryView::StepSpring() {
  const base::TimeTicks now = base::TimeTicks::Now();
  const float dt = std::clamp(
      static_cast<float>((now - last_spring_tick_).InSecondsF()), 0.001f,
      0.032f);
  last_spring_tick_ = now;

  // Semi-implicit Euler integration of Zen's critically-damped spring.
  const float displacement = open_progress_ - spring_target_;
  const float accel =
      (-kSpringStiffness * displacement - kSpringDamping * spring_velocity_) /
      kSpringMass;
  spring_velocity_ += accel * dt;
  open_progress_ += spring_velocity_ * dt;

  if (std::abs(open_progress_ - spring_target_) < 0.002f &&
      std::abs(spring_velocity_) < 0.03f) {
    spring_timer_.Stop();
    open_progress_ = spring_target_;
    spring_velocity_ = 0.0f;
    FinishSettledState();
    return;
  }
  ApplyProgressVisuals();
}

void AssLibraryView::FinishSettledState() {
  spring_timer_.Stop();
  const bool settled_open = (spring_target_ >= 0.5f);
  is_open_ = settled_open;
  open_progress_ = settled_open ? 1.0f : 0.0f;

  if (!settled_open) {
    SetID(0);
    RestoreSidebarVisuals();
    SetVisible(false);
    if (parent()) {
      parent()->InvalidateLayout();
    }
    if (sidebar_view_) {
      sidebar_view_->RequestFocus();
    }
    return;
  }

  ApplyProgressVisuals();
  if (web_view_) {
    web_view_->RequestFocus();
    if (content::WebContents* wc = web_view_->GetWebContents()) {
      wc->Focus();
    }
  }
}

void AssLibraryView::RestoreSidebarVisuals() {
  // Sidebar visibility is managed directly by BrowserViewTabbedLayoutImpl;
  // avoid SetPaintToLayer() on Views hosting macOS NativeViewHostMac NSViews.
}

void AssLibraryView::ApplyProgressVisuals() {
  const float clamped = std::clamp(open_progress_, 0.0f, 1.0f);
  const bool settled_full = full_width_mode_ && !is_swiping_ &&
                            !spring_timer_.IsRunning() && clamped >= 0.999f;
  const int next_id =
      (clamped <= 0.001f && !is_swiping_ && !spring_timer_.IsRunning())
          ? 0
          : (settled_full ? 2 : 1);
  SetID(next_id);

  // Slide Library in/out by updating its real BrowserView x-position at constant
  // width (via BrowserViewTabbedLayoutImpl -> NativeViewHostMac::ShowWidget),
  // so RenderWidgetHostViewMac actually moves at 120 Hz with zero Blink reflow.
  if (parent()) {
    parent()->InvalidateLayout();
  }
  if (web_view_ && !GetContentsBounds().IsEmpty()) {
    web_view_->SetBoundsRect(GetContentsBounds());
    if (web_view_->holder()) {
      web_view_->holder()->DeprecatedLayoutImmediately();
    }
  }
}

gfx::Size AssLibraryView::CalculatePreferredSize(
    const views::SizeBounds& available_size) const {
  const int permille =
      static_cast<int>(std::lround(std::clamp(open_progress_, 0.0f, 1.0f) *
                                   1000.0f));
  // width == 0 signals Full-width (`Spaces`), width > 0 signals Drawer mode.
  return gfx::Size(full_width_mode_ ? 0 : kDrawerWidth, permille);
}

void AssLibraryView::Layout(PassKey) {
  if (web_view_) {
    web_view_->SetBoundsRect(GetContentsBounds());
    if (web_view_->holder()) {
      web_view_->holder()->DeprecatedLayoutImmediately();
    }
  }
}

void AssLibraryView::OnBoundsChanged(const gfx::Rect& previous_bounds) {
  views::View::OnBoundsChanged(previous_bounds);
  if (web_view_) {
    web_view_->SetBoundsRect(GetContentsBounds());
    if (web_view_->holder()) {
      web_view_->holder()->DeprecatedLayoutImmediately();
    }
  }
}

void AssLibraryView::ApplyBorderForMode() {
  if (full_width_mode_) {
    SetBorder(nullptr);
    return;
  }
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  const bool system_dark =
      ui::NativeTheme::GetInstanceForNativeUi()->preferred_color_scheme() ==
      ui::NativeTheme::PreferredColorScheme::kDark;
  const SidebarPalette palette = SidebarPalette::FromPrefsAndTheme(
      profile ? profile->GetPrefs() : nullptr, system_dark);
  SetBorder(views::CreateSolidSidedBorder(
      IsRightSide() ? gfx::Insets::TLBR(0, 1, 0, 0)
                    : gfx::Insets::TLBR(0, 0, 0, 1),
      palette.line));
}

void AssLibraryView::RefreshPalette() {
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  const bool system_dark =
      ui::NativeTheme::GetInstanceForNativeUi()->preferred_color_scheme() ==
      ui::NativeTheme::PreferredColorScheme::kDark;
  const SidebarPalette palette = SidebarPalette::FromPrefsAndTheme(
      profile ? profile->GetPrefs() : nullptr, system_dark);
  SetBackground(views::CreateSolidBackground(palette.chrome));
  ApplyBorderForMode();
  if (web_view_) {
    web_view_->SetBackground(views::CreateSolidBackground(palette.chrome));
    ApplyWebBackground();
  }
}

void AssLibraryView::ApplyWebBackground() {
  if (!web_view_ || !web_view_->GetWebContents()) {
    return;
  }
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  const bool system_dark =
      ui::NativeTheme::GetInstanceForNativeUi()->preferred_color_scheme() ==
      ui::NativeTheme::PreferredColorScheme::kDark;
  const SidebarPalette palette = SidebarPalette::FromPrefsAndTheme(
      profile ? profile->GetPrefs() : nullptr, system_dark);
  AssChromeWebDelegate::LockZoom(web_view_->GetWebContents());
  ApplyWebContentsBackground(web_view_->GetWebContents(), palette.chrome);
}

bool AssLibraryView::IsPositionInWindowCaption(const gfx::Point& point) const {
  // Keep top-left 38px rail header (84px rail) open for macOS traffic lights + drag.
  return point.y() >= 0 && point.y() < 38 && point.x() >= 0 && point.x() < 84;
}

void AssLibraryView::OnThemeChanged() {
  views::View::OnThemeChanged();
  RefreshPalette();
}

void AssLibraryView::RemovedFromWidget() {
  if (registered_focus_manager_) {
    registered_focus_manager_->UnregisterAccelerators(this);
    registered_focus_manager_ = nullptr;
  }
}

bool AssLibraryView::AcceleratorPressed(const ui::Accelerator& accelerator) {
  if (accelerator.key_code() == ui::VKEY_ESCAPE && GetVisible() && is_open_) {
    PostClose();
    return true;
  }
  return false;
}

bool AssLibraryView::CanHandleAccelerators() const {
  return GetVisible() && is_open_ && GetWidget() != nullptr;
}

void AssLibraryView::RenderViewReady() { ApplyWebBackground(); }

void AssLibraryView::DidFinishNavigation(
    content::NavigationHandle* navigation_handle) {
  ApplyWebBackground();
}

}  // namespace ass_sidebar
