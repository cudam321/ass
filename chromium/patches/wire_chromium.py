#!/usr/bin/env python3
"""Idempotent Chromium 156 wiring script for ass (Card #142).

Wires branding (`ass`, `dev.ass.browser`, `Ass.icns`), `ass://` URL scheme +
WebUI controller/URL rewriter, ProfileKeyedService (`AssAgentServiceFactory`),
profile prefs, and `AssSidebarView` into a checked-out Chromium 156 `src/` tree.

Usage:
  python3 chromium/patches/wire_chromium.py /path/to/chromium/src
"""

import os
import re
import shutil
import sys


def brand_grd_to_ass(path: str) -> None:
    """Replace user-facing `Chromium` brand text in GRD/GRDP message bodies with lowercase `ass`."""
    if not os.path.isfile(path):
        return
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    marker = "<!-- Ass: lowercase ass branding -->"
    if marker in text:
        return
    msg_re = re.compile(r"(<message\b[^>]*>)(.*?)(</message>)", re.DOTALL)

    def _rew_body(body: str) -> str:
        # Preserve ChromiumOS, Chrome/Chromium Authors legal attribution if needed,
        # and Chromedriver; rewrite user-facing product mentions to lowercase `ass`.
        out = re.sub(r"\bChromium\b(?!OS|\s+Authors)", "ass", body)
        return out

    updated = msg_re.sub(lambda m: m.group(1) + _rew_body(m.group(2)) + m.group(3), text)
    if updated.lstrip().startswith("<?xml"):
        idx = updated.find("?>")
        if idx != -1:
            updated = updated[: idx + 2] + "\n" + marker + updated[idx + 2 :]
        else:
            updated = marker + "\n" + updated
    else:
        updated = marker + "\n" + updated
    with open(path, "w", encoding="utf-8") as f:
        f.write(updated)


