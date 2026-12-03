// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"
#include "chrome/browser/ass_sidebar/ass_cmdk_widget.h"
#include "chrome/browser/ass_sidebar/ass_library_view.h"
#include "chrome/browser/ass_sidebar/ass_modal_widget.h"
#include "chrome/browser/ass_sidebar/ass_peek_widget.h"
#include "chrome/browser/ass_sidebar/ass_popover_widget.h"
#include "chrome/browser/ass_sidebar/ass_popup_helpers.h"
#include "chrome/browser/ass_sidebar/ass_wheel_monitor_mac.h"
#include "chrome/browser/ass_sidebar/ass_zoom_hud_widget.h"

#include <algorithm>
#include <cmath>
#include <memory>
#include <optional>
#include <set>
#include <string_view>
#include <unordered_map>

#include "base/command_line.h"
#include "base/functional/bind.h"
#include "base/no_destructor.h"
#include "base/strings/string_number_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/timer/timer.h"
#include "build/build_config.h"
#include "chrome/browser/ass_webui/ass_spaces_store.h"
#include "chrome/browser/ass_webui/ass_webui_common.h"
#include "chrome/browser/ass_webui/ass_webui_controller.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/themes/theme_service_factory.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#if BUILDFLAG(IS_MAC)
#include "chrome/browser/ui/fullscreen_util_mac.h"
#endif
#include "components/pref_registry/pref_registry_syncable.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/cursor/cursor.h"
#include "ui/base/cursor/mojom/cursor_type.mojom.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/compositor/layer.h"
#include "ui/compositor/scoped_layer_animation_settings.h"
#include "ui/events/event.h"
#include "ui/events/event_observer.h"
#include "ui/events/keycodes/keyboard_codes.h"
#include "ui/gfx/animation/animation.h"
#include "ui/gfx/canvas.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/rounded_corners_f.h"
#include "ui/gfx/geometry/transform.h"
#include "ui/native_theme/native_theme.h"
#include "ui/views/background.h"
#include "ui/views/border.h"
#include "ui/views/controls/webview/webview.h"
#include "ui/views/event_monitor.h"
#include "ui/views/focus/focus_manager.h"
#include "ui/views/layout/box_layout.h"
#include "ui/views/layout/fill_layout.h"
#include "ui/views/widget/widget.h"
#include "url/gurl.h"

namespace ass_sidebar {

namespace {

constexpr char kPrefThemeInk[] = "ass.theme.ink";
constexpr char kPrefThemeGround[] = "ass.theme.ground";
constexpr char kPrefThemeRadius[] = "ass.theme.radius";
constexpr double kContrastFloor = 7.5;
constexpr double kMutedFloor = 4.5;
constexpr int kResizeHandleWidth = 4;

std::optional<SkColor> ParseHexColor(std::string_view hex) {
  if (hex.size() != 7 || hex[0] != '#') {
    return std::nullopt;
  }
  uint32_t rgb = 0;
  if (!base::HexStringToUInt(hex.substr(1), &rgb)) {
    return std::nullopt;
  }
  return SkColorSetARGB(0xFF, (rgb >> 16) & 0xFF, (rgb >> 8) & 0xFF,
                        rgb & 0xFF);
}

double ChannelLuminance(uint8_t c) {
  double v = static_cast<double>(c) / 255.0;
  return v <= 0.03928 ? v / 12.92 : std::pow((v + 0.055) / 1.055, 2.4);
}

double RelativeLuminance(SkColor c) {
  return 0.2126 * ChannelLuminance(SkColorGetR(c)) +
         0.7152 * ChannelLuminance(SkColorGetG(c)) +
         0.0722 * ChannelLuminance(SkColorGetB(c));
}

double ContrastRatio(SkColor a, SkColor b) {
  double la = RelativeLuminance(a);
  double lb = RelativeLuminance(b);
  return (std::max(la, lb) + 0.05) / (std::min(la, lb) + 0.05);
}

SkColor MixOpaque(SkColor ink, SkColor ground, int ink_percent) {
  double share = static_cast<double>(ink_percent) / 100.0;
  auto mix_ch = [share](uint8_t a, uint8_t b) -> uint8_t {
    return static_cast<uint8_t>(std::lround(a * share + b * (1.0 - share)));
  };
  return SkColorSetARGB(0xFF, mix_ch(SkColorGetR(ink), SkColorGetR(ground)),
                        mix_ch(SkColorGetG(ink), SkColorGetG(ground)),
                        mix_ch(SkColorGetB(ink), SkColorGetB(ground)));
}

SkColor WithAlphaPercent(SkColor base, int percent) {
  return SkColorSetA(
      base, static_cast<uint8_t>(std::lround(255.0 * percent / 100.0)));
}

std::unordered_map<BrowserWindowInterface*, AssSidebarView*>&
ActiveSidebarRegistry() {
  static base::NoDestructor<
      std::unordered_map<BrowserWindowInterface*, AssSidebarView*>>
      reg;
  return *reg;
}

} // namespace

// -----------------------------------------------------------------------------
// SidebarPalette
// -----------------------------------------------------------------------------

// static
SidebarPalette SidebarPalette::FromPrefsAndTheme(const PrefService *prefs,
                                                 bool system_dark) {
  SidebarPalette p;
  p.ink = system_dark ? SK_ColorWHITE : SK_ColorBLACK;
  p.ground = system_dark ? SK_ColorBLACK : SK_ColorWHITE;
  p.dark = system_dark;

  if (prefs) {
    std::string eff_ink;
    std::string eff_ground;
    if (ass_webui::ResolveEffectiveThemeColors(prefs, &eff_ink, &eff_ground)) {
      auto parsed_ink = ParseHexColor(eff_ink);
      auto parsed_ground = ParseHexColor(eff_ground);
      if (parsed_ink && parsed_ground &&
          ContrastRatio(*parsed_ink, *parsed_ground) >= kContrastFloor) {
        p.ink = *parsed_ink;
        p.ground = *parsed_ground;
        p.dark = RelativeLuminance(p.ground) <= 0.4;
      }
    }
    if (prefs->FindPreference(kPrefThemeRadius)) {
      p.radius = std::clamp(prefs->GetInteger(kPrefThemeRadius), 0, 16);
    }
  }

  if (p.dark) {
    p.chrome = p.ground;
    p.page = MixOpaque(p.ink, p.ground, 6);
    p.raised = MixOpaque(p.ink, p.ground, 11);
  } else {
    p.chrome = MixOpaque(p.ink, p.ground, 5);
    p.page = p.ground;
    p.raised = p.ground;
  }
  p.hover = WithAlphaPercent(p.ink, 6);
  p.active = WithAlphaPercent(p.ink, 10);
  p.line = WithAlphaPercent(p.ink, 12);

  SkColor check_ground = p.dark ? p.raised : p.chrome;
  p.muted = p.ink;
  for (int share = 60; share <= 100; ++share) {
    SkColor candidate = MixOpaque(p.ink, p.ground, share);
    if (ContrastRatio(candidate, p.ground) >= kMutedFloor &&
        ContrastRatio(candidate, check_ground) >= kMutedFloor) {
      p.muted = candidate;
      break;
    }
  }
  return p;
}

SidebarPalette SidebarPalette::Neutral(const PrefService *prefs,
                                       bool system_dark,
                                       bool is_off_the_record) {
  SidebarPalette p;
  p.dark = system_dark;
  if (prefs) {
    std::string eff_ink;
    std::string eff_ground;
    if (ass_webui::ResolveEffectiveThemeColors(
            prefs, &eff_ink, &eff_ground, is_off_the_record)) {
      if (auto parsed_ground = ParseHexColor(eff_ground)) {
        p.dark = RelativeLuminance(*parsed_ground) <= 0.4;
      }
    }
    if (prefs->FindPreference(kPrefThemeRadius)) {
      p.radius = std::clamp(prefs->GetInteger(kPrefThemeRadius), 0, 16);
    }
  }
  if (p.dark) {
    p.ink = SK_ColorWHITE;
    p.ground = SkColorSetRGB(0x12, 0x12, 0x12);
    p.chrome = SkColorSetRGB(0x18, 0x18, 0x1a);
    p.page = SkColorSetRGB(0x1b, 0x1b, 0x1d);
    p.raised = SkColorSetRGB(0x23, 0x23, 0x26);
    p.muted = SkColorSetRGB(0xa6, 0xa6, 0xab);
  } else {
    p.ink = SkColorSetRGB(0x0a, 0x0a, 0x0a);
    p.ground = SkColorSetRGB(0xfb, 0xfa, 0xf7);
    p.chrome = SkColorSetRGB(0xf3, 0xf1, 0xed);
    p.page = SK_ColorWHITE;
    p.raised = SK_ColorWHITE;
    p.muted = SkColorSetRGB(0x5a, 0x59, 0x55);
  }
  p.hover = WithAlphaPercent(p.ink, 6);
  p.active = WithAlphaPercent(p.ink, 10);
  p.line = WithAlphaPercent(p.ink, 11);
  return p;
}

// -----------------------------------------------------------------------------
// AssSidebarView::ResizeHandleView
// -----------------------------------------------------------------------------

class AssSidebarView::ResizeHandleView : public views::View {
  METADATA_HEADER(ResizeHandleView, views::View)

public:
  explicit ResizeHandleView(AssSidebarView *sidebar) : sidebar_(sidebar) {
    SetPreferredSize(gfx::Size(kResizeHandleWidth, 0));
  }

