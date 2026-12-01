// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_sidebar/ass_modal_widget.h"

#include "chrome/browser/ass_sidebar/ass_peek_widget.h"

#include <algorithm>
#include <unordered_map>
#include <utility>

#include "base/functional/bind.h"
#include "base/no_destructor.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"
#include "chrome/browser/ass_webui/ass_webui_controller.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "content/public/browser/web_contents.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/compositor/layer.h"
#include "ui/events/event.h"
#include "ui/events/keycodes/keyboard_codes.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/rounded_corners_f.h"
#include "ui/native_theme/native_theme.h"
#include "ui/views/background.h"
#include "ui/views/border.h"
#include "ui/views/controls/webview/webview.h"
#include "ui/views/focus/focus_manager.h"
#include "ui/views/layout/fill_layout.h"
#include "ui/views/view.h"
#include "ui/views/widget/widget.h"
#include "url/gurl.h"

namespace ass_sidebar {

namespace {

std::unordered_map<BrowserWindowInterface*, std::unique_ptr<AssModalWidget>>&
ActiveModals() {
  static base::NoDestructor<
      std::unordered_map<BrowserWindowInterface*, std::unique_ptr<AssModalWidget>>>
      widgets;
  return *widgets;
}

class ModalScrimView : public views::View {
 public:
  ModalScrimView(AssModalWidget* owner,
                 SkColor scrim_color,
                 int max_card_w,
                 int max_card_h,
                 bool dismiss_on_scrim)
      : owner_(owner),
        max_card_w_(max_card_w),
        max_card_h_(max_card_h),
        dismiss_on_scrim_(dismiss_on_scrim) {
    SetBackground(views::CreateSolidBackground(scrim_color));
  }

  void Layout(PassKey) override {
    if (children().empty()) {
      return;
    }
    views::View* card = children().front();
    const int avail_w = std::max(360, width() - 64);
    const int avail_h = std::max(320, height() - 64);
    const int card_w = std::min(max_card_w_, avail_w);
    const int card_h = std::min(max_card_h_, avail_h);
    const int card_x = (width() - card_w) / 2;
    const int card_y = (height() - card_h) / 2;
    card->SetBounds(card_x, card_y, card_w, card_h);
  }

  bool OnMousePressed(const ui::MouseEvent& event) override {
    if (!dismiss_on_scrim_ || !owner_) {
      return false;
    }
    if (!children().empty()) {
      if (children().front()->bounds().Contains(event.location())) {
        return false;
      }
    }
    owner_->PostDismiss();
    return true;
  }

