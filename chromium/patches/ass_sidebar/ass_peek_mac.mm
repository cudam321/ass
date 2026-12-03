// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#import "chrome/browser/ass_sidebar/ass_peek_mac.h"

#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>

namespace ass_sidebar {

namespace {
NSString* const kAssGlassViewIdentifier = @"dev.ass.browser.LiquidGlassView";
}  // namespace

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

bool IsMacColorPanelVisible() {
  @autoreleasepool {
    return [NSColorPanel sharedColorPanelExists] &&
           [[NSColorPanel sharedColorPanel] isVisible];
  }
}

void InstallMacLiquidGlass(gfx::NativeWindow window,
                           const gfx::Rect& dip_rect_in_window,
                           float corner_radius,
                           bool dark) {
  @autoreleasepool {
    NSWindow* nsw = window.GetNativeNSWindow();
    if (!nsw) {
      return;
    }
    NSView* content = [nsw contentView];
    if (!content) {
      return;
    }
    [nsw setOpaque:NO];
    [nsw setBackgroundColor:[NSColor clearColor]];

    NSVisualEffectView* glass = nil;
    for (NSView* sub in [content subviews]) {
      if ([sub isKindOfClass:[NSVisualEffectView class]] &&
          [sub.identifier isEqualToString:kAssGlassViewIdentifier]) {
        glass = static_cast<NSVisualEffectView*>(sub);
        break;
      }
    }
    if (!glass) {
      glass = [[NSVisualEffectView alloc] initWithFrame:NSZeroRect];
      glass.identifier = kAssGlassViewIdentifier;
      glass.blendingMode = NSVisualEffectBlendingModeBehindWindow;
      glass.state = NSVisualEffectStateActive;
      glass.wantsLayer = YES;
      [content addSubview:glass positioned:NSWindowBelow relativeTo:nil];
    }

    const NSRect content_bounds = [content bounds];
    CGFloat x = static_cast<CGFloat>(dip_rect_in_window.x());
    CGFloat w = static_cast<CGFloat>(dip_rect_in_window.width());
    CGFloat h = static_cast<CGFloat>(dip_rect_in_window.height());
    CGFloat y = [content isFlipped]
                    ? static_cast<CGFloat>(dip_rect_in_window.y())
                    : (content_bounds.size.height -
                       static_cast<CGFloat>(dip_rect_in_window.y()) - h);
    if (w <= 0 || h <= 0) {
      glass.frame = content_bounds;
      glass.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    } else {
      glass.frame = NSMakeRect(x, y, w, h);
      if (x == 0 && y == 0 && w == content_bounds.size.width &&
          h == content_bounds.size.height) {
        glass.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
      } else {
        glass.autoresizingMask = NSViewNotSizable;
      }
    }

    glass.material =
        dark ? NSVisualEffectMaterialHUDWindow : NSVisualEffectMaterialPopover;
    glass.appearance = [NSAppearance
        appearanceNamed:(dark ? NSAppearanceNameVibrantDark
                              : NSAppearanceNameVibrantLight)];
    glass.state = NSVisualEffectStateActive;
    glass.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    glass.wantsLayer = YES;
    if (CALayer* layer = glass.layer) {
      layer.cornerRadius = static_cast<CGFloat>(corner_radius);
      layer.masksToBounds = YES;
      layer.borderWidth = 1.0;
      layer.borderColor =
          dark ? [[NSColor colorWithWhite:1.0 alpha:0.18] CGColor]
               : [[NSColor colorWithWhite:0.0 alpha:0.09] CGColor];
    }
  }
}

void RemoveMacLiquidGlass(gfx::NativeWindow window) {
  @autoreleasepool {
    NSWindow* nsw = window.GetNativeNSWindow();
    if (!nsw) {
      return;
    }
    NSView* content = [nsw contentView];
    if (!content) {
      return;
    }
    for (NSView* sub in [[content subviews] copy]) {
      if ([sub.identifier isEqualToString:kAssGlassViewIdentifier]) {
        [sub removeFromSuperview];
      }
    }
  }
}

void SetWindowAlphaMac(gfx::NativeWindow window, float alpha, int duration_ms) {
  @autoreleasepool {
    NSWindow* nsw = window.GetNativeNSWindow();
    if (!nsw) {
      return;
    }
    const CGFloat clamped =
        static_cast<CGFloat>(alpha < 0.0f ? 0.0f : (alpha > 1.0f ? 1.0f : alpha));
    if (duration_ms <= 0) {
      [nsw setAlphaValue:clamped];
      return;
    }
    [NSAnimationContext
        runAnimationGroup:^(NSAnimationContext* ctx) {
          ctx.duration = static_cast<NSTimeInterval>(duration_ms) / 1000.0;
          ctx.timingFunction =
              [CAMediaTimingFunction functionWithControlPoints:0.23f
                                                              :1.0f
                                                              :0.32f
                                                              :1.0f];
          [[nsw animator] setAlphaValue:clamped];
        }
        completionHandler:nil];
  }
}

}  // namespace ass_sidebar