  ui::Cursor GetCursor(const ui::MouseEvent &event) override {
    return ui::mojom::CursorType::kColumnResize;
  }

  void OnMouseEntered(const ui::MouseEvent &event) override {
    hovered_ = true;
    SchedulePaint();
  }

  void OnMouseExited(const ui::MouseEvent &event) override {
    hovered_ = false;
    SchedulePaint();
  }

  bool OnMousePressed(const ui::MouseEvent &event) override {
    if (event.IsOnlyLeftMouseButton()) {
      if (event.GetClickCount() == 2) {
        sidebar_->SetSidebarWidth(kSidebarDefaultWidth, /*persist=*/true);
        return true;
      }
      dragging_ = true;
      drag_start_x_ = event.root_location().x();
      start_width_ = sidebar_->CurrentWidth();
      SchedulePaint();
      return true;
    }
    return false;
  }

  bool OnMouseDragged(const ui::MouseEvent &event) override {
    if (!dragging_) {
      return false;
    }
    int delta = event.root_location().x() - drag_start_x_;
    if (sidebar_->IsRightSide()) {
      delta = -delta;
    }
    sidebar_->SetSidebarWidth(start_width_ + delta, /*persist=*/false);
    return true;
  }

  void OnMouseReleased(const ui::MouseEvent &event) override {
    if (dragging_) {
      dragging_ = false;
      sidebar_->SetSidebarWidth(sidebar_->CurrentWidth(), /*persist=*/true);
      SchedulePaint();
    }
  }

  void OnPaint(gfx::Canvas *canvas) override {
    // Seamless chrome frame by default; show subtle 2px pill indicator only
    // while hovering or dragging the sash (matching `design/chrome-spec.html`).
    if (hovered_ || dragging_) {
      const int pill_h = std::min(48, std::max(24, height() / 12));
      gfx::Rect pill((width() - 2) / 2, (height() - pill_h) / 2, 2, pill_h);
      canvas->FillRect(pill, sidebar_->palette().line);
    }
  }

private:
  raw_ptr<AssSidebarView> sidebar_;
  bool hovered_ = false;
  bool dragging_ = false;
  int drag_start_x_ = 0;
  int start_width_ = kSidebarDefaultWidth;
};

BEGIN_METADATA(AssSidebarView, ResizeHandleView)
END_METADATA

class AssSidebarView::CompactHoverEventObserver : public ui::EventObserver {
public:
  explicit CompactHoverEventObserver(AssSidebarView *owner) : owner_(owner) {}
  CompactHoverEventObserver(const CompactHoverEventObserver &) = delete;
  CompactHoverEventObserver &
  operator=(const CompactHoverEventObserver &) = delete;
  ~CompactHoverEventObserver() override = default;

  void OnEvent(const ui::Event &event) override {
    owner_->HandleCompactHoverEvent(event);
  }

private:
  raw_ptr<AssSidebarView> owner_;
};

// Floating GPU-composited sidebar overlay revealed when Compact on Hover is
// enabled so webpages underneath never reflow or jump while hovering the edge.
class AssSidebarView::CompactHoverOverlay {
public:
  CompactHoverOverlay(AssSidebarView *owner, BrowserWindowInterface *browser)
      : owner_(owner), browser_(browser) {
    InitWidget();
  }

  ~CompactHoverOverlay() {
    hide_timer_.Stop();
    if (web_view_ && web_view_->GetWebContents()) {
      web_view_->GetWebContents()->SetDelegate(nullptr);
      web_view_->SetWebContents(nullptr);
    }
    if (widget_) {
      widget_->CloseNow();
      widget_.reset();
    }
  }

  bool IsVisible() const { return visible_; }

  gfx::Rect GetBoundsInScreen() const {
    return widget_ ? widget_->GetWindowBoundsInScreen() : gfx::Rect();
  }

  void ApplyPalette(const SidebarPalette &palette) {
    palette_ = palette;
    const float r = static_cast<float>(std::max(6, palette.radius + 2));
    const float inner_r = std::max(1.0f, r - 1.0f);
    if (container_) {
      if (container_->layer()) {
        container_->layer()->SetRoundedCornerRadius(gfx::RoundedCornersF(r));
      }
      container_->SetBackground(
          views::CreateRoundedRectBackground(palette.chrome, r));
      container_->SetBorder(
          views::CreateRoundedRectBorder(1, r, palette.line));
    }
    if (web_view_) {
      if (web_view_->holder()) {
        web_view_->holder()->SetNativeViewCornerRadii(
            gfx::RoundedCornersF(inner_r));
      }
      if (content::WebContents *wc = web_view_->GetWebContents()) {
        ApplyWebContentsBackground(wc, palette.chrome);
      }
    }
  }

