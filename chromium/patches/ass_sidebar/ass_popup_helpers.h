// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#ifndef CHROME_BROWSER_ASS_SIDEBAR_ASS_POPUP_HELPERS_H_
#define CHROME_BROWSER_ASS_SIDEBAR_ASS_POPUP_HELPERS_H_

#include <memory>
#include <optional>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/gfx/geometry/point.h"
#include "ui/views/widget/widget.h"

namespace content {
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

// Sets only the active RenderWidgetHostView backing color without altering
// Blink's default document base canvas color (for external web pages in Peek).
void ApplyWebContentsBackingColor(content::WebContents* wc, SkColor color);

struct RevealConfig {
  raw_ptr<views::View> scale_target = nullptr;
  float initial_scale = 0.96f;
  base::TimeDelta duration = base::Milliseconds(180);
  std::optional<gfx::Point> origin_point = std::nullopt;
  bool instant_reveal = false;
};

// Eliminates window activation flicker and unpainted-surface flashes across
// floating popup widgets (`AssModalWidget`, `AssCommandBarWidget`,
// `AssPopoverWidget`, `AssPeekWidget`):
// 1. Locks parent BrowserWindow `PaintAsActive` so traffic lights & frame do
//    not blip inactive when the popup acquires keyboard focus.
// 2. Starts the root View's layer at opacity 0.0f before `Show()`.
// 3. Reveals cleanly on `DidFirstVisuallyNonEmptyPaint()` (with a bounded
//    safety fallback timer) using strong ease-out motion, or instantly for
//    100+/day keyboard actions (`instant_reveal = true`).
class AssPopupRevealHelper {
 public:
  AssPopupRevealHelper();
  ~AssPopupRevealHelper();

  AssPopupRevealHelper(const AssPopupRevealHelper&) = delete;
  AssPopupRevealHelper& operator=(const AssPopupRevealHelper&) = delete;

  void Prepare(views::View* root_view,
               views::Widget* parent_widget,
               const RevealConfig& config = RevealConfig{});
  void Prepare(views::View* root_view,
               views::Widget* parent_widget,
               views::View* scale_target);
  void OnFirstVisualPaint();
  void Reset();

 private:
  void RevealNow();

  raw_ptr<views::View> root_view_ = nullptr;
  RevealConfig config_;
  std::unique_ptr<views::Widget::PaintAsActiveLock> parent_active_lock_;
  base::OneShotTimer fallback_timer_;
  bool revealed_ = false;
  base::WeakPtrFactory<AssPopupRevealHelper> weak_factory_{this};
};

}  // namespace ass_sidebar

#endif  // CHROME_BROWSER_ASS_SIDEBAR_ASS_POPUP_HELPERS_H_
