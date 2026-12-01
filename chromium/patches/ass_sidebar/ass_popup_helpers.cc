// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#include "chrome/browser/ass_sidebar/ass_popup_helpers.h"

#include <cmath>

#include "base/functional/bind.h"
#include "base/time/time.h"
#include "base/values.h"
#include "chrome/browser/ass_webui/ass_webui_controller.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/render_widget_host.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "third_party/blink/public/common/input/web_input_event.h"
#include "third_party/blink/public/common/input/web_mouse_wheel_event.h"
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

namespace {

const char* WheelPhaseToString(blink::WebMouseWheelEvent::Phase phase) {
  switch (phase) {
    case blink::WebMouseWheelEvent::kPhaseBegan:
      return "began";
    case blink::WebMouseWheelEvent::kPhaseStationary:
      return "stationary";
    case blink::WebMouseWheelEvent::kPhaseChanged:
      return "changed";
    case blink::WebMouseWheelEvent::kPhaseEnded:
      return "ended";
    case blink::WebMouseWheelEvent::kPhaseCancelled:
      return "cancelled";
    case blink::WebMouseWheelEvent::kPhaseMayBegin:
      return "may_begin";
    case blink::WebMouseWheelEvent::kPhaseBlocked:
      return "blocked";
    case blink::WebMouseWheelEvent::kPhaseNone:
    default:
      return "none";
  }
}

}  // namespace

AssWheelPhaseObserver::AssWheelPhaseObserver(content::WebContents* web_contents)
    : content::WebContentsObserver(web_contents) {
  AttachToCurrentHost();
}

AssWheelPhaseObserver::~AssWheelPhaseObserver() { DetachFromHost(); }

void AssWheelPhaseObserver::RenderViewReady() { AttachToCurrentHost(); }

void AssWheelPhaseObserver::RenderFrameHostChanged(
    content::RenderFrameHost* old_host,
    content::RenderFrameHost* new_host) {
  AttachToCurrentHost();
}

void AssWheelPhaseObserver::WebContentsDestroyed() {
  DetachFromHost();
  Observe(nullptr);
}

void AssWheelPhaseObserver::RenderWidgetHostDestroyed(
    content::RenderWidgetHost* host) {
  if (host == observed_host_) {
    observed_host_->RemoveInputEventObserver(this);
    observed_host_->RemoveObserver(this);
    observed_host_ = nullptr;
    horizontal_active_ = false;
  }
}

void AssWheelPhaseObserver::AttachToCurrentHost() {
  content::RenderWidgetHost* host = nullptr;
  if (web_contents()) {
    if (content::RenderFrameHost* rfh = web_contents()->GetPrimaryMainFrame()) {
      host = rfh->GetRenderWidgetHost();
    }
  }
  if (host == observed_host_) {
    return;
  }
  DetachFromHost();
  if (host) {
    observed_host_ = host;
    observed_host_->AddInputEventObserver(this);
    observed_host_->AddObserver(this);
  }
}

void AssWheelPhaseObserver::DetachFromHost() {
  if (observed_host_) {
    observed_host_->RemoveInputEventObserver(this);
    observed_host_->RemoveObserver(this);
    observed_host_ = nullptr;
  }
  horizontal_active_ = false;
}

void AssWheelPhaseObserver::OnInputEvent(const content::RenderWidgetHost&,
                                         const blink::WebInputEvent& event,
                                         InputEventSource) {
  if (!web_contents() ||
      event.GetType() != blink::WebInputEvent::Type::kMouseWheel) {
    return;
  }
  const auto& wheel = static_cast<const blink::WebMouseWheelEvent&>(event);
  // Only forward genuine OS trackpad phases; Chromium's MouseWheelPhaseHandler
  // marks discrete mouse-wheel / synthetic events with `has_synthetic_phase`,
  // which are handled by the latched DOM wheel fallback.
  if (wheel.has_synthetic_phase ||
      (wheel.phase == blink::WebMouseWheelEvent::kPhaseNone &&
       wheel.momentum_phase == blink::WebMouseWheelEvent::kPhaseNone)) {
    return;
  }

  // Blink/DOM WheelEvent deltas have opposite sign to WebMouseWheelEvent.
  const double dx = -static_cast<double>(wheel.delta_x);
  const double dy = -static_cast<double>(wheel.delta_y);
  const bool is_boundary =
      wheel.phase == blink::WebMouseWheelEvent::kPhaseBegan ||
      wheel.phase == blink::WebMouseWheelEvent::kPhaseEnded ||
      wheel.phase == blink::WebMouseWheelEvent::kPhaseCancelled ||
      wheel.phase == blink::WebMouseWheelEvent::kPhaseMayBegin ||
      wheel.momentum_phase == blink::WebMouseWheelEvent::kPhaseBegan ||
      wheel.momentum_phase == blink::WebMouseWheelEvent::kPhaseEnded ||
      wheel.momentum_phase == blink::WebMouseWheelEvent::kPhaseCancelled;

  if (wheel.phase == blink::WebMouseWheelEvent::kPhaseBegan ||
      wheel.phase == blink::WebMouseWheelEvent::kPhaseMayBegin) {
    horizontal_active_ = std::abs(dx) >= 0.25 && std::abs(dx) >= std::abs(dy) * 0.5;
  } else if (wheel.phase == blink::WebMouseWheelEvent::kPhaseChanged &&
             std::abs(dx) >= 0.5 && std::abs(dx) >= std::abs(dy) * 0.6) {
    horizontal_active_ = true;
  }

  const bool send_event =
      is_boundary || horizontal_active_ || std::abs(dx) >= 0.25;

  if (wheel.phase == blink::WebMouseWheelEvent::kPhaseEnded ||
      wheel.phase == blink::WebMouseWheelEvent::kPhaseCancelled) {
    horizontal_active_ = false;
  }

  if (!send_event) {
    return;
  }

  base::DictValue dict;
  dict.Set("phase", WheelPhaseToString(wheel.phase));
  dict.Set("momentumPhase", WheelPhaseToString(wheel.momentum_phase));
  dict.Set("dx", dx);
  dict.Set("dy", dy);
  dict.Set("x", static_cast<double>(wheel.PositionInWidget().x()));
  dict.Set("y", static_cast<double>(wheel.PositionInWidget().y()));
  dict.Set("ts", wheel.TimeStamp().since_origin().InMillisecondsF());
  dict.Set("precise",
           wheel.delta_units == ui::ScrollGranularity::kScrollByPrecisePixel);
  ass_webui::NotifyWheelPhase(web_contents(), dict);
}

}  // namespace ass_sidebar