  void SetShown(bool show, const gfx::Rect &bounds, bool right_side) {
    if (!widget_ || !container_ || !container_->layer()) {
      return;
    }
    const bool rich = gfx::Animation::ShouldRenderRichAnimation();
    if (show) {
      hide_timer_.Stop();
      if (!bounds.IsEmpty()) {
        widget_->SetBounds(bounds);
      }
      if (visible_) {
        return;
      }
      if (web_view_ && web_view_->GetWebContents()) {
        ass_webui::NotifyChromeStateChanged(web_view_->GetWebContents());
      }
      visible_ = true;
      ui::Layer *layer = container_->layer();
      if (!widget_->IsVisible()) {
        if (rich) {
          gfx::Transform start;
          start.Translate(right_side ? 22.0f : -22.0f, 0.0f);
          layer->SetTransform(start);
        } else {
          layer->SetTransform(gfx::Transform());
        }
        layer->SetOpacity(0.0f);
        widget_->ShowInactive();
      }
      ui::ScopedLayerAnimationSettings settings(layer->GetAnimator());
      settings.SetPreemptionStrategy(
          ui::LayerAnimator::IMMEDIATELY_ANIMATE_TO_NEW_TARGET);
      settings.SetTransitionDuration(base::Milliseconds(rich ? 155 : 100));
      settings.SetTweenType(gfx::Tween::EASE_OUT_3);
      layer->SetTransform(gfx::Transform());
      layer->SetOpacity(1.0f);
    } else {
      if (!visible_) {
        return;
      }
      visible_ = false;
      ui::Layer *layer = container_->layer();
      const base::TimeDelta exit_dur = base::Milliseconds(rich ? 120 : 90);
      ui::ScopedLayerAnimationSettings settings(layer->GetAnimator());
      settings.SetPreemptionStrategy(
          ui::LayerAnimator::IMMEDIATELY_ANIMATE_TO_NEW_TARGET);
      settings.SetTransitionDuration(exit_dur);
      settings.SetTweenType(gfx::Tween::EASE_OUT_3);
      if (rich) {
        gfx::Transform exit_tx;
        exit_tx.Translate(right_side ? 18.0f : -18.0f, 0.0f);
        layer->SetTransform(exit_tx);
      } else {
        layer->SetTransform(gfx::Transform());
      }
      layer->SetOpacity(0.0f);
      hide_timer_.Start(FROM_HERE, exit_dur + base::Milliseconds(10),
                        base::BindOnce(&CompactHoverOverlay::FinishHide,
                                       weak_factory_.GetWeakPtr()));
    }
  }

private:
  class HoverRootView : public views::View {
  public:
    explicit HoverRootView(AssSidebarView *owner) : owner_(owner) {
      SetNotifyEnterExitOnChild(true);
    }
    void OnMouseEntered(const ui::MouseEvent &event) override {
      views::View::OnMouseEntered(event);
      if (owner_) {
        owner_->OnHoverOverlayMouseInside(true);
      }
    }
    void OnMouseMoved(const ui::MouseEvent &event) override {
      views::View::OnMouseMoved(event);
      if (owner_) {
        owner_->OnHoverOverlayMouseInside(true);
      }
    }
    void OnMouseExited(const ui::MouseEvent &event) override {
      views::View::OnMouseExited(event);
      if (owner_) {
        owner_->OnHoverOverlayMouseInside(false);
      }
    }

  private:
    raw_ptr<AssSidebarView> owner_;
  };

  void InitWidget() {
    Profile *profile = browser_ ? browser_->GetProfile() : nullptr;
    views::Widget *parent_w = owner_ ? owner_->GetWidget() : nullptr;
    if (!profile || !parent_w) {
      return;
    }

    widget_ = std::make_unique<views::Widget>();
    views::Widget::InitParams params(
        views::Widget::InitParams::CLIENT_OWNS_WIDGET,
        views::Widget::InitParams::TYPE_POPUP);
    params.parent = parent_w->GetNativeView();
    params.opacity = views::Widget::InitParams::WindowOpacity::kTranslucent;
    params.activatable = views::Widget::InitParams::Activatable::kYes;
    params.shadow_type = views::Widget::InitParams::ShadowType::kDrop;
    params.bounds = gfx::Rect(0, 0, kSidebarDefaultWidth, 400);
    widget_->Init(std::move(params));

    auto root = std::make_unique<HoverRootView>(owner_);
    root->SetLayoutManager(std::make_unique<views::FillLayout>());
    root->SetPaintToLayer();
    root->layer()->SetFillsBoundsOpaquely(false);
    root->layer()->SetRoundedCornerRadius(gfx::RoundedCornersF(12.0f));
    root->layer()->SetIsFastRoundedCorner(true);

    auto wv = std::make_unique<views::WebView>(profile);
    web_view_ = root->AddChildView(std::move(wv));
    container_ = widget_->SetContentsView(std::move(root));

    content::WebContents *wc = web_view_->GetWebContents();
    web_delegate_.set_focus_manager(parent_w->GetFocusManager());
    wc->SetDelegate(&web_delegate_);
    AssChromeWebDelegate::LockZoom(wc);
    ass_webui::AttachBrowserToChromeWebContents(wc, browser_);
    ass_webui::SetChromeModeOverride(wc, "sidebar");
    ass_webui::SetOpenCommandBarCallback(
        wc, base::BindRepeating(&AssSidebarView::OpenCommandBar,
                                owner_->weak_factory_.GetWeakPtr()));
    web_view_->LoadInitialURL(GURL("chrome://ass-chrome/?overlay=1"));
    ApplyPalette(owner_->palette());
  }

  void FinishHide() {
    if (!visible_ && widget_) {
      widget_->Hide();
    }
  }

