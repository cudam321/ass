// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#import "chrome/browser/ass_sidebar/ass_peek_mac.h"

#import <AppKit/AppKit.h>

namespace ass_sidebar {

void ActivateFloatingPeekWindowMac(gfx::NativeWindow window) {
  @autoreleasepool {
    NSWindow* nsw = window.GetNativeNSWindow();
    if (!nsw) {
      return;
    }
    [nsw setCollectionBehavior:([nsw collectionBehavior] |
                                NSWindowCollectionBehaviorMoveToActiveSpace |
                                NSWindowCollectionBehaviorFullScreenAuxiliary)];
    [nsw setLevel:NSFloatingWindowLevel];
    // Activate Ass so this floating Peek card acquires key focus without
    // forcing all behind-the-scenes browser windows forward over external apps.
    [NSApp activateIgnoringOtherApps:YES];
    [nsw makeKeyAndOrderFront:nil];
  }
}

}  // namespace ass_sidebar
