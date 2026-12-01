# ass: design

How ass looks, and why. Updated whenever a design decision changes. Read it before any visual work.

The working source for tokens and early prototypes is `design/shell-prototype.html` and `design/tokens.css`, synced byte-for-byte with `webui/tokens.css`. All shipped WebUI pages live under `webui/` (`chrome/`, `start/`, `theme/`, `settings/`, `library/`, `cmdk/`, `popover/`, `about/`, `agents/`, `welcome/`, `extensions/`, `history/`, `downloads/`).

## Principles

- Black and white is the default theme. Marks, icons and art must work in 1-bit and in any single color.
- The user can change all of it. Every color, and the dot art, comes from theme tokens. Nothing is hard-coded in a component.
- Imagery is built from dots. It must not look like another company's dot identity.
- Nothing generic, and nothing decorative without a reason. A design is rendered and looked at before anyone calls it done.
- Normal browser behavior follows platform conventions on macOS while keeping a distinct visual identity. The chrome, icons, and assets are original to ass.
- One brand everywhere. Colors, type, spacing, motion, and wording derive strictly from `design/tokens.css` (`webui/tokens.css`), enforced by `scripts/check-webui-tokens.py`.

## Decisions

All of this is in the prototype, except where a section says it is not.

### Theme

- Two colors draw everything: ink and ground. The default pair is black and white and follows the system light or dark setting.
- Every other color (borders, hover, muted text, raised surfaces) is mixed from those two. No third color is stored anywhere.
- The user can pick any pair at or above 7.5 to 1. The contrast ratio is shown live, and a pair under 7.5 to 1 is refused with its ratio shown. At that floor every word in ink stays at 4.5 to 1 or more on every ground it is drawn on; with a pair at 4.5 to 1 the words on a raised ground come to 3.35 to 1. This is the build, and it is stricter than the design as approved, which lets any pair through and warns under 4.5 to 1. Which of the two stays is open.
- Corner radius, dot pattern, dot shape and dot density are settings too.

### Dot art

- Our own canvas renderer. Patterns: honeycomb (default), matrix, spiral. Dot shape: round or square. The pattern buttons show a plain round patch of each grid, not a small mark.
- A dot's area follows how much light reaches its patch of the form, as if the outline were inflated like a cushion. The resting light is mostly from the front.
- A dot on the edge is drawn smaller in proportion to how much of its cell the form covers. This is what keeps the outline true.
- Motion carries state. On the start page the light follows the pointer. One fast-turning light means loading, and two lights turning opposite ways mean an agent is at work. With reduced motion, everything is still.
- Verified by rendering each grid against the solid shape: a diagonal (45 degree) grid cuts the round end to a point and the form reads as a heart. Honeycomb keeps it round. Tested lobes up, before the mark was turned over. The honeycomb grid is the same upside down, and the turned mark was rendered on it at every size.

### The mark