  raw_ptr<AssSidebarView> owner_;
  raw_ptr<BrowserWindowInterface> browser_;
  SidebarPalette palette_;
  std::unique_ptr<views::Widget> widget_;
  raw_ptr<views::View> container_ = nullptr;
  raw_ptr<views::WebView> web_view_ = nullptr;
  AssChromeWebDelegate web_delegate_;
  bool visible_ = false;
  base::OneShotTimer hide_timer_;
  base::WeakPtrFactory<CompactHoverOverlay> weak_factory_{this};
};

// -----------------------------------------------------------------------------
// AssSidebarView
// -----------------------------------------------------------------------------

// static
void AssSidebarView::RegisterProfilePrefs(
    user_prefs::PrefRegistrySyncable *registry) {
  registry->RegisterIntegerPref(kPrefSidebarWidth, kSidebarDefaultWidth);
  registry->RegisterBooleanPref(kPrefSidebarCollapsed, false);
}

AssSidebarView::AssSidebarView(BrowserWindowInterface *browser)
    : views::AnimationDelegateViews(this), browser_(browser) {
  collapse_anim_.SetSlideDuration(base::Milliseconds(160));
  collapse_anim_.SetTweenType(gfx::Tween::FAST_OUT_SLOW_IN);
  layout_anim_.SetSlideDuration(base::Milliseconds(180));
  layout_anim_.SetTweenType(gfx::Tween::FAST_OUT_SLOW_IN);
  Profile *profile = browser_ ? browser_->GetProfile() : nullptr;
  if (profile) {
    if (PrefService *prefs = profile->GetPrefs()) {
      width_ = std::clamp(prefs->GetInteger(kPrefSidebarWidth),
                          kSidebarMinWidth, kSidebarMaxWidth);
      if (prefs->FindPreference(ass_webui::kPrefTabsSidebarWidth)) {
        const int settings_w =
            prefs->GetInteger(ass_webui::kPrefTabsSidebarWidth);
        if (settings_w >= kSidebarMinWidth && settings_w <= kSidebarMaxWidth &&
            prefs->GetUserPrefValue(ass_webui::kPrefTabsSidebarWidth)) {
          width_ = settings_w;
        }
      }
      collapsed_ = prefs->GetBoolean(kPrefSidebarCollapsed);
      if (prefs->FindPreference(kPrefTabLayout)) {
        horizontal_layout_ = prefs->GetString(kPrefTabLayout) == kTabLayoutTop;
      }
      was_horizontal_layout_ = horizontal_layout_;
      was_collapsed_ = collapsed_;
      layout_anim_.Reset(horizontal_layout_ ? 1.0 : 0.0);
      if (prefs->FindPreference(ass_webui::kPrefTabsSidebarSide)) {
        right_side_ =
            prefs->GetString(ass_webui::kPrefTabsSidebarSide) == "right";
      }
      if (prefs->FindPreference(kPrefSidebarCompact)) {
        compact_hover_ = prefs->GetBoolean(kPrefSidebarCompact);
      }

      pref_registrar_.Init(prefs);
      auto refresh = base::BindRepeating(&AssSidebarView::RefreshPalette,
                                         weak_factory_.GetWeakPtr());
      pref_registrar_.Add(kPrefThemeInk, refresh);
      pref_registrar_.Add(kPrefThemeGround, refresh);
      pref_registrar_.Add(kPrefThemeRadius, refresh);
      if (prefs->FindPreference(ass_webui::kPrefActiveSpace)) {
        pref_registrar_.Add(ass_webui::kPrefActiveSpace, refresh);
      }
      if (prefs->FindPreference(ass_webui::kPrefSpacesJson)) {
        pref_registrar_.Add(ass_webui::kPrefSpacesJson, refresh);
      }
      if (prefs->FindPreference(kPrefTabLayout)) {
        pref_registrar_.Add(
            kPrefTabLayout,
            base::BindRepeating(
                [](AssSidebarView *self) {
                  if (!self->browser_ || !self->browser_->GetProfile()) {
                    return;
                  }
                  self->horizontal_layout_ =
                      self->browser_->GetProfile()->GetPrefs()->GetString(
                          kPrefTabLayout) == kTabLayoutTop;
                  self->ApplyCollapsedState();
                },
                base::Unretained(this)));
      }
      if (prefs->FindPreference(ass_webui::kPrefTabsSidebarWidth)) {
        pref_registrar_.Add(
            ass_webui::kPrefTabsSidebarWidth,
            base::BindRepeating(
                [](AssSidebarView *self) {
                  if (!self->browser_ || !self->browser_->GetProfile()) {
                    return;
                  }
                  int next_w = std::clamp(
                      self->browser_->GetProfile()->GetPrefs()->GetInteger(
                          ass_webui::kPrefTabsSidebarWidth),
                      kSidebarMinWidth, kSidebarMaxWidth);
                  if (self->width_ != next_w) {
                    self->width_ = next_w;
                    self->PreferredSizeChanged();
                  }
                },
                base::Unretained(this)));
      }
      if (prefs->FindPreference(ass_webui::kPrefTabsSidebarSide)) {
        pref_registrar_.Add(
            ass_webui::kPrefTabsSidebarSide,
            base::BindRepeating(
                [](AssSidebarView *self) {
                  if (!self->browser_ || !self->browser_->GetProfile()) {
                    return;
                  }
                  self->right_side_ =
                      self->browser_->GetProfile()->GetPrefs()->GetString(
                          ass_webui::kPrefTabsSidebarSide) == "right";
                  self->ApplyCollapsedState();
                },
                base::Unretained(this)));
      }
      if (prefs->FindPreference(kPrefSidebarCompact)) {
        pref_registrar_.Add(
            kPrefSidebarCompact,
            base::BindRepeating(
                [](AssSidebarView *self) {
                  if (!self->browser_ || !self->browser_->GetProfile()) {
                    return;
                  }
                  self->compact_hover_ =
                      self->browser_->GetProfile()->GetPrefs()->GetBoolean(
                          kPrefSidebarCompact);
                  self->hover_expanded_ = false;
                  self->hover_collapse_timer_.Stop();
                  self->UpdateHoverMonitor();
                  self->ApplyCollapsedState();
                },
                base::Unretained(this)));
      }
      pref_registrar_.Add(
          kPrefSidebarCollapsed,
          base::BindRepeating(
              [](AssSidebarView *self) {
                if (!self->browser_ || !self->browser_->GetProfile()) {
                  return;
                }
                self->collapsed_ =
                    self->browser_->GetProfile()->GetPrefs()->GetBoolean(
                        kPrefSidebarCollapsed);
                self->ApplyCollapsedState();
              },
              base::Unretained(this)));
    }
    theme_service_ = ThemeServiceFactory::GetForProfile(profile);
    if (theme_service_) {
      theme_observation_.Observe(theme_service_);
    }
    ass_webui::RegisterLiveWebUIListener(
        this, profile, ass_webui::StartBlendCallback(),
        base::RepeatingClosure(), base::RepeatingClosure(),
        base::BindRepeating(&AssSidebarView::RefreshPalette,
                            weak_factory_.GetWeakPtr()));
  }

  BuildLayout();
  RefreshPalette();
  ApplyCollapsedState(/*animate=*/false);
  if (browser_) {
    ActiveSidebarRegistry()[browser_] = this;
  }
}

AssSidebarView::~AssSidebarView() {
  ass_webui::UnregisterLiveWebUIListener(this);
  if (browser_) {
    auto& reg = ActiveSidebarRegistry();
    if (auto it = reg.find(browser_); it != reg.end() && it->second == this) {
      reg.erase(it);
    }
  }
  wheel_monitor_.reset();
  hover_collapse_timer_.Stop();
  hover_event_monitor_.reset();
  hover_event_observer_.reset();
  hover_overlay_.reset();
  if (web_view_ && web_view_->GetWebContents()) {
    web_view_->GetWebContents()->SetDelegate(nullptr);
  }
  ass_webui::UnregisterBrowserChromeCallbacks(browser_);
  if (library_view_) {
    library_view_->Close();
  }
  AssZoomHudWidget::CloseForBrowser(browser_);
  AssModalWidget::CloseForBrowser(browser_);
  AssPopoverWidget::CloseForBrowser(browser_);
  AssCommandBarWidget::CloseForBrowser(browser_);
  AssPeekWidget::CloseForBrowser(browser_);
  AssPeekWidget::UnregisterBrowserAnchor(browser_);
  if (registered_focus_manager_) {
    registered_focus_manager_->UnregisterAccelerators(this);
    registered_focus_manager_ = nullptr;
  }
}

void AssSidebarView::SetPeekAnchorView(views::View *anchor) {
  content_anchor_ = anchor;
  AssPeekWidget::RegisterBrowserAnchor(browser_, anchor);
}

void AssSidebarView::SetLibraryView(AssLibraryView *view) {
  library_view_ = view;
  if (library_view_) {
    library_view_->SetSidebarView(this);
  }
  if (wheel_monitor_) {
    wheel_monitor_->SetLibraryView(library_view_);
  }
}

void AssSidebarView::RegisterAccelerators(views::FocusManager *focus_manager) {
  if (!focus_manager) {
    return;
  }
  if (registered_focus_manager_ && registered_focus_manager_ != focus_manager) {
    registered_focus_manager_->UnregisterAccelerators(this);
  }
  registered_focus_manager_ = focus_manager;
#if BUILDFLAG(IS_MAC)
  constexpr int kPrimaryMod = ui::EF_COMMAND_DOWN;
#else
  constexpr int kPrimaryMod = ui::EF_CONTROL_DOWN;
#endif
  for (const ui::Accelerator &acc : {
           ui::Accelerator(ui::VKEY_S, kPrimaryMod),
           ui::Accelerator(ui::VKEY_K, kPrimaryMod),
           ui::Accelerator(ui::VKEY_OEM_COMMA, kPrimaryMod),
           ui::Accelerator(ui::VKEY_C, kPrimaryMod | ui::EF_SHIFT_DOWN),
           ui::Accelerator(ui::VKEY_A, kPrimaryMod | ui::EF_SHIFT_DOWN),
           ui::Accelerator(ui::VKEY_1, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_2, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_3, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_4, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_5, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_6, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_7, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_8, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_9, ui::EF_CONTROL_DOWN),
           ui::Accelerator(ui::VKEY_0, ui::EF_CONTROL_DOWN),
       }) {
    focus_manager->RegisterAccelerator(
        acc, ui::AcceleratorManager::kNormalPriority, this);
  }
}

void AssSidebarView::FocusAddressBar() {
  OpenCommandBar("navigate", /*prefill_url=*/true);
}

void AssSidebarView::OpenCommandBar(const std::string &mode, bool prefill_url) {
  SetHoverOverlayVisible(false);
  AssPopoverWidget::CloseForBrowser(browser_);
  views::View *anchor = parent() ? parent() : this;
  AssCommandBarWidget::ShowForBrowser(browser_, anchor, content_anchor_, mode,
                                      prefill_url);
}

void AssSidebarView::OpenModal(const std::string &host,
                               const std::string &query) {
  SetHoverOverlayVisible(false);
  AssPopoverWidget::CloseForBrowser(browser_);
  AssCommandBarWidget::CloseForBrowser(browser_);
  if (host == "library" && library_view_) {
    library_view_->Open(query);
    return;
  }
  views::View *anchor = parent() ? parent() : this;
  AssModalWidget::ShowForBrowser(browser_, anchor, host, query);
}

void AssSidebarView::OpenPopover(const std::string &kind,
                                 const std::string &param, int rel_x,
                                 int rel_y) {
  if (!web_view_) {
    return;
  }
  views::WebView *source_wv = web_view_;
  gfx::Point pt;
  const bool top_bar_mode =
      horizontal_layout_ || collapsed_ || (compact_hover_ && !hover_expanded_);
  if (kind == "menu") {
    if (hover_expanded_ && hover_overlay_ && hover_overlay_->IsVisible()) {
      const gfx::Rect ob = hover_overlay_->GetBoundsInScreen();
      pt = gfx::Point(ob.x() + rel_x, ob.y() + rel_y);
    } else {
      pt = gfx::Point(rel_x, rel_y);
      views::View::ConvertPointToScreen(source_wv, &pt);
    }
  } else if (top_bar_mode) {
    const int eff_x = std::clamp(rel_x, 16, std::max(16, source_wv->width() - 8));
    const int eff_y = std::max(rel_y, source_wv->height() + 6);
    pt = gfx::Point(eff_x, eff_y);
    views::View::ConvertPointToScreen(source_wv, &pt);
  } else {
    if (hover_expanded_ && hover_overlay_ && hover_overlay_->IsVisible()) {
      // Keep anchor next to the expanded hover sidebar before closing overlay.
      rel_x = width_;
    }
    const int eff_x = right_side_ ? 0 : rel_x;
    pt = gfx::Point(eff_x, rel_y);
    if (hover_expanded_ && hover_overlay_ && hover_overlay_->IsVisible()) {
      const gfx::Rect ob = hover_overlay_->GetBoundsInScreen();
      pt.set_x(right_side_ ? ob.x() : ob.right());
      pt.set_y(ob.y() + std::clamp(rel_y, 24, std::max(24, ob.height() - 48)));
    } else {
      views::View::ConvertPointToScreen(source_wv, &pt);
    }
  }
  SetHoverOverlayVisible(false);
  views::View *anchor = parent() ? parent() : this;
  AssPopoverWidget::ShowForBrowser(browser_, anchor, pt, right_side_, kind,
                                   param, top_bar_mode);
}

void AssSidebarView::OpenSpaceStudio(const std::string &kind,
                                     const std::string &param) {
  if (horizontal_layout_ || collapsed_) {
    const int anchor_x = std::max(140, width() - 150);
    OpenPopover(kind, param, anchor_x, height() + 6);
    return;
  }
  const int rel_x = right_side_ ? 0 : std::max(width_, 40);
  const int rel_y = std::max(120, height() - 110);
  OpenPopover(kind, param, rel_x, rel_y);
}

void AssSidebarView::OpenPeek(const GURL& url) {
  AssPeekWidget::ShowForBrowser(browser_, content_anchor_, url);
}

void AssSidebarView::ShowZoomHud(content::WebContents* contents) {
  views::View* anchor =
      content_anchor_ ? content_anchor_.get() : (parent() ? parent() : this);
  AssZoomHudWidget::ShowForBrowser(browser_, anchor, contents);
}

void AssSidebarView::HideZoomHud() {
  AssZoomHudWidget::CloseForBrowser(browser_);
}

void AssSidebarView::OpenBookmarkPopover(const GURL& url,
                                         bool already_bookmarked) {
  SetHoverOverlayVisible(false);
  views::View* anchor =
      content_anchor_ ? content_anchor_.get() : (parent() ? parent() : this);
  const gfx::Rect r = anchor->GetBoundsInScreen();
  const gfx::Point pt(r.right() - 14, r.y() + 14);
  std::string param = url.spec();
  if (already_bookmarked) {
    param += "|edit=1";
  }
  AssPopoverWidget::ShowForBrowser(browser_, anchor, pt,
                                   /*sidebar_is_right=*/true, "bookmark",
                                   param);
}

// static
AssSidebarView* AssSidebarView::FromBrowser(BrowserWindowInterface* browser) {
  if (!browser) {
    return nullptr;
  }
  auto& reg = ActiveSidebarRegistry();
  auto it = reg.find(browser);
  return it != reg.end() ? it->second : nullptr;
}

ChromeMode AssSidebarView::GetChromeMode() const {
  if (horizontal_layout_) {
    return ChromeMode::kTop;
  }
  if (collapsed_ || compact_hover_) {
    return ChromeMode::kCollapsed;
  }
  return ChromeMode::kSidebar;
}

void AssSidebarView::ToggleCollapsed() {
  if (horizontal_layout_) {
    horizontal_layout_ = false;
    collapsed_ = false;
    if (browser_ && browser_->GetProfile() &&
        browser_->GetProfile()->GetPrefs()) {
      PrefService *prefs = browser_->GetProfile()->GetPrefs();
      prefs->SetString(kPrefTabLayout, kTabLayoutSidebar);
      prefs->SetBoolean(kPrefSidebarCollapsed, false);
    }
    ApplyCollapsedState();
    return;
  }
  collapsed_ = !collapsed_;
  if (browser_ && browser_->GetProfile() &&
      browser_->GetProfile()->GetPrefs()) {
    browser_->GetProfile()->GetPrefs()->SetBoolean(kPrefSidebarCollapsed,
                                                   collapsed_);
  }
  ApplyCollapsedState();
}

void AssSidebarView::ShowToast(const std::string& message) {
  if (web_view_ && web_view_->GetWebContents()) {
    ass_webui::NotifyChromeToast(web_view_->GetWebContents(), message);
  }
}

void AssSidebarView::SetSidebarWidth(int width, bool persist) {
  int clamped = std::clamp(width, kSidebarMinWidth, kSidebarMaxWidth);
  if (width_ != clamped) {
    width_ = clamped;
    PreferredSizeChanged();
  }
  if (persist && browser_ && browser_->GetProfile() &&
      browser_->GetProfile()->GetPrefs()) {
    PrefService *prefs = browser_->GetProfile()->GetPrefs();
    prefs->SetInteger(kPrefSidebarWidth, width_);
    if (prefs->FindPreference(ass_webui::kPrefTabsSidebarWidth)) {
      prefs->SetInteger(ass_webui::kPrefTabsSidebarWidth, width_);
    }
  }
}

bool AssSidebarView::IsPositionInWindowCaption(const gfx::Point &point) const {
  if (GetChromeMode() == ChromeMode::kSidebar) {
    // 38px sidebar header matches macOS 38px native titlebar height.
    // Right action cluster holds Back, Forward, Reload, divider, Collapse
    // (~132px).
    const int actions_cluster_w = 132;
    return point.y() >= 0 && point.y() < 38 && point.x() >= 0 &&
           point.x() < std::max(78, width() - actions_cluster_w);
  }
  // Top & Collapsed horizontal bars: native macOS traffic-light clearance on
  // leading edge stays in the non-client caption region.
  return point.y() >= 0 && point.y() < 38 && point.x() >= 0 && point.x() < 78;
}

gfx::Size AssSidebarView::CalculatePreferredSize(
    const views::SizeBounds &available_size) const {
  if (horizontal_layout_) {
    if (layout_anim_.is_animating()) {
      const int anim_h = std::max(
          1, static_cast<int>(std::lround(kTopChromeHeight *
                                          layout_anim_.GetCurrentValue())));
      return gfx::Size(0, anim_h);
    }
    return gfx::Size(0, kTopChromeHeight);
  }
  if (compact_hover_) {
    return gfx::Size(0, kCollapsedBarHeight);
  }
  if (collapse_anim_.is_animating()) {
    const double v = collapse_anim_.GetCurrentValue();
    const int anim_w = std::max(1, static_cast<int>(std::lround(width_ * v)));
    return gfx::Size(anim_w, 0);
  }
  switch (GetChromeMode()) {
  case ChromeMode::kSidebar:
    return gfx::Size(width_, 0);
  case ChromeMode::kCollapsed:
    return gfx::Size(0, kCollapsedBarHeight);
  case ChromeMode::kTop:
    return gfx::Size(0, kTopChromeHeight);
  }
}

void AssSidebarView::Layout(PassKey) {
  if (horizontal_layout_ && layout_anim_.is_animating() && web_view_) {
    if (!layer()) {
      SetPaintToLayer();
    }
    layer()->SetMasksToBounds(true);
    web_view_->SetBounds(0, height() - kTopChromeHeight, width(),
                         kTopChromeHeight);
    if (resize_handle_) {
      resize_handle_->SetVisible(false);
    }
    return;
  }
  if (collapse_anim_.is_animating() && !horizontal_layout_ && !compact_hover_ &&
      web_view_) {
    if (!layer()) {
      SetPaintToLayer();
    }
    layer()->SetMasksToBounds(true);
    // Keep internal `chrome://ass-chrome/` at its full target width while
    // clipping smoothly during animation so sidebar content never wraps/pops.
    const int web_x = right_side_ ? 0 : (width() - width_);
    web_view_->SetBounds(web_x, 0, width_, height());
    if (resize_handle_) {
      resize_handle_->SetVisible(false);
    }
    return;
  }
  if (layer()) {
    layer()->SetMasksToBounds(false);
  }
  LayoutSuperclass<views::View>(this);
}

void AssSidebarView::AnimationProgressed(const gfx::Animation *animation) {
  PreferredSizeChanged();
  InvalidateLayout();
}

void AssSidebarView::AnimationEnded(const gfx::Animation *animation) {
  SyncWebChromeMode();
  PreferredSizeChanged();
  InvalidateLayout();
}

void AssSidebarView::OnFullscreenChanged() {
  bool content_fs = false;
#if BUILDFLAG(IS_MAC)
  content_fs = browser_ && fullscreen_utils::IsInContentFullscreen(browser_);
#endif
  SetVisible(!content_fs);
  SetID(content_fs ? 3 : (right_side_ ? 2 : 1));
  RefreshPalette();
  SyncWebChromeMode();
  PreferredSizeChanged();
  InvalidateLayout();
}

void AssSidebarView::OnThemeChanged() {
  views::View::OnThemeChanged();
  RefreshPalette();
}

void AssSidebarView::AddedToWidget() {
  views::View::AddedToWidget();
  web_delegate_.set_focus_manager(GetFocusManager());
  RefreshPalette();
  UpdateHoverMonitor();
  if (!wheel_monitor_) {
    wheel_monitor_ = std::make_unique<AssWheelMonitorMac>(this, library_view_);
  } else {
    wheel_monitor_->SetLibraryView(library_view_);
  }
  wheel_monitor_->Attach();
  MaybeShowWelcomeModal();
}

void AssSidebarView::MaybeShowWelcomeModal() {
  if (welcome_prompted_ || !browser_ || !browser_->GetProfile()) {
    return;
  }
  if (base::CommandLine::ForCurrentProcess()->HasSwitch("no-first-run")) {
    return;
  }
  Profile *profile = browser_->GetProfile();
  PrefService *prefs = profile->GetPrefs();
  if (profile->IsOffTheRecord() || !prefs ||
      prefs->GetBoolean(ass_webui::kPrefWelcomeCompleted)) {
    return;
  }
  welcome_prompted_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&AssSidebarView::OpenModal, weak_factory_.GetWeakPtr(),
                     std::string("welcome"), std::string()));
}

