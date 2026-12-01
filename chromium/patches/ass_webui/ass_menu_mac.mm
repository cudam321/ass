// Copyright 2026 Ass Browser Authors. Use of this source code is governed by a
// BSD-3-Clause license that can be found in the LICENSE file.

#import "chrome/browser/ass_webui/ass_menu_mac.h"

#import <AppKit/AppKit.h>

#include <utility>

#include "base/strings/sys_string_conversions.h"

namespace ass_webui {
namespace {

base::DictValue SnapshotMenuItem(NSMenuItem* item) {
  base::DictValue dict;
  dict.Set("title", item.title ? base::SysNSStringToUTF8(item.title) : "");
  dict.Set("tag", static_cast<int>(item.tag));
  dict.Set("hidden", static_cast<bool>(item.isHidden));
  dict.Set("enabled", static_cast<bool>(item.isEnabled));
  dict.Set("isSeparator", static_cast<bool>(item.isSeparatorItem));
  dict.Set("keyEquivalent",
           item.keyEquivalent ? base::SysNSStringToUTF8(item.keyEquivalent)
                              : "");
  if (item.hasSubmenu && item.submenu) {
    base::ListValue children;
    for (NSMenuItem* sub in item.submenu.itemArray) {
      children.Append(SnapshotMenuItem(sub));
    }
    dict.Set("submenu", std::move(children));
  }
  return dict;
}

}  // namespace

base::ListValue SnapshotMacMainMenu() {
  base::ListValue out;
  @autoreleasepool {
    NSMenu* main_menu = [NSApp mainMenu];
    if (!main_menu) {
      return out;
    }
    for (NSMenuItem* item in main_menu.itemArray) {
      out.Append(SnapshotMenuItem(item));
    }
  }
  return out;
}

}  // namespace ass_webui