- The outline is a construction, so it can be redrawn exactly: 1.18 times as wide as tall; one bowl (superellipse, exponent 2.5) on top of two lobes (superellipses, exponent 2.4); all three meet at the widest point, 60% of the height from the top. The cleft is at the bottom center.
- It was first drawn lobes up and turned over on 2026-11-23: the same construction mirrored top to bottom. The code still builds it lobes up and turns it over. "The turn" below means that day's change. Proportions, cleft depths, the size rule and the light did not change with it.
- The cleft is 15% of the height when the mark is filled in at 32 pixels and up, and in dot art finer than 13 across. It is drawn that deep so that the two lobes read.
- In the dotted icon (11 across) the cleft is 19%, so that it is two rows of dots deep.
- In an icon of 96 pixels and up (the mark itself at least 80 pixels wide): drawn in dots (honeycomb, 11 across, every dot full size except at the edge).
- Smaller than that: filled in. Dots blur there. The cleft is never less than 3.5 pixels deep, so it gets deeper as the mark gets smaller (30% at most).
- The small marks in the address field and on a tab are always filled in. While a page loads or an agent works they fade in and out, and never turn into dots.
- A tab shows its site's icon in place of the mark when the site has one. That slot and the tab's title are the site's to fill, so nothing a person has to trust is shown there. An agent at work in a tab is shown by the Agent tag, which the browser draws beside the title; the fade alone never carries it. The New tab row keeps what a site cannot copy: no close button, a plus that turns to full ink under the pointer, and its place below the list.
- On the agent screen the mark is 96 pixels wide, in dots. Two lights turn in it while the agent works.
- Measured after the turn, 2026-11-23: width over height 1.18; half-width 0.67 at 10% of the height, 0.80 at 17%, 0.94 at 33%, 1.00 at 50%, 0.93 at 84%; cleft 15% of the height, measured from the bottom. These are the earlier figures mirrored.
- Rendered after the turn: every size from 144 down to 16 on both grounds, the dotted ones with the outline of the filled-in shape drawn over them; and each small size alone, magnified, at 1x and 2x: 48, 32, 24, 18 and 16 on the plate, and the bare mark at 28, 20, 16, 14 and 12. The cleft shows in each.
- In dots, the cleft is never less than two rows deep: 19% at 11 across, 16% at 13 across, 15% from there up.
- The mark always uses round dots on the honeycomb grid, whatever the user chose for the art. It needs one color.

### The app icon (2026-11-24)

- Made by `design/app-icon/build.sh` from `design/app-icon/icon.html`. The page carries the prototype's drawing code unchanged and names the line ranges it copied. Headless Chrome draws the PNGs and `iconutil` packs `resources/mac/Ass.icns`. Two runs give the same file (Chrome 158).
- First version: a black plate with a white mark. The plate's colour is not settled. The same page draws a white plate with a black mark (`?variant=light`). That one is a preview and is not in the app. Both, side by side on a dark and a light ground: `design/app-icon/black-and-white.png`.
- The plate: Apple's grid for a macOS app icon, a 1024 canvas with a plate of 824 and continuous corners of radius 185.4. The corner's control points are the widely published reconstruction, not an Apple file. The plate's margin is rounded down to a whole pixel at each size, which is the plate macOS 27.2 draws itself (measured at six sizes).
- The mark fills 84% of the plate's width, as in the prototype's own app icon. Rendered at 88%, the side dots crowd the plate's edge.
- Dots or filled in: the 16, 32, 64 and 128 pixel images are filled in, and 256 and up are in dots. The 128 image would pass the size rule (its mark is 87 pixels wide), but macOS shrinks that image for every icon of 36 to 48 points on a 2x screen, the Dock among them, and the dots then fall under the rule and blur. Rendered both ways and looked at. So an icon of up to 64 points on a 2x screen shows the filled-in mark, the Dock among them. From 68 points up macOS takes the 256 image and the mark is in dots, at least 92 pixels wide (read back for the real app at 68, 72, 76, 80 and 96 points).
- What macOS 27.2 does with it, read back through `NSWorkspace` for the built app and not looked at on a screen: at 64 pixels and up, and at every size on a 2x screen, it keeps our plate, cuts it with its own mask, and adds a light rim, a soft shadow and a slight shading over the mark. At 16 and 32 pixels on a 1x screen it sets the icon inside a grey plate of its own, as it does for three other apps on the same Mac that ship the same kind of icon file. A full-bleed square is shrunk onto the system's plate, so the mark gets smaller. An icon file without the small images is shrunk into mush.
- The way out of that grey plate is Apple's newer icon format. It is compiled by a tool that comes with Xcode, which our build does not need (`docs/ARCHITECTURE.md`, D3). Not done.
- At 16 pixels the cleft is a notch two pixels deep. It reads, and it is the weakest size.

### The address field (2026-11-25)