void AssSidebarView::RemovedFromWidget() {
  if (wheel_monitor_) {
    wheel_monitor_->Detach();
  }
  hover_collapse_timer_.Stop();
  hover_event_monitor_.reset();
  hover_event_observer_.reset();
  hover_overlay_.reset();
  if (registered_focus_manager_) {
    registered_focus_manager_->UnregisterAccelerators(this);
    registered_focus_manager_ = nullptr;
  }
  views::View::RemovedFromWidget();
}

void AssSidebarView::OnMouseEntered(const ui::MouseEvent &event) {
  views::View::OnMouseEntered(event);
}

void AssSidebarView::OnMouseExited(const ui::MouseEvent &event) {
  views::View::OnMouseExited(event);
  if (compact_hover_ && hover_expanded_) {
    ScheduleHoverHide();
  }
}

void AssSidebarView::UpdateHoverMonitor() {
  const bool want_hover =
      compact_hover_ && !horizontal_layout_ && !collapsed_ && GetWidget();
  if (!want_hover) {
    hover_collapse_timer_.Stop();
    hover_event_monitor_.reset();
    hover_event_observer_.reset();
    hover_expanded_ = false;
    hover_overlay_.reset();
    return;
  }
  if (!hover_event_monitor_ && GetWidget() && GetWidget()->GetNativeWindow()) {
    hover_event_observer_ = std::make_unique<CompactHoverEventObserver>(this);
    hover_event_monitor_ = views::EventMonitor::CreateWindowMonitor(
        hover_event_observer_.get(), GetWidget()->GetNativeWindow(),
        {ui::EventType::kMouseMoved, ui::EventType::kMouseExited});
  }
}

