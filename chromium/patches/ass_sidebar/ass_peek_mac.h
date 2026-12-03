// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#ifndef CHROME_BROWSER_ASS_SIDEBAR_ASS_PEEK_MAC_H_
#define CHROME_BROWSER_ASS_SIDEBAR_ASS_PEEK_MAC_H_

#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/native_ui_types.h"

namespace ass_sidebar {

// Configures a standalone external-link Peek NSWindow to float on the current
// macOS Desktop Space and acquire key focus WITHOUT raising behind-the-scenes
// main Ass browser windows above external apps.
void ActivateFloatingPeekWindowMac(gfx::NativeWindow window);

// True while the native macOS color picker panel is visible, so `<input type="color">`
// inside floating popovers does not dismiss the popover on focus handoff.
bool IsMacColorPanelVisible();

// Installs or updates a native macOS Liquid Glass (`NSVisualEffectView` with
// behind-window vibrancy + specular hairline border) behind Chromium's
// `ViewsCompositorSuperview` inside a translucent popup/modal NSWindow.
void InstallMacLiquidGlass(gfx::NativeWindow window,
                           const gfx::Rect& dip_rect_in_window,
                           float corner_radius,
                           bool dark);

// Removes any Liquid Glass backdrop installed by `InstallMacLiquidGlass`.
void RemoveMacLiquidGlass(gfx::NativeWindow window);

// Atomically sets or ease-out fades an NSWindow's alphaValue so Liquid Glass,
// drop shadow, Views layers, and hosted WebViews reveal together with zero
// transform clipping on `NativeViewHostMac`.
void SetWindowAlphaMac(gfx::NativeWindow window, float alpha, int duration_ms);

}  // namespace ass_sidebar

#endif  // CHROME_BROWSER_ASS_SIDEBAR_ASS_PEEK_MAC_H_
