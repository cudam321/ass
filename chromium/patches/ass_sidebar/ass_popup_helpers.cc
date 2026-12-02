// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_sidebar/ass_popup_helpers.h"

#include "base/functional/bind.h"
#include "base/time/time.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "ui/compositor/layer.h"
#include "ui/compositor/scoped_layer_animation_settings.h"
#include "ui/gfx/animation/tween.h"
#include "ui/gfx/geometry/transform.h"
#include "ui/gfx/geometry/transform_util.h"
#include "ui/views/view.h"

namespace ass_sidebar {

namespace {
constexpr base::TimeDelta kFallbackRevealDelay = base::Milliseconds(160);
constexpr base::TimeDelta kFadeInDuration = base::Milliseconds(130);
}  // namespace

void ApplyWebContentsBackground(content::WebContents* wc, SkColor color) {
  if (!wc) {
    return;
  }
  wc->SetPageBaseBackgroundColor(color);
  if (content::RenderWidgetHostView* rwhv = wc->GetRenderWidgetHostView()) {
    rwhv->SetBackgroundColor(color);
  }
  if (content::RenderFrameHost* rfh = wc->GetPrimaryMainFrame()) {
    if (content::RenderWidgetHostView* rwhv = rfh->GetView()) {
      rwhv->SetBackgroundColor(color);
    }
  }
}

AssPopupRevealHelper::AssPopupRevealHelper() = default;
AssPopupRevealHelper::~AssPopupRevealHelper() { Reset(); }

void AssPopupRevealHelper::Prepare(views::View* root_view,
                                   views::Widget* parent_widget,
                                   views::View* scale_target) {
  Reset();
  root_view_ = root_view;
  scale_target_ = scale_target;
  if (parent_widget) {
    parent_active_lock_ = parent_widget->LockPaintAsActive();
  }
  if (root_view_) {
    if (!root_view_->layer()) {
      root_view_->SetPaintToLayer();
    }
    root_view_->layer()->SetFillsBoundsOpaquely(false);
    root_view_->layer()->SetOpacity(0.0f);
  }
  if (scale_target_ && scale_target_->layer()) {
    const gfx::Rect bounds = scale_target_->GetLocalBounds();
    if (!bounds.IsEmpty()) {
      scale_target_->layer()->SetTransform(
          gfx::GetScaleTransform(bounds.CenterPoint(), 0.985f));
    }
  }
  fallback_timer_.Start(FROM_HERE, kFallbackRevealDelay,
                        base::BindOnce(&AssPopupRevealHelper::RevealNow,
                                       weak_factory_.GetWeakPtr()));
}

void AssPopupRevealHelper::OnFirstVisualPaint() { RevealNow(); }

void AssPopupRevealHelper::Reset() {
  fallback_timer_.Stop();
  root_view_ = nullptr;
  scale_target_ = nullptr;
  parent_active_lock_.reset();
  revealed_ = false;
}

void AssPopupRevealHelper::RevealNow() {
  fallback_timer_.Stop();
  if (revealed_ || !root_view_ || !root_view_->layer()) {
    return;
  }
  revealed_ = true;
  {
    ui::Layer* layer = root_view_->layer();
    ui::ScopedLayerAnimationSettings settings(layer->GetAnimator());
    settings.SetTransitionDuration(kFadeInDuration);
    settings.SetTweenType(gfx::Tween::FAST_OUT_SLOW_IN);
    layer->SetOpacity(1.0f);
  }
  if (scale_target_ && scale_target_->layer()) {
    ui::Layer* card_layer = scale_target_->layer();
    ui::ScopedLayerAnimationSettings settings(card_layer->GetAnimator());
    settings.SetTransitionDuration(kFadeInDuration);
    settings.SetTweenType(gfx::Tween::FAST_OUT_SLOW_IN);
    card_layer->SetTransform(gfx::Transform());
  }
}

}  // namespace ass_sidebar