def patch_once(path: str, marker: str | tuple[str, ...], target: str, replacement: str) -> None:
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    markers = (marker,) if isinstance(marker, str) else marker
    if any(m in text for m in markers):
        return
    if target not in text:
        raise RuntimeError(f"anchor not found in {path}: {target!r}")
    updated = text.replace(target, replacement, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(updated)


def patch_variants(
    path: str,
    final_marker: str | tuple[str, ...],
    variants: list[tuple[str, str]],
) -> None:
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    markers = (final_marker,) if isinstance(final_marker, str) else final_marker
    if any(m in text for m in markers):
        return
    for target, replacement in variants:
        if target in text:
            updated = text.replace(target, replacement, 1)
            with open(path, "w", encoding="utf-8") as f:
                f.write(updated)
            return
    raise RuntimeError(f"none of {len(variants)} anchors matched in {path}: {variants[0][0][:120]!r}")


def main() -> None:
    if len(sys.argv) != 2:
        print("Usage: wire_chromium.py /path/to/chromium/src", file=sys.stderr)
        sys.exit(2)

    src = os.path.abspath(sys.argv[1])
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    if not os.path.isdir(os.path.join(src, "chrome", "browser")):
        raise RuntimeError(f"not a Chromium src checkout: {src}")

    # 1. Branding & App Icon (`ass`, `dev.ass.browser`).
    branding_path = os.path.join(src, "chrome", "app", "theme", "chromium", "BRANDING")
    branding = (
        "COMPANY_FULLNAME=ass\n"
        "COMPANY_SHORTNAME=ass\n"
        "PRODUCT_FULLNAME=ass\n"
        "PRODUCT_SHORTNAME=ass\n"
        "PRODUCT_INSTALLER_FULLNAME=ass\n"
        "PRODUCT_INSTALLER_SHORTNAME=ass\n"
        "COPYRIGHT=Copyright @LASTCHANGE_YEAR@ ass Authors. All rights reserved.\n"
        "MAC_BUNDLE_ID=dev.ass.browser\n"
        "MAC_CREATOR_CODE=AssB\n"
        "MAC_TEAM_ID=\n"
    )
    with open(branding_path, "w", encoding="utf-8") as f:
        f.write(branding)

    icns_src = os.path.join(repo_root, "resources", "mac", "Ass.icns")
    icns_dst = os.path.join(src, "chrome", "app", "theme", "chromium", "mac", "app.icns")
    if os.path.isfile(icns_src):
        shutil.copy2(icns_src, icns_dst)

    car_src = os.path.join(repo_root, "resources", "mac", "Assets.car")
    car_dst = os.path.join(src, "chrome", "app", "theme", "chromium", "mac", "Assets.car")
    if os.path.isfile(car_src):
        shutil.copy2(car_src, car_dst)

    # Isolate ass's user data dir to `~/Library/Application Support/ass` instead of
    # unbranded Chromium's default `~/Library/Application Support/Chromium`.
    app_info_plist = os.path.join(src, "chrome", "app", "app-Info.plist")
    if os.path.isfile(app_info_plist):
        patch_once(
            app_info_plist,
            "<key>CrProductDirName</key>",
            "\t<key>CFBundleName</key>\n\t<string>${CHROMIUM_SHORT_NAME}</string>",
            "\t<key>CFBundleName</key>\n\t<string>${CHROMIUM_SHORT_NAME}</string>\n\t<key>CrProductDirName</key>\n\t<string>ass</string>",
        )
        patch_once(
            app_info_plist,
            "<key>CrProductDirName</key>\n\t<string>ass</string>",
            "<key>CrProductDirName</key>\n\t<string>Ass</string>",
            "<key>CrProductDirName</key>\n\t<string>ass</string>",
        )
        for old_str, new_str in (
            ("<string>Chromium Extension</string>", "<string>ass Extension</string>"),
            ("<string>Chromium Shortcut</string>", "<string>ass Shortcut</string>"),
            ("<string>org.chromium.extension</string>", "<string>dev.ass.browser.extension</string>"),
            ("<string>org.chromium.shortcut</string>", "<string>dev.ass.browser.shortcut</string>"),
        ):
            with open(app_info_plist, "r", encoding="utf-8") as f:
                plist_text = f.read()
            if old_str in plist_text:
                with open(app_info_plist, "w", encoding="utf-8") as f:
                    f.write(plist_text.replace(old_str, new_str))

    # 2. Register `ass` standard + secure URL scheme in ChromeContentClient.
    content_client = os.path.join(src, "chrome", "common", "chrome_content_client.cc")
    patch_once(
        content_client,
        '"ass",',
        "    chrome::kChromeNativeScheme,        chrome::kChromeSearchScheme,",
        '    "ass",                            chrome::kChromeNativeScheme,\n    chrome::kChromeSearchScheme,',
    )
    patch_once(
        content_client,
        'schemes->secure_schemes.push_back("ass");',
        "  schemes->secure_schemes.push_back(chrome::kChromeSearchScheme);",
        '  schemes->secure_schemes.push_back("ass");\n  schemes->secure_schemes.push_back(chrome::kChromeSearchScheme);',
    )
    patch_once(
        content_client,
        'schemes->no_access_schemes.push_back("ass");',
        "  schemes->no_access_schemes.push_back(chrome::kChromeNativeScheme);",
        '  schemes->no_access_schemes.push_back("ass");\n  schemes->no_access_schemes.push_back(chrome::kChromeNativeScheme);',
    )

    # 2b. Mark `ass` as a browser-handled protocol in ProfileIOData so
    # ChildProcessSecurityPolicyImpl::CanRequestURL blocks untrusted web
    # renderers from navigating to or framing `ass://*` URLs (matching `chrome://`).
    profile_io_data = os.path.join(src, "chrome", "browser", "profiles", "profile_io_data.cc")
    patch_once(
        profile_io_data,
        '"ass",',
        "      content::kChromeUIScheme,\n      content::kChromeUIUntrustedScheme,",
        '      "ass",\n      content::kChromeUIScheme,\n      content::kChromeUIUntrustedScheme,',
    )

    # 2c. Strip dangerous release command-line switches at earliest startup in
    # ChromeMainDelegate::BasicStartupComplete before Chromium consumes them.
    main_delegate = os.path.join(src, "chrome", "app", "chrome_main_delegate.cc")
    patch_once(
        main_delegate,
        '#include "base/environment.h"',
        '#include "base/command_line.h"',
        '#include <string_view>\n\n#include "base/command_line.h"\n#include "base/environment.h"',
    )
    patch_once(
        main_delegate,
        "Ass release switch sanitization",
        """std::optional<int> ChromeMainDelegate::BasicStartupComplete() {
#if BUILDFLAG(IS_CHROMEOS)
  ash::BootTimesRecorder::Get()->SaveChromeMainStats();
#endif""",
        """std::optional<int> ChromeMainDelegate::BasicStartupComplete() {
#if BUILDFLAG(IS_CHROMEOS)
  ash::BootTimesRecorder::Get()->SaveChromeMainStats();
#endif

  // Ass release switch sanitization: strip dangerous security-weakening flags
  // before Chromium initializes.
  if (auto* ass_cmd = base::CommandLine::ForCurrentProcess()) {
    for (std::string_view sw : {
             "no-sandbox",
             "disable-web-security",
             "disable-site-isolation-trials",
             "allow-running-insecure-content",
             "ignore-certificate-errors",
             "disable-gpu-sandbox",
             "load-extension",
             "disable-extensions-except",
             "js-flags",
             "renderer-cmd-prefix",
             "utility-cmd-prefix",
             "gpu-launcher",
         }) {
      ass_cmd->RemoveSwitch(sw);
    }
    auto ass_env = base::Environment::Create();
    const bool ass_allow_remote_debug =
        ass_env->GetVar("ASS_ALLOW_REMOTE_DEBUG").value_or("") == "1" ||
        ass_env->GetVar("ASS_TEST_WINDOW").value_or("") == "invisible";
    if (!ass_allow_remote_debug) {
      ass_cmd->RemoveSwitch("remote-debugging-port");
      ass_cmd->RemoveSwitch("remote-debugging-pipe");
      ass_cmd->RemoveSwitch("remote-allow-origins");
    }
  }""",
    )

    # 3. GN dependencies (cycle-free modular targets).
    patch_once(
        os.path.join(src, "chrome", "browser", "BUILD.gn"),
        '"//chrome/browser/ass_webui",',
        '    "//chrome/browser/themes",\n',
        '    "//chrome/browser/ass_agent",\n    "//chrome/browser/ass_sidebar",\n    "//chrome/browser/ass_webui",\n    "//chrome/browser/themes",\n',
    )
    patch_once(
        os.path.join(src, "chrome", "browser", "BUILD.gn"),
        '"//chrome/browser/ass_sidebar",',
        '    "//chrome/browser/ass_webui",\n',
        '    "//chrome/browser/ass_sidebar",\n    "//chrome/browser/ass_webui",\n',
    )
    patch_once(
        os.path.join(src, "chrome", "browser", "prefs", "BUILD.gn"),
        '"//chrome/browser/ass_webui",',
        '    "//chrome/browser/accessibility",\n',
        '    "//chrome/browser/accessibility",\n    "//chrome/browser/ass_sidebar",\n    "//chrome/browser/ass_webui",\n',
    )
    patch_once(
        os.path.join(src, "chrome", "browser", "profiles", "BUILD.gn"),
        '"//chrome/browser/ass_agent",',
        '    "//chrome/browser/accessibility",\n',
        '    "//chrome/browser/accessibility",\n    "//chrome/browser/ass_agent",\n',
    )
    patch_once(
        os.path.join(src, "chrome", "browser", "ui", "BUILD.gn"),
        '"//chrome/browser/ass_webui",',
        '    "//chrome/browser/themes",\n',
        '    "//chrome/browser/ass_agent",\n    "//chrome/browser/ass_sidebar",\n    "//chrome/browser/ass_webui",\n    "//chrome/browser/themes",\n',
    )

    # 4. Register AssWebUIControllerFactory & Profile StoragePartition resolver
    # in ChromeBrowserMainParts.
    browser_main = os.path.join(src, "chrome", "browser", "chrome_browser_main.cc")
    patch_once(
        browser_main,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/ui/webui/chrome_web_ui_controller_factory.h"',
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"\n#include "chrome/browser/ui/navigator/browser_navigator.h"\n#include "chrome/browser/ui/webui/chrome_web_ui_controller_factory.h"',
    )
    patch_once(
        browser_main,
        "ass_webui::AssWebUIControllerFactory::GetInstance()",
        "  content::WebUIControllerFactory::RegisterFactory(\n      ChromeWebUIControllerFactory::GetInstance());",
        "  SetAssNavigationSiteInstanceResolver(\n      &ass_webui::ResolveSiteInstanceForAssNavigation);\n  content::WebUIControllerFactory::RegisterFactory(\n      ass_webui::AssWebUIControllerFactory::GetInstance());\n  content::WebUIControllerFactory::RegisterFactory(\n      ChromeWebUIControllerFactory::GetInstance());",
    )

    # 4b. Route new-tab navigations through Ass Space Profile StoragePartition.
    nav_h = os.path.join(src, "chrome", "browser", "ui", "navigator", "browser_navigator.h")
    patch_once(
        nav_h,
        "SetAssNavigationSiteInstanceResolver",
        '#include "base/memory/weak_ptr.h"',
        '#include "base/memory/scoped_refptr.h"\n#include "base/memory/weak_ptr.h"',
    )
    patch_once(
        nav_h,
        "AssNavigationSiteInstanceResolverFn",
        "struct NavigateParams;",
        """class BrowserWindowInterface;
class GURL;
namespace content {
class SiteInstance;
class WebContents;
}

using AssNavigationSiteInstanceResolverFn =
    scoped_refptr<content::SiteInstance> (*)(BrowserWindowInterface*,
                                             content::WebContents*,
                                             const GURL&);
void SetAssNavigationSiteInstanceResolver(
    AssNavigationSiteInstanceResolverFn resolver);

struct NavigateParams;""",
    )
    nav_cc = os.path.join(src, "chrome", "browser", "ui", "navigator", "browser_navigator.cc")
    patch_once(
        nav_cc,
        "g_ass_site_instance_resolver",
        "namespace {",
        """namespace {

AssNavigationSiteInstanceResolverFn g_ass_site_instance_resolver = nullptr;""",
    )
    patch_once(
        nav_cc,
        "void SetAssNavigationSiteInstanceResolver(",
        "base::WeakPtr<content::NavigationHandle> Navigate(NavigateParams* params) {",
        """void SetAssNavigationSiteInstanceResolver(
    AssNavigationSiteInstanceResolverFn resolver) {
  g_ass_site_instance_resolver = resolver;
}

base::WeakPtr<content::NavigationHandle> Navigate(NavigateParams* params) {""",
    )
    patch_once(
        nav_cc,
        "g_ass_site_instance_resolver(",
        """  scoped_refptr<content::SiteInstance> initial_site_instance_for_new_contents =
      params.opener ? params.opener->GetSiteInstance()
                    : tab_util::GetSiteInstanceForNewTab(
                          params.browser->GetProfile(), url);""",
        """  scoped_refptr<content::SiteInstance> initial_site_instance_for_new_contents =
      params.opener ? params.opener->GetSiteInstance() : nullptr;
  if (!initial_site_instance_for_new_contents && g_ass_site_instance_resolver) {
    initial_site_instance_for_new_contents = g_ass_site_instance_resolver(
        params.browser, params.source_contents.get(), url);
  }
  if (!initial_site_instance_for_new_contents) {
    initial_site_instance_for_new_contents =
        tab_util::GetSiteInstanceForNewTab(params.browser->GetProfile(), url);
  }""",
    )

    # 5. Register ass:// <-> chrome://ass-* & chrome://newtab -> ass://start URL handler.
    browser_client = os.path.join(src, "chrome", "browser", "chrome_content_browser_client.cc")
    patch_once(
        browser_client,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/chrome_content_browser_client.h"',
        '#include "chrome/browser/chrome_content_browser_client.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        browser_client,
        '#include "chrome/browser/ass_webui/ass_shield_throttle.h"',
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"\n#include "chrome/browser/ass_webui/ass_shield_throttle.h"',
    )
    patch_once(
        browser_client,
        "AssWebUIController::HandleAssURLRewrite",
        "  handler->AddHandlerPair(&HandleNewTabPageLocationOverride,\n                          BrowserURLHandler::null_handler());",
        "  handler->AddHandlerPair(&ass_webui::AssWebUIController::HandleAssURLRewrite,\n                          &ass_webui::AssWebUIController::HandleAssURLReverse);\n  handler->AddHandlerPair(&HandleNewTabPageLocationOverride,\n                          BrowserURLHandler::null_handler());",
    )
    patch_once(
        browser_client,
        "ass_webui::AssShieldThrottle::MaybeCreate(",
        """  if (auto glic_throttle = glic::GlicURLLoaderThrottle::MaybeCreate(
          browser_context, wc_getter, frame_tree_node_id, request)) {
    result.push_back(std::move(glic_throttle));
  }

  return result;
}""",
        """  if (auto glic_throttle = glic::GlicURLLoaderThrottle::MaybeCreate(
          browser_context, wc_getter, frame_tree_node_id, request)) {
    result.push_back(std::move(glic_throttle));
  }

  if (auto ass_shield_throttle = ass_webui::AssShieldThrottle::MaybeCreate(
          browser_context, wc_getter, frame_tree_node_id, request)) {
    result.push_back(std::move(ass_shield_throttle));
  }

  return result;
}""",
    )
    patch_once(
        browser_client,
        "ass_webui::AssShieldThrottle::MaybeCreateForKeepAlive(",
        """  if (auto contextual_tasks_throttle =
          contextual_tasks::ContextualTasksURLLoaderThrottle::MaybeCreate(
              profile, /*wc_getter=*/{})) {
    result.push_back(std::move(contextual_tasks_throttle));
  }

  return result;
}""",
        """  if (auto contextual_tasks_throttle =
          contextual_tasks::ContextualTasksURLLoaderThrottle::MaybeCreate(
              profile, /*wc_getter=*/{})) {
    result.push_back(std::move(contextual_tasks_throttle));
  }

  if (auto ass_shield_throttle =
          ass_webui::AssShieldThrottle::MaybeCreateForKeepAlive(
              browser_context, frame_tree_node_id)) {
    result.push_back(std::move(ass_shield_throttle));
  }

  return result;
}""",
    )
    patch_once(
        browser_client,
        "ass_webui::AssShieldProxyingURLLoaderFactory::MaybeProxyRequest(",
        """  if (type == URLLoaderFactoryType::kDocumentSubResource) {
    glic::GlicSubresourceProxyingURLLoaderFactory::MaybeProxyRequest(
        frame, factory_builder);
  }

  MaybeSetTargetNetwork(GetBoundNetworkFromRenderFrameHost(frame),""",
        """  if (type == URLLoaderFactoryType::kDocumentSubResource) {
    glic::GlicSubresourceProxyingURLLoaderFactory::MaybeProxyRequest(
        frame, factory_builder);
  }

  ass_webui::AssShieldProxyingURLLoaderFactory::MaybeProxyRequest(
      browser_context, frame, type, request_initiator, isolation_info,
      factory_builder);

  MaybeSetTargetNetwork(GetBoundNetworkFromRenderFrameHost(frame),""",
    )

    # 6. Register AssSidebarView and AssWebUIController profile prefs.
    browser_prefs = os.path.join(src, "chrome", "browser", "prefs", "browser_prefs.cc")
    patch_once(
        browser_prefs,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/prefs/browser_prefs.h"',
        '#include "chrome/browser/prefs/browser_prefs.h"\n#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        browser_prefs,
        "ass_webui::AssWebUIController::RegisterProfilePrefs(registry);",
        "  AccessibilityLabelsService::RegisterProfilePrefs(registry);",
        "  AccessibilityLabelsService::RegisterProfilePrefs(registry);\n  ass_sidebar::AssSidebarView::RegisterProfilePrefs(registry);\n  ass_webui::AssWebUIController::RegisterProfilePrefs(registry);",
    )

    # 7. Register AssAgentServiceFactory on profile load.
    extra_profiles = os.path.join(
        src, "chrome", "browser", "profiles", "chrome_browser_main_extra_parts_profiles.cc"
    )
    patch_once(
        extra_profiles,
        '#include "chrome/browser/ass_agent/ass_agent_service.h"',
        '#include "chrome/browser/themes/theme_service_factory.h"',
        '#include "chrome/browser/ass_agent/ass_agent_service.h"\n#include "chrome/browser/themes/theme_service_factory.h"',
    )
    patch_once(
        extra_profiles,
        "ass_agent::AssAgentServiceFactory::GetInstance();",
        "  ThemeServiceFactory::GetInstance();",
        "  ass_agent::AssAgentServiceFactory::GetInstance();\n  ThemeServiceFactory::GetInstance();",
    )

    # 7b. Suppress Chromium's stock First-Run Experience ("Start Chromium") and
    # "Google API keys are missing" infobar; Ass ships its own ass://welcome.
    first_run_cc = os.path.join(
        src, "chrome", "browser", "ui", "startup", "first_run_service.cc"
    )
    patch_once(
        first_run_cc,
        "// Ass uses ass://welcome",
        """bool ShouldOpenFirstRun(Profile* profile) {
  return IsFirstRunEligibleProcess() && IsFirstRunEligibleProfile(profile) &&
         !IsFirstRunMarkedFinishedInPrefs();
}""",
        """bool ShouldOpenFirstRun(Profile* profile) {
  // Ass uses ass://welcome
  (void)profile;
  (void)&IsFirstRunEligibleProcess;
  (void)&IsFirstRunEligibleProfile;
  return false;
}""",
    )

    api_keys_infobar_cc = os.path.join(
        src, "chrome", "browser", "ui", "startup", "google_api_keys_infobar_delegate.cc"
    )
    patch_once(
        api_keys_infobar_cc,
        "// Ass ships without Google API keys",
        """void GoogleApiKeysInfoBarDelegate::Create(
    infobars::ContentInfoBarManager* infobar_manager) {
  infobar_manager->AddInfoBar(
      CreateConfirmInfoBar(std::unique_ptr<ConfirmInfoBarDelegate>(
          new GoogleApiKeysInfoBarDelegate())));
}""",
        """void GoogleApiKeysInfoBarDelegate::Create(
    infobars::ContentInfoBarManager* infobar_manager) {
  // Ass ships without Google API keys
  (void)infobar_manager;
}""",
    )

    default_browser_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "startup",
        "default_browser_prompt",
        "default_browser_prompt_manager.cc",
    )
    patch_once(
        default_browser_cc,
        "// Ass suppresses Chromium default-browser infobar",
        """bool DefaultBrowserPromptManager::MaybeShowPrompt() {
  SetAppMenuItemVisibility(true);

  if (!ShouldShowPrompts()) {
    return false;
  }

#if BUILDFLAG(IS_WIN)
  // If the experiment to separate the default browser prompt and the pin to
  // taskbar prompt is enabled, do not offer to pin to taskbar.
  if (base::FeatureList::IsEnabled(features::kSeparateDefaultAndPinPrompt)) {
    ShowPrompts(/*can_pin_to_taskbar=*/false);
    return true;
  }

  // On Windows, before showing the info bar, determine whether or not to
  // offer to pin to taskbar, and store that result in `this`.
  // base::Unretained is safe because DefaultBrowserInfobarManager is owned by
  // global singleton - DefaultBrowserPromptManager.
  browser_util::ShouldOfferToPin(
      ShellUtil::GetBrowserModelId(InstallUtil::IsPerUserInstall()),
      GetPinToTaskbarChannel(GetPromptSurface()),
      base::BindOnce(&DefaultBrowserPromptManager::OnCanPinToTaskbarResult,
                     base::Unretained(this)));
  return true;
#else
  ShowPrompts(/*can_pin_to_taskbar=*/false);
  return true;
#endif  // BUILDFLAG(IS_WIN)
}""",
        """bool DefaultBrowserPromptManager::MaybeShowPrompt() {
  // Ass suppresses Chromium default-browser infobar
  (void)&ShouldShowPrompts;
  return false;
}""",
    )

    # 8. Attach AssSidebarView inside BrowserView + BrowserViewTabbedLayoutImpl.
    layout_h = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame", "layout", "browser_view_layout.h"
    )
    patch_once(
        layout_h,
        "raw_ptr<views::View> ass_sidebar_view = nullptr;",
        "  raw_ptr<VerticalTabStripRegionView> vertical_tab_strip_region_view = nullptr;",
        "  raw_ptr<views::View> ass_sidebar_view = nullptr;\n  raw_ptr<VerticalTabStripRegionView> vertical_tab_strip_region_view = nullptr;",
    )

    bv_h = os.path.join(src, "chrome", "browser", "ui", "views", "frame", "browser_view.h")
    patch_once(
        bv_h,
        "namespace ass_sidebar {",
        "class BrowserViewLayout;",
        "namespace ass_sidebar {\nclass AssSidebarView;\n}\n\nclass BrowserViewLayout;",
    )
    patch_once(
        bv_h,
        "ass_sidebar::AssSidebarView* ass_sidebar_view() const",
        "  bool GetIsNormalType() const;",
        "  bool GetIsNormalType() const;\n  ass_sidebar::AssSidebarView* ass_sidebar_view() const { return ass_sidebar_view_; }",
    )
    patch_once(
        bv_h,
        "raw_ptr<ass_sidebar::AssSidebarView> ass_sidebar_view_ = nullptr;",
        "  raw_ptr<VerticalTabStripRegionView> vertical_tab_strip_region_view_ = nullptr;",
        "  raw_ptr<ass_sidebar::AssSidebarView> ass_sidebar_view_ = nullptr;\n  raw_ptr<VerticalTabStripRegionView> vertical_tab_strip_region_view_ = nullptr;",
    )

    bv_cc = os.path.join(src, "chrome", "browser", "ui", "views", "frame", "browser_view.cc")
    patch_once(
        bv_cc,
        '#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"\n#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_ = AddChildView(",
        "  auto* const vertical_tab_strip_state_controller =",
        "  if (GetIsNormalType()) {\n    ass_sidebar_view_ = AddChildView(\n        std::make_unique<ass_sidebar::AssSidebarView>(browser_.get()));\n    ass_sidebar_view_->SetPeekAnchorView(multi_contents_view_);\n  }\n\n  auto* const vertical_tab_strip_state_controller =",
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_->SetPeekAnchorView(multi_contents_view_);",
        "    ass_sidebar_view_ = AddChildView(\n        std::make_unique<ass_sidebar::AssSidebarView>(browser_.get()));",
        "    ass_sidebar_view_ = AddChildView(\n        std::make_unique<ass_sidebar::AssSidebarView>(browser_.get()));\n    ass_sidebar_view_->SetPeekAnchorView(multi_contents_view_);",
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_ = nullptr;",
        "  vertical_tab_strip_region_view_ = nullptr;",
        "  ass_sidebar_view_ = nullptr;\n  vertical_tab_strip_region_view_ = nullptr;",
    )
    patch_once(
        bv_cc,
        "layout_views.ass_sidebar_view = ass_sidebar_view_;",
        "  layout_views.vertical_tab_strip_region_view = vertical_tab_strip_region_view_;",
        "  layout_views.ass_sidebar_view = ass_sidebar_view_;\n  layout_views.vertical_tab_strip_region_view = vertical_tab_strip_region_view_;",
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_->RegisterAccelerators(GetFocusManager());",
        """  SetLayoutManager(BrowserViewLayout::CreateLayout(
      std::make_unique<BrowserViewLayoutDelegateImpl>(*this), browser(),
      std::move(layout_views)));

  EnsureFocusOrder();""",
        """  SetLayoutManager(BrowserViewLayout::CreateLayout(
      std::make_unique<BrowserViewLayoutDelegateImpl>(*this), browser(),
      std::move(layout_views)));

  if (ass_sidebar_view_) {
    ass_sidebar_view_->RegisterAccelerators(GetFocusManager());
  }
  EnsureFocusOrder();""",
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_->FocusAddressBar();",
        "void BrowserView::SetFocusToLocationBar(bool is_user_initiated) {",
        "void BrowserView::SetFocusToLocationBar(bool is_user_initiated) {\n  if (ass_sidebar_view_ && ass_sidebar_view_->GetVisible()) {\n    if (is_user_initiated) {\n      ass_sidebar_view_->FocusAddressBar();\n    }\n    return;\n  }",
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_->IsPositionInWindowCaption(test_point)",
        "  if (vertical_tab_strip_region_view_ &&\n      vertical_tab_strip_region_view_->GetVisible()) {",
        """  if (ass_sidebar_view_ && ass_sidebar_view_->GetVisible()) {
    gfx::Point test_point(point);
    if (ConvertedHitTest(parent(), ass_sidebar_view_, &test_point)) {
      if (ass_sidebar_view_->IsPositionInWindowCaption(test_point)) {
        return HTNOWHERE;
      }
      return HTCLIENT;
    }
    const int top_caption_h = ass_sidebar_view_->IsRightSide() ? 38 : 8;
    if (point_in_browser_view_coords.y() < top_caption_h) {
      return HTNOWHERE;
    }
  }

  if (vertical_tab_strip_region_view_ &&
      vertical_tab_strip_region_view_->GetVisible()) {""",
    )
    patch_once(
        bv_cc,
        "ass_sidebar_view_->palette().chrome",
        "  GetWidget()->SetBackgroundColor(kColorToolbar);",
        """  GetWidget()->SetBackgroundColor(kColorToolbar);
  if (ass_sidebar_view_) {
    SetBackground(views::CreateSolidBackground(ass_sidebar_view_->palette().chrome));
  }""",
    )

    tabbed_layout_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "views",
        "frame",
        "layout",
        "browser_view_tabbed_layout_impl.cc",
    )
    patch_once(
        tabbed_layout_cc,
        "bool ass_sidebar_active = false;",
        "  // Lay out horizontal tab strip region if present.",
        """  // Lay out native Ass chrome (`chrome://ass-chrome/`) in all 3 modes:
  // - Sidebar mode (`pref.width() > 0`): leading or trailing vertical sidebar.
  // - Collapsed / Top mode (`pref.height() > 0`): sleek top chrome strip/bar.
  // Stock Chromium horizontal tab strip & top toolbar stay suppressed always.
  bool ass_sidebar_active = false;
  bool ass_chrome_is_top = false;
  bool ass_sidebar_is_right = false;
  if (IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    const gfx::Size ass_pref = views().ass_sidebar_view->GetPreferredSize();
    if (ass_pref.width() > 0 && params.visual_client_area.width() > ass_pref.width() + 240) {
      ass_sidebar_active = true;
      ass_sidebar_is_right = views().ass_sidebar_view->GetID() == 2;
      const int ass_x = ass_sidebar_is_right
                            ? params.visual_client_area.right() - ass_pref.width()
                            : params.visual_client_area.x();
      gfx::Rect ass_bounds(ass_x,
                           params.visual_client_area.y(),
                           ass_pref.width(),
                           params.visual_client_area.height());
      layout.AddChild(views().ass_sidebar_view, ass_bounds, true);
      params.InsetHorizontal(ass_pref.width(), /*leading=*/!ass_sidebar_is_right);
      needs_exclusion = false;
    } else if (ass_pref.height() > 0 && params.visual_client_area.height() > ass_pref.height() + 120) {
      ass_sidebar_active = true;
      ass_chrome_is_top = true;
      gfx::Rect ass_bounds(params.visual_client_area.x(),
                           params.visual_client_area.y(),
                           params.visual_client_area.width(),
                           ass_pref.height());
      layout.AddChild(views().ass_sidebar_view, ass_bounds, true);
      params.SetTop(ass_bounds.bottom());
      needs_exclusion = false;
    } else {
      layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
    }
  }

  // Lay out horizontal tab strip region if present.""",
    )
    patch_once(
        tabbed_layout_cc,
        (
            "!ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal",
            "!ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kHorizontal",
        ),
        """  if (IsParentedTo(views().horizontal_tab_strip_region_view,
                   views().browser_view)) {
    gfx::Rect tabstrip_bounds;
    if (layout_data_->tab_strip_type == TabStripType::kHorizontal) {
      const int leading_margin = GetHorizontalTabStripLeadingMargin(params);
      tabstrip_bounds = GetBoundsWithExclusion(
          params, views().horizontal_tab_strip_region_view, leading_margin);
      params.SetTop(tabstrip_bounds.bottom() -
                    GetLayoutConstant(LayoutConstant::kTabstripToolbarOverlap));
      needs_exclusion = false;
    }
    layout.AddChild(views().horizontal_tab_strip_region_view, tabstrip_bounds,
                    layout_data_->tab_strip_type == TabStripType::kHorizontal);""",
        """  if (IsParentedTo(views().horizontal_tab_strip_region_view,
                   views().browser_view)) {
    gfx::Rect tabstrip_bounds;
    if (!ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal) {
      const int leading_margin = GetHorizontalTabStripLeadingMargin(params);
      tabstrip_bounds = GetBoundsWithExclusion(
          params, views().horizontal_tab_strip_region_view, leading_margin);
      params.SetTop(tabstrip_bounds.bottom() -
                    GetLayoutConstant(LayoutConstant::kTabstripToolbarOverlap));
      needs_exclusion = false;
    }
    layout.AddChild(views().horizontal_tab_strip_region_view, tabstrip_bounds,
                    !ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal);""",
    )
    patch_once(
        tabbed_layout_cc,
        (
            "if (ass_sidebar_active && IsParentedTo(views().top_container, views().browser_view))",
            "if (ass_suppress_stock && IsParentedTo(views().top_container, views().browser_view))",
        ),
        "  if (horizontal_layout.force_top_container_to_top &&\n      IsParentedTo(views().top_container, views().browser_view)) {",
        """  if (ass_sidebar_active && IsParentedTo(views().top_container, views().browser_view)) {
    layout.AddChild(views().top_container, gfx::Rect(), false);
  } else if (horizontal_layout.force_top_container_to_top &&
      IsParentedTo(views().top_container, views().browser_view)) {""",
    )
    patch_once(
        tabbed_layout_cc,
        (
            "if (!ass_sidebar_active && !horizontal_layout.force_top_container_to_top &&",
            "if (!ass_suppress_stock && !horizontal_layout.force_top_container_to_top &&",
        ),
        "  if (!horizontal_layout.force_top_container_to_top &&\n      IsParentedTo(views().top_container, views().browser_view)) {",
        "  if (!ass_sidebar_active && !horizontal_layout.force_top_container_to_top &&\n      IsParentedTo(views().top_container, views().browser_view)) {",
    )
    patch_once(
        tabbed_layout_cc,
        "gfx::Rect ass_contents_bounds(",
        """  auto& contents_layout =
      layout.AddChild(views().multi_contents_view,
                      gfx::Rect(content_left, params.visual_client_area.y(),
                                content_right - content_left,
                                params.visual_client_area.height()));""",
        """  gfx::Rect ass_contents_bounds(content_left, params.visual_client_area.y(),
                                content_right - content_left,
                                params.visual_client_area.height());
  if (ass_sidebar_active && !is_fullscreen(layout_data_->window_state)) {
    ass_contents_bounds.Inset(
        ass_chrome_is_top
            ? gfx::Insets::TLBR(0, 8, 8, 8)
            : (ass_sidebar_is_right ? gfx::Insets::TLBR(38, 8, 8, 0)
                                    : gfx::Insets::TLBR(8, 0, 8, 8)));
  }
  auto& contents_layout =
      layout.AddChild(views().multi_contents_view, ass_contents_bounds);""",
    )
    patch_once(
        tabbed_layout_cc,
        "// Ass suppress multi-contents top viewport separator hairline",
        """  const auto& separator_info = layout_data_->separator_info;
  views().multi_contents_view->SetShouldShowTopSeparator(
      separator_info.multi_contents_separator);""",
        """  // Ass suppress multi-contents top viewport separator hairline
  const auto& separator_info = layout_data_->separator_info;
  views().multi_contents_view->SetShouldShowTopSeparator(
      ass_sidebar_active ? false : separator_info.multi_contents_separator);""",
    )
    patch_once(
        tabbed_layout_cc,
        "// Ass rounded inset viewport frame",
        """    views().multi_contents_view->SetBackgroundRadii(content_corners);
  }""",
        """    views().multi_contents_view->SetBackgroundRadii(content_corners);
  }
  // Ass rounded inset viewport frame
  if (ass_sidebar_active && !is_fullscreen(layout_data_->window_state)) {
    views().multi_contents_view->SetBackgroundRadii(gfx::RoundedCornersF(10.0f));
  } else if (!in_glass_mode()) {
    views().multi_contents_view->SetBackgroundRadii(gfx::RoundedCornersF());
  }""",
    )

    # 9. macOS native titlebar transparency, hidden window title, 38px traffic-light
    # centering, and unified Ass chrome frame painting (eliminates bright white
    # native titlebar strip above Ass chrome).
    bnw_mac = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame", "browser_native_widget_mac.mm"
    )
    patch_once(
        bnw_mac,
        "// Ass: lock 38px native titlebar height",
        """void BrowserNativeWidgetMac::GetWindowFrameTitlebarHeight(
    bool* override_titlebar_height,
    float* titlebar_height) {""",
        """void BrowserNativeWidgetMac::GetWindowFrameTitlebarHeight(
    bool* override_titlebar_height,
    float* titlebar_height) {
  // Ass: lock 38px native titlebar height so macOS traffic lights center
  // cleanly inside Ass's 38px sidebar header, collapsed bar, and top tab strip.
  if (browser_view_ && browser_view_->GetIsNormalType()) {
    *override_titlebar_height = true;
    *titlebar_height = 38.0f;
    return;
  }""",
    )
    patch_once(
        bnw_mac,
        "// Ass: hide native window title on normal browser windows too.",
        """    // Hosted apps draw their own window title.
    if (browser_view_->GetIsWebAppType()) {
      params->window_title_hidden = true;
    }""",
        """    // Ass: hide native window title on normal browser windows too.
    params->window_title_hidden = true;""",
    )
    patch_once(
        bnw_mac,
        "ns_window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;",
        """  NativeWidgetMacNSWindow* ns_window = NativeWidgetMac::CreateNSWindow(params);
  touch_bar_delegate_ = [[BrowserWindowTouchBarViewsDelegate alloc]""",
        """  NativeWidgetMacNSWindow* ns_window = NativeWidgetMac::CreateNSWindow(params);
  if (browser_view_->GetIsNormalType()) {
    ns_window.titlebarAppearsTransparent = YES;
    ns_window.titleVisibility = NSWindowTitleHidden;
    if (@available(macOS 11.0, *)) {
      ns_window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
    }
  }
  touch_bar_delegate_ = [[BrowserWindowTouchBarViewsDelegate alloc]""",
    )

    bfv_mac = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame", "browser_frame_view_mac.mm"
    )
    patch_once(
        bfv_mac,
        '#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"\n#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
    )
    patch_once(
        bfv_mac,
        "// Ass: paint frame and NSWindow background with active Ass chrome token.",
        """void BrowserFrameViewMac::OnPaint(gfx::Canvas* canvas) {
  if (!GetBrowserView()->GetIsNormalType() &&
      !GetBrowserView()->GetIsWebAppType()) {
    return;
  }""",
        """void BrowserFrameViewMac::OnPaint(gfx::Canvas* canvas) {
  if (!GetBrowserView()->GetIsNormalType() &&
      !GetBrowserView()->GetIsWebAppType()) {
    return;
  }

  // Ass: paint frame and NSWindow background with active Ass chrome token.
  if (auto* ass_sidebar = GetBrowserView()->ass_sidebar_view()) {
    const SkColor bg = ass_sidebar->palette().chrome;
    canvas->DrawColor(bg);
    if (GetWidget()) {
      if (NSWindow* window = GetWidget()->GetNativeWindow().GetNativeNSWindow()) {
        window.backgroundColor = [NSColor colorWithSRGBRed:SkColorGetR(bg) / 255.0
                                                     green:SkColorGetG(bg) / 255.0
                                                      blue:SkColorGetB(bg) / 255.0
                                                     alpha:1.0];
        window.titlebarAppearsTransparent = YES;
        window.titleVisibility = NSWindowTitleHidden;
        if (@available(macOS 11.0, *)) {
          window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
        }
      }
    }
    return;
  }""",
    )

    imm_cocoa = os.path.join(
        src,
        "components",
        "remote_cocoa",
        "app_shim",
        "immersive_mode_controller_cocoa.mm",
    )
    patch_once(
        imm_cocoa,
        "// Ass: keep titlebarSeparatorStyle None after fullscreen exit.",
        "  browser_window_.titlebarSeparatorStyle = NSTitlebarSeparatorStyleAutomatic;",
        "  // Ass: keep titlebarSeparatorStyle None after fullscreen exit.\n  browser_window_.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;",
    )

    # 10. macOS native fullscreen edge-to-edge fix:
    # Disable Chromium's immersive tabbed NSToolbar fullscreen overlay for normal
    # Ass windows (AssSidebarView owns chrome inside BrowserView; keeping stock
    # immersive tabbed mode created a giant ~72px gray NSToolbarFullScreenWindow
    # bar above BrowserView in fullscreen).
    wfc_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "window_feature_controller",
        "window_feature_controller.cc",
    )
    patch_once(
        wfc_cc,
        "// Ass: normal windows own chrome inside BrowserView; skip immersive toolbar overlay.",
        """#if BUILDFLAG(IS_MAC)
bool WindowFeatureController::UsesImmersiveFullscreenMode() const {
  const bool is_pwa = app_controller_ != nullptr;
  const bool is_tabbed_window =
      CanSupportWindowFeature(WindowFeature::kFeatureTabStrip);
  return is_pwa || is_tabbed_window;
}

bool WindowFeatureController::UsesImmersiveFullscreenTabbedMode() const {
  const bool is_pwa = app_controller_ != nullptr;
  const bool is_tabbed_window =
      CanSupportWindowFeature(WindowFeature::kFeatureTabStrip);
  return is_tabbed_window && !is_pwa;
}
#endif""",
        """#if BUILDFLAG(IS_MAC)
bool WindowFeatureController::UsesImmersiveFullscreenMode() const {
  // Ass: normal windows own chrome inside BrowserView; skip immersive toolbar overlay.
  const bool is_pwa = app_controller_ != nullptr;
  return is_pwa;
}

bool WindowFeatureController::UsesImmersiveFullscreenTabbedMode() const {
  return false;
}
#endif""",
    )
    patch_once(
        bfv_mac,
        "// Ass: never show Chromium's empty stock toolbar strip in fullscreen.",
        """    [fullscreen_toolbar_controller_
        setToolbarStyle:GetUserPreferredToolbarStyle(
                            fullscreen_utils::IsAlwaysShowToolbarEnabled(
                                browser_view->browser()))];""",
        """    // Ass: never show Chromium's empty stock toolbar strip in fullscreen.
    [fullscreen_toolbar_controller_
        setToolbarStyle:browser_view->GetIsNormalType()
                            ? FullscreenToolbarStyle::TOOLBAR_NONE
                            : GetUserPreferredToolbarStyle(
                                  fullscreen_utils::IsAlwaysShowToolbarEnabled(
                                      browser_view->browser()))];""",
    )
    patch_once(
        bfv_mac,
        "// Ass: keep fullscreen edge-to-edge with zero top toolbar gap.",
        """  FullscreenToolbarStyle new_style;
  if (fullscreen_utils::IsInContentFullscreen(browser)) {
    new_style = FullscreenToolbarStyle::TOOLBAR_NONE;""",
        """  FullscreenToolbarStyle new_style;
  // Ass: keep fullscreen edge-to-edge with zero top toolbar gap.
  if (GetBrowserView()->ass_sidebar_view() != nullptr ||
      fullscreen_utils::IsInContentFullscreen(browser)) {
    new_style = FullscreenToolbarStyle::TOOLBAR_NONE;""",
    )
    bv_fs_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame", "browser_view.cc"
    )
    patch_once(
        bv_fs_cc,
        "// Ass: notify sidebar WebUI when fullscreen state changes.",
        """void BrowserView::FullscreenStateChanged() {""",
        """void BrowserView::FullscreenStateChanged() {
  // Ass: notify sidebar WebUI when fullscreen state changes.
  if (ass_sidebar_view_) {
    ass_sidebar_view_->OnFullscreenChanged();
  }""",
    )

    # 11. macOS Menubar native branding (`About ass`, `Hide ass`, `Quit ass`,
    # `ass Help`) and Chromium GRD/GRDP product strings -> lowercase `ass`.
    main_menu_mm = os.path.join(
        src, "chrome", "browser", "ui", "cocoa", "main_menu_builder.mm"
    )
    patch_once(
        main_menu_mm,
        "// Ass: brand macOS main menu items",
        """    auto item = builder(nsapp, app_delegate, product_name, is_pwa, is_rtl);""",
        """    // Ass: brand macOS main menu items with ass instead of Chromium.
    const std::u16string ass_product_name = is_pwa ? product_name : u"ass";
    auto item = builder(nsapp, app_delegate, ass_product_name, is_pwa, is_rtl);""",
    )
    patch_once(
        main_menu_mm,
        'const std::u16string ass_product_name = is_pwa ? product_name : u"ass";',
        """    // Ass: brand macOS main menu items with Ass instead of Chromium.
    const std::u16string ass_product_name = is_pwa ? product_name : u"Ass";
    auto item = builder(nsapp, app_delegate, ass_product_name, is_pwa, is_rtl);""",
        """    // Ass: brand macOS main menu items with ass instead of Chromium.
    const std::u16string ass_product_name = is_pwa ? product_name : u"ass";
    auto item = builder(nsapp, app_delegate, ass_product_name, is_pwa, is_rtl);""",
    )
    for grd_rel in (
        ("chrome", "app", "chromium_strings.grd"),
        ("chrome", "app", "settings_chromium_strings.grdp"),
        ("components", "components_chromium_strings.grd"),
        ("extensions", "strings", "extensions_chromium_strings.grdp"),
    ):
        brand_grd_to_ass(os.path.join(src, *grd_rel))
    patch_once(
        main_menu_mm,
        "// Ass: remove Chromium Profiles menu bar item",
        """NSMenuItem* BuildProfilesMenu(NSApplication* nsapp,
                              id app_delegate,
                              const std::u16string& product_name,
                              bool is_pwa,
                              bool is_rtl) {
  // clang-format off""",
        """NSMenuItem* BuildProfilesMenu(NSApplication* nsapp,
                              id app_delegate,
                              const std::u16string& product_name,
                              bool is_pwa,
                              bool is_rtl) {
  // Ass: remove Chromium Profiles menu bar item (Spaces handle separation).
  return nil;
  // clang-format off""",
    )
    patch_variants(
        main_menu_mm,
        "// Ass: clean View menu (Toggle Sidebar, zoom/reload/devtools; strip Chrome bars/vertical tabs/cast)",
        [
            (
                """              Item(IDS_BOOKMARK_BAR_ALWAYS_SHOW_MAC)
                  .command_id(IDC_SHOW_BOOKMARK_BAR)
                  .remove_if(is_pwa),
              Item(IDS_TOGGLE_FULLSCREEN_TOOLBAR_MAC)
                  .command_id(IDC_TOGGLE_FULLSCREEN_TOOLBAR),
              Item(IDS_CONTEXT_MENU_SHOW_FULL_URLS)
                  .command_id(IDC_SHOW_FULL_URLS),
              // Ass: strip Google Lens and AI Mode menu items
              Item(IDS_CONTEXT_MENU_SHOW_SEARCH_TOOLS)
                  .command_id(IDC_SHOW_SEARCH_TOOLS),
               Item(IDS_SWITCH_TO_VERTICAL_TAB_MAC)
                   .command_id(IDC_TOGGLE_VERTICAL_TABS),
              Item(IDS_VERTICAL_TABS_VIEW_MENU_TOGGLE_COLLAPSE)
                  .command_id(IDC_TOGGLE_VERTICAL_TABS_COLLAPSE)
                  .key_equivalent(@"L", NSEventModifierFlagCommand),
              Item(IDS_CUSTOMIZE_TOUCH_BAR)
                  .tag(IDC_CUSTOMIZE_TOUCH_BAR)
                  .action(@selector(toggleTouchBarCustomizationPalette:))
                  .remove_if(is_pwa),""",
                """              // Ass: clean View menu (Toggle Sidebar, zoom/reload/devtools; strip Chrome bars/vertical tabs/cast)
              Item().custom_title(@"Toggle Sidebar")
                  .command_id(IDC_ASS_TOGGLE_SIDEBAR)
                  .remove_if(is_pwa),""",
            ),
            (
                """              Item(IDS_BOOKMARK_BAR_ALWAYS_SHOW_MAC)
                  .command_id(IDC_SHOW_BOOKMARK_BAR)
                  .remove_if(is_pwa),
              Item(IDS_TOGGLE_FULLSCREEN_TOOLBAR_MAC)
                  .command_id(IDC_TOGGLE_FULLSCREEN_TOOLBAR),
              Item(IDS_CONTEXT_MENU_SHOW_FULL_URLS)
                  .command_id(IDC_SHOW_FULL_URLS),
              Item(IDS_CONTEXT_MENU_SHOW_GOOGLE_LENS_SHORTCUT)
                  .command_id(IDC_SHOW_GOOGLE_LENS_SHORTCUT),
               Item(IDS_AI_MODE_ENTRYPOINT_CONTEXT_MENU_SHOW)
                   .string_format_1(
                       l10n_util::GetStringUTF16(IDS_AI_MODE_ENTRYPOINT_LABEL))
                   .command_id(IDC_SHOW_AI_MODE_OMNIBOX_BUTTON),
              Item(IDS_CONTEXT_MENU_SHOW_SEARCH_TOOLS)
                  .command_id(IDC_SHOW_SEARCH_TOOLS),
               Item(IDS_SWITCH_TO_VERTICAL_TAB_MAC)
                   .command_id(IDC_TOGGLE_VERTICAL_TABS),
              Item(IDS_VERTICAL_TABS_VIEW_MENU_TOGGLE_COLLAPSE)
                  .command_id(IDC_TOGGLE_VERTICAL_TABS_COLLAPSE)
                  .key_equivalent(@"L", NSEventModifierFlagCommand),
              Item(IDS_CUSTOMIZE_TOUCH_BAR)
                  .tag(IDC_CUSTOMIZE_TOUCH_BAR)
                  .action(@selector(toggleTouchBarCustomizationPalette:))
                  .remove_if(is_pwa),""",
                """              // Ass: clean View menu (Toggle Sidebar, zoom/reload/devtools; strip Chrome bars/vertical tabs/cast)
              Item().custom_title(@"Toggle Sidebar")
                  .command_id(IDC_ASS_TOGGLE_SIDEBAR)
                  .remove_if(is_pwa),""",
            ),
        ],
    )

    app_controller_mm = os.path.join(src, "chrome", "browser", "app_controller_mac.mm")
    patch_once(
        app_controller_mm,
        '#include "chrome/browser/ass_sidebar/ass_peek_widget.h"',
        '#import "chrome/browser/app_controller_mac.h"',
        '#import "chrome/browser/app_controller_mac.h"\n#include "chrome/browser/ass_sidebar/ass_peek_widget.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        app_controller_mm,
        "// Ass: open external app HTTP/HTTPS links in floating Peek window over active app",
        """  if (!startupTabs.empty()) {
    [self openStartupTabsReplacingNTP:std::move(startupTabs)];
  }
}""",
        """  // Ass: open external app HTTP/HTTPS links in floating Peek window over active app
  if (_startupComplete && startupTabs.size() == 1 &&
      startupTabs[0].url.is_valid() &&
      startupTabs[0].url.SchemeIsHTTPOrHTTPS()) {
    Profile* profile = [self safeProfileForNewWindows:[self lastProfile]];
    if (profile && !profile->IsOffTheRecord() && profile->GetPrefs() &&
        profile->GetPrefs()->GetBoolean(ass_webui::kPrefPeekEnabled)) {
      ass_sidebar::AssPeekWidget::ShowFloatingExternalUrl(profile,
                                                          startupTabs[0].url);
      return;
    }
  }
  if (!startupTabs.empty()) {
    [self openStartupTabsReplacingNTP:std::move(startupTabs)];
  }
}""",
    )
    patch_once(
        app_controller_mm,
        "// Ass: strip Chromium profile switcher from macOS Dock menu",
        """  BOOL profilesAdded = [_profileMenuController insertItemsIntoMenu:dockMenu
                                                          atOffset:0
                                                          fromDock:YES];""",
        """  // Ass: strip Chromium profile switcher from macOS Dock menu
  BOOL profilesAdded = NO;""",
    )
    patch_once(
        app_controller_mm,
        "// Ass: disable ProfileMenuController init (no Profiles menu)",
        """- (void)initProfileMenu {
  NSMenu* mainMenu = [NSApp mainMenu];
  NSMenuItem* profileMenu = [mainMenu itemWithTag:IDC_PROFILE_MAIN_MENU];

  if (!profiles::IsMultipleProfilesEnabled()) {
    [mainMenu removeItem:profileMenu];
    return;
  }

  // The controller will unhide the menu if necessary.
  [profileMenu setHidden:YES];

  _profileMenuController =
      [[ProfileMenuController alloc] initWithMainMenuItem:profileMenu];
}""",
        """- (void)initProfileMenu {
  // Ass: disable ProfileMenuController init (no Profiles menu).
  NSMenu* mainMenu = [NSApp mainMenu];
  if (NSMenuItem* profileMenu = [mainMenu itemWithTag:IDC_PROFILE_MAIN_MENU]) {
    [mainMenu removeItem:profileMenu];
  }
}""",
    )

    # 12. Route `Ass -> Settings…` (`⌘,`), `ShowSettings`, and `About Ass` to
    # Ass's native `ass://settings/` instead of stock `chrome://settings/`.
    chrome_pages_cc = os.path.join(
        src, "chrome", "browser", "ui", "chrome_pages.cc"
    )
    patch_once(
        chrome_pages_cc,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/ui/chrome_pages.h"',
        '#include "chrome/browser/ui/chrome_pages.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route Settings menu and Cmd+, to native ass://settings.",
        """void ShowSettings(BrowserWindowInterface* browser) {
  ShowSettingsSubPage(browser, std::string());
}""",
        """void ShowSettings(BrowserWindowInterface* browser) {
  // Ass: route Settings menu and Cmd+, to native ass://settings.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "settings");
    return;
  }
  ShowSettingsSubPage(browser, std::string());
}""",
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route all ShowSettingsSubPage calls to Ass WebUIs",
        """void ShowSettingsSubPage(BrowserWindowInterface* browser,
                         std::string_view sub_page) {""",
        """void ShowSettingsSubPage(BrowserWindowInterface* browser,
                         std::string_view sub_page) {
  // Ass: route all ShowSettingsSubPage calls to Ass WebUIs
  if (browser) {
    if (sub_page == "help") {
      ass_webui::OpenOrFocusAssPage(browser, "about");
    } else if (sub_page == "clearBrowserData" || sub_page == "privacy" ||
               sub_page == "security" || sub_page == "cookies" ||
               sub_page == "siteData" || sub_page == "content") {
      ass_webui::OpenOrFocusAssPage(browser, "settings", "#privacy");
    } else if (sub_page == "importData") {
      ass_webui::OpenOrFocusAssPage(browser, "settings", "#import");
    } else if (sub_page == "manageProfile" || sub_page == "people" ||
               sub_page == "syncSetup") {
      ass_webui::OpenOrFocusAssPage(browser, "settings", "#profiles");
    } else if (sub_page == "appearance" || sub_page == "fonts") {
      ass_webui::OpenOrFocusAssPage(browser, "settings", "#appearance");
    } else if (sub_page == "performance") {
      ass_webui::OpenOrFocusAssPage(browser, "settings", "#tabs");
    } else {
      ass_webui::OpenOrFocusAssPage(browser, "settings");
    }
    return;
  }""",
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route About Ass to native ass://about instead of chrome://settings/help.",
        """void ShowAboutChrome(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("AboutChrome"));
  ShowSingletonTabIgnorePathOverwriteNTP(browser, GURL(kChromeUIHelpURL));
}""",
        """void ShowAboutChrome(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("AboutChrome"));
  // Ass: route About Ass to native ass://about instead of chrome://settings/help.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "about");
    return;
  }
  ShowSingletonTabIgnorePathOverwriteNTP(browser, GURL(kChromeUIHelpURL));
}""",
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route Bookmark Manager and Import/Clear Data to Ass WebUIs.",
        """void ShowBookmarkManager(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("ShowBookmarkManager"));
  ShowSingletonTabIgnorePathOverwriteNTP(browser, GURL(kChromeUIBookmarksURL));
}

void ShowBookmarkManagerForNode(BrowserWindowInterface* browser,
                                int64_t node_id) {
  base::RecordAction(UserMetricsAction("ShowBookmarkManager"));
  OpenBookmarkManagerForNode(browser, node_id);
}""",
        """void ShowBookmarkManager(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("ShowBookmarkManager"));
  // Ass: route Bookmark Manager and Import/Clear Data to Ass WebUIs.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=bookmarks");
    return;
  }
  ShowSingletonTabIgnorePathOverwriteNTP(browser, GURL(kChromeUIBookmarksURL));
}

void ShowBookmarkManagerForNode(BrowserWindowInterface* browser,
                                int64_t node_id) {
  base::RecordAction(UserMetricsAction("ShowBookmarkManager"));
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=bookmarks");
    return;
  }
  OpenBookmarkManagerForNode(browser, node_id);
}""",
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route Clear Browsing Data directly to ass://settings#privacy",
        """void ShowClearBrowsingDataDialog(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("ClearBrowsingData_ShowDlg"));
  ShowSettingsSubPage(browser, kClearBrowserDataSubPage);
}""",
        """void ShowClearBrowsingDataDialog(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("ClearBrowsingData_ShowDlg"));
  // Ass: route Clear Browsing Data directly to ass://settings#privacy
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "settings", "#privacy");
    return;
  }
  ShowSettingsSubPage(browser, kClearBrowserDataSubPage);
}""",
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route Import Settings directly to ass://settings#import",
        """void ShowImportDialog(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("Import_ShowDlg"));
  ShowSettingsSubPage(browser, kImportDataSubPage);
}""",
        """void ShowImportDialog(BrowserWindowInterface* browser) {
  base::RecordAction(UserMetricsAction("Import_ShowDlg"));
  // Ass: route Import Settings directly to ass://settings#import
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "settings", "#import");
    return;
  }
  ShowSettingsSubPage(browser, kImportDataSubPage);
}""",
    )
    patch_variants(
        chrome_pages_cc,
        "// Ass: route History menu and Cmd+Y to native ass://library/?tab=history.",
        [
            (
                """  // Ass: route History menu and Cmd+Y to native ass://history.
  if (browser && host_name.empty()) {
    ass_webui::OpenOrFocusAssPage(browser, "history");
    return;
  }""",
                """  // Ass: route History menu and Cmd+Y to native ass://library/?tab=history.
  if (browser && host_name.empty()) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=history");
    return;
  }""",
            ),
            (
                """  base::RecordAction(UserMetricsAction("ShowHistory"));
  GURL url = GURL(kChromeUIHistoryURL);""",
                """  base::RecordAction(UserMetricsAction("ShowHistory"));
  // Ass: route History menu and Cmd+Y to native ass://library/?tab=history.
  if (browser && host_name.empty()) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=history");
    return;
  }
  GURL url = GURL(kChromeUIHistoryURL);""",
            ),
        ],
    )
    patch_variants(
        chrome_pages_cc,
        "// Ass: route Downloads menu and Cmd+Shift+J to native ass://library/?tab=downloads.",
        [
            (
                """  // Ass: route Downloads menu and Cmd+Shift+J to native ass://downloads.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "downloads");
    return;
  }""",
                """  // Ass: route Downloads menu and Cmd+Shift+J to native ass://library/?tab=downloads.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=downloads");
    return;
  }""",
            ),
            (
                """  ShowSingletonTabOverwritingNTP(browser, GURL(kChromeUIDownloadsURL));
}""",
                """  // Ass: route Downloads menu and Cmd+Shift+J to native ass://library/?tab=downloads.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=downloads");
    return;
  }
  ShowSingletonTabOverwritingNTP(browser, GURL(kChromeUIDownloadsURL));
}""",
            ),
        ],
    )
    patch_variants(
        chrome_pages_cc,
        "// Ass: route Extensions menu to native ass://library/?tab=extensions.",
        [
            (
                """  // Ass: route Extensions menu to native ass://extensions instead of chrome://extensions.
  if (browser && extension_to_highlight.empty()) {
    ass_webui::OpenOrFocusAssPage(browser, "extensions");
    return;
  }""",
                """  // Ass: route Extensions menu to native ass://library/?tab=extensions.
  if (browser && extension_to_highlight.empty()) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=extensions");
    return;
  }""",
            ),
            (
                """void ShowExtensions(BrowserWindowInterface* browser,
                    const std::string& extension_to_highlight) {
  base::RecordAction(UserMetricsAction("ShowExtensions"));
  GURL url = extensions::util::GetExtensionsPageUrl(extension_to_highlight);
  ShowSingletonTabIgnorePathOverwriteNTP(browser, url);
}""",
                """void ShowExtensions(BrowserWindowInterface* browser,
                    const std::string& extension_to_highlight) {
  base::RecordAction(UserMetricsAction("ShowExtensions"));
  // Ass: route Extensions menu to native ass://library/?tab=extensions.
  if (browser && extension_to_highlight.empty()) {
    ass_webui::OpenOrFocusAssPage(browser, "library", "tab=extensions");
    return;
  }
  GURL url = extensions::util::GetExtensionsPageUrl(extension_to_highlight);
  ShowSingletonTabIgnorePathOverwriteNTP(browser, url);
}""",
            ),
        ],
    )
    patch_once(
        chrome_pages_cc,
        "// Ass: route Help menu and Cmd+Shift+? to native ass://about instead of Google Help.",
        """void ShowHelpImpl(BrowserWindowInterface* browser,
                  Profile* profile,
                  HelpSource source) {
  base::RecordAction(UserMetricsAction("ShowHelpTab"));""",
        """void ShowHelpImpl(BrowserWindowInterface* browser,
                  Profile* profile,
                  HelpSource source) {
  base::RecordAction(UserMetricsAction("ShowHelpTab"));
  // Ass: route Help menu and Cmd+Shift+? to native ass://about instead of Google Help.
  if (browser) {
    ass_webui::OpenOrFocusAssPage(browser, "about");
    return;
  }""",
    )
    patch_once(
        chrome_pages_cc,
        'url = GURL("chrome://ass-about/");',
        """    case HelpSource::kKeyboard:
      url = GURL(kChromeHelpViaKeyboardURL);
      break;
    case HelpSource::kMenu:
      url = GURL(kChromeHelpViaMenuURL);
      break;""",
        """    case HelpSource::kKeyboard:
    case HelpSource::kMenu:
      url = GURL("chrome://ass-about/");
      break;""",
    )

    # 13. Route `⌘T` / `File -> New Tab` (`IDC_NEW_TAB`) to Ass's floating
    # Command Bar (`chrome://ass-cmdk/?mode=new_tab`) when a normal Ass window
    # owns `AssSidebarView`.
    bcc_cc = os.path.join(
        src, "chrome", "browser", "ui", "browser_command_controller.cc"
    )
    patch_once(
        bcc_cc,
        '#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"\n#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
    )
    patch_once(
        bcc_cc,
        "// Ass: Cmd+T pops up the floating Command Bar in new_tab mode.",
        """    case IDC_NEW_TAB: {
      NewTab(browser_, NewTabTypes::kNewTabCommand);
      break;
    }""",
        """    case IDC_NEW_TAB: {
      // Ass: Cmd+T pops up the floating Command Bar in new_tab mode.
      if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser_)) {
        if (bv->ass_sidebar_view() && bv->ass_sidebar_view()->GetVisible()) {
          bv->ass_sidebar_view()->OpenCommandBar("new_tab", /*prefill_url=*/false);
          break;
        }
      }
      NewTab(browser_, NewTabTypes::kNewTabCommand);
      break;
    }""",
    )
    patch_once(
        bcc_cc,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
        '#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        bcc_cc,
        "ass_webui::SelectSpaceTabBySlot",
        """    case IDC_SELECT_TAB_7:
      base::RecordAction(base::UserMetricsAction("Accel_SelectNumberedTab"));
      SelectNumberedTab(
          browser_, id - IDC_SELECT_TAB_0,
          TabStripUserGestureDetails(
              TabStripUserGestureDetails::GestureType::kKeyboard, time_stamp));
      break;
    case IDC_SELECT_LAST_TAB:
      base::RecordAction(base::UserMetricsAction("Accel_SelectNumberedTab"));
      SelectLastTab(
          browser_,
          TabStripUserGestureDetails(
              TabStripUserGestureDetails::GestureType::kKeyboard, time_stamp));
      break;""",
        """    case IDC_SELECT_TAB_7:
      base::RecordAction(base::UserMetricsAction("Accel_SelectNumberedTab"));
      if (ass_webui::SelectSpaceTabBySlot(browser_, id - IDC_SELECT_TAB_0,
                                          /*last=*/false)) {
        break;
      }
      SelectNumberedTab(
          browser_, id - IDC_SELECT_TAB_0,
          TabStripUserGestureDetails(
              TabStripUserGestureDetails::GestureType::kKeyboard, time_stamp));
      break;
    case IDC_SELECT_LAST_TAB:
      base::RecordAction(base::UserMetricsAction("Accel_SelectNumberedTab"));
      if (ass_webui::SelectSpaceTabBySlot(browser_, 0, /*last=*/true)) {
        break;
      }
      SelectLastTab(
          browser_,
          TabStripUserGestureDetails(
              TabStripUserGestureDetails::GestureType::kKeyboard, time_stamp));
      break;""",
    )

    # Wire Space-scoped Cmd+1..9 and AssSidebarView dependencies into browser_command_controller_impl.
    ui_gn = os.path.join(src, "chrome", "browser", "ui", "BUILD.gn")
    patch_once(
        ui_gn,
        '":browser_window_header",\n      "//chrome/browser/ass_sidebar",\n      "//chrome/browser/ass_webui",',
        '      ":browser_window_header",\n      ":browser_window_state",',
        '      ":browser_window_header",\n      "//chrome/browser/ass_sidebar",\n      "//chrome/browser/ass_webui",\n      ":browser_window_state",',
    )
    patch_once(
        ui_gn,
        '":browser_actions",\n      "//chrome/browser/ass_webui",',
        '      ":browser_actions",\n      ":browser_command_controller",',
        '      ":browser_actions",\n      "//chrome/browser/ass_webui",\n      ":browser_command_controller",',
    )

    # Route CommandActionUpdater tab-slot actions (Cmd+1..9) through Space-scoped slots.
    ba_cc = os.path.join(src, "chrome", "browser", "ui", "browser_actions.cc")
    patch_once(
        ba_cc,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/ui/browser_actions.h"',
        '#include "chrome/browser/ui/browser_actions.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        ba_cc,
        "ass_webui::SelectSpaceTabBySlot",
        """  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 0);
              },
              bwi))
          .SetActionId(kActionSelectTab0)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 1);
              },
              bwi))
          .SetActionId(kActionSelectTab1)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 2);
              },
              bwi))
          .SetActionId(kActionSelectTab2)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 3);
              },
              bwi))
          .SetActionId(kActionSelectTab3)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 4);
              },
              bwi))
          .SetActionId(kActionSelectTab4)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 5);
              },
              bwi))
          .SetActionId(kActionSelectTab5)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 6);
              },
              bwi))
          .SetActionId(kActionSelectTab6)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectNumberedTab(bwi, 7);
              },
              bwi))
          .SetActionId(kActionSelectTab7)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                chrome::SelectLastTab(bwi);
              },
              bwi))
          .SetActionId(kActionSelectLastTab)
          .Build());""",
        """  constexpr std::pair<actions::ActionId, int> kSpaceTabActions[] = {
      {kActionSelectTab0, 0}, {kActionSelectTab1, 1}, {kActionSelectTab2, 2},
      {kActionSelectTab3, 3}, {kActionSelectTab4, 4}, {kActionSelectTab5, 5},
      {kActionSelectTab6, 6}, {kActionSelectTab7, 7},
  };
  for (const auto& [action_id, slot] : kSpaceTabActions) {
    root_action_item_->AddChild(
        actions::ActionItem::Builder(
            base::BindRepeating(
                [](BrowserWindowInterface* bwi, int target_slot,
                   actions::ActionItem* item,
                   actions::ActionInvocationContext context) {
                  base::RecordAction(
                      base::UserMetricsAction("Accel_SelectNumberedTab"));
                  if (!ass_webui::SelectSpaceTabBySlot(bwi, target_slot,
                                                       /*last=*/false)) {
                    chrome::SelectNumberedTab(bwi, target_slot);
                  }
                },
                bwi, slot))
            .SetActionId(action_id)
            .Build());
  }

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                base::RecordAction(
                    base::UserMetricsAction("Accel_SelectNumberedTab"));
                if (!ass_webui::SelectSpaceTabBySlot(bwi, 0, /*last=*/true)) {
                  chrome::SelectLastTab(bwi);
                }
              },
              bwi))
          .SetActionId(kActionSelectLastTab)
          .Build());""",
    )

    # Wire Option+Click Link Peek (`AssPeekWidget` + `PeekAltClickTracker`) into
    # BrowserWebContentsDelegate with download suppression for Alt-clicked links.
    bwcd_gn = os.path.join(
        src, "chrome", "browser", "ui", "browser_web_contents_delegate", "BUILD.gn"
    )
    patch_once(
        bwcd_gn,
        '"//chrome/browser/ass_sidebar",',
        '      "//chrome/browser/ui/views/frame:browser_view_header",',
        '      "//chrome/browser/ass_sidebar",\n      "//third_party/blink/public/common:headers",\n      "//chrome/browser/ui/views/frame:browser_view_header",',
    )
    patch_once(
        bwcd_gn,
        '"//third_party/blink/public/common:headers",',
        '      "//chrome/browser/ass_sidebar",',
        '      "//chrome/browser/ass_sidebar",\n      "//third_party/blink/public/common:headers",',
    )
    bwcd_h = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "browser_web_contents_delegate",
        "browser_web_contents_delegate.h",
    )
    patch_once(
        bwcd_h,
        "#include <memory>",
        '#include "base/memory/raw_ref.h"',
        '#include <memory>\n\n#include "base/memory/raw_ref.h"',
    )
    patch_once(
        bwcd_h,
        "namespace ass_sidebar {\nclass PeekAltClickTracker;\n}",
        "class BrowserUiController;",
        "namespace ass_sidebar {\nclass PeekAltClickTracker;\n}\n\nclass BrowserUiController;",
    )
    patch_once(
        bwcd_h,
        "void CanDownload(",
        "  void ContentsMouseEvent(content::WebContents* source,",
        "  void CanDownload(const GURL& url,\n                   const std::string& request_method,\n                   base::OnceCallback<void(bool)> callback) override;\n  void ContentsMouseEvent(content::WebContents* source,",
    )
    patch_once(
        bwcd_h,
        "bool PreHandleGestureEvent(",
        "  void CanDownload(const GURL& url,\n                   const std::string& request_method,\n                   base::OnceCallback<void(bool)> callback) override;",
        "  void CanDownload(const GURL& url,\n                   const std::string& request_method,\n                   base::OnceCallback<void(bool)> callback) override;\n  bool PreHandleGestureEvent(content::WebContents* source,\n                             const blink::WebGestureEvent& event) override;",
    )
    patch_once(
        bwcd_h,
        "peek_tracker_;",
        "  ui::ScopedUnownedUserData<BrowserWebContentsDelegate> scoped_data_holder_;",
        "  std::unique_ptr<ass_sidebar::PeekAltClickTracker> peek_tracker_;\n  ui::ScopedUnownedUserData<BrowserWebContentsDelegate> scoped_data_holder_;",
    )
    bwcd_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "browser_web_contents_delegate",
        "browser_web_contents_delegate.cc",
    )
    patch_once(
        bwcd_cc,
        '#include "chrome/browser/ass_sidebar/ass_peek_widget.h"',
        '#include "chrome/app/chrome_command_ids.h"',
        '#include "chrome/app/chrome_command_ids.h"\n#include "chrome/browser/ass_sidebar/ass_peek_widget.h"',
    )
    patch_once(
        bwcd_cc,
        "peek_tracker_(std::make_unique<ass_sidebar::PeekAltClickTracker>(browser))",
        "      scoped_data_holder_(browser->GetUnownedUserDataHost(), *this) {}",
        "      peek_tracker_(std::make_unique<ass_sidebar::PeekAltClickTracker>(browser)),\n      scoped_data_holder_(browser->GetUnownedUserDataHost(), *this) {}",
    )
    patch_once(
        bwcd_cc,
        "peek_tracker_->OnTargetURLUpdated(source, url);",
        """void BrowserWebContentsDelegate::UpdateTargetURL(content::WebContents* source,
                                                 const GURL& url) {""",
        """void BrowserWebContentsDelegate::CanDownload(
    const GURL& url,
    const std::string& request_method,
    base::OnceCallback<void(bool)> callback) {
  if (peek_tracker_ && peek_tracker_->ShouldInterceptDownload(url)) {
    std::move(callback).Run(false);
    return;
  }
  content::WebContentsDelegate::CanDownload(url, request_method,
                                            std::move(callback));
}

void BrowserWebContentsDelegate::UpdateTargetURL(content::WebContents* source,
                                                 const GURL& url) {
  if (peek_tracker_) {
    peek_tracker_->OnTargetURLUpdated(source, url);
  }""",
    )
    patch_once(
        bwcd_cc,
        "peek_tracker_->ShouldInterceptOpenUrl(source,",
        "  NavigateParams nav_params(&*browser_, params.url, params.transition);",
        """  if (peek_tracker_ &&
      peek_tracker_->ShouldInterceptOpenUrl(source, params.url,
                                            params.disposition,
                                            params.transition)) {
    return nullptr;
  }

  NavigateParams nav_params(&*browser_, params.url, params.transition);""",
    )
    patch_once(
        bwcd_cc,
        "peek_tracker_->MaybeInterceptNewContents",
        """  FullscreenController* fullscreen_controller =
      exclusive_access_manager_->fullscreen_controller();""",
        """  if (peek_tracker_) {
    if (content::WebContents* adopted = peek_tracker_->MaybeInterceptNewContents(
            source, new_contents, target_url, disposition, user_gesture)) {
      return adopted;
    }
  }
  FullscreenController* fullscreen_controller =
      exclusive_access_manager_->fullscreen_controller();""",
    )

    patch_once(
        bwcd_cc,
        '#include "third_party/blink/public/common/input/web_gesture_event.h"',
        '#include "chrome/browser/ass_sidebar/ass_peek_widget.h"',
        '#include "chrome/browser/ass_sidebar/ass_peek_widget.h"\n#include "third_party/blink/public/common/input/web_gesture_event.h"\n#include "third_party/blink/public/common/input/web_input_event.h"',
    )
    patch_once(
        bwcd_cc,
        "blink::WebInputEvent::IsPinchGestureEventType",
        "void BrowserWebContentsDelegate::CanDownload(",
        """bool BrowserWebContentsDelegate::PreHandleGestureEvent(
    content::WebContents* source,
    const blink::WebGestureEvent& event) {
  if (source && blink::WebInputEvent::IsPinchGestureEventType(event.GetType())) {
    const GURL& u = source->GetVisibleURL();
    if ((u.SchemeIs("chrome") && u.host().starts_with("ass-")) ||
        u.SchemeIs("ass")) {
      return true;
    }
  }
  return content::WebContentsDelegate::PreHandleGestureEvent(source, event);
}

void BrowserWebContentsDelegate::CanDownload(""",
    )

    # 17. Drag sidebar tab onto web viewport edges -> Chromium Split View
    # (`TabStripModel::ass_dragging_tab_index_` +
    #  `MultiContentsViewDropTargetController::OnWebContentsDragUpdate` +
    #  `MultiContentsViewDelegateImpl::HandleLinkDrop`).
    tab_strip_h = os.path.join(src, "chrome", "browser", "ui", "tabs", "tab_strip_model.h")
    patch_once(
        tab_strip_h,
        "int ass_dragging_tab_index() const",
        """  // Returns true if the tabstrip is currently closing all open tabs (via a
  // call to CloseAllTabs). As tabs close, the selection in the tabstrip
  // changes which notifies observers, which can use this as an optimization to
  // avoid doing meaningless or unhelpful work.
  bool closing_all() const { return closing_all_; }""",
        """  // Returns true if the tabstrip is currently closing all open tabs (via a
  // call to CloseAllTabs). As tabs close, the selection in the tabstrip
  // changes which notifies observers, which can use this as an optimization to
  // avoid doing meaningless or unhelpful work.
  bool closing_all() const { return closing_all_; }

  int ass_dragging_tab_index() const { return ass_dragging_tab_index_; }
  void set_ass_dragging_tab_index(int index) { ass_dragging_tab_index_ = index; }""",
    )
    patch_once(
        tab_strip_h,
        "int ass_dragging_tab_index_ = -1;",
        """  // Tracks whether any pinned tabs were present during the current focus mode
  // session.
  bool had_pinned_tabs_in_focus_session_ = false;""",
        """  // Tracks whether any pinned tabs were present during the current focus mode
  // session.
  bool had_pinned_tabs_in_focus_session_ = false;

  int ass_dragging_tab_index_ = -1;""",
    )

    drop_ctrl_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame",
        "multi_contents_view_drop_target_controller.cc"
    )
    patch_once(
        drop_ctrl_cc,
        "const bool is_ass_tab =",
        """  if (data.url_infos.empty() || !data.url_infos.front().url.IsStandard() ||
      is_in_split_view) {
    ResetDropTargetTimers();
    return;
  }

  HandleDragUpdate(point, MultiContentsDropTargetView::DragType::kLink);""",
        """  const int ass_drag_idx = tab_strip_model_observer_.IsObserving()
                               ? tab_strip_model_observer_.GetSource()
                                     ->ass_dragging_tab_index()
                               : -1;
  const bool is_ass_tab =
      ass_drag_idx >= 0 &&
      ass_drag_idx != tab_strip_model_observer_.GetSource()->active_index() &&
      data.custom_data.contains(u"application/x-ass-tab");
  if ((!is_ass_tab &&
       (ass_drag_idx >= 0 || data.url_infos.empty() ||
        !data.url_infos.front().url.IsStandard())) ||
      is_in_split_view) {
    ResetDropTargetTimers();
    return;
  }

  HandleDragUpdate(point, is_ass_tab
                              ? MultiContentsDropTargetView::DragType::kTab
                              : MultiContentsDropTargetView::DragType::kLink);""",
    )

    mv_del_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame",
        "multi_contents_view_delegate.cc"
    )
    patch_once(
        mv_del_cc,
        "const int ass_drag_idx = tab_strip_model_->ass_dragging_tab_index();",
        """void MultiContentsViewDelegateImpl::HandleLinkDrop(
    MultiContentsDropTargetView::DropSide side,
    const ui::DropTargetEvent& event) {
  auto urls = event.data().GetURLs(ui::FilenameToURLPolicy::CONVERT_FILENAMES);
  CHECK(!urls.empty());
  tabs::TabInterface* active_tab = tab_strip_model_->GetActiveTab();
  CHECK(!active_tab->IsSplit());""",
        """void MultiContentsViewDelegateImpl::HandleLinkDrop(
    MultiContentsDropTargetView::DropSide side,
    const ui::DropTargetEvent& event) {
  tabs::TabInterface* active_tab = tab_strip_model_->GetActiveTab();
  CHECK(!active_tab->IsSplit());

  // Ass sidebar tab drag dropped on viewport edge: split with the existing
  // tab directly instead of spawning a duplicate tab from its URL.
  const int ass_drag_idx = tab_strip_model_->ass_dragging_tab_index();
  tab_strip_model_->set_ass_dragging_tab_index(-1);
  if (ass_drag_idx >= 0 && ass_drag_idx < tab_strip_model_->count()) {
    content::WebContents* dragged_wc =
        tab_strip_model_->GetWebContentsAt(ass_drag_idx);
    content::WebContents* active_wc = active_tab->GetContents();
    if (dragged_wc && active_wc && dragged_wc != active_wc) {
      int cur_drag = ass_drag_idx;
      if (std::optional<split_tabs::SplitTabId> existing =
              tab_strip_model_->GetSplitForTab(cur_drag)) {
        tab_strip_model_->RemoveSplit(*existing);
        cur_drag = tab_strip_model_->GetIndexOfWebContents(dragged_wc);
      }
      int cur_active = tab_strip_model_->GetIndexOfWebContents(active_wc);
      if (cur_drag != TabStripModel::kNoTab &&
          cur_active != TabStripModel::kNoTab && cur_drag != cur_active) {
        const bool active_pinned = tab_strip_model_->IsTabPinned(cur_active);
        if (tab_strip_model_->IsTabPinned(cur_drag) != active_pinned) {
          tab_strip_model_->SetTabPinned(cur_drag, active_pinned);
          cur_drag = tab_strip_model_->GetIndexOfWebContents(dragged_wc);
          cur_active = tab_strip_model_->GetIndexOfWebContents(active_wc);
        }
        const int target_idx =
            (cur_drag < cur_active)
                ? (side == MultiContentsDropTargetView::DropSide::START
                       ? cur_active - 1
                       : cur_active)
                : (side == MultiContentsDropTargetView::DropSide::START
                       ? cur_active
                       : cur_active + 1);
        if (cur_drag != target_idx) {
          tab_strip_model_->MoveWebContentsAt(cur_drag, target_idx,
                                              /*select_after_move=*/false);
        }
        const int final_drag =
            tab_strip_model_->GetIndexOfWebContents(dragged_wc);
        if (final_drag != TabStripModel::kNoTab &&
            final_drag != tab_strip_model_->active_index()) {
          const split_tabs::SplitTabVisualData split_data(
              side == MultiContentsDropTargetView::DropSide::BOTTOM
                  ? split_tabs::SplitTabLayout::kStacked
                  : split_tabs::SplitTabLayout::kSideBySide);
          tab_strip_model_->AddToNewSplit(
              {final_drag}, split_data,
              split_tabs::SplitTabCreatedSource::kDragAndDropTab);
          const int act = tab_strip_model_->GetIndexOfWebContents(dragged_wc);
          if (act != TabStripModel::kNoTab) {
            tab_strip_model_->ActivateTabAt(act);
          }
        }
      }
    }
    return;
  }

  auto urls = event.data().GetURLs(ui::FilenameToURLPolicy::CONVERT_FILENAMES);
  CHECK(!urls.empty());""",
    )

    # 17b. Enable Split View Drag-and-Drop on ass://start + generous half-viewport
    # instant split preview for sidebar tab drags (`MultiContentsView*`).
    multi_cv_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame", "multi_contents_view.cc"
    )
    patch_once(
        multi_cv_cc,
        "// Ass: allow Split View drag-and-drop onto ass://* pages too",
        """         web_contents->GetLastCommittedURL() ==
             chrome::ChromeUINewTabPageURLAsGURL() ||
         !web_contents->GetLastCommittedURL().SchemeIs(
             content::kChromeUIScheme);""",
        """         web_contents->GetLastCommittedURL() ==
             chrome::ChromeUINewTabPageURLAsGURL() ||
         // Ass: allow Split View drag-and-drop onto ass://* pages too.
         web_contents->GetLastCommittedURL().host().starts_with("ass-") ||
         !web_contents->GetLastCommittedURL().SchemeIs(
             content::kChromeUIScheme);""",
    )

    drop_view_h = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame",
        "multi_contents_drop_target_view.h",
    )
    patch_once(
        drop_view_h,
        "kDropTargetTargetSizePercentage = 44;",
        "  static constexpr int kDropTargetMaxSize = 360;\n  static constexpr int kDropTargetTargetSizePercentage = 20;",
        "  static constexpr int kDropTargetMaxSize = 680;\n  static constexpr int kDropTargetTargetSizePercentage = 44;",
    )
    drop_view_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame",
        "multi_contents_drop_target_view.cc",
    )
    patch_once(
        drop_view_cc,
        '#include "ui/color/color_id.h"',
        '#include "ui/views/border.h"',
        '#include "ui/color/color_id.h"\n#include "ui/views/border.h"',
    )
    patch_once(
        drop_view_cc,
        "// Ass: crisp fast split drop preview with neutral monochrome surfaces",
        """constexpr float kInnerCornerRadius = 6;
constexpr int kOuterPadding = 8;
constexpr int kIconSize = 24;
constexpr int kAnimationDurationMs = 450;""",
        """// Ass: crisp fast split drop preview with neutral monochrome surfaces.
constexpr float kInnerCornerRadius = 10;
constexpr int kOuterPadding = 8;
constexpr int kIconSize = 24;
constexpr int kAnimationDurationMs = 150;""",
    )
    patch_once(
        drop_view_cc,
        "ui::kColorMenuBackground",
        """  auto inner_container = std::make_unique<views::View>();
  inner_container->SetBackground(views::CreateLayerBasedRoundedBackground(
      ui::kColorSysSurface3, gfx::RoundedCornersF(kInnerCornerRadius)));""",
        """  auto inner_container = std::make_unique<views::View>();
  inner_container->SetBackground(views::CreateLayerBasedRoundedBackground(
      ui::kColorMenuBackground, gfx::RoundedCornersF(kInnerCornerRadius)));
  inner_container->SetBorder(
      views::CreateRoundedRectBorder(1, kInnerCornerRadius, ui::kColorSeparator));""",
    )
    patch_once(
        drop_view_cc,
        "ui::kColorMenuItemForeground",
        """  icon_view_->SetImage(ui::ImageModel::FromVectorIcon(
      features::IsRoundedIconsEnabled() ? kAddCircleIcon : kAddCircleOldIcon,
      ui::kColorSysPrimary, kIconSize));

  label_ = inner_container->AddChildView(std::make_unique<views::Label>(
      l10n_util::GetStringUTF16(IDS_SPLIT_VIEW_DRAG_ENTRYPOINT_LABEL)));
  label_->SetPaintToLayer(ui::LAYER_TEXTURED);
  label_->layer()->SetFillsBoundsOpaquely(false);
  label_->SetEnabledColor(ui::kColorSysPrimary);""",
        """  icon_view_->SetImage(ui::ImageModel::FromVectorIcon(
      features::IsRoundedIconsEnabled() ? kAddCircleIcon : kAddCircleOldIcon,
      ui::kColorMenuItemForeground, kIconSize));

  label_ = inner_container->AddChildView(std::make_unique<views::Label>(
      l10n_util::GetStringUTF16(IDS_SPLIT_VIEW_DRAG_ENTRYPOINT_LABEL)));
  label_->SetPaintToLayer(ui::LAYER_TEXTURED);
  label_->layer()->SetFillsBoundsOpaquely(false);
  label_->SetEnabledColor(ui::kColorMenuItemForeground);""",
    )

    patch_once(
        drop_ctrl_cc,
        "// Ass: sidebar tab drag uses left/right half zones with instant preview.",
        """  const int drop_entry_point_width =
      can_show_nudge
          ? drop_target_parent_view_->width() * kNudgeShowRatio
          : MultiContentsDropTargetView::GetMaxSize(
                drop_target_parent_view_->width(),
                MultiContentsDropTargetView::DropTargetState::kFull, drag_type);""",
        """  // Ass: sidebar tab drag uses left/right half zones with instant preview.
  const bool ass_tab_drag =
      drag_type == MultiContentsDropTargetView::DragType::kTab &&
      tab_strip_model_observer_.IsObserving() &&
      tab_strip_model_observer_.GetSource()->ass_dragging_tab_index() >= 0;
  const int drop_entry_point_width =
      ass_tab_drag
          ? std::max(1, drop_target_parent_view_->width() / 2)
          : (can_show_nudge
                 ? drop_target_parent_view_->width() * kNudgeShowRatio
                 : MultiContentsDropTargetView::GetMaxSize(
                       drop_target_parent_view_->width(),
                       MultiContentsDropTargetView::DropTargetState::kFull,
                       drag_type));""",
    )
    patch_once(
        drop_ctrl_cc,
        "// Ass: immediate split overlay when dragging an Ass sidebar tab.",
        """  base::TimeDelta show_delay;
  if (base::FeatureList::IsEnabled(features::kSplitViewDragAndDropVelocity)) {""",
        """  // Ass: immediate split overlay when dragging an Ass sidebar tab.
  if (drag_type == MultiContentsDropTargetView::DragType::kTab &&
      tab_strip_model_observer_.IsObserving() &&
      tab_strip_model_observer_.GetSource()->ass_dragging_tab_index() >= 0) {
    show_drop_target_timer_.reset();
    drop_target_view_->Show(drop_side,
                            MultiContentsDropTargetView::DropTargetState::kFull,
                            drag_type);
    return;
  }

  base::TimeDelta show_delay;
  if (base::FeatureList::IsEnabled(features::kSplitViewDragAndDropVelocity)) {""",
    )
    patch_once(
        drop_ctrl_cc,
        "// Ass: accept sidebar tab drag on drop zone regardless of internal URL format.",
        """bool MultiContentsViewDropTargetController::CanDrop(
    const ui::OSExchangeData& data) {
  if (!data.HasURL(ui::FilenameToURLPolicy::CONVERT_FILENAMES)) {
    return false;
  }
  auto urls = data.GetURLs(ui::FilenameToURLPolicy::CONVERT_FILENAMES);
  return !urls.empty();
}""",
        """bool MultiContentsViewDropTargetController::CanDrop(
    const ui::OSExchangeData& data) {
  // Ass: accept sidebar tab drag on drop zone regardless of internal URL format.
  if (tab_strip_model_observer_.IsObserving() &&
      tab_strip_model_observer_.GetSource()->ass_dragging_tab_index() >= 0) {
    return true;
  }
  if (!data.HasURL(ui::FilenameToURLPolicy::CONVERT_FILENAMES)) {
    return false;
  }
  auto urls = data.GetURLs(ui::FilenameToURLPolicy::CONVERT_FILENAMES);
  return !urls.empty();
}""",
    )

    # 18. Fix startup SessionCrashedBubble / AppMenuButton::GetAnchor() CHECK
    # crash loop + harden toolbar-anchored bubbles + suppress all Chromium
    # startup/PDF/default-browser infobars.
    app_menu_btn_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "frame", "app_menu_button.cc"
    )
    patch_once(
        app_menu_btn_cc,
        "// Ass: hidden top toolbar must never CHECK-abort on missing fallback anchor.",
        """  auto* const elements = BrowserElementsViews::From(this);
  CHECK(elements);
  auto* const element = elements->GetElement(kFallbackPopupAnchorElementId);
  CHECK(element);
  return views::BubbleAnchor(element);""",
        """  // Ass: hidden top toolbar must never CHECK-abort on missing fallback anchor.
  auto* const elements = BrowserElementsViews::From(this);
  auto* const element =
      elements ? elements->GetElement(kFallbackPopupAnchorElementId) : nullptr;
  return element ? views::BubbleAnchor(element) : views::BubbleAnchor();""",
    )

    crashed_bubble_cc = os.path.join(
        src, "chrome", "browser", "ui", "views", "session_crashed_bubble_view.cc"
    )
    patch_once(
        crashed_bubble_cc,
        "// Ass: never show Chromium's AppMenuButton-anchored crash restore bubble.",
        """  BrowserView* browser_view = BrowserView::GetBrowserViewForBrowser(browser);
  // TODO(webium): WebUI browser does not use BrowserView. Make an WebUI anchor
  // for the bubble.
  if (!browser_view) {
    return nullptr;
  }

  auto* control = browser_view->toolbar_button_provider()->GetAppMenuControl();
  views::BubbleAnchor anchor =
      control ? control->GetAnchor() : views::BubbleAnchor();""",
        """  BrowserView* browser_view = BrowserView::GetBrowserViewForBrowser(browser);
  // TODO(webium): WebUI browser does not use BrowserView. Make an WebUI anchor
  // for the bubble.
  if (!browser_view) {
    return nullptr;
  }

  auto* control = browser_view->toolbar_button_provider()->GetAppMenuControl();
  // Ass: never show Chromium's AppMenuButton-anchored crash restore bubble.
  if (!control || !control->IsDrawn()) {
    return nullptr;
  }
  views::BubbleAnchor anchor = control->GetAnchor();""",
    )

    relaunch_bubble_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "views",
        "relaunch_notification",
        "relaunch_recommended_bubble_view.cc",
    )
    patch_once(
        relaunch_bubble_cc,
        "// Ass: null anchor view when toolbar is hidden.",
        """void RelaunchRecommendedBubbleView::VisibilityChanged(
    views::View* starting_from,
    bool is_visible) {
  views::InkDrop::Get(GetAnchorView())""",
        """void RelaunchRecommendedBubbleView::VisibilityChanged(
    views::View* starting_from,
    bool is_visible) {
  // Ass: null anchor view when toolbar is hidden.
  if (!GetAnchorView()) {
    return;
  }
  views::InkDrop::Get(GetAnchorView())""",
    )

    sched_restart_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "views",
        "scheduled_restart",
        "scheduled_restart_bubble_view.cc",
    )
    patch_once(
        sched_restart_cc,
        "// Ass: avoid crash when AppMenuButton anchor is hidden/null.",
        """  auto* control = toolbar_button_provider->GetAppMenuControl();
  if (!control) {
    return nullptr;
  }""",
        """  // Ass: avoid crash when AppMenuButton anchor is hidden/null.
  auto* control = toolbar_button_provider->GetAppMenuControl();
  if (!control || !control->IsDrawn()) {
    return nullptr;
  }""",
    )

    pdf_ctrl_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "pdf",
        "infobar",
        "pdf_infobar_controller.cc",
    )
    patch_once(
        pdf_ctrl_cc,
        "// Ass: never show Chromium's Set Chromium as default PDF viewer infobar.",
        """void PdfInfoBarController::MaybeShowInfoBarAtStartup(
    base::WeakPtr<BrowserWindowInterface> startup_browser,
    bool higher_priority_infobar_shown) {
  higher_priority_infobar_shown_ = higher_priority_infobar_shown;
  if (!startup_browser) {
    return;
  }
  if (!IsAppropriateForInfoBar(startup_browser.get())) {
    return;
  }
  PdfInfoBarController* controller =
      PdfInfoBarController::From(startup_browser.get());
  if (controller) {
    controller->MaybeShowInfoBar();
  }
}""",
        """void PdfInfoBarController::MaybeShowInfoBarAtStartup(
    base::WeakPtr<BrowserWindowInterface> startup_browser,
    bool higher_priority_infobar_shown) {
  // Ass: never show Chromium's Set Chromium as default PDF viewer infobar.
  higher_priority_infobar_shown_ = higher_priority_infobar_shown;
  if (startup_browser) {
    (void)IsAppropriateForInfoBar(startup_browser.get());
  }
  return;
}""",
    )

    default_prompt_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "startup",
        "default_browser_prompt",
        "default_browser_prompt.cc",
    )
    patch_once(
        default_prompt_cc,
        "// Ass: never show Chromium default browser prompt.",
        """void ShowDefaultBrowserPrompt(Profile* profile,
                              base::OnceCallback<void(bool)> done_callback) {
  // Do not check if Chrome is the default browser if there is a policy in
  // control of this setting.
  if (g_browser_process->local_state()->IsManagedPreference(
          prefs::kDefaultBrowserSettingEnabled)) {
    // Handling of the browser.default_browser_setting_enabled policy setting is
    // taken care of in BrowserProcessImpl.
    return;
  }

  default_browser::DefaultBrowserManager::From(g_browser_process)
      ->GetDefaultBrowserState(base::BindOnce(
          &OnCheckIsDefaultBrowserFinished, profile, std::move(done_callback)));
}""",
        """void ShowDefaultBrowserPrompt(Profile* profile,
                              base::OnceCallback<void(bool)> done_callback) {
  // Ass: never show Chromium default browser prompt.
  (void)profile;
  (void)&OnCheckIsDefaultBrowserFinished;
  std::move(done_callback).Run(false);
}""",
    )

    infobar_utils_cc = os.path.join(
        src, "chrome", "browser", "ui", "startup", "infobar_utils.cc"
    )
    with open(infobar_utils_cc, "r", encoding="utf-8") as f:
        iu_text = f.read()
    iu_marker = "// Ass: suppress Chromium startup crash bubble & startup infobars cleanly."
    if iu_marker not in iu_text:
        iu_start = iu_text.index(
            "  // Web apps should not display the session restore bubble (crbug.com/40800614)"
        )
        iu_tail = "#endif  // !BUILDFLAG(IS_CHROMEOS) && !BUILDFLAG(IS_ANDROID)\n}"
        iu_end = iu_text.index(iu_tail, iu_start)
        iu_replacement = """  // Ass: suppress Chromium startup crash bubble & startup infobars cleanly.
  (void)is_web_app;
  (void)&startup_command_line;
  (void)is_first_run;
  (void)is_post_crash_launch;
  (void)was_restarted;
  (void)&HasPendingUncleanExit;
  (void)&MaybeShowOSCryptAsyncAvailabilityInfoBar;
  base::UmaHistogramBoolean("Startup.CrashBubbleShown", false);
}"""
        iu_text = iu_text[:iu_start] + iu_replacement + iu_text[iu_end + len(iu_tail) :]
        with open(infobar_utils_cc, "w", encoding="utf-8") as f:
            f.write(iu_text)

    # 16. Full-Browser Library takeover view (AssLibraryView) inside BrowserView.
    patch_once(
        layout_h,
        "raw_ptr<views::View> ass_library_view = nullptr;",
        "  raw_ptr<views::View> ass_sidebar_view = nullptr;",
        "  raw_ptr<views::View> ass_sidebar_view = nullptr;\n  raw_ptr<views::View> ass_library_view = nullptr;",
    )
    patch_once(
        bv_h,
        "class AssLibraryView;",
        "namespace ass_sidebar {\nclass AssSidebarView;\n}",
        "namespace ass_sidebar {\nclass AssLibraryView;\nclass AssSidebarView;\n}",
    )
    patch_once(
        bv_h,
        "ass_sidebar::AssLibraryView* ass_library_view() const",
        "  ass_sidebar::AssSidebarView* ass_sidebar_view() const { return ass_sidebar_view_; }",
        "  ass_sidebar::AssSidebarView* ass_sidebar_view() const { return ass_sidebar_view_; }\n  ass_sidebar::AssLibraryView* ass_library_view() const { return ass_library_view_; }",
    )
    patch_once(
        bv_h,
        "raw_ptr<ass_sidebar::AssLibraryView> ass_library_view_ = nullptr;",
        "  raw_ptr<ass_sidebar::AssSidebarView> ass_sidebar_view_ = nullptr;",
        "  raw_ptr<ass_sidebar::AssSidebarView> ass_sidebar_view_ = nullptr;\n  raw_ptr<ass_sidebar::AssLibraryView> ass_library_view_ = nullptr;",
    )
    patch_once(
        bv_cc,
        '#include "chrome/browser/ass_sidebar/ass_library_view.h"',
        '#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
        '#include "chrome/browser/ass_sidebar/ass_library_view.h"\n#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"',
    )
    patch_once(
        bv_cc,
        "ass_library_view_ = AddChildView(",
        """  if (GetIsNormalType()) {
    ass_sidebar_view_ = AddChildView(
        std::make_unique<ass_sidebar::AssSidebarView>(browser_.get()));
    ass_sidebar_view_->SetPeekAnchorView(multi_contents_view_);
  }""",
        """  if (GetIsNormalType()) {
    ass_sidebar_view_ = AddChildView(
        std::make_unique<ass_sidebar::AssSidebarView>(browser_.get()));
    ass_sidebar_view_->SetPeekAnchorView(multi_contents_view_);
    ass_library_view_ = AddChildView(
        std::make_unique<ass_sidebar::AssLibraryView>(browser_.get()));
    ass_sidebar_view_->SetLibraryView(ass_library_view_);
  }""",
    )
    patch_once(
        bv_cc,
        "ass_library_view_ = nullptr;",
        "  ass_sidebar_view_ = nullptr;",
        "  ass_library_view_ = nullptr;\n  ass_sidebar_view_ = nullptr;",
    )
    patch_once(
        bv_cc,
        "layout_views.ass_library_view = ass_library_view_;",
        "  layout_views.ass_sidebar_view = ass_sidebar_view_;",
        "  layout_views.ass_sidebar_view = ass_sidebar_view_;\n  layout_views.ass_library_view = ass_library_view_;",
    )
    patch_once(
        bv_cc,
        "if (ass_library_view_) {",
        """  if (ass_sidebar_view_) {
    ass_sidebar_view_->RegisterAccelerators(GetFocusManager());
  }""",
        """  if (ass_sidebar_view_) {
    ass_sidebar_view_->RegisterAccelerators(GetFocusManager());
  }
  if (ass_library_view_) {
    ass_library_view_->RegisterAccelerators(GetFocusManager());
  }""",
    )
    patch_once(
        bv_cc,
        "// Ass: Cmd+L in Full-Browser Library closes Library and focuses sidebar.",
        """void BrowserView::SetFocusToLocationBar(bool is_user_initiated) {
  if (ass_sidebar_view_ && ass_sidebar_view_->GetVisible()) {
    if (is_user_initiated) {
      ass_sidebar_view_->FocusAddressBar();
    }
    return;
  }""",
        """void BrowserView::SetFocusToLocationBar(bool is_user_initiated) {
  // Ass: Cmd+L in Full-Browser Library closes Library and focuses sidebar.
  if (ass_library_view_ && ass_library_view_->GetVisible()) {
    if (is_user_initiated) {
      ass_library_view_->CloseImmediate();
      if (ass_sidebar_view_) {
        ass_sidebar_view_->SetVisible(true);
        ass_sidebar_view_->FocusAddressBar();
      }
    }
    return;
  }
  if (ass_sidebar_view_ && ass_sidebar_view_->GetVisible()) {
    if (is_user_initiated) {
      ass_sidebar_view_->FocusAddressBar();
    }
    return;
  }""",
    )
    # Upgrade already-patched SetFocusToLocationBar + NonClientHitTest cleanly.
    with open(bv_cc, "r", encoding="utf-8") as f:
        _bv_txt = f.read()
    _bv_txt = _bv_txt.replace(
        "      ass_library_view_->Close();\n      if (ass_sidebar_view_) {",
        "      ass_library_view_->CloseImmediate();\n      if (ass_sidebar_view_) {",
    )
    _old_hit = """  // Ass: Full-Browser Library caption hit test.
  if (ass_library_view_ && ass_library_view_->GetVisible()) {
    gfx::Point lib_point(point);
    if (ConvertedHitTest(parent(), ass_library_view_, &lib_point) &&
        ass_library_view_->IsPositionInWindowCaption(lib_point)) {
      return HTNOWHERE;
    }
    return HTCLIENT;
  }"""
    _new_hit = """  // Ass: Full-Browser / Drawer Library caption hit test.
  if (ass_library_view_ && ass_library_view_->GetVisible()) {
    gfx::Point lib_point(point);
    if (ConvertedHitTest(parent(), ass_library_view_, &lib_point)) {
      if (ass_library_view_->IsPositionInWindowCaption(lib_point)) {
        return HTNOWHERE;
      }
      return HTCLIENT;
    }
  }"""
    if _old_hit in _bv_txt:
        _bv_txt = _bv_txt.replace(_old_hit, _new_hit, 1)
    with open(bv_cc, "w", encoding="utf-8") as f:
        f.write(_bv_txt)
    patch_once(
        bv_cc,
        "// Ass: Full-Browser / Drawer Library caption hit test.",
        """  if (ass_sidebar_view_ && ass_sidebar_view_->GetVisible()) {
    gfx::Point test_point(point);
    if (ConvertedHitTest(parent(), ass_sidebar_view_, &test_point)) {""",
        """  // Ass: Full-Browser / Drawer Library caption hit test.
  if (ass_library_view_ && ass_library_view_->GetVisible()) {
    gfx::Point lib_point(point);
    if (ConvertedHitTest(parent(), ass_library_view_, &lib_point)) {
      if (ass_library_view_->IsPositionInWindowCaption(lib_point)) {
        return HTNOWHERE;
      }
      return HTCLIENT;
    }
  }

  if (ass_sidebar_view_ && ass_sidebar_view_->GetVisible()) {
    gfx::Point test_point(point);
    if (ConvertedHitTest(parent(), ass_sidebar_view_, &test_point)) {""",
    )
    patch_once(
        bv_cc,
        "ass_library_view_->RefreshPalette();",
        """  if (ass_sidebar_view_) {
    SetBackground(views::CreateSolidBackground(ass_sidebar_view_->palette().chrome));
  }""",
        """  if (ass_sidebar_view_) {
    SetBackground(views::CreateSolidBackground(ass_sidebar_view_->palette().chrome));
  }
  if (ass_library_view_) {
    ass_library_view_->RefreshPalette();
  }""",
    )

    # Upgrade BrowserViewTabbedLayoutImpl to Zen Push Library layout v4:
    # Library slides in from the sidebar edge and physically pushes
    # `multi_contents_view` to the opposite side at constant width (zero
    # overlay, zero Blink reflow, smooth 120 Hz Drawer <-> Full-width morph).
    _lib_layout_v4 = """  // Ass Library layout v4 (Zen Push): Library slides in from the sidebar edge
  // and physically pushes `multi_contents_view` (the live webpage) to the
  // opposite side at constant width (zero Blink reflow, zero overlay).
  const bool ass_library_active =
      IsParentedToAndVisible(views().ass_library_view, views().browser_view);
  const gfx::Size ass_lib_pref =
      ass_library_active ? views().ass_library_view->GetPreferredSize()
                         : gfx::Size();
  const int ass_lib_id =
      ass_library_active ? views().ass_library_view->GetID() : 0;
  const float ass_lib_width_mix =
      ass_library_active
          ? std::clamp(ass_lib_pref.width() / 1000.0f, 0.0f, 1.0f)
          : 0.0f;
  const float ass_lib_p =
      ass_library_active
          ? std::clamp(ass_lib_pref.height() / 1000.0f, 0.0f, 1.0f)
          : 0.0f;
  const bool ass_library_is_drawer =
      ass_library_active && ass_lib_width_mix < 0.999f;
  const bool ass_library_hide_contents =
      ass_library_active && ass_lib_id == 2;

  bool ass_sidebar_active = false;
  bool ass_chrome_is_top = false;
  bool ass_sidebar_is_right = false;
  int ass_sidebar_w = 0;
  gfx::Rect ass_sidebar_base_bounds;
  if (IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    const gfx::Size ass_pref = views().ass_sidebar_view->GetPreferredSize();
    if (ass_pref.width() > 0 && params.visual_client_area.width() > ass_pref.width() + 240) {
      ass_sidebar_active = true;
      ass_sidebar_w = ass_pref.width();
      ass_sidebar_is_right = views().ass_sidebar_view->GetID() == 2;
      const int ass_x = ass_sidebar_is_right
                            ? params.visual_client_area.right() - ass_pref.width()
                            : params.visual_client_area.x();
      ass_sidebar_base_bounds = gfx::Rect(ass_x,
                                          params.visual_client_area.y(),
                                          ass_pref.width(),
                                          params.visual_client_area.height());
      // Always reserve sidebar_w so the webpage keeps its natural width;
      // Library pushes it horizontally via `ass_library_push_x` with zero reflow.
      params.InsetHorizontal(ass_pref.width(), /*leading=*/!ass_sidebar_is_right);
      needs_exclusion = false;
    } else if (ass_pref.height() > 0 && params.visual_client_area.height() > ass_pref.height() + 120) {
      ass_sidebar_active = true;
      ass_chrome_is_top = true;
      ass_sidebar_base_bounds = gfx::Rect(params.visual_client_area.x(),
                                          params.visual_client_area.y(),
                                          params.visual_client_area.width(),
                                          ass_pref.height());
      if (!ass_library_active) {
        params.SetTop(ass_sidebar_base_bounds.bottom());
      }
      needs_exclusion = false;
    } else {
      layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
    }
  }

  int ass_library_push_x = 0;
  bool ass_library_hide_sidebar = false;
  if (IsParentedTo(views().ass_library_view, views().browser_view)) {
    gfx::Rect lib_bounds;
    if (ass_library_active) {
      const int client_w = browser_params.visual_client_area.width();
      const int drawer_w = std::min(384, std::max(320, client_w / 2));
      const int lib_w = static_cast<int>(
          std::lround(drawer_w + (client_w - drawer_w) * ass_lib_width_mix));
      const int lib_vis = std::clamp(
          static_cast<int>(std::lround(lib_w * ass_lib_p)), 1, lib_w);
      const int lib_x = ass_sidebar_is_right
                            ? browser_params.visual_client_area.right() - lib_vis
                            : browser_params.visual_client_area.x() + lib_vis - lib_w;
      lib_bounds = gfx::Rect(lib_x, browser_params.visual_client_area.y(),
                             lib_w, browser_params.visual_client_area.height());

      const int base_inset = ass_chrome_is_top ? 0 : ass_sidebar_w;
      const int blend_span =
          (base_inset > 0)
              ? std::max(base_inset + 1,
                         std::min(drawer_w,
                                  static_cast<int>(std::lround(base_inset * 1.35f))))
              : 1;
      const float sidebar_rem_frac =
          (base_inset > 0)
              ? std::clamp(1.0f - static_cast<float>(lib_vis) /
                                      static_cast<float>(blend_span),
                           0.0f, 1.0f)
              : 0.0f;
      const int target_contents_inset =
          lib_vis + static_cast<int>(std::lround(base_inset * sidebar_rem_frac));
      ass_library_push_x = std::max(0, target_contents_inset - base_inset);
      ass_library_hide_sidebar =
          (ass_chrome_is_top ? ass_lib_p >= 0.999f : sidebar_rem_frac <= 0.001f);
      needs_exclusion = false;
    }
    layout.AddChild(views().ass_library_view, lib_bounds, ass_library_active);
  }

  if (ass_sidebar_active &&
      IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    gfx::Rect shifted_sidebar = ass_sidebar_base_bounds;
    if (!ass_chrome_is_top && ass_library_push_x > 0) {
      shifted_sidebar.Offset(
          ass_sidebar_is_right ? -ass_library_push_x : ass_library_push_x, 0);
    }
    layout.AddChild(views().ass_sidebar_view,
                    ass_library_hide_sidebar ? gfx::Rect() : shifted_sidebar,
                    !ass_library_hide_sidebar);
  }

  const bool ass_suppress_stock = ass_sidebar_active || ass_library_active;"""
    _lib_layout_v3 = """  // Ass Library layout v3: supports 120 Hz x-sliding 384px Drawer (live
  // webpage visible on right) and edge-to-edge Full-width Spaces board without
  // ui::Layer transforms (which NativeViewHostMac ignores/clips).
  const bool ass_library_active =
      IsParentedToAndVisible(views().ass_library_view, views().browser_view);
  const gfx::Size ass_lib_pref =
      ass_library_active ? views().ass_library_view->GetPreferredSize()
                         : gfx::Size();
  const int ass_lib_id =
      ass_library_active ? views().ass_library_view->GetID() : 0;
  const float ass_lib_p =
      ass_library_active
          ? std::clamp(ass_lib_pref.height() / 1000.0f, 0.0f, 1.0f)
          : 0.0f;
  const bool ass_library_is_drawer =
      ass_library_active && ass_lib_pref.width() > 0;
  const bool ass_library_hide_contents =
      ass_library_active && ass_lib_id == 2;
  const bool ass_library_hide_sidebar =
      ass_library_active && ass_lib_p >= 0.999f;

  bool ass_sidebar_active = false;
  bool ass_chrome_is_top = false;
  bool ass_sidebar_is_right = false;
  int ass_sidebar_w = 0;
  if (IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    const gfx::Size ass_pref = views().ass_sidebar_view->GetPreferredSize();
    if (ass_pref.width() > 0 && params.visual_client_area.width() > ass_pref.width() + 240) {
      ass_sidebar_active = true;
      ass_sidebar_w = ass_pref.width();
      ass_sidebar_is_right = views().ass_sidebar_view->GetID() == 2;
      const int ass_x = ass_sidebar_is_right
                            ? params.visual_client_area.right() - ass_pref.width()
                            : params.visual_client_area.x();
      gfx::Rect ass_bounds(ass_x,
                           params.visual_client_area.y(),
                           ass_pref.width(),
                           params.visual_client_area.height());
      layout.AddChild(views().ass_sidebar_view,
                      ass_library_hide_sidebar ? gfx::Rect() : ass_bounds,
                      !ass_library_hide_sidebar);
      if (!ass_library_active) {
        params.InsetHorizontal(ass_pref.width(), /*leading=*/!ass_sidebar_is_right);
      }
      needs_exclusion = false;
    } else if (ass_pref.height() > 0 && params.visual_client_area.height() > ass_pref.height() + 120) {
      ass_sidebar_active = true;
      ass_chrome_is_top = true;
      gfx::Rect ass_bounds(params.visual_client_area.x(),
                           params.visual_client_area.y(),
                           params.visual_client_area.width(),
                           ass_pref.height());
      layout.AddChild(views().ass_sidebar_view,
                      ass_library_hide_sidebar ? gfx::Rect() : ass_bounds,
                      !ass_library_hide_sidebar);
      if (!ass_library_active) {
        params.SetTop(ass_bounds.bottom());
      }
      needs_exclusion = false;
    } else {
      layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
    }
  }

  if (IsParentedTo(views().ass_library_view, views().browser_view)) {
    gfx::Rect lib_bounds;
    if (ass_library_active) {
      const int client_w = browser_params.visual_client_area.width();
      const int lib_w = ass_library_is_drawer
                            ? std::min(ass_lib_pref.width(),
                                       std::max(320, client_w / 2))
                            : client_w;
      const int base_x = ass_sidebar_is_right
                             ? browser_params.visual_client_area.right() - lib_w
                             : browser_params.visual_client_area.x();
      const int max_slide = std::max(0, lib_w - 1);
      const int slide_mag = std::min(
          max_slide,
          static_cast<int>(std::lround(lib_w * (1.0f - ass_lib_p))));
      const int lib_x =
          ass_sidebar_is_right ? base_x + slide_mag : base_x - slide_mag;
      lib_bounds = gfx::Rect(lib_x, browser_params.visual_client_area.y(),
                             lib_w, browser_params.visual_client_area.height());
      if (ass_library_is_drawer) {
        // Keep the live webpage width stable while sliding (zero 120 Hz Blink
        // reflows); snap cleanly to `lib_w` once settled open.
        const int effective_inset =
            (ass_lib_p >= 0.999f) ? lib_w : ass_sidebar_w;
        params.InsetHorizontal(std::max(0, effective_inset),
                               /*leading=*/!ass_sidebar_is_right);
      } else if (!ass_library_hide_contents && ass_sidebar_w > 0) {
        params.InsetHorizontal(ass_sidebar_w, /*leading=*/!ass_sidebar_is_right);
      }
      needs_exclusion = false;
    }
    layout.AddChild(views().ass_library_view, lib_bounds, ass_library_active);
  }

  const bool ass_suppress_stock = ass_sidebar_active || ass_library_active;"""
    _lib_layout_v2 = """  // Ass Library layout v2: supports animated 384px Drawer (live webpage visible
  // on right) and edge-to-edge Full-width Spaces board.
  const bool ass_library_active =
      IsParentedToAndVisible(views().ass_library_view, views().browser_view);
  const gfx::Size ass_lib_pref =
      ass_library_active ? views().ass_library_view->GetPreferredSize()
                         : gfx::Size();
  const int ass_lib_id =
      ass_library_active ? views().ass_library_view->GetID() : 0;
  const float ass_lib_p =
      ass_library_active
          ? std::clamp(ass_lib_pref.height() / 1000.0f, 0.0f, 1.0f)
          : 0.0f;
  const bool ass_library_is_drawer =
      ass_library_active && ass_lib_pref.width() > 0;
  const bool ass_library_hide_contents =
      ass_library_active && ass_lib_id == 2;
  const bool ass_library_hide_sidebar =
      ass_library_active && ass_lib_p >= 0.999f;

  bool ass_sidebar_active = false;
  bool ass_chrome_is_top = false;
  bool ass_sidebar_is_right = false;
  int ass_sidebar_w = 0;
  if (IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    const gfx::Size ass_pref = views().ass_sidebar_view->GetPreferredSize();
    if (ass_pref.width() > 0 && params.visual_client_area.width() > ass_pref.width() + 240) {
      ass_sidebar_active = true;
      ass_sidebar_w = ass_pref.width();
      ass_sidebar_is_right = views().ass_sidebar_view->GetID() == 2;
      const int ass_x = ass_sidebar_is_right
                            ? params.visual_client_area.right() - ass_pref.width()
                            : params.visual_client_area.x();
      gfx::Rect ass_bounds(ass_x,
                           params.visual_client_area.y(),
                           ass_pref.width(),
                           params.visual_client_area.height());
      layout.AddChild(views().ass_sidebar_view,
                      ass_library_hide_sidebar ? gfx::Rect() : ass_bounds,
                      !ass_library_hide_sidebar);
      if (!ass_library_active) {
        params.InsetHorizontal(ass_pref.width(), /*leading=*/!ass_sidebar_is_right);
      }
      needs_exclusion = false;
    } else if (ass_pref.height() > 0 && params.visual_client_area.height() > ass_pref.height() + 120) {
      ass_sidebar_active = true;
      ass_chrome_is_top = true;
      gfx::Rect ass_bounds(params.visual_client_area.x(),
                           params.visual_client_area.y(),
                           params.visual_client_area.width(),
                           ass_pref.height());
      layout.AddChild(views().ass_sidebar_view,
                      ass_library_hide_sidebar ? gfx::Rect() : ass_bounds,
                      !ass_library_hide_sidebar);
      if (!ass_library_active) {
        params.SetTop(ass_bounds.bottom());
      }
      needs_exclusion = false;
    } else {
      layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
    }
  }

  if (IsParentedTo(views().ass_library_view, views().browser_view)) {
    gfx::Rect lib_bounds;
    if (ass_library_active) {
      const int client_w = browser_params.visual_client_area.width();
      const int lib_w = ass_library_is_drawer
                            ? std::min(ass_lib_pref.width(),
                                       std::max(320, client_w / 2))
                            : client_w;
      const int lib_x = ass_sidebar_is_right
                            ? browser_params.visual_client_area.right() - lib_w
                            : browser_params.visual_client_area.x();
      lib_bounds = gfx::Rect(lib_x, browser_params.visual_client_area.y(),
                             lib_w, browser_params.visual_client_area.height());
      if (ass_library_is_drawer) {
        // Keep the live webpage width stable while sliding (zero 120 Hz Blink
        // reflows); snap cleanly to `lib_w` once settled open.
        const int effective_inset =
            (ass_lib_p >= 0.999f) ? lib_w : ass_sidebar_w;
        params.InsetHorizontal(std::max(0, effective_inset),
                               /*leading=*/!ass_sidebar_is_right);
      } else if (!ass_library_hide_contents && ass_sidebar_w > 0) {
        params.InsetHorizontal(ass_sidebar_w, /*leading=*/!ass_sidebar_is_right);
      }
      needs_exclusion = false;
    }
    layout.AddChild(views().ass_library_view, lib_bounds, ass_library_active);
  }

  const bool ass_suppress_stock = ass_sidebar_active || ass_library_active;"""
    _lib_layout_v1 = """  const bool ass_library_active =
      IsParentedToAndVisible(views().ass_library_view, views().browser_view);
  if (IsParentedTo(views().ass_library_view, views().browser_view)) {
    layout.AddChild(views().ass_library_view,
                    ass_library_active ? browser_params.visual_client_area
                                       : gfx::Rect(),
                    ass_library_active);
    if (ass_library_active) {
      needs_exclusion = false;
    }
  }

  bool ass_sidebar_active = false;
  bool ass_chrome_is_top = false;
  bool ass_sidebar_is_right = false;
  if (!ass_library_active &&
      IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    const gfx::Size ass_pref = views().ass_sidebar_view->GetPreferredSize();
    if (ass_pref.width() > 0 && params.visual_client_area.width() > ass_pref.width() + 240) {
      ass_sidebar_active = true;
      ass_sidebar_is_right = views().ass_sidebar_view->GetID() == 2;
      const int ass_x = ass_sidebar_is_right
                            ? params.visual_client_area.right() - ass_pref.width()
                            : params.visual_client_area.x();
      gfx::Rect ass_bounds(ass_x,
                           params.visual_client_area.y(),
                           ass_pref.width(),
                           params.visual_client_area.height());
      layout.AddChild(views().ass_sidebar_view, ass_bounds, true);
      params.InsetHorizontal(ass_pref.width(), /*leading=*/!ass_sidebar_is_right);
      needs_exclusion = false;
    } else if (ass_pref.height() > 0 && params.visual_client_area.height() > ass_pref.height() + 120) {
      ass_sidebar_active = true;
      ass_chrome_is_top = true;
      gfx::Rect ass_bounds(params.visual_client_area.x(),
                           params.visual_client_area.y(),
                           params.visual_client_area.width(),
                           ass_pref.height());
      layout.AddChild(views().ass_sidebar_view, ass_bounds, true);
      params.SetTop(ass_bounds.bottom());
      needs_exclusion = false;
    } else {
      layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
    }
  } else if (IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    // ass_library_hide_sidebar
    layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
  }

  const bool ass_suppress_stock = ass_sidebar_active || ass_library_active;"""
    _lib_layout_fresh = """  bool ass_sidebar_active = false;
  bool ass_chrome_is_top = false;
  bool ass_sidebar_is_right = false;
  if (IsParentedTo(views().ass_sidebar_view, views().browser_view)) {
    const gfx::Size ass_pref = views().ass_sidebar_view->GetPreferredSize();
    if (ass_pref.width() > 0 && params.visual_client_area.width() > ass_pref.width() + 240) {
      ass_sidebar_active = true;
      ass_sidebar_is_right = views().ass_sidebar_view->GetID() == 2;
      const int ass_x = ass_sidebar_is_right
                            ? params.visual_client_area.right() - ass_pref.width()
                            : params.visual_client_area.x();
      gfx::Rect ass_bounds(ass_x,
                           params.visual_client_area.y(),
                           ass_pref.width(),
                           params.visual_client_area.height());
      layout.AddChild(views().ass_sidebar_view, ass_bounds, true);
      params.InsetHorizontal(ass_pref.width(), /*leading=*/!ass_sidebar_is_right);
      needs_exclusion = false;
    } else if (ass_pref.height() > 0 && params.visual_client_area.height() > ass_pref.height() + 120) {
      ass_sidebar_active = true;
      ass_chrome_is_top = true;
      gfx::Rect ass_bounds(params.visual_client_area.x(),
                           params.visual_client_area.y(),
                           params.visual_client_area.width(),
                           ass_pref.height());
      layout.AddChild(views().ass_sidebar_view, ass_bounds, true);
      params.SetTop(ass_bounds.bottom());
      needs_exclusion = false;
    } else {
      layout.AddChild(views().ass_sidebar_view, gfx::Rect(), false);
    }
  }"""
    with open(tabbed_layout_cc, "r", encoding="utf-8") as f:
        _tl_txt = f.read()
    if "// Ass Library layout v4 (Zen Push):" not in _tl_txt:
        if _lib_layout_v3 in _tl_txt:
            _tl_txt = _tl_txt.replace(_lib_layout_v3, _lib_layout_v4, 1)
        elif _lib_layout_v2 in _tl_txt:
            _tl_txt = _tl_txt.replace(_lib_layout_v2, _lib_layout_v4, 1)
        elif _lib_layout_v1 in _tl_txt:
            _tl_txt = _tl_txt.replace(_lib_layout_v1, _lib_layout_v4, 1)
        elif _lib_layout_fresh in _tl_txt:
            _tl_txt = _tl_txt.replace(_lib_layout_fresh, _lib_layout_v4, 1)
        else:
            raise RuntimeError(f"Cannot locate ass sidebar/library layout block in {tabbed_layout_cc}")
        if "#include <cmath>" not in _tl_txt:
            _tl_txt = "#include <cmath>\n" + _tl_txt
        with open(tabbed_layout_cc, "w", encoding="utf-8") as f:
            f.write(_tl_txt)
    patch_once(
        tabbed_layout_cc,
        "!ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kHorizontal",
        """    if (!ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal) {""",
        """    if (!ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kHorizontal) {""",
    )
    patch_once(
        tabbed_layout_cc,
        "!ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kHorizontal);",
        """    layout.AddChild(views().horizontal_tab_strip_region_view, tabstrip_bounds,
                    !ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal);""",
        """    layout.AddChild(views().horizontal_tab_strip_region_view, tabstrip_bounds,
                    !ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kHorizontal);""",
    )
    patch_once(
        tabbed_layout_cc,
        "if (ass_suppress_stock && IsParentedTo(views().top_container",
        "  if (ass_sidebar_active && IsParentedTo(views().top_container, views().browser_view)) {",
        "  if (ass_suppress_stock && IsParentedTo(views().top_container, views().browser_view)) {",
    )
    patch_once(
        tabbed_layout_cc,
        "if (!ass_suppress_stock && !horizontal_layout.force_top_container_to_top",
        "  if (!ass_sidebar_active && !horizontal_layout.force_top_container_to_top &&",
        "  if (!ass_suppress_stock && !horizontal_layout.force_top_container_to_top &&",
    )
    patch_once(
        tabbed_layout_cc,
        "ass_suppress_stock ? false : separator_info.multi_contents_separator",
        "      ass_sidebar_active ? false : separator_info.multi_contents_separator);",
        "      ass_suppress_stock ? false : separator_info.multi_contents_separator);",
    )
    patch_once(
        tabbed_layout_cc,
        "CHECK(IsParentedTo(views().multi_contents_view, views().browser_view));",
        """  CHECK(ass_library_active ||
        IsParentedToAndVisible(views().multi_contents_view,
                               views().browser_view));""",
        """  CHECK(IsParentedTo(views().multi_contents_view, views().browser_view));""",
    )
    patch_once(
        tabbed_layout_cc,
        "CHECK(IsParentedTo(views().multi_contents_view, views().browser_view));",
        """  CHECK(IsParentedToAndVisible(views().multi_contents_view,
                               views().browser_view));""",
        """  CHECK(IsParentedTo(views().multi_contents_view, views().browser_view));""",
    )
    with open(tabbed_layout_cc, "r", encoding="utf-8") as f:
        _tl_txt = f.read()
    _old_mc_inset = """  if (ass_sidebar_active && !is_fullscreen(layout_data_->window_state)) {
    ass_contents_bounds.Inset(
        ass_chrome_is_top
            ? gfx::Insets::TLBR(0, 8, 8, 8)
            : (ass_sidebar_is_right ? gfx::Insets::TLBR(38, 8, 8, 0)
                                    : gfx::Insets::TLBR(8, 0, 8, 8)));
  }
  auto& contents_layout = layout.AddChild(
      views().multi_contents_view, ass_contents_bounds, !ass_library_active);"""
    _old_mc_fresh = """  if (ass_sidebar_active && !is_fullscreen(layout_data_->window_state)) {
    ass_contents_bounds.Inset(
        ass_chrome_is_top
            ? gfx::Insets::TLBR(0, 8, 8, 8)
            : (ass_sidebar_is_right ? gfx::Insets::TLBR(38, 8, 8, 0)
                                    : gfx::Insets::TLBR(8, 0, 8, 8)));
  }
  auto& contents_layout =
      layout.AddChild(views().multi_contents_view, ass_contents_bounds);"""
    _old_mc_v3 = """  if ((ass_sidebar_active || ass_library_is_drawer) &&
      !is_fullscreen(layout_data_->window_state)) {
    ass_contents_bounds.Inset(
        (ass_chrome_is_top && !ass_library_is_drawer)
            ? gfx::Insets::TLBR(0, 8, 8, 8)
            : (ass_sidebar_is_right ? gfx::Insets::TLBR(38, 8, 8, 0)
                                    : gfx::Insets::TLBR(8, 0, 8, 8)));
  }
  auto& contents_layout = layout.AddChild(
      views().multi_contents_view, ass_contents_bounds, !ass_library_hide_contents);"""
    _new_mc = """  if ((ass_sidebar_active || ass_library_is_drawer) &&
      !is_fullscreen(layout_data_->window_state)) {
    ass_contents_bounds.Inset(
        (ass_chrome_is_top && !ass_library_is_drawer)
            ? gfx::Insets::TLBR(0, 8, 8, 8)
            : (ass_sidebar_is_right ? gfx::Insets::TLBR(38, 8, 8, 0)
                                    : gfx::Insets::TLBR(8, 0, 8, 8)));
  }
  if (ass_library_push_x > 0 && !ass_library_hide_contents) {
    ass_contents_bounds.Offset(
        ass_sidebar_is_right ? -ass_library_push_x : ass_library_push_x, 0);
  }
  auto& contents_layout = layout.AddChild(
      views().multi_contents_view, ass_contents_bounds, !ass_library_hide_contents);"""
    if "ass_library_push_x > 0 && !ass_library_hide_contents" not in _tl_txt:
        if _old_mc_v3 in _tl_txt:
            _tl_txt = _tl_txt.replace(_old_mc_v3, _new_mc, 1)
        elif _old_mc_inset in _tl_txt:
            _tl_txt = _tl_txt.replace(_old_mc_inset, _new_mc, 1)
        elif _old_mc_fresh in _tl_txt:
            _tl_txt = _tl_txt.replace(_old_mc_fresh, _new_mc, 1)
        else:
            raise RuntimeError(f"Cannot locate ass multi_contents_view block in {tabbed_layout_cc}")
        with open(tabbed_layout_cc, "w", encoding="utf-8") as f:
            f.write(_tl_txt)
    patch_once(
        tabbed_layout_cc,
        """  if (IsParentedTo(views().horizontal_tab_strip_region_view,
                   views().top_container)) {
    gfx::Rect tabstrip_bounds;
    if (layout_data_->tab_strip_type == TabStripType::kHorizontal) {""",
        """  if (IsParentedTo(views().horizontal_tab_strip_region_view,
                   views().top_container)) {
    gfx::Rect tabstrip_bounds;
    if (!ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal) {
      const int leading_margin = GetHorizontalTabStripLeadingMargin(params);
      tabstrip_bounds = GetBoundsWithExclusion(
          params, views().horizontal_tab_strip_region_view, leading_margin);
      params.SetTop(tabstrip_bounds.bottom() -
                    GetLayoutConstant(LayoutConstant::kTabstripToolbarOverlap));
      needs_exclusion = false;
    }
    layout.AddChild(views().horizontal_tab_strip_region_view, tabstrip_bounds,
                    !ass_sidebar_active && layout_data_->tab_strip_type == TabStripType::kHorizontal);""",
        """  if (IsParentedTo(views().horizontal_tab_strip_region_view,
                   views().top_container)) {
    gfx::Rect tabstrip_bounds;
    if (layout_data_->tab_strip_type == TabStripType::kHorizontal) {
      const int leading_margin = GetHorizontalTabStripLeadingMargin(params);
      tabstrip_bounds = GetBoundsWithExclusion(
          params, views().horizontal_tab_strip_region_view, leading_margin);
      params.SetTop(tabstrip_bounds.bottom() -
                    GetLayoutConstant(LayoutConstant::kTabstripToolbarOverlap));
      needs_exclusion = false;
    }
    layout.AddChild(views().horizontal_tab_strip_region_view, tabstrip_bounds,
                    layout_data_->tab_strip_type == TabStripType::kHorizontal);""",
    )

    # 17. SessionServiceBase: never restore pinned tabs from Chrome session files
    # (Ass owns persistent dormant pinned tabs via `ass.tabs.pinned`).
    session_base_cc = os.path.join(
        src, "chrome", "browser", "sessions", "session_service_base.cc"
    )
    patch_once(
        session_base_cc,
        "// Ass: pinned tabs are persisted in ass.tabs.pinned, never Chrome SNSS.",
        """void SessionServiceBase::SetPinnedState(SessionID window_id,
                                        SessionID tab_id,
                                        bool is_pinned) {
  if (!ShouldTrackChangesToWindow(window_id)) {
    return;
  }

  ScheduleCommand(sessions::CreatePinnedStateCommand(tab_id, is_pinned));
}""",
        """void SessionServiceBase::SetPinnedState(SessionID window_id,
                                        SessionID tab_id,
                                        bool is_pinned) {
  if (!ShouldTrackChangesToWindow(window_id)) {
    return;
  }

  // Ass: pinned tabs are persisted in ass.tabs.pinned, never Chrome SNSS.
  if (is_pinned) {
    ScheduleCommand(sessions::CreateTabClosedCommand(tab_id));
    return;
  }
  ScheduleCommand(sessions::CreatePinnedStateCommand(tab_id, is_pinned));
}""",
    )
    patch_once(
        session_base_cc,
        "// Ass: omit pinned tabs from session rebuild so they stay dormant on restart.",
        """  int index = 0;
  for (const tabs::TabInterface* tab_interface : *tab_strip) {
    WebContents* tab = tab_interface->GetContents();
    DCHECK(tab);
    const std::optional<tab_groups::TabGroupId> group_id =
        tab_strip->GetTabGroupForTab(index);
    const std::optional<split_tabs::SplitTabId> split_id =
        tab_strip->GetSplitForTab(index);

    BuildCommandsForTab(browser->GetSessionID(), tab, index, group_id, split_id,
                        tab_interface->IsPinned(), tab_to_available_range);

    index++;
  }""",
        """  int index = 0;
  int save_index = 0;
  for (const tabs::TabInterface* tab_interface : *tab_strip) {
    // Ass: omit pinned tabs from session rebuild so they stay dormant on restart.
    if (tab_interface->IsPinned()) {
      index++;
      continue;
    }
    WebContents* tab = tab_interface->GetContents();
    DCHECK(tab);
    const std::optional<tab_groups::TabGroupId> group_id =
        tab_strip->GetTabGroupForTab(index);
    const std::optional<split_tabs::SplitTabId> split_id =
        tab_strip->GetSplitForTab(index);

    BuildCommandsForTab(browser->GetSessionID(), tab, save_index, group_id,
                        split_id, false, tab_to_available_range);

    index++;
    save_index++;
  }""",
    )

    # 18. PinnedTabCodec: never write or restore Chrome `prefs::kPinnedTabs`
    # (Ass owns persistent dormant pinned tabs via `ass.tabs.pinned`).
    pinned_codec_cc = os.path.join(
        src, "chrome", "browser", "ui", "tabs", "pinned_tab_codec.cc"
    )
    patch_once(
        pinned_codec_cc,
        "// Ass: never persist Chrome kPinnedTabs; Ass owns dormant ass.tabs.pinned.",
        """void PinnedTabCodec::WritePinnedTabs(Profile* profile) {
  PrefService* prefs = profile->GetPrefs();
  if (!prefs) {
    return;
  }

  base::ListValue values;
  ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
      [profile, &values](BrowserWindowInterface* browser) {
        if (browser->GetType() == BrowserWindowInterface::TYPE_NORMAL &&
            browser->GetProfile() == profile) {
          EncodePinnedTabs(browser, values);
        }
        return true;
      });
  prefs->SetList(prefs::kPinnedTabs, std::move(values));
}""",
        """void PinnedTabCodec::WritePinnedTabs(Profile* profile) {
  // Ass: never persist Chrome kPinnedTabs; Ass owns dormant ass.tabs.pinned.
  (void)&EncodePinnedTabs;
  PrefService* prefs = profile->GetPrefs();
  if (!prefs) {
    return;
  }
  prefs->SetList(prefs::kPinnedTabs, base::ListValue());
}""",
    )
    patch_once(
        pinned_codec_cc,
        "// Ass: never auto-open pinned tabs on startup; Ass restores them dormant.",
        """StartupTabs PinnedTabCodec::ReadPinnedTabs(Profile* profile) {
  PrefService* prefs = profile->GetPrefs();
  if (!prefs) {
    return {};
  }

  StartupTabs results;

  for (const auto& serialized_tab : prefs->GetList(prefs::kPinnedTabs)) {
    if (!serialized_tab.is_dict()) {
      continue;
    }
    std::optional<StartupTab> tab = DecodeTab(serialized_tab.GetDict());
    if (tab.has_value()) {
      results.push_back(tab.value());
    }
  }

  return results;
}""",
        """StartupTabs PinnedTabCodec::ReadPinnedTabs(Profile* profile) {
  // Ass: never auto-open pinned tabs on startup; Ass restores them dormant.
  (void)profile;
  (void)&DecodeTab;
  return {};
}""",
    )

    # 19. Wave 3 — Eliminate Chromium vertical tabs, macOS menu/shortcut
    # collisions, context-menu bloat, and cross-Space/pin bypasses.
    vts_impl_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "ui",
        "tabs",
        "vertical_tab_strip_state_controller_impl.cc",
    )
    patch_once(
        vts_impl_cc,
        "// Ass: kill Chromium native vertical tab strip permanently.",
        """  is_vertical_tabs_enabled_ =
      pref_service_->GetBoolean(prefs::kVerticalTabsEnabled);""",
        """  // Ass: kill Chromium native vertical tab strip permanently.
  if (pref_service_->GetBoolean(prefs::kVerticalTabsEnabled)) {
    pref_service_->SetBoolean(prefs::kVerticalTabsEnabled, false);
  }
  is_vertical_tabs_enabled_ = false;""",
    )
    patch_once(
        vts_impl_cc,
        "// Ass: native vertical tabs stay permanently disabled.",
        """bool VerticalTabStripStateControllerImpl::ShouldDisplayVerticalTabs() const {
  return is_vertical_tabs_enabled_;
}

void VerticalTabStripStateControllerImpl::SetVerticalTabsEnabled(bool enabled) {
  // If the user already has a pending mode switch, but tries to change tab
  // strip mode again, ensure the toast is displayed.
  if (enable_state_lock_count_ > 0 && enabled != is_vertical_tabs_enabled_ &&
      pref_service_->GetBoolean(prefs::kVerticalTabsEnabled) == enabled) {
    MaybeShowDelayedToast(enabled);
    return;
  }
  NotifyModeWillChange();
  pref_service_->SetBoolean(prefs::kVerticalTabsEnabled, enabled);
}""",
        """bool VerticalTabStripStateControllerImpl::ShouldDisplayVerticalTabs() const {
  // Ass: native vertical tabs stay permanently disabled.
  return false;
}

void VerticalTabStripStateControllerImpl::SetVerticalTabsEnabled(bool enabled) {
  (void)enabled;
  if (pref_service_->GetBoolean(prefs::kVerticalTabsEnabled)) {
    pref_service_->SetBoolean(prefs::kVerticalTabsEnabled, false);
  }
}""",
    )
    patch_once(
        vts_impl_cc,
        "// Ass: ignore kVerticalTabsEnabled pref changes from old profiles.",
        """void VerticalTabStripStateControllerImpl::OnModeChanged() {
  const bool new_enabled =
      pref_service_->GetBoolean(prefs::kVerticalTabsEnabled);
  if (new_enabled &&
      !pref_service_->GetBoolean(prefs::kVerticalTabsEnabledFirstTime)) {
    base::RecordAction(
        base::UserMetricsAction("VerticalTabs_EnabledFirstTime"));
    pref_service_->SetBoolean(prefs::kVerticalTabsEnabledFirstTime, true);
  }
  if (enable_state_lock_count_ > 0) {
    if (new_enabled != is_vertical_tabs_enabled_) {
      MaybeShowDelayedToast(new_enabled);
    }
    return;
  }

  is_vertical_tabs_enabled_ = new_enabled;

  NotifyModeChanged();
  UpdateCollapseActionItem();
}""",
        """void VerticalTabStripStateControllerImpl::OnModeChanged() {
  // Ass: ignore kVerticalTabsEnabled pref changes from old profiles.
  if (pref_service_->GetBoolean(prefs::kVerticalTabsEnabled)) {
    pref_service_->SetBoolean(prefs::kVerticalTabsEnabled, false);
  }
  if (is_vertical_tabs_enabled_) {
    is_vertical_tabs_enabled_ = false;
    NotifyModeChanged();
    UpdateCollapseActionItem();
  }
}""",
    )
    patch_once(
        vts_impl_cc,
        "// Ass: keep vertical tabs off when lock is released.",
        """  if (enable_state_lock_count_ == 0) {
    bool new_state = pref_service_->GetBoolean(prefs::kVerticalTabsEnabled);
    if (new_state != is_vertical_tabs_enabled_) {
      is_vertical_tabs_enabled_ = new_state;
      NotifyModeChanged();
    }
  }""",
        """  if (enable_state_lock_count_ == 0) {
    // Ass: keep vertical tabs off when lock is released.
    if (pref_service_->GetBoolean(prefs::kVerticalTabsEnabled)) {
      pref_service_->SetBoolean(prefs::kVerticalTabsEnabled, false);
    }
    is_vertical_tabs_enabled_ = false;
  }""",
    )

    patch_once(
        tabbed_layout_cc,
        "// Ass: suppress Chromium native vertical tab strip when Ass chrome is active.",
        """  if (IsParentedTo(views().vertical_tab_strip_region_view,
                   views().browser_view)) {
    if (layout_data_->tab_strip_type == TabStripType::kVertical) {""",
        """  // Ass: suppress Chromium native vertical tab strip when Ass chrome is active.
  if (IsParentedTo(views().vertical_tab_strip_region_view,
                   views().browser_view)) {
    if (!ass_suppress_stock &&
        layout_data_->tab_strip_type == TabStripType::kVertical) {""",
    )
    patch_once(
        tabbed_layout_cc,
        "!ass_suppress_stock &&\n            in_glass_mode()",
        """    layout.AddChild(views().vertical_tab_strip_region_view,
                    vertical_tab_strip_bounds,
                    layout_data_->tab_strip_type == TabStripType::kVertical);
  }

  if (IsParentedTo(views().vertical_tab_strip_background_blur_backdrop,
                   views().browser_view)) {
    layout.AddChild(
        views().vertical_tab_strip_background_blur_backdrop,
        vertical_tab_strip_bounds,
        in_glass_mode() && features::kGlassExpandOnHoverEnabled.Get() &&""",
        """    layout.AddChild(views().vertical_tab_strip_region_view,
                    vertical_tab_strip_bounds,
                    !ass_suppress_stock &&
                        layout_data_->tab_strip_type == TabStripType::kVertical);
  }

  if (IsParentedTo(views().vertical_tab_strip_background_blur_backdrop,
                   views().browser_view)) {
    layout.AddChild(
        views().vertical_tab_strip_background_blur_backdrop,
        vertical_tab_strip_bounds,
        !ass_suppress_stock &&
            in_glass_mode() && features::kGlassExpandOnHoverEnabled.Get() &&""",
    )
    patch_once(
        tabbed_layout_cc,
        "!ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kVertical &&\n        vertical_tab_strip_animation.top_corner",
        """    const bool top_corner_visible =
        layout_data_->tab_strip_type == TabStripType::kVertical &&
        vertical_tab_strip_animation.top_corner > 0.0;""",
        """    const bool top_corner_visible =
        !ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kVertical &&
        vertical_tab_strip_animation.top_corner > 0.0;""",
    )
    patch_once(
        tabbed_layout_cc,
        "!ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kVertical &&\n        vertical_tab_strip_animation.bottom_corner",
        """    const bool bottom_corner_visible =
        layout_data_->tab_strip_type == TabStripType::kVertical &&
        vertical_tab_strip_animation.bottom_corner > 0.0;""",
        """    const bool bottom_corner_visible =
        !ass_suppress_stock && layout_data_->tab_strip_type == TabStripType::kVertical &&
        vertical_tab_strip_animation.bottom_corner > 0.0;""",
    )

    patch_once(
        app_controller_mm,
        "// Ass: disable vertical tab strip menu switching (Tab-to-Right items removed).",
        """    if (auto* vertical_tab_strip_state_controller =
            tabs::VerticalTabStripStateController::From(browser)) {
      _verticalTabSubscription =
          vertical_tab_strip_state_controller->RegisterOnModeChanged(
              base::BindRepeating(
                  [](AppController* controller,
                     tabs::VerticalTabStripStateController* state_controller) {
                    [controller onVerticalTabStripModeChanged:state_controller];
                  },
                  self));
      // If the browser begins in VT mode, we want to ensure that we have the
      // correct text.
      [self onVerticalTabStripModeChanged:vertical_tab_strip_state_controller];
    }""",
        """    // Ass: disable vertical tab strip menu switching (Tab-to-Right items removed).""",
    )
    patch_once(
        app_controller_mm,
        "// Ass: no-op — Chromium vertical tab strip and stock Tab-to-Right items removed.",
        """- (void)onVerticalTabStripModeChanged:
    (tabs::VerticalTabStripStateController*)stateController {
  if (!_tabMenuBridge) {
    return;
  }

  NSMenu* tabSubmenu = [[[NSApp mainMenu] itemWithTag:IDC_TAB_MENU] submenu];
  if (!tabSubmenu) {
    return;
  }

  bool enabled = stateController->ShouldDisplayVerticalTabs();

  auto updateMenuState = ^(NSInteger tag, bool enableVerticalTabs) {
    NSMutableArray<NSMenuItem*>* matchingItems = [NSMutableArray array];
    for (NSMenuItem* item in [tabSubmenu itemArray]) {
      if (item.tag == tag) {
        [matchingItems addObject:item];
      }
    }

    // There are 2 copies of "New Tab to Right" and "Close Tabs to Right"
    // for horizontal and vertical tab modes.
    CHECK_EQ(matchingItems.count, 2u);

    NSMenuItem* horizontalItem = matchingItems[0];
    NSMenuItem* verticalItem = matchingItems[1];

    NSMenuItem* activeItem =
        horizontalItem.hidden ? verticalItem : horizontalItem;
    NSMenuItem* incomingItem =
        enableVerticalTabs ? verticalItem : horizontalItem;

    if (activeItem != incomingItem) {
      incomingItem.keyEquivalent = activeItem.keyEquivalent;
      incomingItem.keyEquivalentModifierMask =
          activeItem.keyEquivalentModifierMask;

      horizontalItem.hidden = enableVerticalTabs;
      verticalItem.hidden = !enableVerticalTabs;
    }
  };

  // Process "New Tab to the Right" / "New Tab Below" items.
  updateMenuState(IDC_NEW_TAB_TO_RIGHT, enabled);

  // Process "Close Tabs to the Right" / "Close Tabs Below" items.
  updateMenuState(IDC_WINDOW_CLOSE_TABS_TO_RIGHT, enabled);
}""",
        """- (void)onVerticalTabStripModeChanged:
    (tabs::VerticalTabStripStateController*)stateController {
  // Ass: no-op — Chromium vertical tab strip and stock Tab-to-Right items removed.
  (void)stateController;
}""",
    )

    cmd_ids_h = os.path.join(src, "chrome", "app", "chrome_command_ids.h")
    patch_once(
        cmd_ids_h,
        "IDC_ASS_TOGGLE_SIDEBAR",
        "#define IDC_SHOW_TTC_MENU 40306",
        """#define IDC_SHOW_TTC_MENU 40306

// Ass browser shell commands
#define IDC_ASS_TOGGLE_SIDEBAR 40307
#define IDC_ASS_COMMAND_BAR 40308
#define IDC_ASS_COPY_CLEAN_URL 40309
#define IDC_ASS_COPY_FOR_AI 40310""",
    )

    accel_cocoa_mm = os.path.join(
        src, "chrome", "browser", "ui", "cocoa", "accelerators_cocoa.mm"
    )
    patch_once(
        accel_cocoa_mm,
        "IDC_ASS_TOGGLE_SIDEBAR",
        """    {IDC_RESTORE_TAB, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN, ui::VKEY_T},
    {IDC_SAVE_PAGE, ui::EF_COMMAND_DOWN, ui::VKEY_S},
    {IDC_SHOW_BOOKMARK_BAR, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_B},""",
        """    {IDC_RESTORE_TAB, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN, ui::VKEY_T},
    // Ass: Cmd+S owns sidebar toggle; Bookmark Bar shortcut stripped.""",
    )
    patch_once(
        accel_cocoa_mm,
        "// Ass: strip FocusSearch (Cmd+Opt+F)",
        """    {IDC_FOCUS_SEARCH, ui::EF_COMMAND_DOWN | ui::EF_ALT_DOWN, ui::VKEY_F},""",
        """    // Ass: strip FocusSearch (Cmd+Opt+F) — hidden omnibox collision.""",
    )
    patch_once(
        accel_cocoa_mm,
        "// Ass: strip IDC_HOME (Cmd+Shift+H)",
        """    {IDC_HOME, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN, ui::VKEY_H},""",
        """    // Ass: strip IDC_HOME (Cmd+Shift+H)""",
    )
    patch_once(
        accel_cocoa_mm,
        "IDC_ASS_COPY_FOR_AI",
        """    {IDC_TOGGLE_FULLSCREEN_TOOLBAR, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_F},
#if BUILDFLAG(GOOGLE_CHROME_BRANDING)
    {IDC_FEEDBACK, ui::EF_COMMAND_DOWN | ui::EF_ALT_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_I},
#endif  // BUILDFLAG(GOOGLE_CHROME_BRANDING)
    {IDC_TAB_SEARCH, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN, ui::VKEY_A},
    {IDC_TOGGLE_VERTICAL_TABS_COLLAPSE, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_L},
    {IDC_NEW_SPLIT_TAB, ui::EF_COMMAND_DOWN | ui::EF_ALT_DOWN, ui::VKEY_N},
};""",
        """#if BUILDFLAG(GOOGLE_CHROME_BRANDING)
    {IDC_FEEDBACK, ui::EF_COMMAND_DOWN | ui::EF_ALT_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_I},
#endif  // BUILDFLAG(GOOGLE_CHROME_BRANDING)
    // Ass: native macOS menu shortcuts owned by Ass shell.
    {IDC_ASS_TOGGLE_SIDEBAR, ui::EF_COMMAND_DOWN, ui::VKEY_S},
    {IDC_ASS_COMMAND_BAR, ui::EF_COMMAND_DOWN, ui::VKEY_K},
    {IDC_ASS_COPY_CLEAN_URL, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_C},
    {IDC_ASS_COPY_FOR_AI, ui::EF_COMMAND_DOWN | ui::EF_SHIFT_DOWN,
     ui::VKEY_A},
};""",
    )

    global_keys_mm = os.path.join(
        src, "chrome", "browser", "global_keyboard_shortcuts_mac.mm"
    )
    patch_once(
        global_keys_mm,
        "// Ass: stripped Avatar/Inspect(Cmd+Shift+C)/ReadingMode/TabGroup shortcut collisions.",
        """      {true,  true,  false, false, kVK_ANSI_M,            IDC_SHOW_AVATAR_MENU},
      {true,  false, false, true,  kVK_ANSI_L,            IDC_SHOW_DOWNLOADS},
      {true,  true,  false, false, kVK_ANSI_C,            IDC_DEV_TOOLS_INSPECT},
      {true,  false, false, true,  kVK_ANSI_C,            IDC_DEV_TOOLS_INSPECT},
      {true,  false, false, true,  kVK_DownArrow,         IDC_FOCUS_NEXT_PANE},
      {true,  false, false, true,  kVK_UpArrow,           IDC_FOCUS_PREVIOUS_PANE},
      {true,  true,  false, true,  kVK_ANSI_A,            IDC_FOCUS_INACTIVE_POPUP_FOR_ACCESSIBILITY},
      {true,  false, false, true,  kVK_ANSI_R,            IDC_SHOW_READING_MODE_KEYBOARD},
    });
    // clang-format on

    // Tab Group Shortcuts
    keys.push_back(
        {true, false, true, false, kVK_ANSI_C, IDC_ADD_NEW_TAB_TO_GROUP});
    keys.push_back(
        {true, false, true, false, kVK_ANSI_P, IDC_CREATE_NEW_TAB_GROUP});
    keys.push_back({true, false, true, false, kVK_ANSI_W, IDC_CLOSE_TAB_GROUP});
    keys.push_back(
        {true, false, true, false, kVK_ANSI_X, IDC_FOCUS_NEXT_TAB_GROUP});
    keys.push_back(
        {true, false, true, false, kVK_ANSI_Z, IDC_FOCUS_PREV_TAB_GROUP});""",
        """      // Ass: stripped Avatar/Inspect(Cmd+Shift+C)/ReadingMode/TabGroup shortcut collisions.
      {true,  false, false, true,  kVK_ANSI_L,            IDC_SHOW_DOWNLOADS},
      {true,  false, false, true,  kVK_ANSI_C,            IDC_DEV_TOOLS_INSPECT},
      {true,  false, false, true,  kVK_DownArrow,         IDC_FOCUS_NEXT_PANE},
      {true,  false, false, true,  kVK_UpArrow,           IDC_FOCUS_PREVIOUS_PANE},
      {true,  true,  false, true,  kVK_ANSI_A,            IDC_FOCUS_INACTIVE_POPUP_FOR_ACCESSIBILITY},
    });
    // clang-format on""",
    )

    main_menu_h = os.path.join(
        src, "chrome", "browser", "ui", "cocoa", "main_menu_builder.h"
    )
    patch_once(
        main_menu_h,
        "custom_title(NSString* title)",
        """  // Specifies the string to substitute for the $1 found in the string for
  // |string_id_|.
  MenuItemBuilder& string_format_1(const std::u16string& arg) {
    string_arg1_ = arg;
    return *this;
  }""",
        """  // Specifies the string to substitute for the $1 found in the string for
  // |string_id_|.
  MenuItemBuilder& string_format_1(const std::u16string& arg) {
    string_arg1_ = arg;
    return *this;
  }

  MenuItemBuilder& custom_title(NSString* title) {
    custom_title_ = title;
    return *this;
  }""",
    )
    patch_once(
        main_menu_h,
        "NSString* __strong custom_title_;",
        """  int string_id_ = 0;
  std::u16string string_arg1_;""",
        """  int string_id_ = 0;
  std::u16string string_arg1_;
  NSString* __strong custom_title_;""",
    )

    patch_once(
        main_menu_mm,
        "if (custom_title_) {",
        """  NSString* title;
  if (!string_arg1_.empty()) {""",
        """  NSString* title;
  if (custom_title_) {
    title = custom_title_;
  } else if (!string_arg1_.empty()) {""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: clean File menu (strip Isolated Window and broken Share placeholder).",
        """              Item(IDS_NEW_INCOGNITO_WINDOW_MAC)
                  .command_id(IDC_NEW_INCOGNITO_WINDOW)
                  .remove_if(is_pwa),
              Item(IDS_NEW_ISOLATED_WINDOW_MAC)
                  .command_id(IDC_NEW_ISOLATED_WINDOW)
                  .remove_if(is_pwa),""",
        """              // Ass: clean File menu (strip Isolated Window and broken Share placeholder).
              Item(IDS_NEW_INCOGNITO_WINDOW_MAC)
                  .command_id(IDC_NEW_INCOGNITO_WINDOW)
                  .remove_if(is_pwa),""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: Share submenu stripped from File menu.",
        """              Item(IDS_SAVE_PAGE_MAC)
                  .command_id(IDC_SAVE_PAGE),
              Item().is_separator()
                  .remove_if(is_pwa),
              Item(IDS_SHARE_MAC)
                  .remove_if(is_pwa),""",
        """              Item(IDS_SAVE_PAGE_MAC)
                  .command_id(IDC_SAVE_PAGE),
              // Ass: Share submenu stripped from File menu.""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: expose Copy Clean URL (Cmd+Shift+C) & Copy Page for AI (Cmd+Shift+A) cleanly.",
        """              Item(IDS_COPY_MAC)
                  .tag(IDC_CONTENT_CONTEXT_COPY)
                  .action(@selector(copy:)),""",
        """              Item(IDS_COPY_MAC)
                  .tag(IDC_CONTENT_CONTEXT_COPY)
                  .action(@selector(copy:)),
              // Ass: expose Copy Clean URL (Cmd+Shift+C) & Copy Page for AI (Cmd+Shift+A) cleanly.
              Item().custom_title(@"Copy Clean URL")
                  .command_id(IDC_ASS_COPY_CLEAN_URL)
                  .remove_if(is_pwa),
              Item().custom_title(@"Copy Page for AI")
                  .command_id(IDC_ASS_COPY_FOR_AI)
                  .remove_if(is_pwa),""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: strip IDC_FOCUS_SEARCH (hidden omnibox search).",
        """                      Item(IDS_EDIT_SEARCH_WEB_MAC)
                          .command_id(IDC_FOCUS_SEARCH),
                      Item().is_separator(),""",
        """                      // Ass: strip IDC_FOCUS_SEARCH (hidden omnibox search).""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: Cast (IDC_ROUTE_MEDIA) stripped from View menu.",
        """              Item(IDS_TEXT_SMALLER_MAC)
                  .command_id(IDC_ZOOM_MINUS),
              Item().is_separator(),
              Item(IDS_MEDIA_ROUTER_MENU_ITEM_TITLE)
                  .command_id(IDC_ROUTE_MEDIA),""",
        """              Item(IDS_TEXT_SMALLER_MAC)
                  .command_id(IDC_ZOOM_MINUS),
              // Ass: Cast (IDC_ROUTE_MEDIA) stripped from View menu.""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: IDC_HOME stripped from History menu.",
        """              Item(IDS_HISTORY_HOME_MAC)
                  .command_id(IDC_HOME)
                  .remove_if(is_pwa),""",
        """              // Ass: IDC_HOME stripped from History menu.""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: Show as Tab and Name Window stripped from Window menu.",
        """              Item().is_separator(),
              Item(IDS_SHOW_AS_TAB)
                  .command_id(IDC_SHOW_AS_TAB)
                  .remove_if(is_pwa),
               Item(IDS_NAME_WINDOW_MAC)
                   .command_id(IDC_NAME_WINDOW)
                   .remove_if(is_pwa),
              Item().is_separator()
                  .remove_if(is_pwa),""",
        """              // Ass: Show as Tab and Name Window stripped from Window menu.
              Item().is_separator(),""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: clean Tab menu (Space-scoped cycling/pin/close + Command Bar).",
        """              Item(is_rtl ? IDS_TAB_CXMENU_NEWTABTOLEFT
                          : IDS_TAB_CXMENU_NEWTABTORIGHT)
                  .command_id(IDC_NEW_TAB_TO_RIGHT),
              Item(IDS_TAB_CXMENU_NEWTABBELOW)
                  .command_id(IDC_NEW_TAB_TO_RIGHT)
                  .set_hidden(true),
              Item(IDS_NEXT_TAB_MAC)
                  .command_id(IDC_CYCLE_TO_NEXT_TAB),
              Item(IDS_PREV_TAB_MAC)
                  .command_id(IDC_CYCLE_TO_PREV_TAB),
              Item(IDS_DUPLICATE_TAB_MAC)
                  .command_id(IDC_DUPLICATE_TAB),
              Item(IDS_DUPLICATE_TARGET_TAB_MAC)
                  .command_id(IDC_DUPLICATE_TARGET_TAB)
                  .is_alternate()
                  .key_equivalent(@"", NSEventModifierFlagOption),
              Item(IDS_MUTE_SITE_MAC)
                  .command_id(IDC_WINDOW_MUTE_SITE),
              Item(IDS_MUTE_TARGET_SITE_MAC)
                  .command_id(IDC_MUTE_TARGET_SITE)
                  .is_alternate()
                  .key_equivalent(@"", NSEventModifierFlagOption),
              Item(IDS_PIN_TAB_MAC)
                  .command_id(IDC_WINDOW_PIN_TAB),
              Item(IDS_PIN_TARGET_TAB_MAC)
                  .command_id(IDC_PIN_TARGET_TAB)
                  .is_alternate()
                  .key_equivalent(@"", NSEventModifierFlagOption),
              Item(IDS_GROUP_TAB_MAC)
                  .command_id(IDC_WINDOW_GROUP_TAB),
              Item(IDS_GROUP_TARGET_TAB_MAC)
                  .command_id(IDC_GROUP_TARGET_TAB)
                  .is_alternate()
                  .key_equivalent(@"", NSEventModifierFlagOption),
              Item(IDS_TAB_CXMENU_CLOSEOTHERTABS)
                  .command_id(IDC_WINDOW_CLOSE_OTHER_TABS),
              Item(is_rtl ? IDS_TAB_CXMENU_CLOSETABSTOLEFT
                          : IDS_TAB_CXMENU_CLOSETABSTORIGHT)
                  .command_id(IDC_WINDOW_CLOSE_TABS_TO_RIGHT),
              Item(IDS_TAB_CXMENU_CLOSETABSBELOW)
                  .command_id(IDC_WINDOW_CLOSE_TABS_TO_RIGHT)
                  .set_hidden(true),
              Item(IDS_MOVE_TAB_TO_NEW_WINDOW)
                  .command_id(IDC_MOVE_TAB_TO_NEW_WINDOW),
              Item(IDS_TAB_CXMENU_ADD_TAB_TO_NEW_SPLIT)
                  .command_id(IDC_NEW_SPLIT_TAB),
              Item(IDS_SEARCH_TABS)
                  .command_id(IDC_TAB_SEARCH),""",
        """              // Ass: clean Tab menu (Space-scoped cycling/pin/close + Command Bar).
              Item(IDS_NEXT_TAB_MAC)
                  .command_id(IDC_CYCLE_TO_NEXT_TAB),
              Item(IDS_PREV_TAB_MAC)
                  .command_id(IDC_CYCLE_TO_PREV_TAB),
              Item(IDS_DUPLICATE_TAB_MAC)
                  .command_id(IDC_DUPLICATE_TAB),
              Item(IDS_MUTE_SITE_MAC)
                  .command_id(IDC_WINDOW_MUTE_SITE),
              Item(IDS_PIN_TAB_MAC)
                  .command_id(IDC_WINDOW_PIN_TAB),
              Item(IDS_TAB_CXMENU_CLOSEOTHERTABS)
                  .command_id(IDC_WINDOW_CLOSE_OTHER_TABS),
              Item(IDS_MOVE_TAB_TO_NEW_WINDOW)
                  .command_id(IDC_MOVE_TAB_TO_NEW_WINDOW),
              Item().custom_title(@"Command Bar...")
                  .command_id(IDC_ASS_COMMAND_BAR),""",
    )
    patch_once(
        main_menu_mm,
        "// Ass: clean Help menu (strip Chromium Feedback / Report Unsafe Site).",
        """  std::vector<Item> items = {};
#if BUILDFLAG(GOOGLE_CHROME_BRANDING)
  items.push_back(Item(IDS_FEEDBACK_MAC).command_id(IDC_FEEDBACK));
  bool is_profile_loaded =
      g_browser_process && g_browser_process->profile_manager() &&
      g_browser_process->profile_manager()->GetLastUsedProfileIfLoaded();
  if (is_profile_loaded && feedback::ReportUnsafeSiteDialog::IsEnabled(
                               *(g_browser_process->profile_manager()
                                     ->GetLastUsedProfileIfLoaded()))) {
    items.push_back(Item(IDS_REPORT_UNSAFE_SITE)
                        .command_id(IDC_REPORT_UNSAFE_SITE));
  }
#endif
  items.push_back(Item(IDS_HELP_MAC)""",
        """  // Ass: clean Help menu (strip Chromium Feedback / Report Unsafe Site).
  std::vector<Item> items = {};
  items.push_back(Item(IDS_HELP_MAC)""",
    )

    browser_cmds_cc = os.path.join(
        src, "chrome", "browser", "ui", "browser_commands.cc"
    )
    patch_once(
        browser_cmds_cc,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"',
        '#include "chrome/browser/ui/views/frame/browser_view.h"\n#include "chrome/browser/ass_sidebar/ass_sidebar_view.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        browser_cmds_cc,
        "ass_webui::SelectAdjacentSpaceTab(browser, /*forward=*/true);",
        """void SelectNextTab(BrowserWindowInterface* browser,
                   TabStripUserGestureDetails gesture_detail) {
  base::RecordAction(UserMetricsAction("SelectNextTab"));
  browser->GetTabStripModel()->SelectNextTab(gesture_detail);
}

void SelectPreviousTab(BrowserWindowInterface* browser,
                       TabStripUserGestureDetails gesture_detail) {
  base::RecordAction(UserMetricsAction("SelectPrevTab"));
  browser->GetTabStripModel()->SelectPreviousTab(gesture_detail);
}

bool IsCtrlTabMruEnabled(BrowserWindowInterface* browser) {
  return base::FeatureList::IsEnabled(features::kCtrlTabMru) &&
         browser->GetProfile()->GetPrefs()->GetBoolean(prefs::kCtrlTabMru);
}""",
        """void SelectNextTab(BrowserWindowInterface* browser,
                   TabStripUserGestureDetails gesture_detail) {
  base::RecordAction(UserMetricsAction("SelectNextTab"));
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL) {
    ass_webui::SelectAdjacentSpaceTab(browser, /*forward=*/true);
    return;
  }
  browser->GetTabStripModel()->SelectNextTab(gesture_detail);
}

void SelectPreviousTab(BrowserWindowInterface* browser,
                       TabStripUserGestureDetails gesture_detail) {
  base::RecordAction(UserMetricsAction("SelectPrevTab"));
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL) {
    ass_webui::SelectAdjacentSpaceTab(browser, /*forward=*/false);
    return;
  }
  browser->GetTabStripModel()->SelectPreviousTab(gesture_detail);
}

bool IsCtrlTabMruEnabled(BrowserWindowInterface* browser) {
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL) {
    return false;
  }
  return base::FeatureList::IsEnabled(features::kCtrlTabMru) &&
         browser->GetProfile()->GetPrefs()->GetBoolean(prefs::kCtrlTabMru);
}""",
    )
    patch_once(
        browser_cmds_cc,
        "ass_webui::SelectSpaceTabBySlot(browser, index, /*last=*/false)",
        """void SelectNumberedTab(BrowserWindowInterface* browser,
                       int index,
                       TabStripUserGestureDetails gesture_detail) {
  TabStripModel* model = browser->GetTabStripModel();""",
        """void SelectNumberedTab(BrowserWindowInterface* browser,
                       int index,
                       TabStripUserGestureDetails gesture_detail) {
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL &&
      ass_webui::SelectSpaceTabBySlot(browser, index, /*last=*/false)) {
    base::RecordAction(UserMetricsAction("SelectNumberedTab"));
    return;
  }
  TabStripModel* model = browser->GetTabStripModel();""",
    )
    patch_once(
        browser_cmds_cc,
        "ass_webui::SelectSpaceTabBySlot(browser, 0, /*last=*/true)",
        """void SelectLastTab(BrowserWindowInterface* browser,
                   TabStripUserGestureDetails gesture_detail) {
  TabStripModel* model = browser->GetTabStripModel();""",
        """void SelectLastTab(BrowserWindowInterface* browser,
                   TabStripUserGestureDetails gesture_detail) {
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL &&
      ass_webui::SelectSpaceTabBySlot(browser, 0, /*last=*/true)) {
    base::RecordAction(UserMetricsAction("SelectLastTab"));
    return;
  }
  TabStripModel* model = browser->GetTabStripModel();""",
    )
    patch_once(
        browser_cmds_cc,
        "ass_webui::CanCloseOtherTabsInSpace(browser);",
        """bool CanCloseOtherTabs(const BrowserWindowInterface* browser) {
  return browser->GetTabStripModel()->IsContextMenuCommandEnabled(
      browser->GetTabStripModel()->active_index(),
      TabStripModel::CommandCloseOtherTabs);
}""",
        """bool CanCloseOtherTabs(const BrowserWindowInterface* browser) {
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL) {
    return ass_webui::CanCloseOtherTabsInSpace(browser);
  }
  return browser->GetTabStripModel()->IsContextMenuCommandEnabled(
      browser->GetTabStripModel()->active_index(),
      TabStripModel::CommandCloseOtherTabs);
}""",
    )
    patch_once(
        browser_cmds_cc,
        "ass_webui::ToggleTabPinnedAt(",
        """void PinTab(BrowserWindowInterface* browser) {
  browser->GetTabStripModel()->ExecuteContextMenuCommand(
      browser->GetTabStripModel()->active_index(),
      TabStripModel::ContextMenuCommand::CommandTogglePinned);
}""",
        """void PinTab(BrowserWindowInterface* browser) {
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL) {
    ass_webui::ToggleTabPinnedAt(
        browser, browser->GetTabStripModel()->active_index());
    return;
  }
  browser->GetTabStripModel()->ExecuteContextMenuCommand(
      browser->GetTabStripModel()->active_index(),
      TabStripModel::ContextMenuCommand::CommandTogglePinned);
}""",
    )
    patch_once(
        browser_cmds_cc,
        "ass_webui::CloseOtherTabsInSpace(browser);",
        """void CloseOtherTabs(BrowserWindowInterface* browser) {
  browser->GetTabStripModel()->ExecuteContextMenuCommand(
      browser->GetTabStripModel()->active_index(),
      TabStripModel::CommandCloseOtherTabs);
}""",
        """void CloseOtherTabs(BrowserWindowInterface* browser) {
  if (browser &&
      browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL) {
    ass_webui::CloseOtherTabsInSpace(browser);
    return;
  }
  browser->GetTabStripModel()->ExecuteContextMenuCommand(
      browser->GetTabStripModel()->active_index(),
      TabStripModel::CommandCloseOtherTabs);
}""",
    )
    patch_once(
        browser_cmds_cc,
        "// Ass: ShowTabSearch opens Ass Command Bar.",
        """void ShowTabSearch(BrowserWindowInterface* browser) {
  if (organizer_panel::IsOrganizerPanelFeatureEnabled()) {""",
        """void ShowTabSearch(BrowserWindowInterface* browser) {
  // Ass: ShowTabSearch opens Ass Command Bar.
  if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser)) {
    if (bv->ass_sidebar_view()) {
      bv->ass_sidebar_view()->OpenCommandBar("navigate",
                                             /*prefill_url=*/false);
      return;
    }
  }
  if (organizer_panel::IsOrganizerPanelFeatureEnabled()) {""",
    )
    patch_once(
        browser_cmds_cc,
        "// Ass: vertical tab strip commands permanently disabled.",
        """void ToggleVerticalTabs(BrowserWindowInterface* browser) {
  tabs::VerticalTabStripStateController* controller =
      tabs::VerticalTabStripStateController::From(browser);
  if (!controller) {
    return;
  }
  controller->SetVerticalTabsEnabled(!controller->ShouldDisplayVerticalTabs());
}

void ToggleVerticalTabsExpandOnHover(BrowserWindowInterface* browser) {
  tabs::VerticalTabStripStateController* controller =
      tabs::VerticalTabStripStateController::From(browser);
  if (!controller) {
    return;
  }
  controller->SetExpandOnHoverEnabled(!controller->IsExpandOnHoverEnabled());
}

void ToggleCollapseVerticalTabs(BrowserWindowInterface* browser) {
  tabs::VerticalTabStripStateController* controller =
      tabs::VerticalTabStripStateController::From(browser);
  if (!controller) {
    return;
  }
  bool collapse = controller->GetCollapseState() ==
                  tabs::VerticalTabStripCollapseState::kExpanded;
  controller->RequestCollapse(collapse);
}""",
        """void ToggleVerticalTabs(BrowserWindowInterface* browser) {
  // Ass: vertical tab strip commands permanently disabled.
  (void)browser;
}

void ToggleVerticalTabsExpandOnHover(BrowserWindowInterface* browser) {
  (void)browser;
}

void ToggleCollapseVerticalTabs(BrowserWindowInterface* browser) {
  (void)browser;
}""",
    )
    patch_once(
        browser_cmds_cc,
        "// Ass: redirect FocusSearch away from hidden LocationBar.",
        """void FocusSearch(BrowserWindowInterface* browser) {
  // TODO(beng): replace this with FocusLocationBar
  base::RecordAction(UserMetricsAction("FocusSearch"));
  BrowserWindow::FromBrowser(browser)->GetLocationBar()->FocusSearch();
}""",
        """void FocusSearch(BrowserWindowInterface* browser) {
  // Ass: redirect FocusSearch away from hidden LocationBar.
  if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser)) {
    if (bv->ass_sidebar_view()) {
      bv->ass_sidebar_view()->FocusAddressBar();
      return;
    }
  }
}""",
    )

    patch_once(
        bcc_cc,
        "case IDC_ASS_TOGGLE_SIDEBAR:",
        """    case IDC_NEW_TAB: {
      // Ass: Cmd+T pops up the floating Command Bar in new_tab mode.""",
        """    case IDC_ASS_TOGGLE_SIDEBAR: {
      if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser_)) {
        if (bv->ass_sidebar_view()) {
          bv->ass_sidebar_view()->ToggleCollapsed();
        }
      }
      break;
    }
    case IDC_ASS_COMMAND_BAR: {
      if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser_)) {
        if (bv->ass_sidebar_view()) {
          bv->ass_sidebar_view()->OpenCommandBar("navigate",
                                                 /*prefill_url=*/false);
        }
      }
      break;
    }
    case IDC_ASS_COPY_CLEAN_URL: {
      if (ass_webui::CopyActiveTabCleanUrl(browser_)) {
        if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser_)) {
          if (bv->ass_sidebar_view()) {
            bv->ass_sidebar_view()->ShowToast("Clean URL copied");
          }
        }
      }
      break;
    }
    case IDC_ASS_COPY_FOR_AI: {
      if (ass_webui::CopyActiveTabForAi(browser_)) {
        if (BrowserView* bv = BrowserView::GetBrowserViewForBrowser(browser_)) {
          if (bv->ass_sidebar_view()) {
            bv->ass_sidebar_view()->ShowToast("Copied page for AI");
          }
        }
      }
      break;
    }
    case IDC_NEW_TAB: {
      // Ass: Cmd+T pops up the floating Command Bar in new_tab mode.""",
    )
    patch_once(
        bcc_cc,
        "// Ass: colliding Chromium commands disabled safely.",
        """    case IDC_HOME:
      Home(browser_, disposition);
      break;""",
        """    case IDC_HOME:
      // Ass: colliding Chromium commands disabled safely.
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_TOGGLE_VERTICAL_TABS:
      break;""",
        """    case IDC_TOGGLE_VERTICAL_TABS:
      ToggleVerticalTabs(browser_);
      break;
    case IDC_TOGGLE_VERTICAL_TABS_COLLAPSE:
#if !BUILDFLAG(IS_MAC)
      // On Mac, the logging for both the keyboard shortcut and the view menu
      // is handled in BrowserNativeWidgetMac::ExecuteCommand to correctly
      // distinguish between the two trigger sources.
      if (auto* controller =
              tabs::VerticalTabStripStateController::From(browser_)) {
        if (controller->IsCollapsed()) {
          base::RecordAction(base::UserMetricsAction(
              "VerticalTabs_TabStrip_KeyboardShortcutToggleUncollapsed"));
        } else {
          base::RecordAction(base::UserMetricsAction(
              "VerticalTabs_TabStrip_KeyboardShortcutToggleCollapsed"));
        }
      }
#endif  // !BUILDFLAG(IS_MAC)
      ToggleCollapseVerticalTabs(browser_);
      break;
    case IDC_VERTICAL_TABS_SEND_FEEDBACK:
      chrome::ShowFeedbackPage(browser_, feedback::kFeedbackSourceVerticalTabs,
                               /*description_template=*/"",
                               /*description_placeholder_text=*/"",
                               /*category_tag=*/"vertical_tabs",
                               /*extra_diagnostics=*/"");
      break;
    case IDC_TOGGLE_VERTICAL_TABS_EXPAND_ON_HOVER:
      ToggleVerticalTabsExpandOnHover(browser_);
      break;""",
        """    case IDC_TOGGLE_VERTICAL_TABS:
      break;
    case IDC_TOGGLE_VERTICAL_TABS_COLLAPSE:
    case IDC_VERTICAL_TABS_SEND_FEEDBACK:
    case IDC_TOGGLE_VERTICAL_TABS_EXPAND_ON_HOVER:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_NEW_ISOLATED_WINDOW:
      break;""",
        """    case IDC_NEW_ISOLATED_WINDOW:
      NewIncognitoWindow(profile());
      break;""",
        """    case IDC_NEW_ISOLATED_WINDOW:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_NEW_TAB_TO_RIGHT:
      break;""",
        """    case IDC_NEW_TAB_TO_RIGHT: {
      NewTabToRight(browser_);
      break;
    }""",
        """    case IDC_NEW_TAB_TO_RIGHT:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_SHOW_AS_TAB:
      break;""",
        """    case IDC_SHOW_AS_TAB:
      ConvertPopupToTabbedBrowser(browser_);
      break;""",
        """    case IDC_SHOW_AS_TAB:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_NEW_SPLIT_TAB:
      break;""",
        """    case IDC_NEW_SPLIT_TAB:
      if (!browser_->tab_strip_model()->GetActiveTab()->IsSplit()) {
        NewSplitTab(browser_, split_tabs::SplitTabLayout::kSideBySide,
                    split_tabs::SplitTabCreatedSource::kKeyboardShortcut);
      }
      break;
    case IDC_NAME_WINDOW:
      PromptToNameWindow(browser_);
      break;""",
        """    case IDC_NEW_SPLIT_TAB:
      break;
    case IDC_NAME_WINDOW:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_TOGGLE_FULLSCREEN_TOOLBAR:
      break;""",
        """    case IDC_TOGGLE_FULLSCREEN_TOOLBAR:
      chrome::ToggleAlwaysShowToolbarInFullscreen(browser_);
      break;""",
        """    case IDC_TOGGLE_FULLSCREEN_TOOLBAR:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_FOCUS_SEARCH:
      break;""",
        """    case IDC_FOCUS_SEARCH:
      base::RecordAction(base::UserMetricsAction("Accel_Focus_Search"));
      FocusSearch(browser_);
      break;""",
        """    case IDC_FOCUS_SEARCH:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_SHOW_BOOKMARK_BAR:
      break;""",
        """    case IDC_SHOW_BOOKMARK_BAR:
      ToggleBookmarkBar(browser_);
      break;
    case IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_SHOW:
      base::RecordAction(base::UserMetricsAction(
          "WrenchMenu_Bookmarks_AlwaysShowBookmarkBar"));
      SetBookmarkBarVisibilityState(
          browser_, bookmarks::BookmarkBarVisibilityState::kAlwaysShow);
      break;
    case IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_HIDE:
      base::RecordAction(base::UserMetricsAction(
          "WrenchMenu_Bookmarks_AlwaysHideBookmarkBar"));
      SetBookmarkBarVisibilityState(
          browser_, bookmarks::BookmarkBarVisibilityState::kAlwaysHide);
      break;
    case IDC_BOOKMARK_BAR_SUBMENU_ONLY_ON_NTP:
      base::RecordAction(base::UserMetricsAction(
          "WrenchMenu_Bookmarks_OnlyShowBookmarkBarOnNtp"));
      SetBookmarkBarVisibilityState(
          browser_, bookmarks::BookmarkBarVisibilityState::kOnlyShowOnNtp);
      break;
    case IDC_SHOW_FULL_URLS:
      ToggleShowFullURLs(browser_);
      break;
    case IDC_SHOW_GOOGLE_LENS_SHORTCUT:
      ToggleShowGoogleLensShortcut(browser_);
      break;
    case IDC_SHOW_AI_MODE_OMNIBOX_BUTTON:
      ToggleShowAiModeOmniboxButton(browser_);
      break;
    case IDC_SHOW_SEARCH_TOOLS:
      ToggleShowSearchTools(browser_);
      break;""",
        """    case IDC_SHOW_BOOKMARK_BAR:
      break;
    case IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_SHOW:
    case IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_HIDE:
    case IDC_BOOKMARK_BAR_SUBMENU_ONLY_ON_NTP:
    case IDC_SHOW_FULL_URLS:
    case IDC_SHOW_GOOGLE_LENS_SHORTCUT:
    case IDC_SHOW_AI_MODE_OMNIBOX_BUTTON:
    case IDC_SHOW_SEARCH_TOOLS:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_SHOW_AVATAR_MENU:
      break;""",
        """    case IDC_SHOW_AVATAR_MENU:
      ShowAvatarMenu(browser_);
      break;""",
        """    case IDC_SHOW_AVATAR_MENU:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_ROUTE_MEDIA:
      break;""",
        """    case IDC_ROUTE_MEDIA:
      RouteMediaInvokedFromAppMenu(browser_);
      break;""",
        """    case IDC_ROUTE_MEDIA:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_WINDOW_GROUP_TAB:
      break;""",
        """    case IDC_WINDOW_GROUP_TAB:
      GroupTab(browser_);
      break;

    // Tab group commands.
    case IDC_FOCUS_NEXT_TAB_GROUP:
      if (base::i18n::IsRTL()) {
        FocusPreviousTabGroup(browser_);
      } else {
        FocusNextTabGroup(browser_);
      }
      base::UmaHistogramEnumeration("TabGroups.Shortcuts",
                                    TabGroupShortcut::kFocusNextTabGroup);
      break;
    case IDC_FOCUS_PREV_TAB_GROUP:
      if (base::i18n::IsRTL()) {
        FocusNextTabGroup(browser_);
      } else {
        FocusPreviousTabGroup(browser_);
      }
      base::UmaHistogramEnumeration("TabGroups.Shortcuts",
                                    TabGroupShortcut::kFocusPrevTabGroup);
      break;
    case IDC_CLOSE_TAB_GROUP:
      CloseTabGroup(browser_);
      base::UmaHistogramEnumeration("TabGroups.Shortcuts",
                                    TabGroupShortcut::kCloseTabGroup);
      break;
    case IDC_CREATE_NEW_TAB_GROUP:
      CreateNewTabGroup(browser_);
      base::UmaHistogramEnumeration("TabGroups.Shortcuts",
                                    TabGroupShortcut::kCreateNewTabGroup);
      break;
    case IDC_ADD_NEW_TAB_TO_GROUP:
      AddNewTabToGroup(browser_);
      base::UmaHistogramEnumeration("TabGroups.Shortcuts",
                                    TabGroupShortcut::kAddNewTabToGroup);
      break;
    case IDC_GROUP_UNGROUPED_TABS:
      GroupAllUngroupedTabs(browser_);
      base::RecordAction(
          base::UserMetricsAction("TabGroups_GroupAllUngroupedTabs"));
      break;
    case IDC_ADD_NEW_TAB_RECENT_GROUP:
      AddNewTabToRecentGroup(browser_);
      break;
    case IDC_UNFOCUS_TAB_GROUP:
      ExitFocusMode(browser_, TabGroupFocusExitReason::kTabStripButton);
      break;
    case IDC_WINDOW_CLOSE_TABS_TO_RIGHT:
      CloseTabsToRight(browser_);
      break;""",
        """    case IDC_WINDOW_GROUP_TAB:
      break;
    case IDC_FOCUS_NEXT_TAB_GROUP:
    case IDC_FOCUS_PREV_TAB_GROUP:
    case IDC_CLOSE_TAB_GROUP:
    case IDC_CREATE_NEW_TAB_GROUP:
    case IDC_ADD_NEW_TAB_TO_GROUP:
    case IDC_GROUP_UNGROUPED_TABS:
    case IDC_ADD_NEW_TAB_RECENT_GROUP:
    case IDC_UNFOCUS_TAB_GROUP:
    case IDC_WINDOW_CLOSE_TABS_TO_RIGHT:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_PIN_TARGET_TAB:
      break;""",
        """    case IDC_PIN_TARGET_TAB:
      PinKeyboardFocusedTab(browser_);
      break;""",
        """    case IDC_PIN_TARGET_TAB:
      break;""",
    )
    patch_once(
        bcc_cc,
        """    case IDC_SHOW_READING_MODE_SIDE_PANEL:
      break;""",
        """    case IDC_SHOW_READING_MODE_SIDE_PANEL: {
      // Yes. This is a separate feature from the reading list.
      read_anything::ReadAnythingEntryPointController::ShowUI(
          browser_, read_anything::mojom::ReadAnythingOpenTrigger::kAppMenu);
      break;
    }

    case IDC_SHOW_READING_MODE_KEYBOARD: {
      read_anything::ReadAnythingEntryPointController::ToggleUI(
          browser_,
          read_anything::mojom::ReadAnythingOpenTrigger::kKeyboardShortcut);
      break;
    }

    case IDC_SHOW_CUSTOMIZE_CHROME_SIDE_PANEL: {
      ShowCustomizeChromeSidePanel(SidePanelOpenTrigger::kAppMenu,
                                   CustomizeChromeSection::kAppearance);
      break;
    }

    case IDC_SHOW_CUSTOMIZE_CHROME_TOOLBAR: {
      ShowCustomizeChromeSidePanel(SidePanelOpenTrigger::kAppMenu,
                                   CustomizeChromeSection::kToolbar);
      break;
    }""",
        """    case IDC_SHOW_READING_MODE_SIDE_PANEL:
      break;
    case IDC_SHOW_READING_MODE_KEYBOARD:
    case IDC_SHOW_CUSTOMIZE_CHROME_SIDE_PANEL:
    case IDC_SHOW_CUSTOMIZE_CHROME_TOOLBAR:
      break;""",
    )
    patch_once(
        bcc_cc,
        "// Ass: disable tab-group and omnibox-chrome commands in InitCommandState.",
        """  // Tab group commands
  command_updater_->UpdateCommandEnabled(IDC_ADD_NEW_TAB_TO_GROUP, true);
  command_updater_->UpdateCommandEnabled(IDC_CREATE_NEW_TAB_GROUP, true);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_NEXT_TAB_GROUP, true);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_PREV_TAB_GROUP, true);
  command_updater_->UpdateCommandEnabled(IDC_CLOSE_TAB_GROUP, true);
  command_updater_->UpdateCommandEnabled(IDC_GROUP_UNGROUPED_TABS, true);
  command_updater_->UpdateCommandEnabled(IDC_ADD_NEW_TAB_RECENT_GROUP, true);
  command_updater_->UpdateCommandEnabled(IDC_UNFOCUS_TAB_GROUP, true);

  // Omnibox commands
  command_updater_->UpdateCommandEnabled(IDC_SHOW_FULL_URLS, true);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_GOOGLE_LENS_SHORTCUT, true);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_SEARCH_TOOLS, true);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_AI_MODE_OMNIBOX_BUTTON, true);""",
        """  // Ass: disable tab-group and omnibox-chrome commands in InitCommandState.
  command_updater_->UpdateCommandEnabled(IDC_ADD_NEW_TAB_TO_GROUP, false);
  command_updater_->UpdateCommandEnabled(IDC_CREATE_NEW_TAB_GROUP, false);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_NEXT_TAB_GROUP, false);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_PREV_TAB_GROUP, false);
  command_updater_->UpdateCommandEnabled(IDC_CLOSE_TAB_GROUP, false);
  command_updater_->UpdateCommandEnabled(IDC_GROUP_UNGROUPED_TABS, false);
  command_updater_->UpdateCommandEnabled(IDC_ADD_NEW_TAB_RECENT_GROUP, false);
  command_updater_->UpdateCommandEnabled(IDC_UNFOCUS_TAB_GROUP, false);

  // Omnibox commands
  command_updater_->UpdateCommandEnabled(IDC_SHOW_FULL_URLS, false);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_GOOGLE_LENS_SHORTCUT, false);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_SEARCH_TOOLS, false);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_AI_MODE_OMNIBOX_BUTTON, false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_TOGGLE_VERTICAL_TABS, false);",
        """  command_updater_->UpdateCommandEnabled(IDC_NAME_WINDOW, true);
  command_updater_->UpdateCommandEnabled(IDC_TOGGLE_VERTICAL_TABS, true);
  command_updater_->UpdateCommandEnabled(IDC_VERTICAL_TABS_SEND_FEEDBACK, true);
  command_updater_->UpdateCommandEnabled(
      IDC_TOGGLE_VERTICAL_TABS_EXPAND_ON_HOVER, true);
  command_updater_->UpdateCommandEnabled(IDC_TOGGLE_VERTICAL_TABS_COLLAPSE,
                                         true);""",
        """  command_updater_->UpdateCommandEnabled(IDC_NAME_WINDOW, false);
  command_updater_->UpdateCommandEnabled(IDC_TOGGLE_VERTICAL_TABS, false);
  command_updater_->UpdateCommandEnabled(IDC_VERTICAL_TABS_SEND_FEEDBACK, false);
  command_updater_->UpdateCommandEnabled(
      IDC_TOGGLE_VERTICAL_TABS_EXPAND_ON_HOVER, false);
  command_updater_->UpdateCommandEnabled(IDC_TOGGLE_VERTICAL_TABS_COLLAPSE,
                                         false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_SHOW_READING_MODE_KEYBOARD, false);",
        """  command_updater_->UpdateCommandEnabled(IDC_SHOW_READING_MODE_SIDE_PANEL,
                                         true);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_READING_MODE_KEYBOARD, true);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_CUSTOMIZE_CHROME_SIDE_PANEL,
                                         true);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_CUSTOMIZE_CHROME_TOOLBAR,
                                         true);""",
        """  command_updater_->UpdateCommandEnabled(IDC_SHOW_READING_MODE_SIDE_PANEL,
                                         false);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_READING_MODE_KEYBOARD, false);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_CUSTOMIZE_CHROME_SIDE_PANEL,
                                         false);
  command_updater_->UpdateCommandEnabled(IDC_SHOW_CUSTOMIZE_CHROME_TOOLBAR,
                                         false);""",
    )
    patch_once(
        bcc_cc,
        "// Ass: disable Avatar menu and Home commands.",
        """#if BUILDFLAG(IS_CHROMEOS)
  command_updater_->UpdateCommandEnabled(IDC_TAKE_SCREENSHOT, true);
  // Chrome OS uses the system tray menu to handle multi-profiles. Avatar menu
  // is only required in incognito mode.
  command_updater_->UpdateCommandEnabled(
      IDC_SHOW_AVATAR_MENU, /*state=*/profile()->IsIncognitoProfile());
#else
  command_updater_->UpdateCommandEnabled(IDC_SHOW_AVATAR_MENU,
                                         /*state=*/normal_window);
#endif
  command_updater_->UpdateCommandEnabled(IDC_CARET_BROWSING_TOGGLE, true);
  // Navigation commands
  command_updater_->UpdateCommandEnabled(
      IDC_HOME,
      normal_window ||
          browser_->GetType() == BrowserWindowInterface::Type::TYPE_APP ||
          browser_->GetType() == BrowserWindowInterface::Type::TYPE_APP_POPUP);""",
        """#if BUILDFLAG(IS_CHROMEOS)
  command_updater_->UpdateCommandEnabled(IDC_TAKE_SCREENSHOT, true);
#endif
  // Ass: disable Avatar menu and Home commands.
  command_updater_->UpdateCommandEnabled(IDC_SHOW_AVATAR_MENU, false);
  command_updater_->UpdateCommandEnabled(IDC_CARET_BROWSING_TOGGLE, true);
  command_updater_->UpdateCommandEnabled(IDC_HOME, false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_ASS_TOGGLE_SIDEBAR, normal_window);",
        """  command_updater_->UpdateCommandEnabled(IDC_NEW_TAB_TO_RIGHT, supports_tabs);""",
        """  command_updater_->UpdateCommandEnabled(IDC_NEW_TAB_TO_RIGHT, false);
  command_updater_->UpdateCommandEnabled(IDC_ASS_TOGGLE_SIDEBAR, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_ASS_COMMAND_BAR, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_ASS_COPY_CLEAN_URL, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_ASS_COPY_FOR_AI, normal_window);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_TABS_TO_RIGHT, false);",
        """  command_updater_->UpdateCommandEnabled(IDC_WINDOW_MUTE_SITE, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_PIN_TAB, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_GROUP_TAB, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_TABS_TO_RIGHT,
                                         normal_window);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_OTHER_TABS,
                                         normal_window);""",
        """  command_updater_->UpdateCommandEnabled(IDC_WINDOW_MUTE_SITE, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_PIN_TAB, normal_window);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_GROUP_TAB, false);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_TABS_TO_RIGHT, false);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_OTHER_TABS,
                                         normal_window);""",
    )
    patch_once(
        bcc_cc,
        "command_updater->UpdateCommandEnabled(IDC_NEW_ISOLATED_WINDOW, false);",
        """  command_updater->UpdateCommandEnabled(
      IDC_NEW_ISOLATED_WINDOW,
      IncognitoModePrefs::IsIncognitoTypeAllowed(
          profile, IncognitoModePrefs::IncognitoModeType::kEnterprise));""",
        """  command_updater->UpdateCommandEnabled(IDC_NEW_ISOLATED_WINDOW, false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_WINDOW_GROUP_TAB, false);\n\n  // Page-related",
        """  command_updater_->UpdateCommandEnabled(IDC_WINDOW_PIN_TAB, is_normal);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_GROUP_TAB, is_normal);""",
        """  command_updater_->UpdateCommandEnabled(IDC_WINDOW_PIN_TAB, is_normal);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_GROUP_TAB, false);""",
    )
    patch_once(
        bcc_cc,
        "// Ass: keep Bookmark Bar disabled.",
        """  command_updater_->UpdateCommandEnabled(
      IDC_SHOW_BOOKMARK_BAR,
      common_enabled && !profile()->GetPrefs()->IsManagedPreference(
                            bookmarks::prefs::kShowBookmarkBar));
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU,
                                         common_enabled);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_SHOW,
                                         visibility_commands_enabled);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_HIDE,
                                         visibility_commands_enabled);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU_ONLY_ON_NTP,
                                         visibility_commands_enabled);""",
        """  // Ass: keep Bookmark Bar disabled.
  (void)common_enabled;
  (void)visibility_commands_enabled;
  command_updater_->UpdateCommandEnabled(IDC_SHOW_BOOKMARK_BAR, false);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU, false);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_SHOW,
                                         false);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU_ALWAYS_HIDE,
                                         false);
  command_updater_->UpdateCommandEnabled(IDC_BOOKMARK_BAR_SUBMENU_ONLY_ON_NTP,
                                         false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_SHOW_AS_TAB, false);",
        """  command_updater_->UpdateCommandEnabled(
      IDC_SHOW_AS_TAB,
      browser_->GetType() != BrowserWindowInterface::Type::TYPE_NORMAL &&
          !is_fullscreen &&
          browser_->GetType() != BrowserWindowInterface::Type::TYPE_DEVTOOLS &&
          browser_->GetType() !=
              BrowserWindowInterface::Type::TYPE_PICTURE_IN_PICTURE);

  // Focus various bits of UI
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_TOOLBAR, show_main_ui);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_LOCATION, show_location_bar);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_SEARCH, show_main_ui);""",
        """  command_updater_->UpdateCommandEnabled(IDC_SHOW_AS_TAB, false);

  // Focus various bits of UI
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_TOOLBAR, show_main_ui);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_LOCATION, show_location_bar);
  command_updater_->UpdateCommandEnabled(IDC_FOCUS_SEARCH, false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_TOGGLE_FULLSCREEN_TOOLBAR, false);",
        """  command_updater_->UpdateCommandEnabled(IDC_TOGGLE_FULLSCREEN_TOOLBAR,
                                         fullscreen_enabled);""",
        """  command_updater_->UpdateCommandEnabled(IDC_TOGGLE_FULLSCREEN_TOOLBAR, false);""",
    )
    patch_once(
        bcc_cc,
        "UpdateCommandAndActionEnabled(IDC_ROUTE_MEDIA, kActionRouteMedia, false);",
        """  UpdateCommandAndActionEnabled(IDC_ROUTE_MEDIA, kActionRouteMedia,
                                CanRouteMedia(browser_));""",
        """  UpdateCommandAndActionEnabled(IDC_ROUTE_MEDIA, kActionRouteMedia, false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_PIN_TARGET_TAB, false);",
        """  command_updater_->UpdateCommandEnabled(
      IDC_PIN_TARGET_TAB, normal_window && target_index.has_value());
  command_updater_->UpdateCommandEnabled(
      IDC_GROUP_TARGET_TAB, normal_window && target_index.has_value());""",
        """  command_updater_->UpdateCommandEnabled(IDC_PIN_TARGET_TAB, false);
  command_updater_->UpdateCommandEnabled(IDC_GROUP_TARGET_TAB, false);""",
    )
    patch_once(
        bcc_cc,
        "command_updater_->UpdateCommandEnabled(IDC_NEW_SPLIT_TAB, false);",
        """  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_TABS_TO_RIGHT,
                                         CanCloseTabsToRight(browser_));
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_OTHER_TABS,
                                         CanCloseOtherTabs(browser_));
  command_updater_->UpdateCommandEnabled(IDC_MOVE_TAB_TO_NEW_WINDOW,
                                         CanMoveActiveTabToNewWindow(browser_));
  command_updater_->UpdateCommandEnabled(
      IDC_NEW_SPLIT_TAB,
      browser_->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL);
  command_updater_->UpdateCommandEnabled(IDC_GROUP_UNGROUPED_TABS,
                                         CanGroupAllUngroupedTabs(browser_));""",
        """  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_TABS_TO_RIGHT, false);
  command_updater_->UpdateCommandEnabled(IDC_WINDOW_CLOSE_OTHER_TABS,
                                         CanCloseOtherTabs(browser_));
  command_updater_->UpdateCommandEnabled(IDC_MOVE_TAB_TO_NEW_WINDOW,
                                         CanMoveActiveTabToNewWindow(browser_));
  command_updater_->UpdateCommandEnabled(IDC_NEW_SPLIT_TAB, false);
  command_updater_->UpdateCommandEnabled(IDC_GROUP_UNGROUPED_TABS, false);""",
    )

    patch_once(
        bnw_mac,
        '#include "chrome/browser/ass_webui/ass_webui_controller.h"',
        '#include "chrome/app/chrome_command_ids.h"',
        '#include "chrome/app/chrome_command_ids.h"\n#include "chrome/browser/ass_webui/ass_webui_controller.h"',
    )
    patch_once(
        bnw_mac,
        "case IDC_ASS_COPY_CLEAN_URL:",
        """    case IDC_WINDOW_MUTE_SITE:
    case IDC_WINDOW_PIN_TAB: {""",
        """    case IDC_ASS_COPY_CLEAN_URL:
    case IDC_ASS_COPY_FOR_AI:
    case IDC_WINDOW_MUTE_SITE:
    case IDC_WINDOW_PIN_TAB: {""",
    )
    patch_once(
        bnw_mac,
        "case IDC_ASS_TOGGLE_SIDEBAR:",
        """  switch (tag) {""",
        """  switch (tag) {
    case IDC_ASS_TOGGLE_SIDEBAR:
    case IDC_ASS_COMMAND_BAR: {
      PrefService* prefs = browser->GetProfile()->GetPrefs();
      const bool is_key = NSApp.currentEvent &&
                          NSApp.currentEvent.type == NSEventTypeKeyDown;
      const char* key = (tag == IDC_ASS_TOGGLE_SIDEBAR)
                            ? ass_webui::kPrefShortcutSidebar
                            : ass_webui::kPrefShortcutCommandBar;
      if (is_key && prefs && prefs->FindPreference(key) &&
          !prefs->GetBoolean(key)) {
        result->enable = false;
      } else {
        result->enable &= ![AppController.sharedController keyWindowIsModal];
      }
      break;
    }""",
    )
    patch_once(
        bnw_mac,
        "// Ass: ignore vertical tabs & stock NewSplitTab in BrowserNativeWidgetMac.",
        """  if (command == IDC_TOGGLE_VERTICAL_TABS) {
    if (auto* controller =
            tabs::VerticalTabStripStateController::From(browser)) {
      const bool is_vertical = !controller->ShouldDisplayVerticalTabs();
      tabs::RecordVerticalTabStripModeChanged(
          is_vertical, tabs::VerticalTabStripEntryPoint::kMacViewMenu);
    }
  } else if (command == IDC_TOGGLE_VERTICAL_TABS_COLLAPSE) {
    if (auto* controller =
            tabs::VerticalTabStripStateController::From(browser)) {
      const bool is_view_menu = IsCommandTriggeredFromMacMenu(
          IDC_VIEW_MENU, IDC_TOGGLE_VERTICAL_TABS_COLLAPSE);

      if (is_view_menu) {
        if (controller->IsCollapsed()) {
          base::RecordAction(base::UserMetricsAction(
              "VerticalTabs_TabStrip_ViewMenuToggleUncollapsed"));
        } else {
          base::RecordAction(base::UserMetricsAction(
              "VerticalTabs_TabStrip_ViewMenuToggleCollapsed"));
        }
      } else {
        if (controller->IsCollapsed()) {
          base::RecordAction(base::UserMetricsAction(
              "VerticalTabs_TabStrip_KeyboardShortcutToggleUncollapsed"));
        } else {
          base::RecordAction(base::UserMetricsAction(
              "VerticalTabs_TabStrip_KeyboardShortcutToggleCollapsed"));
        }
      }
    }
  } else if (command == IDC_NEW_SPLIT_TAB) {
    const bool is_tab_menu =
        IsCommandTriggeredFromMacMenu(IDC_TAB_MENU, IDC_NEW_SPLIT_TAB);

    split_tabs::SplitTabCreatedSource source =
        is_tab_menu ? split_tabs::SplitTabCreatedSource::kMacMenuBar
                    : split_tabs::SplitTabCreatedSource::kKeyboardShortcut;

    if (!browser->tab_strip_model()->GetActiveTab()->IsSplit()) {
      chrome::NewSplitTab(browser, split_tabs::SplitTabLayout::kSideBySide,
                          source);
      return true;
    }
  } else if (command == IDC_CLEAR_BROWSING_DATA) {""",
        """  // Ass: ignore vertical tabs & stock NewSplitTab in BrowserNativeWidgetMac.
  if (command == IDC_TOGGLE_VERTICAL_TABS ||
      command == IDC_TOGGLE_VERTICAL_TABS_COLLAPSE ||
      command == IDC_NEW_SPLIT_TAB) {
    (void)&IsCommandTriggeredFromMacMenu;
    return false;
  } else if (command == IDC_CLEAR_BROWSING_DATA) {""",
    )

    patch_once(
        ba_cc,
        "// Ass: TabSearch calls ShowTabSearch -> Ass Command Bar; vertical tab actions disabled.",
        """  root_action_item_->AddChild(
      ChromeMenuAction(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                chrome::ShowTabSearch(bwi);
              },
              bwi),
          kActionTabSearch, IDS_TAB_SEARCH_MENU, IDS_TAB_SEARCH_MENU,
          features::IsRoundedIconsEnabled()
              ? vector_icons::kKeyboardArrowDownIcon
              : vector_icons::kExpandMoreOldIcon)
          .SetProperty(
              actions::kActionItemPinnableKey,
              static_cast<std::underlying_type_t<actions::ActionPinnableState>>(
                  actions::ActionPinnableState::kNotPinnable))
          .SetAccelerator(GetAcceleratorForCommandId(IDC_TAB_SEARCH))
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                if (context.GetProperty(chrome::kActionInvocationSourceKey) ==
                    chrome::ActionInvocationSource::kAppMenu) {
                  tabs::RecordVerticalTabStripModeChanged(
                      !tabs::VerticalTabStripStateController::From(bwi)
                           ->ShouldDisplayVerticalTabs(),
                      tabs::VerticalTabStripEntryPoint::kAppMenu);
                }
                chrome::ToggleVerticalTabs(bwi);
              },
              bwi))
          .SetActionId(kActionToggleVerticalTabs)
          .SetText(l10n_util::GetStringUTF16(IDS_SWITCH_TO_VERTICAL_TAB))
          .SetTooltipText(l10n_util::GetStringUTF16(IDS_SWITCH_TO_VERTICAL_TAB))
          .SetImage(ui::ImageModel::FromVectorIcon(
              features::IsRoundedIconsEnabled() ? kDockToRightIcon
                                                : kDockToLeftOldIcon))
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                chrome::ToggleVerticalTabsExpandOnHover(bwi);
              },
              bwi))
          .SetActionId(kActionToggleVerticalTabsExpandOnHover)
          .SetText(l10n_util::GetStringUTF16(
              IDS_VERTICAL_TABS_ENABLE_EXPAND_ON_HOVER))
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                auto* controller =
                    tabs::VerticalTabStripStateController::From(bwi);
                if (!controller) {
                  // The controller is only instantiated for normal browsers.
                  return;
                }
                bool collapse = controller->GetCollapseState() ==
                                tabs::VerticalTabStripCollapseState::kExpanded;
                controller->RequestCollapse(collapse);
                if (context.GetProperty(chrome::kActionInvocationSourceKey) ==
                    chrome::ActionInvocationSource::kKeyboardShortcut) {
                  base::RecordAction(base::UserMetricsAction(
                      collapse ? "VerticalTabs_TabStrip_"
                                 "KeyboardShortcutToggleCollapsed"
                               : "VerticalTabs_TabStrip_"
                                 "KeyboardShortcutToggleUncollapsed"));
                } else {
                  base::RecordAction(base::UserMetricsAction(
                      collapse
                          ? "VerticalTabs_TabStrip_ButtonToggleCollapsed"
                          : "VerticalTabs_TabStrip_ButtonToggleUncollapsed"));
                }
              },
              bwi))
          .SetActionId(kActionToggleCollapseVertical)
          .SetAccelerator(ui::Accelerator(
              ui::VKEY_L, ui::EF_SHIFT_DOWN | ui::EF_PLATFORM_ACCELERATOR))
          .SetEnabled(false)
          .Build());

  root_action_item_->AddChild(
      actions::ActionItem::Builder(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                chrome::ShowFeedbackPage(bwi,
                                         feedback::kFeedbackSourceVerticalTabs,
                                         /*description_template=*/"",
                                         /*description_placeholder_text=*/"",
                                         /*category_tag=*/"vertical_tabs",
                                         /*extra_diagnostics=*/"");
              },
              bwi))
          .SetActionId(kActionVerticalTabsSendFeedback)
          .SetText(l10n_util::GetStringUTF16(IDS_VERTICAL_TABS_SEND_FEEDBACK))
          .SetImage(ui::ImageModel::FromVectorIcon(
              features::IsRoundedIconsEnabled()
                  ? vector_icons::kFeedbackIcon
                  : vector_icons::kFeedbackOldIcon,
              ui::kColorIcon))
          .Build());""",
        """  // Ass: TabSearch calls ShowTabSearch -> Ass Command Bar; vertical tab actions disabled.
  root_action_item_->AddChild(
      ChromeMenuAction(
          base::BindRepeating(
              [](BrowserWindowInterface* bwi, actions::ActionItem* item,
                 actions::ActionInvocationContext context) {
                chrome::ShowTabSearch(bwi);
              },
              bwi),
          kActionTabSearch, IDS_TAB_SEARCH_MENU, IDS_TAB_SEARCH_MENU,
          features::IsRoundedIconsEnabled()
              ? vector_icons::kKeyboardArrowDownIcon
              : vector_icons::kExpandMoreOldIcon)
          .SetProperty(
              actions::kActionItemPinnableKey,
              static_cast<std::underlying_type_t<actions::ActionPinnableState>>(
                  actions::ActionPinnableState::kNotPinnable))
          .Build());

  for (actions::ActionId disabled_vt_id : {
           kActionToggleVerticalTabs,
           kActionToggleVerticalTabsExpandOnHover,
           kActionToggleCollapseVertical,
           kActionVerticalTabsSendFeedback,
       }) {
    root_action_item_->AddChild(actions::ActionItem::Builder()
                                    .SetActionId(disabled_vt_id)
                                    .SetEnabled(false)
                                    .Build());
  }""",
    )

    rvcm_cc = os.path.join(
        src,
        "chrome",
        "browser",
        "renderer_context_menu",
        "render_view_context_menu.cc",
    )
    patch_once(
        rvcm_cc,
        "// Ass: Lens image search stripped from context menu.",
        """void RenderViewContextMenu::AppendSearchWebForImageItems() {
  if (!params_.has_image_contents) {
    return;
  }

  if (!IsSearchAllowedByPolicy()) {
    return;
  }

  const auto* provider = GetImageSearchProvider();
  if (!provider) {
    return;
  }

  const int search_for_image_idc = GetSearchForImageIdc();
  auto* entry_point_controller =
      GetBrowser() ? lens::LensOverlayEntryPointController::From(GetBrowser())
                   : nullptr;
  ui::ImageModel icon = GetLensContextMenuIcon();
  if (entry_point_controller && entry_point_controller->IsEnabled() &&
      lens::features::UseLensOverlayForImageSearch()) {
    // If the entrypoint is ephermally hidden, don't add the item.
    if (!entry_point_controller->AreVisible()) {
      return;
    }
    menu_model_.AddItemWithStringIdAndIcon(
        search_for_image_idc, IDS_LENS_OVERLAY_IMAGE_ENTRYPOINT_LABEL_ALT3,
        icon);
  } else {
    menu_model_.AddItemWithIcon(
        search_for_image_idc,
        l10n_util::GetStringFUTF16(IDS_CONTENT_CONTEXT_SEARCHLENSFORIMAGE,
                                   provider->short_name()),
        icon);
  }
  const int command_index =
      menu_model_.GetIndexOfCommandId(search_for_image_idc).value();
  menu_model_.SetElementIdentifierAt(command_index, kSearchForImageItem);

  MaybePrepareForLensQuery();
}""",
        """void RenderViewContextMenu::AppendSearchWebForImageItems() {
  // Ass: Lens image search stripped from context menu.
}""",
    )
    patch_once(
        rvcm_cc,
        "// Ass: Cast & Lens video frame search stripped from video context menu.",
        """    if (media_router::MediaRouterEnabled(browser_context_)) {
      menu_model_.AddItemWithStringIdAndIcon(
          IDC_ROUTE_MEDIA, IDS_MEDIA_ROUTER_MENU_ITEM_TITLE,
          ui::ImageModel::FromVectorIcon(features::IsRoundedIconsEnabled()
                                             ? kCastIcon
                                             : kCastChromeRefreshOldIcon,
                                         ui::kColorMenuIcon, kTabMenuIconSize));
    }""",
        """    // Ass: Cast & Lens video frame search stripped from video context menu.""",
    )
    patch_once(
        rvcm_cc,
        "// Ass: video frame Lens search stripped.",
        """  // Search for video frame menu item.
  if (base::FeatureList::IsEnabled(media::kContextMenuSearchForVideoFrame) &&
      IsSearchAllowedByPolicy()) {
    const int search_for_video_frame_idc = GetSearchForVideoFrameIdc();
    auto* entry_point_controller =
        GetBrowser() ? lens::LensOverlayEntryPointController::From(GetBrowser())
                     : nullptr;
    bool item_added = false;
    ui::ImageModel icon = GetLensContextMenuIcon();

    if (entry_point_controller && entry_point_controller->IsEnabled() &&
        lens::features::UseLensOverlayForVideoFrameSearch()) {
      // Add the item only if the entrypoint is visible.
      if (entry_point_controller->AreVisible()) {
        target_model->AddItemWithStringIdAndIcon(
            search_for_video_frame_idc,
            IDS_LENS_OVERLAY_VIDEO_ENTRYPOINT_LABEL_ALT3, icon);
        item_added = true;
      }
    } else {
      const auto* provider = GetImageSearchProvider();
      if (provider) {
        target_model->AddItemWithIcon(
            search_for_video_frame_idc,
            l10n_util::GetStringFUTF16(IDS_CONTENT_CONTEXT_SEARCHFORVIDEOFRAME,
                                       GetImageSearchProviderName(provider)),
            icon);
        item_added = true;
      }
    }

    if (item_added) {
      // Used for interactive tests. See LensOverlayControllerCUJTest.
      target_model->SetElementIdentifierAt(target_model->GetItemCount() - 1,
                                           kSearchForVideoFrameItem);

      MaybePrepareForLensQuery();
    }
  }""",
        """  // Ass: video frame Lens search stripped.""",
    )
    patch_once(
        rvcm_cc,
        "// Ass: Cast & Reading Mode stripped from page/media context menus.",
        """void RenderViewContextMenu::AppendMediaRouterItem() {
  if (media_router::MediaRouterEnabled(browser_context_)) {
    AddItemWithOptionalIcon(IDC_ROUTE_MEDIA, IDS_MEDIA_ROUTER_MENU_ITEM_TITLE,
                            features::IsRoundedIconsEnabled()
                                ? kCastIcon
                                : kCastChromeRefreshOldIcon);
  }
}

void RenderViewContextMenu::AppendReadAnythingItem() {
  if (menu_model_.GetIndexOfCommandId(IDC_CONTENT_CONTEXT_OPEN_IN_READING_MODE)
          .has_value()) {
    return;
  }

  const bool is_menu_simplification_enabled =
      features::IsMenuSimplificationEnabled();
  if (is_menu_simplification_enabled && params_.is_editable) {
    return;
  }

  // Show Read Anything option if it's not already open in the side panel.
  if (IsNormalBrowser() && !IsReadAnythingEntryShowing(GetBrowser())) {
    menu_model_.AddItemWithStringId(IDC_CONTENT_CONTEXT_OPEN_IN_READING_MODE,
                                    IDS_CONTENT_CONTEXT_READING_MODE);

    if (is_menu_simplification_enabled) {
      menu_model_.SetIconForCommandId(
          IDC_CONTENT_CONTEXT_OPEN_IN_READING_MODE,
          ui::ImageModel::FromVectorIcon(features::IsRoundedIconsEnabled()
                                             ? kMenuBookIcon
                                             : kMenuBookChromeRefreshOldIcon,
                                         ui::kColorMenuIcon, kTabMenuIconSize));
    }

    if (features::IsReadAnythingImprovedUiEnabled()) {
      menu_model_.AddItemWithStringId(IDC_CONTENT_CONTEXT_LISTEN_TO_THIS_PAGE,
                                      IDS_CONTENT_CONTEXT_LISTEN_TO_THIS_PAGE);
      if (is_menu_simplification_enabled) {
        menu_model_.SetIconForCommandId(
            IDC_CONTENT_CONTEXT_LISTEN_TO_THIS_PAGE,
            ui::ImageModel::FromVectorIcon(kPlayCircleIcon, ui::kColorMenuIcon,
                                           kTabMenuIconSize));
      }
    }
  }
}""",
        """void RenderViewContextMenu::AppendMediaRouterItem() {
  // Ass: Cast & Reading Mode stripped from page/media context menus.
}

void RenderViewContextMenu::AppendReadAnythingItem() {}""",
    )
    patch_once(
        rvcm_cc,
        "// Ass: Lens region search & Ask Google stripped from context menu.",
        """void RenderViewContextMenu::AppendRegionSearchItem() {
  auto* entry_point_controller =
      GetBrowser() ? lens::LensOverlayEntryPointController::From(GetBrowser())
                   : nullptr;
  ui::ImageModel icon = GetLensContextMenuIcon();

  if (entry_point_controller && entry_point_controller->IsEnabled()) {
    // If the entrypoint is ephermally hidden, exit early so the item is not
    // added.
    if (!entry_point_controller->AreVisible()) {
      return;
    }

    // Check both params so that the submenu is not used if there is only one
    // subitem.
    const bool use_submenu =
        contextual_tasks::kContextualTasksContextMenuSubmenu.Get() &&
        contextual_tasks::kContextualTasksContextMenuShowAskGoogle.Get();
    ui::SimpleMenuModel* target_model =
        use_submenu ? &contextual_tasks_submenu_model_ : &menu_model_;

    if (contextual_tasks::kContextualTasksContextMenuShowAskGoogle.Get()) {
      target_model->AddItemWithStringIdAndIcon(
          IDC_CONTENT_CONTEXT_ASK_GOOGLE_ABOUT_THIS_PAGE,
          IDS_CONTEXTUAL_SEARCH_ASK_GOOGLE_ABOUT_THIS_PAGE,
          ui::ImageModel::FromVectorIcon(features::IsRoundedIconsEnabled()
                                             ? omnibox::kSearchSparkIcon
                                             : omnibox::kSearchSparkOldIcon,
                                         ui::kColorMenuIcon, kTabMenuIconSize));
      const int ask_google_command_index =
          target_model
              ->GetIndexOfCommandId(
                  IDC_CONTENT_CONTEXT_ASK_GOOGLE_ABOUT_THIS_PAGE)
              .value();
      target_model->SetElementIdentifierAt(ask_google_command_index,
                                           kAskGoogleAboutThisPageItem);
    }

    target_model->AddItemWithStringIdAndIcon(
        IDC_CONTENT_CONTEXT_LENS_REGION_SEARCH,
        lens::GetLensOverlayEntrypointLabelAltIds(/*is_context_menu=*/true),
        icon);
    const int command_index =
        target_model
            ->GetIndexOfCommandId(IDC_CONTENT_CONTEXT_LENS_REGION_SEARCH)
            .value();
    target_model->SetElementIdentifierAt(command_index, kRegionSearchItem);

    // If using the submenu, attach it to the parent menu model.
    if (use_submenu) {
      menu_model_.AddSubMenuWithStringId(
          IDC_CONTENT_CONTEXT_CONTEXTUAL_TASKS_SUBMENU,
          IDS_CONTEXTUAL_SEARCH_SEARCH_WITH_GOOGLE,
          &contextual_tasks_submenu_model_);
      const int submenu_index =
          menu_model_
              .GetIndexOfCommandId(IDC_CONTENT_CONTEXT_CONTEXTUAL_TASKS_SUBMENU)
              .value();
      menu_model_.SetElementIdentifierAt(submenu_index,
                                         kContextualTasksSubmenuItem);
    }

    return;
  }

  // GetImageSearchProvider can return null in unit tests or when the default
  // search provider is disabled by policy. In these cases, we align with the
  // search web for image menu item by not adding the region search menu item.
  const TemplateURL* provider = GetImageSearchProvider();
  if (provider) {
    const int region_search_idc = GetRegionSearchIdc();
    const int resource_id = IDS_CONTENT_CONTEXT_LENS_REGION_SEARCH;

    ui::ImageModel fallback_icon = icon;
    if (!search::DefaultSearchProviderIsGoogle(GetProfile())) {
      fallback_icon = ui::ImageModel();
    }

    menu_model_.AddItemWithIcon(
        region_search_idc,
        l10n_util::GetStringFUTF16(resource_id,
                                   GetImageSearchProviderName(provider)),
        fallback_icon);

    menu_model_.SetElementIdentifierAt(
        menu_model_.GetIndexOfCommandId(region_search_idc).value(),
        kRegionSearchItem);

    MaybePrepareForLensQuery();
  }
}""",
        """void RenderViewContextMenu::AppendRegionSearchItem() {
  // Ass: Lens region search & Ask Google stripped from context menu.
  (void)&GetLensContextMenuIcon;
}""",
    )
    patch_once(
        rvcm_cc,
        "// Ass: Lens region search query disabled.",
        """bool RenderViewContextMenu::CanAppendRegionSearchItem() const {
  if (!IsRegionSearchEnabled()) {
    return false;
  }

  auto* entry_point_controller =
      GetBrowser() ? lens::LensOverlayEntryPointController::From(GetBrowser())
                   : nullptr;

  if (entry_point_controller && entry_point_controller->IsEnabled()) {
    return entry_point_controller->AreVisible();
  }

  return GetImageSearchProvider() != nullptr;
}""",
        """bool RenderViewContextMenu::CanAppendRegionSearchItem() const {
  // Ass: Lens region search query disabled.
  return false;
}""",
    )

    print("wire_chromium.py: OK — all Chromium 156 Ass hooks applied.")


if __name__ == "__main__":
    main()