void AssSidebarView::SetHoverOverlayVisible(bool show) {
  if (!compact_hover_ || horizontal_layout_ || collapsed_ || !GetWidget()) {
    return;
  }
  if (show) {
    hover_collapse_timer_.Stop();
    if (!hover_overlay_) {
      hover_overlay_ = std::make_unique<CompactHoverOverlay>(this, browser_);
    }
    const gfx::Rect win = GetWidget()->GetWindowBoundsInScreen();
    const int avail_h = std::max(240, win.height() - kCollapsedBarHeight - 16);
    const int ox = right_side_ ? (win.right() - width_ - 8) : (win.x() + 8);
    const int oy = win.y() + kCollapsedBarHeight + 6;
    hover_expanded_ = true;
    hover_overlay_->SetShown(true, gfx::Rect(ox, oy, width_, avail_h),
                             right_side_);
  } else {
    hover_expanded_ = false;
    if (hover_overlay_) {
      hover_overlay_->SetShown(false, gfx::Rect(), right_side_);
    }
  }
}

void AssSidebarView::ScheduleHoverHide() {
  if (!compact_hover_ || !hover_expanded_) {
    return;
  }
  hover_collapse_timer_.Start(
      FROM_HERE, base::Milliseconds(250),
      base::BindOnce(&AssSidebarView::SetHoverOverlayVisible,
                     weak_factory_.GetWeakPtr(), false));
}

