---
name: CleanMyWindows
description: A Windows utility with a blue monitor, a folding navigation rail and five interactive scan results.
colors:
  primary: "#0067c0"
  aurora: "#9033ca"
  ocean: "#007494"
  nordic: "#325ec4"
  forest: "#147255"
  sunset: "#ac470e"
  link: "#7ddafd"
  focus: "#21a7ff"
  danger: "#b2233a"
  navy: "#07142b"
  pearl: "#add9ff"
  text: "#f8fbff"
  muted: "#bad2ed"
typography:
  headline: {fontSize: "29px", fontWeight: 500, letterSpacing: "-0.025em"}
  title: {fontSize: "18px", fontWeight: 600}
  body: {fontFamily: "Segoe UI Variable, Segoe UI, -apple-system, BlinkMacSystemFont, Arial, sans-serif", fontSize: "14px", fontWeight: 400, lineHeight: 1.55}
  label: {fontSize: "14px", fontWeight: 500}
rounded:
  inspect: "8px"
  control: "10px"
  navigation: "24px"
  module: "18px"
  dialog: "22px"
  scan: "50%"
spacing:
  tight: "4px"
  inline: "8px"
  row: "14px"
  panel: "15px"
components:
  scan: {rounded: "{rounded.scan}", size: "clamp(101px, 14.2vh, 136px)"}
  action: {rounded: "{rounded.control}", padding: "10px 15px", backgroundColor: "{colors.primary}"}
  secondary: {rounded: "{rounded.control}", padding: "10px 15px"}
  danger: {rounded: "{rounded.control}", backgroundColor: "{colors.danger}"}
  link: {textColor: "{colors.link}", typography: "{typography.label}"}
  navigation: {rounded: "{rounded.navigation}", padding: "0 14px"}
  search: {rounded: "{rounded.control}", padding: "9px 12px"}
  filter: {rounded: "{rounded.control}", padding: "9px 13px"}
  module: {rounded: "{rounded.module}", padding: "clamp(13px, 1.55vw, 23px)"}
---

# Design System: CleanMyWindows

## Overview

**Windows Blue**

Windows Blue is the original appearance and the default for both modes. Pearl icons mark the tools in the rail. The monitor and circular control draw attention to the scan in every palette.

When the rail folds, five tinted panels take its place in the visual hierarchy. The results lead to compact lists with aligned sizes and full paths available for review.

**Key Characteristics**
- A moving wiper and reflection on a tilted monitor
- Sculpted tool icons paired with readable results
- Explicit selection and confirmation

## Colors

### Primary
In Windows Blue, blue identifies actions. A cyan outline marks keyboard focus. Links are pale blue on dark surfaces and deep blue on light surfaces. Each additional palette maps these roles to its own accent and a high-contrast ink.

### Secondary
Green denotes cleanup, rose privacy, orange performance, blue applications and turquoise personal files. Red marks permanent deletion.

### Neutral
Dark mode combines a navy background, pale blue paths and pearl navigation icons. Light mode uses an ice-blue background, navy text and translucent white surfaces. These default colours are defined in src/style.css. Additional themes live in src/palettes.css. Keep each wallpaper distinct and temper its colour behind lists and results. The screen glass, primary action, rail, focus outline, menus, selection and widget inherit the palette. Keep red for permanent removal and preserve the meaning of module colours.

### Theme selection
Use one native radio group of six paired previews. Each preview has a single label, check mark and focus outline. Two copies of MonitorArt share the same bounds, with the dark scene clipped to the right half. Use the same theme in both modes and in the tray. The separate Theme dropdown controls system, light and dark appearance. Keep the picker on one row at the minimum window width.

| Palette | Visual direction |
| --- | --- |
| Windows Blue | Original Windows 11 blue and ice |
| Aurora | Orchid and magenta over deep violet |
| Ocean | Turquoise water and deep marine blues |
| Nordic | Restrained silver, slate and cool blue |
| Forest | Warm sage, pine and mint |
| Sunset | Peach light, copper and plum shadows |

## Typography

Segoe UI Variable falls back to Segoe UI on Windows. The lightweight introduction gives way to medium-weight page headings. Results use large figures above short labels. File paths use smaller text (12px).

**The Alignment Rule.** Set tabular numerals and right-align file sizes in a fixed column (80px).

## Layout

The default main window is 1200 × 900. Keep at least 960 × 880 CSS pixels in view. Scale the entire main webview only when the display work area cannot contain that minimum. The expanded rail (222–275px) includes labels and a disk meter. The compact rail (76px) leaves room for three results above two wider results. File lists scroll independently of their headers and selection footers.

Use a 50px button height and 10px gaps within each navigation group. Compact buttons are 52px wide. The gap between groups absorbs spare height. Keep the rail fixed and all twelve actions visible. The embedded viewer also supports smaller hosts. At aspect ratios of 6:5 or narrower with at least 800px of height, stack the bounded illustration above centered text. Reserve an independent track for the action button.

## Elevation & Depth

Use a low-contrast highlight for selected navigation. Keep each file type recognizable at row size. Review lists use a shared surface. Group short settings and tools with alignment and spacing. Confirmation dialogs sit over a dim backdrop with a 6px blur.

## Shapes

The circular control keeps the same silhouette for scanning, stopping and reviewing. The result panels have softer corners than the small rectangular controls within them.

## Components