- The hint, "Search or type an address", shows only while the field is being edited. At rest an empty field shows the mark and no words.
- So the start page's field at rest differs in shape from the field of a tab that has loaded nothing. That tab shows `about:blank`, muted like every address that is not a web address.
- An address typed for a new tab, or for a tab on the start page, shows in the field from Enter until its page answers, with its host as the tab's title. A tab that already shows a site keeps that site's address until the new page answers. Read from the sidebar's state in test runs; no picture of it was taken.
- After a start that puts the start page in front, the field is in its edit state, empty, as after Cmd+T: raised, with its hint. No panel and no scrim open until something is typed, so the tab list is not covered.
- Drawn in headless Chrome 158 at 2x, in light and dark: the start page at rest and while edited, `about:blank`, and no tab. Looked at in the app, in its test window mode: the start page at rest, and the field while it is edited right after a start, light and dark; one of those two pictures caught the caret. Not looked at: the caret in a real window, and a 1x screen.

### The question card (2026-11-25)

- When the browser has to ask about the page in front, it asks in a card at the sidebar's foot, and no window opens over the page. It asks about five things. A Reload of a page that came from a form asks before that page's address is loaded again. Closing a tab that is downloading ("Closing this tab cancels its downloads.", Cancel / Close tab). Quitting while downloading ("Quitting cancels every download.", Cancel / Quit). A file that can run on the Mac ("This file can run on your Mac.", Cancel / Keep). A file that came over an insecure connection ("This file came over an insecure connection.", Cancel / Keep).
- The card holds the site, as its host and nothing more, one sentence in our words, and two answers. A question about a file names the file on its own line, between the site and the sentence, cut like the list's names. A question about a close or a quit names no site. A page gets no word of its own into it but a file's name. A host too long for the card is cut at its start, so its end, which names the site, stays.
- The two answers are the same size and are drawn alike. Neither is the default, and the keyboard does not move to the card, so a key meant for the page answers nothing.
- An answer cannot be taken at once. Both are drawn at 35% for the Mac's double-click time after the card appears, at least half a second. After that an answer counts only once the pointer or the keyboard has come to it, and it lights up under the pointer only from then on. A pointer that already rests where the answer appears has to leave and come back. If the sidebar loses the keyboard while an answer holds it, the answer lets it go, and the keyboard has to be brought back to it.
- The card fades in where it stands. Nothing slides, so nothing moves under the pointer.
- It is not in the prototype yet. It is built from the sidebar's own tokens: the raised surface, the radius and the shadow of the address field.
- Looked at in the app, in its test window mode, light and dark: the card with its answers waiting and with them live. Not looked at: a 1x screen, a long host, the card over a full tab list, the focus ring on an answer.
- Looked at in headless Chrome only, in light and dark at 2x and 1x: the four new cards, the list with each state, the list with a card, a long list, and a refused row of each kind beside a done row. Not looked at: the app, a hovered or focused list button, macOS scroll bars shown always.

### Find in page (2026-11-25)

- Cmd+F opens a row in the sidebar, under the address field. Nothing opens over the page, so the row never covers what is being searched.
- The row holds a field, a count, and three buttons: previous match, next match and close. Return goes to the next match, Shift+Return to the previous one, and Esc closes the row.
- The count reads "3 of 17", or "No matches". It stays empty until a result has come for the text as it now stands, so an old count is never shown beside new text. The row shows what the person typed and those two numbers, and no word of the page's.
- Previous and next are off while there is nothing to step through: no text, or no matches.
- Nothing is searched while the page loads. A search asked for then is refused, and the row says "Loading" where the count stands until the page has loaded. The text stays in the field, and the next Return searches it.
- The row closes when its tab shows another page or another tab comes forward. The field keeps its text for the next Cmd+F.
- When the row closes while the pointer rests below it, its place stays empty until the pointer moves above it or leaves the sidebar. So the tab rows do not jump under the pointer.
- It is not in the prototype yet. It is built from the sidebar's own tokens: the height, the radius and the shadow of the address field.
- Drawn in headless Chrome at 1x and 2x, in light and dark: the row with text and no result yet, with matches, with none, and its place held after a close. Looked at: with matches and with text only, in dark; with none and the held place, in light. Not looked at: the row when it says "Loading", the row in the app, and its buttons under the pointer or with the keyboard.

### The downloads list (2026-11-26)