void AssSidebarView::OnHoverOverlayMouseInside(bool inside) {
  if (!compact_hover_ || horizontal_layout_ || collapsed_) {
    return;
  }
  if (inside) {
    hover_collapse_timer_.Stop();
  } else {
    ScheduleHoverHide();
  }
}

void AssSidebarView::HandleCompactHoverEvent(const ui::Event &event) {
  if (!compact_hover_ || horizontal_layout_ || collapsed_ || !GetWidget() ||
      !hover_event_monitor_) {
    return;
  }
  if (AssCommandBarWidget::IsOpenForBrowser(browser_) ||
      AssModalWidget::IsOpenForBrowser(browser_) ||
      AssPopoverWidget::IsOpenForBrowser(browser_) ||
      AssPeekWidget::IsOpenForBrowser(browser_)) {
    return;
  }
  const gfx::Point screen_pt = hover_event_monitor_->GetLastMouseLocation();
  const gfx::Rect win = GetWidget()->GetWindowBoundsInScreen();
  const bool in_edge_strip =
      right_side_
          ? (screen_pt.x() >= win.right() - 18 && screen_pt.x() <= win.right())
          : (screen_pt.x() >= win.x() && screen_pt.x() <= win.x() + 18);
  const bool in_bar_reveal =
      screen_pt.y() >= win.y() &&
      screen_pt.y() <= win.y() + kCollapsedBarHeight &&
      (right_side_
           ? (screen_pt.x() >= win.right() - 160 &&
              screen_pt.x() <= win.right() - 16)
           : (screen_pt.x() >= win.x() + 74 && screen_pt.x() <= win.x() + 200));

  if (in_edge_strip || in_bar_reveal) {
    SetHoverOverlayVisible(true);
    return;
  }
  if (hover_expanded_) {
    bool over_overlay = false;
    if (hover_overlay_ && hover_overlay_->IsVisible()) {
      gfx::Rect tol = hover_overlay_->GetBoundsInScreen();
      tol.Inset(-14);
      over_overlay = tol.Contains(screen_pt);
    }
    if (over_overlay) {
      hover_collapse_timer_.Stop();
    } else if (!hover_collapse_timer_.IsRunning()) {
      ScheduleHoverHide();
    }
  }
}

bool AssSidebarView::AcceleratorPressed(const ui::Accelerator &accelerator) {
  const ui::KeyboardCode code = accelerator.key_code();
  const PrefService *prefs = (browser_ && browser_->GetProfile())
                                 ? browser_->GetProfile()->GetPrefs()
                                 : nullptr;
  if (code == ui::VKEY_S) {
    if (prefs && prefs->FindPreference(ass_webui::kPrefShortcutSidebar) &&
        !prefs->GetBoolean(ass_webui::kPrefShortcutSidebar)) {
      return false;
    }
    ToggleCollapsed();
    return true;
  }
  if (code == ui::VKEY_K) {
    if (prefs && prefs->FindPreference(ass_webui::kPrefShortcutCommandBar) &&
        !prefs->GetBoolean(ass_webui::kPrefShortcutCommandBar)) {
      return false;
    }
    OpenCommandBar("navigate", /*prefill_url=*/false);
    return true;
  }
  if (code == ui::VKEY_OEM_COMMA) {
    ass_webui::OpenOrFocusAssPage(browser_, "settings");
    return true;
  }
  if (code == ui::VKEY_C && accelerator.IsShiftDown()) {
    if (ass_webui::CopyActiveTabCleanUrl(browser_)) {
      ShowToast("Clean URL copied");
    }
    return true;
  }
  if (code == ui::VKEY_A && accelerator.IsShiftDown()) {
    if (ass_webui::CopyActiveTabForAi(browser_)) {
      ShowToast("Copied page for AI");
    }
    return true;
  }
  if (accelerator.IsCtrlDown() &&
      ((code >= ui::VKEY_1 && code <= ui::VKEY_9) || code == ui::VKEY_0)) {
    if (browser_ && browser_->GetProfile() &&
        browser_->GetProfile()->IsOffTheRecord()) {
      return false;
    }
    const int idx =
        (code == ui::VKEY_0) ? 9 : static_cast<int>(code - ui::VKEY_1);
    if (ass_webui::SelectSpaceByIndex(browser_, idx) && web_view_ &&
        web_view_->GetWebContents()) {
      ass_webui::NotifyChromeStateChanged(web_view_->GetWebContents());
    }
    return true;
  }
  return false;
}

bool AssSidebarView::CanHandleAccelerators() const {
  return GetWidget() != nullptr;
}

void AssSidebarView::BuildLayout() {
  SetNotifyEnterExitOnChild(true);
  auto *layout = SetLayoutManager(std::make_unique<views::BoxLayout>(
      views::BoxLayout::Orientation::kHorizontal));
  layout->set_cross_axis_alignment(
      views::BoxLayout::CrossAxisAlignment::kStretch);

  Profile *profile = browser_ ? browser_->GetProfile() : nullptr;
  web_view_ = AddChildView(std::make_unique<views::WebView>(profile));
  layout->SetFlexForView(web_view_, 1);

  if (profile) {
    content::WebContents *wc = web_view_->GetWebContents();
    wc->SetDelegate(&web_delegate_);
    AssChromeWebDelegate::LockZoom(wc);
    ass_webui::AttachBrowserToChromeWebContents(wc, browser_);
    ass_webui::SetOpenCommandBarCallback(
        wc, base::BindRepeating(&AssSidebarView::OpenCommandBar,
                                weak_factory_.GetWeakPtr()));
    ass_webui::SetChromeBlendCallback(
        wc, base::BindRepeating(&AssSidebarView::SetBlendChromeColor,
                                weak_factory_.GetWeakPtr()));
    ass_webui::SetLibrarySwipeCallback(
        wc, base::BindRepeating(&AssSidebarView::ForwardLibrarySwipe,
                                weak_factory_.GetWeakPtr()));
    ass_webui::SetTestWheelCallback(
        wc, base::BindRepeating(&AssSidebarView::DispatchTestWheelEvent,
                                weak_factory_.GetWeakPtr()));
    ass_webui::RegisterOpenModalCallback(
        browser_, base::BindRepeating(&AssSidebarView::OpenModal,
                                      weak_factory_.GetWeakPtr()));
    ass_webui::RegisterOpenPopoverCallback(
        browser_, base::BindRepeating(&AssSidebarView::OpenPopover,
                                      weak_factory_.GetWeakPtr()));
    ass_webui::RegisterOpenPeekCallback(
        browser_, base::BindRepeating(&AssSidebarView::OpenPeek,
                                      weak_factory_.GetWeakPtr()));
    // Defer initial sidebar WebUI navigation by one UI-thread tick so window
    // init and the first tab's navigation begin immediately in parallel.
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE,
        base::BindOnce(
            [](base::WeakPtr<AssSidebarView> self) {
              if (self && self->web_view_) {
                self->web_view_->LoadInitialURL(GURL("chrome://ass-chrome/"));
              }
            },
            weak_factory_.GetWeakPtr()));
  }

  resize_handle_ = AddChildView(std::make_unique<ResizeHandleView>(this));
}

