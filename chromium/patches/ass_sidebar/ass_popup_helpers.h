// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#ifndef CHROME_BROWSER_ASS_SIDEBAR_ASS_POPUP_HELPERS_H_
#define CHROME_BROWSER_ASS_SIDEBAR_ASS_POPUP_HELPERS_H_

#include <memory>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/timer/timer.h"
#include "content/public/browser/render_widget_host.h"
#include "content/public/browser/render_widget_host_observer.h"
#include "content/public/browser/web_contents_observer.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/views/widget/widget.h"

namespace content {
class RenderFrameHost;
class WebContents;
}

namespace views {
class View;
}

namespace ass_sidebar {

// Sets both the page base background color and active RenderWidgetHostView
// backing store color so zero unpainted white frames ever flash before first
// CSS/JS paint.
void ApplyWebContentsBackground(content::WebContents* wc, SkColor color);

// Eliminates window activation flicker and unpainted-surface flashes across
// floating popup widgets (`AssModalWidget`, `AssCommandBarWidget`,
// `AssPopoverWidget`, `AssPeekWidget`):
// 1. Locks parent BrowserWindow `PaintAsActive` so traffic lights & frame do
//    not blip inactive when the popup acquires keyboard focus.
// 2. Starts the root View's layer at opacity 0.0f before `Show()`.
// 3. Fades smoothly to 1.0f on `DidFirstVisuallyNonEmptyPaint()` (with a
//    bounded safety fallback timer).
class AssPopupRevealHelper {
 public:
  AssPopupRevealHelper();
  ~AssPopupRevealHelper();

  AssPopupRevealHelper(const AssPopupRevealHelper&) = delete;
  AssPopupRevealHelper& operator=(const AssPopupRevealHelper&) = delete;

  void Prepare(views::View* root_view,
               views::Widget* parent_widget,
               views::View* scale_target = nullptr);
  void OnFirstVisualPaint();
  void Reset();

 private:
  void RevealNow();

  raw_ptr<views::View> root_view_ = nullptr;
  raw_ptr<views::View> scale_target_ = nullptr;
  std::unique_ptr<views::Widget::PaintAsActiveLock> parent_active_lock_;
  base::OneShotTimer fallback_timer_;
  bool revealed_ = false;
  base::WeakPtrFactory<AssPopupRevealHelper> weak_factory_{this};
};

// Observes native Chromium `blink::WebMouseWheelEvent` phases (`phase` vs
// `momentum_phase`) on a WebUI `WebContents` and forwards real macOS trackpad
// gesture lifecycle events to JS (`ass-wheel-phase`), enabling true 1:1
// finger-tracked Space scrubbing and bidirectional Library swipe without
// momentum bleed or timer hacks.
class AssWheelPhaseObserver
    : public content::WebContentsObserver,
      public content::RenderWidgetHost::InputEventObserver,
      public content::RenderWidgetHostObserver {
 public:
  explicit AssWheelPhaseObserver(content::WebContents* web_contents);
  ~AssWheelPhaseObserver() override;

  AssWheelPhaseObserver(const AssWheelPhaseObserver&) = delete;
  AssWheelPhaseObserver& operator=(const AssWheelPhaseObserver&) = delete;

  // content::WebContentsObserver:
  void RenderViewReady() override;
  void RenderFrameHostChanged(content::RenderFrameHost* old_host,
                              content::RenderFrameHost* new_host) override;
  void WebContentsDestroyed() override;

  // content::RenderWidgetHost::InputEventObserver:
  void OnInputEvent(const content::RenderWidgetHost& host,
                    const blink::WebInputEvent& event,
                    InputEventSource source) override;

  // content::RenderWidgetHostObserver:
  void RenderWidgetHostDestroyed(content::RenderWidgetHost* host) override;

 private:
  void AttachToCurrentHost();
  void DetachFromHost();

  raw_ptr<content::RenderWidgetHost> observed_host_ = nullptr;
  bool horizontal_active_ = false;
};

}  // namespace ass_sidebar

#endif  // CHROME_BROWSER_ASS_SIDEBAR_ASS_POPUP_HELPERS_H_