- **Buttons** scale the circular control to 108% on hover and 92% on press. Keep secondary actions translucent and draw a visible focus outline (2px).
- **Navigation** highlights the selected tool with translucent glass. Use 24px continuous corners with a 17px rounded fallback. Labels and task status stay available to assistive technology in the compact rail. Anchor activity to the upper-right of the control and leave its icon centred. A sector means work in progress, a point means review available and a check means success.
- **Scanning** moves the wiper and reflection together. The monitor recedes as the first panel appears. Keep a single active circular control. Five panels enter 40ms apart. Shared tracks expand the active panel over 530ms. Reserve separate lines above and below each illustration. A selected result opens from its own bounds in 560ms and folds back in 510ms. Pair its illustration with the header and fade the list before the tile’s text comes back. Keep the window controls and rail separate from the moving content. Restore focus after keyboard navigation. Reduce motion immediately when either preference requests it, including on dialogs and during transitions.
- **Search and filters** share rounded corners. Tint the active filter and retain the search icon.
- **File selection** pairs a white checkmark on blue with a tinted row.

## Do's and Don'ts

- **Do** keep the file name above its path.
- **Do** show the selected count and size before confirmation.
- **Don't** cover the scan action with notifications.
- **Don't** use animation as the only indication of progress.

## Lists and menus

Paint the full row to both edges of the clipped list. Keep the 20px horizontal inset on the row, reduced to 16px in compact windows. The scrollbar overlays the inset. Use ListEnd inside the scrolling pane to append the next batch before the user reaches the bottom. Preserve the current selection, keyboard focus and the position of existing rows. Keep explicit actions for starting new scans, reviewing a whole mailbox and retrying an interrupted request. A single themed combobox handles settings and sorting. The popup lives outside scrolling containers and opens upward when the lower edge is too close.

## Folder map

The left pane pairs a storage bar, search and file list. The right pane uses a responsive circle layout, cooler hues for folders and warmer hues for files, with exact sizes in the list. At a portrait aspect ratio the map sits above the list. A floating tooltip keeps the map at full height. Keep all commands on the row or its context menu. Back actions have 10px of clearance above and 18–32px on the left.

Keep at least 12 CSS pixels between resting bubbles. Zoom the entire layout around the chosen folder. Avoid independent position transitions, including during resize. Show the name, size and share beside the highlighted circle on hover or keyboard focus. Keep its centre and the neighbouring targets clear. If there is no room, anchor the tooltip beside the corresponding list row. Wrap long names without an inner scrollbar. Escape dismisses the tooltip.

## Storage and floating controls

Use the shared vector artwork in StorageArt for every storage object. Folders have an upper-left light, a paper edge and one moving cover. The cover moves inside the artwork. The hit area and name stay still. Reserve separate columns for selection, the object, name, size and menu. Keep the whole row highlighted.

Use Select for all dropdowns, popupSurface for command menus and Sheet for tasks that need a review. Use a check box for a selection and a switch for an immediate preference. Keep 12px of clear space around a command menu. Place the menu above or below the triggering row when space permits. Preserve keyboard focus on dismissal and respect the motion preference in portals too.

Check both themes, keyboard focus, Russian and English, the minimum window and tall layouts. Recheck the position of every icon-only button and the bounds of status text whenever row actions change.

## Depth and small controls

Use the light source above the left edge of the monitor for all controls. The upper rim catches light. Files, archives, folders and the five module illustrations keep sculpted edges. Control surfaces use low-contrast translucent fills, a fine upper highlight and a faint contact shadow. Avoid raised lower rims, dark bevels and glossy tracks. On press, the shadow moves inside the control while the text stays aligned. Search, inactive checkbox wells and switch tracks use the inverse light direction. Selection stays flush to both sides of the list.

Use the shared surfaces from [materials.css](src/materials.css) for actions, selectors, active tabs and menus. Use [Glyphs.tsx](src/Glyphs.tsx) for toolbar and row icons and [fileGlyph.ts](src/fileGlyph.ts) to identify file types across views. Each small object uses a front face, a deeper edge and a highlight. Share the artwork through SVG definitions in each webview. Keep control glyphs free from image filters so they remain sharp at fractional display scales. Folder and disk artwork lives in [StorageArt.tsx](src/StorageArt.tsx).

Keep labels, counts and sizes legible as separate fields. Use aligned columns for measurements and typography for counts. Keep counts unboxed with tabular digits, spacing and a common baseline.

## Interface audit

Show only information, navigation and actions. Omit decorative dots, sparkles, triangles, diamonds and arbitrary shapes. Do not separate interface values with bullets, middle dots, pipes, colons or parentheses. Preserve punctuation inside genuine data such as a drive path, local time, URL or model identifier. Never edit user data to satisfy a typography rule.

Every icon must identify an object, explain a state or provide an action. Group related controls with proximity and shared alignment. Reserve bounded surfaces for interactive selection, scrolling, focus and explicit review. Remove any extra tile, border, divider or badge that adds no meaning.

Keep each numeric field in its own column or in a wrapping `factLine`. Use the same width for an action before and after toggling it. The disk list has a dedicated 14px lane for the overlay scrollbar. A filter may hide selections. Show this explicitly and scope destructive actions to the reviewed items.

Verify these choices by comparing rendered captures in both themes. The shared geometry tests check icon centering, depth on interactive controls, material definitions and separator-free interface text.