void AssSidebarView::SetBlendChromeColor(std::optional<SkColor> blended) {
  if (blend_chrome_color_ == blended) {
    return;
  }
  blend_chrome_color_ = blended;
  const SkColor chrome = blend_chrome_color_.value_or(palette_.chrome);
  SetBackground(views::CreateSolidBackground(chrome));
  if (web_view_) {
    web_view_->SetBackground(views::CreateSolidBackground(chrome));
  }
  if (views::View *p = parent()) {
    p->SetBackground(views::CreateSolidBackground(chrome));
    p->SchedulePaint();
  }
  if (views::Widget *w = GetWidget()) {
    if (w->non_client_view() && w->non_client_view()->frame_view()) {
      w->non_client_view()->frame_view()->SchedulePaint();
    }
  }
  SchedulePaint();
}

void AssSidebarView::ForwardLibrarySwipe(const std::string &action,
                                         double progress,
                                         double velocity) {
  if (library_view_) {
    library_view_->HandleSwipe(action, progress, velocity);
  }
}

void AssSidebarView::DispatchTestWheelEvent(int phase,
                                            int momentum_phase,
                                            double scrolling_delta_x,
                                            double scrolling_delta_y,
                                            int widget_x,
                                            int widget_y,
                                            double timestamp_sec,
                                            bool* consumed_out) {
  const bool consumed =
      wheel_monitor_ && wheel_monitor_->DispatchCGScrollForTest(
                            phase, momentum_phase, scrolling_delta_x,
                            scrolling_delta_y, widget_x, widget_y,
                            timestamp_sec);
  if (consumed_out) {
    *consumed_out = consumed;
  }
}

content::WebContents* AssSidebarView::GetWebContents() const {
  return web_view_ ? web_view_->GetWebContents() : nullptr;
}

bool AssSidebarView::IsOnFirstSpace() const {
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  if (!profile || profile->IsOffTheRecord()) {
    return false;
  }
  const PrefService* prefs = profile->GetPrefs();
  if (!prefs) {
    return false;
  }
  const base::ListValue spaces = ass_webui::LoadSpacesList(prefs);
  if (spaces.empty()) {
    return true;
  }
  const base::DictValue* first = spaces[0].GetIfDict();
  const std::string* first_id = first ? first->FindString("id") : nullptr;
  if (!first_id || first_id->empty()) {
    return true;
  }
  const std::string active = prefs->GetString(ass_webui::kPrefActiveSpace);
  return active.empty() || active == *first_id;
}

bool AssSidebarView::HasBlockingOverlay() const {
  return AssModalWidget::IsOpenForBrowser(browser_) ||
         AssPopoverWidget::IsOpenForBrowser(browser_) ||
         AssCommandBarWidget::IsOpenForBrowser(browser_);
}

double AssSidebarView::SwipeSensitivity() const {
  const PrefService *prefs = (browser_ && browser_->GetProfile())
                                 ? browser_->GetProfile()->GetPrefs()
                                 : nullptr;
  if (!prefs || !prefs->FindPreference(ass_webui::kPrefTabsSwipeSensitivity)) {
    return 0.72;
  }
  return std::clamp(prefs->GetDouble(ass_webui::kPrefTabsSwipeSensitivity),
                    0.45, 1.50);
}

void AssSidebarView::RefreshPalette() {
  const bool had_blend = blend_chrome_color_.has_value();
  blend_chrome_color_.reset();
  const bool system_dark =
      ui::NativeTheme::GetInstanceForNativeUi()->preferred_color_scheme() ==
      ui::NativeTheme::PreferredColorScheme::kDark;
  const PrefService *prefs = (browser_ && browser_->GetProfile())
                                 ? browser_->GetProfile()->GetPrefs()
                                 : nullptr;
  const SidebarPalette next =
      SidebarPalette::FromPrefsAndTheme(prefs, system_dark);
  const bool same_palette =
      !had_blend && palette_.ink == next.ink && palette_.ground == next.ground &&
      palette_.chrome == next.chrome && palette_.page == next.page &&
      palette_.raised == next.raised && palette_.line == next.line &&
      palette_.radius == next.radius && palette_.dark == next.dark;
  if (same_palette && GetBackground()) {
    return;
  }
  palette_ = next;

  SetBackground(views::CreateSolidBackground(palette_.chrome));
  if (web_view_) {
    web_view_->SetBackground(views::CreateSolidBackground(palette_.chrome));
    if (content::WebContents *wc = web_view_->GetWebContents()) {
      ApplyWebContentsBackground(wc, palette_.chrome);
    }
  }
  if (hover_overlay_) {
    hover_overlay_->ApplyPalette(palette_);
  }
  if (library_view_) {
    library_view_->RefreshPalette();
  }
  if (views::View *p = parent()) {
    p->SetBackground(views::CreateSolidBackground(palette_.chrome));
    p->SchedulePaint();
  }
  if (views::Widget *w = GetWidget()) {
    if (views::View *root = w->GetRootView()) {
      root->SchedulePaint();
    }
  }
  SchedulePaint();
}

void AssSidebarView::SyncWebChromeMode() {
  if (resize_handle_) {
    resize_handle_->SetVisible(GetChromeMode() == ChromeMode::kSidebar &&
                               !collapse_anim_.is_animating());
    ReorderChildView(resize_handle_, right_side_ ? 0 : 1);
  }
  if (web_view_ && web_view_->GetWebContents()) {
    const ChromeMode mode =
        collapse_anim_.is_animating() ? ChromeMode::kSidebar : GetChromeMode();
    ass_webui::SetChromeModeOverride(
        web_view_->GetWebContents(),
        mode == ChromeMode::kTop
            ? "top"
            : (mode == ChromeMode::kCollapsed ? "collapsed" : "sidebar"));
    ass_webui::NotifyChromeStateChanged(web_view_->GetWebContents());
  }
}

void AssSidebarView::ApplyCollapsedState(bool animate) {
  bool content_fs = false;
#if BUILDFLAG(IS_MAC)
  content_fs = browser_ && fullscreen_utils::IsInContentFullscreen(browser_);
#endif
  SetVisible(!content_fs);
  SetID(content_fs ? 3 : (right_side_ ? 2 : 1));
  UpdateHoverMonitor();
  const bool rich = animate && gfx::Animation::ShouldRenderRichAnimation();
  const bool prev_horizontal = was_horizontal_layout_;
  const bool prev_collapsed = was_collapsed_;
  was_horizontal_layout_ = horizontal_layout_;
  was_collapsed_ = collapsed_;

  const bool want_expanded =
      !horizontal_layout_ && !collapsed_ && !compact_hover_;
  if (horizontal_layout_) {
    collapse_anim_.Reset(0.0);
    if (!rich) {
      layout_anim_.Reset(1.0);
    } else if (!prev_horizontal) {
      layout_anim_.Reset(prev_collapsed ? static_cast<double>(kCollapsedBarHeight) /
                                              static_cast<double>(kTopChromeHeight)
                                        : 0.0);
      layout_anim_.Show();
    } else {
      layout_anim_.Reset(1.0);
    }
  } else {
    layout_anim_.Reset(0.0);
    if (!rich || compact_hover_) {
      collapse_anim_.Reset(want_expanded ? 1.0 : 0.0);
    } else {
      if (prev_horizontal && want_expanded) {
        collapse_anim_.Reset(0.0);
      }
      if (want_expanded) {
        collapse_anim_.Show();
      } else {
        collapse_anim_.Hide();
      }
    }
  }
  SyncWebChromeMode();
  if (views::View *p = parent()) {
    p->SetBackground(views::CreateSolidBackground(palette_.chrome));
  }
  PreferredSizeChanged();
  InvalidateLayout();
}

BEGIN_METADATA(AssSidebarView)
END_METADATA

} // namespace ass_sidebar