 private:
  raw_ptr<AssModalWidget> owner_;
  int max_card_w_;
  int max_card_h_;
  bool dismiss_on_scrim_;
};

}  // namespace

void AssModalWidget::ShowForBrowser(BrowserWindowInterface* browser,
                                    views::View* anchor_view,
                                    const std::string& host,
                                    const std::string& query) {
  if (!browser || !anchor_view) {
    return;
  }
  AssPeekWidget::CloseForBrowser(browser);
  auto& map = ActiveModals();
  if (auto it = map.find(browser);
      it != map.end() && it->second && it->second->host() == host &&
      query.empty()) {
    map.erase(it);
    return;
  }
  map.erase(browser);
  map[browser] =
      std::make_unique<AssModalWidget>(browser, anchor_view, host, query);
}

void AssModalWidget::CloseForBrowser(BrowserWindowInterface* browser) {
  if (browser) {
    ActiveModals().erase(browser);
  }
}

bool AssModalWidget::IsOpenForBrowser(BrowserWindowInterface* browser) {
  return browser && ActiveModals().contains(browser);
}

AssModalWidget::AssModalWidget(BrowserWindowInterface* browser,
                               views::View* anchor_view,
                               const std::string& host,
                               const std::string& query)
    : browser_(browser), anchor_view_(anchor_view), host_(host) {
  anchor_observation_.Observe(anchor_view_);
  InitWidget(host, query);
}

AssModalWidget::~AssModalWidget() {
  closing_ = true;
  reveal_helper_.Reset();
  anchor_observation_.Reset();
  if (web_view_) {
    web_view_->SetWebContents(nullptr);
  }
  Observe(nullptr);
  if (widget_) {
    if (views::FocusManager* fm = widget_->GetFocusManager()) {
      fm->UnregisterAccelerators(this);
    }
    widget_observation_.Reset();
    widget_->CloseNow();
    widget_.reset();
  }
}

void AssModalWidget::InitWidget(const std::string& host,
                                const std::string& query) {
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  if (!profile || !anchor_view_ || !anchor_view_->GetWidget()) {
    return;
  }

  widget_ = std::make_unique<views::Widget>();
  views::Widget::InitParams params(
      views::Widget::InitParams::CLIENT_OWNS_WIDGET,
      views::Widget::InitParams::TYPE_POPUP);
  params.parent = anchor_view_->GetWidget()->GetNativeView();
  params.opacity = views::Widget::InitParams::WindowOpacity::kTranslucent;
  params.activatable = views::Widget::InitParams::Activatable::kYes;
  params.shadow_type = views::Widget::InitParams::ShadowType::kNone;
  params.bounds = anchor_view_->GetBoundsInScreen();
  widget_->Init(std::move(params));
  widget_observation_.Observe(widget_.get());

  const bool system_dark =
      ui::NativeTheme::GetInstanceForNativeUi()->preferred_color_scheme() ==
      ui::NativeTheme::PreferredColorScheme::kDark;
  const SidebarPalette palette =
      SidebarPalette::FromPrefsAndTheme(profile->GetPrefs(), system_dark);

  const bool is_welcome = (host == "welcome");
  const bool is_about = (host == "about");
  const bool is_library = (host == "library");
  const int max_w =
      is_about ? 440 : (is_welcome ? 880 : (is_library ? 1060 : 1040));
  const int max_h = is_about ? 480 : (is_welcome ? 640 : 720);
  const SkColor scrim_color = SkColorSetA(palette.ground, 138);
  auto root = std::make_unique<ModalScrimView>(
      this, scrim_color, max_w, max_h, /*dismiss_on_scrim=*/!is_welcome);

  auto card = std::make_unique<views::View>();
  card->SetPaintToLayer();
  card->layer()->SetFillsBoundsOpaquely(false);
  const float card_r = static_cast<float>(std::max(12, palette.radius + 4));
  card->layer()->SetRoundedCornerRadius(gfx::RoundedCornersF(card_r));
  card->layer()->SetIsFastRoundedCorner(true);
  card->SetBackground(views::CreateRoundedRectBackground(palette.page, card_r));
  card->SetBorder(views::CreateRoundedRectBorder(1, card_r, palette.line));

  auto wv = std::make_unique<views::WebView>(profile);
  web_view_ = card->AddChildView(std::move(wv));
  card->SetLayoutManager(std::make_unique<views::FillLayout>());
  root->AddChildView(std::move(card));

  content::WebContents* wc = web_view_->GetWebContents();
  web_delegate_.set_focus_manager(widget_->GetFocusManager());
  wc->SetDelegate(&web_delegate_);
  AssChromeWebDelegate::LockZoom(wc);
  Observe(wc);
  ass_webui::AttachBrowserToChromeWebContents(wc, browser_);
  ass_webui::SetModalCloseCallback(
      wc, base::BindRepeating(&AssModalWidget::PostDismiss,
                              weak_factory_.GetWeakPtr()));

  views::View* root_ptr = widget_->SetContentsView(std::move(root));
  // NativeViewHost creates its native wrapper only after being added to a
  // Widget; set corner radii here so the WebContents CALayer clips cleanly
  // inside card's 1px RoundedRectBorder without overpainting the curved arc.
  if (web_view_->holder()) {
    const float inner_r = std::max(1.0f, card_r - 1.0f);
    web_view_->holder()->SetNativeViewCornerRadii(
        gfx::RoundedCornersF(inner_r));
  }
  SyncBoundsToAnchor();
  widget_->LayoutRootViewIfNecessary();
  reveal_helper_.Prepare(root_ptr, anchor_view_->GetWidget());

  std::string url = "chrome://ass-" + host + "/?modal=1";
  if (!query.empty()) {
    if (query.starts_with("#")) {
      url += query;
    } else if (query.starts_with("?")) {
      url += "&" + query.substr(1);
    } else {
      url += "&" + query;
    }
  }
  web_view_->LoadInitialURL(GURL(url));
  ApplyWebBackground();

  if (views::FocusManager* fm = widget_->GetFocusManager()) {
    fm->RegisterAccelerator(
        ui::Accelerator(ui::VKEY_ESCAPE, ui::EF_NONE),
        ui::AcceleratorManager::kNormalPriority, this);
  }

  widget_->Show();
  widget_->Activate();
  web_view_->RequestFocus();
  wc->Focus();
}

void AssModalWidget::ApplyWebBackground() {
  if (!web_view_) {
    return;
  }
  Profile* profile = browser_ ? browser_->GetProfile() : nullptr;
  const bool system_dark =
      ui::NativeTheme::GetInstanceForNativeUi()->preferred_color_scheme() ==
      ui::NativeTheme::PreferredColorScheme::kDark;
  const SidebarPalette palette = SidebarPalette::FromPrefsAndTheme(
      profile ? profile->GetPrefs() : nullptr, system_dark);
  if (content::WebContents* wc = web_view_->GetWebContents()) {
    AssChromeWebDelegate::LockZoom(wc);
    ApplyWebContentsBackground(wc, palette.page);
  }
}

void AssModalWidget::RenderViewReady() { ApplyWebBackground(); }

void AssModalWidget::DidFinishNavigation(content::NavigationHandle*) {
  ApplyWebBackground();
}

void AssModalWidget::DidFirstVisuallyNonEmptyPaint() {
  reveal_helper_.OnFirstVisualPaint();
}

void AssModalWidget::SyncBoundsToAnchor() {
  if (!widget_ || !anchor_view_) {
    return;
  }
  const gfx::Rect bounds = anchor_view_->GetBoundsInScreen();
  if (!bounds.IsEmpty()) {
    widget_->SetBounds(bounds);
  }
}

void AssModalWidget::PostDismiss() {
  if (closing_) {
    return;
  }
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&AssModalWidget::Dismiss, weak_factory_.GetWeakPtr()));
}

void AssModalWidget::Dismiss() {
  if (closing_) {
    return;
  }
  closing_ = true;
  CloseForBrowser(browser_);
}

void AssModalWidget::OnViewBoundsChanged(views::View*) {
  SyncBoundsToAnchor();
}

void AssModalWidget::OnViewIsDeleting(views::View*) {
  anchor_observation_.Reset();
  anchor_view_ = nullptr;
  PostDismiss();
}

void AssModalWidget::OnWidgetDestroying(views::Widget*) {
  widget_observation_.Reset();
  if (!closing_) {
    PostDismiss();
  }
}

bool AssModalWidget::AcceleratorPressed(const ui::Accelerator& accelerator) {
  if (accelerator.key_code() == ui::VKEY_ESCAPE) {
    PostDismiss();
    return true;
  }
  return false;
}

bool AssModalWidget::CanHandleAccelerators() const {
  return !closing_ && widget_ != nullptr;
}

}  // namespace ass_sidebar
