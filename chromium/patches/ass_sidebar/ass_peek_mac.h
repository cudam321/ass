// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#ifndef CHROME_BROWSER_ASS_SIDEBAR_ASS_PEEK_MAC_H_
#define CHROME_BROWSER_ASS_SIDEBAR_ASS_PEEK_MAC_H_

#include "ui/gfx/native_ui_types.h"

namespace ass_sidebar {

// Configures a standalone external-link Peek NSWindow to float on the current
// macOS Desktop Space and acquire key focus WITHOUT raising behind-the-scenes
// main Ass browser windows above external apps.
void ActivateFloatingPeekWindowMac(gfx::NativeWindow window);

}  // namespace ass_sidebar

#endif  // CHROME_BROWSER_ASS_SIDEBAR_ASS_PEEK_MAC_H_