- What the browser is saving shows in a short list at the sidebar's foot, under the tabs. It shows only while there is something in it.
- Its small label, "Downloads", is the prototype's label over a group of rows. "Clear" stands at its right while a finished download shows, and hides the finished ones.
- Each row has a tab row's height. The file's name sits over its state, in the muted small type. The state reads "4.2 of 18 MB" while it runs, "4.2 MB" when the size is not known, then "Waiting", "Done", "Cancelled" or "Failed". One button stands at the right: Cancel while it waits, runs or has failed; Show, in the Finder, once it is done; nothing once it is cancelled. The list never offers to open a file.
- A download the browser did not save says why, in the muted small type and in one of three sentences: "Not saved. ass has no access to the Downloads folder.", "Not saved. The Downloads folder cannot be used." or "Not saved. ass does not download this kind of file." Its row has no button and is taller, 56 px against 40, so the sentence can take two lines; a sentence longer than two lines would end with an ellipsis at the end of the second.
- No progress bar, no icon, no colour of its own: the sidebar's own tokens, and the raised hover of its other buttons.
- A name too long for its row is cut at its start, so its end stays; its extension is kept whole unless it is wider than half the name's room, and then it is cut with the rest. A name cut this way starts a few pixels right of the line under it, a limit of the browser's text layout.
- The newest download is at the top, and the list grows upward. It takes at most a third of the sidebar's height; past that it scrolls inside.
- Nothing moves under the pointer. Rows that come, go or grow wait until the pointer is away: a row that is refused while the pointer rests on it keeps its height, its sentence ending in an ellipsis on one line, and grows upward once the pointer moves off. A button whose action changes under the pointer waits until the pointer has left it. A double click on a list button acts once.
- While a question card shows, the list stands above it.

### Checked, and not checked

- Token parity, CSP hygiene, and JavaScript syntax are verified on every change via `scripts/check-webui-tokens.py`.
- Light and dark `NSWindow` screenshots (including zoomed corner captures of floating widgets) are checked directly before shipping UI changes.
- Not checked: non-macOS platforms.

### Spatial Chrome, Full-Browser Library & Dormant Pins

- **1-Swipe-1-Space Carousel (`webui/chrome/`):** Horizontal trackpad swipes map to at most one Space transition per gesture with tactile transform displacement and a momentum-tail cooldown latch. Swiping left past Space 0 transitions into Full-Browser Library.
- **Full-Browser Library (`AssLibraryView` + `webui/library/?full=1`):** Replaces modal popups for Library with an edge-to-edge full-window takeover inside `BrowserView` while keeping the top-left 38 px macOS traffic-light caption region clear. Esc, Back, clicking a Space/Tab, or swiping right returns to the browser.
- **Dormant Pinned Tabs:** Pinned tabs persist in `ass.tabs.pinned` with `tabIndex: -1` (`dormant: true`) and zero live `WebContents` or renderer processes at startup until clicked, and can be dragged to reorder or re-home across Spaces.
- **Concentric Overlay Corner Radii:** Floating Views widgets (`AssModalWidget`, `AssPopoverWidget`, `AssCommandBarWidget`, `AssPeekWidget`, `CompactHoverOverlay`) align rounded borders and `SetNativeViewCornerRadii` concentrically with outer frame rounding so corners render without notches.
- **Constellation Dot Art (`webui/dot-art.js`):** Atmospheric monochrome deep-sky starfield and galactic dust rendered purely with dots (zero astrolabe rings or compass wheels) in light and dark palettes.

## Rejected

- 2026-11-23: three brand directions (a donkey mark, a monospace `ass://` wordmark, a lilac rounded look). Do not revive any part of them.
- 2026-11-23: a dotted sphere as the mark. A circle could be anyone's.
- 2026-11-23: dots in the mark under 96 pixels. They blur and the shape is lost.
- 2026-11-23, after rendering: a diagonal dot grid for the mark (reads as a heart); a seam line down from the cleft; an outline made of blended circles (kinks in the sides); random dot glyphs as tab icons (looked like noise).
