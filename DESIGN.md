---
name: CleanMyWindows
description: A Windows utility with a blue monitor, a folding navigation rail and five interactive scan results.
colors:
  primary: "#0067c0"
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
  navigation: "13px"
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

Violet light extends across the window. Pearl icons mark the tools in the rail, while a blue monitor and a circular control draw attention to the scan.

When the rail folds, five tinted panels take its place in the visual hierarchy. The results lead to compact lists with aligned sizes and full paths available for review.

**Key Characteristics**
- A moving wiper and reflection on a tilted monitor
- Sculpted tool icons paired with readable results
- Explicit selection and confirmation

## Colors

### Primary
Blue identifies actions. A cyan outline marks keyboard focus. Links are pale blue on dark surfaces and deep blue on light surfaces.

### Secondary
Green denotes cleanup, rose privacy, orange performance, blue applications and turquoise personal files. Red marks permanent deletion.

### Neutral
Dark mode combines a navy background, pale blue paths and pearl navigation icons. Light mode uses an ice-blue background, navy text and translucent white surfaces. The palette is defined by the root CSS variables in src/style.css. The theme preference is managed by src/theme.ts.

## Typography

Segoe UI Variable falls back to Segoe UI on Windows. The lightweight introduction gives way to medium-weight page headings. Results use large figures above short labels. File paths use smaller text (12px).

**The Alignment Rule.** Set tabular numerals and right-align file sizes in a fixed column (80px).

## Layout

The minimum window is 960 × 640 logical pixels. The expanded rail (205–275px) includes labels and a disk meter. The compact rail (76px) leaves room for three results above two wider results. File lists scroll independently of their headers and selection footers.

At widths up to 1020px, the compact rail shrinks to 66px. At heights up to 700px, reduce navigation gaps and icon sizes. At aspect ratios of 6:5 or narrower with at least 800px of height, stack the bounded illustration above centered text. Reserve an independent track for the action button.

## Elevation & Depth

Use a low-contrast highlight for selected navigation. Keep each file type recognizable at row size. Review lists use a shared surface. Group short settings and tools with alignment and spacing. Confirmation dialogs sit over a dim backdrop with a 6px blur.

## Shapes

The circular control keeps the same silhouette for scanning, stopping and reviewing. The result panels have softer corners than the small rectangular controls within them.

## Components

- **Buttons** scale the circular control to 108% on hover and 92% on press. Keep secondary actions translucent and draw a visible focus outline (2px).
- **Navigation** highlights the selected tool with translucent glass. Labels stay available to assistive technology in the compact rail.
- **Scanning** moves the wiper and reflection together. Each result enters 65ms after its neighbor. Active checks show a moving highlight, and completed checks expose an overview action.
- **Search and filters** share rounded corners. Tint the active filter and retain the search icon.
- **File selection** pairs a white checkmark on blue with a tinted row.

## Do's and Don'ts

- **Do** keep the file name above its path.
- **Do** show the selected count and size before confirmation.
- **Don't** cover the scan action with notifications.
- **Don't** use animation as the only indication of progress.

## Lists and menus

Paint the full row to both edges of the clipped list. Keep the 20px horizontal inset on the row, reduced to 16px in compact windows. The scrollbar overlays the inset. A single themed combobox handles settings and sorting. The popup lives outside scrolling containers and opens upward when the lower edge is too close.

## Folder map

The left pane pairs a storage bar, search and file list. The right pane uses a responsive circle layout, cooler hues for folders and warmer hues for files, with exact sizes in the list. At a portrait aspect ratio the map sits above the list. A fixed-height status area prevents hover feedback from moving the circles. Back actions have 10px of clearance above and 18–32px on the left.

Keep at least 12 CSS pixels between resting bubbles. Zoom the entire layout around the chosen folder. Avoid independent position transitions, including during resize. Show the name, size and share of the highlighted item in the detail strip below the circles.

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
