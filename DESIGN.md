---
name: CleanMyWindows
description: Windows maintenance with a luminous scan view and compact file review.
colors:
  primary: "#75e3fa"
  ice: "#7edcff"
  focus: "#68ecfe"
  danger: "#ad334f"
  indigo: "#10132b"
  ink: "#102740"
  text: "#f8f9ff"
  muted: "#b7bfdc"
typography:
  headline: {fontSize: "29px", fontWeight: 600, letterSpacing: "-0.025em"}
  title: {fontSize: "18px", fontWeight: 600}
  body: {fontFamily: "Segoe UI Variable, Segoe UI, -apple-system, BlinkMacSystemFont, Arial, sans-serif", fontSize: "15px", fontWeight: 400, lineHeight: 1.55}
  label: {fontSize: "14px", fontWeight: 500}
rounded:
  icon: "8px"
  control: "10px"
  navigation: "12px"
  dialog: "22px"
  scan: "50px"
spacing:
  tight: "4px"
  inline: "8px"
  row: "14px"
  panel: "15px"
components:
  scan: {rounded: "{rounded.scan}", padding: "0 39px"}
  action: {rounded: "{rounded.control}", padding: "10px 15px", backgroundColor: "{colors.primary}", textColor: "{colors.ink}"}
  secondary: {rounded: "{rounded.control}", padding: "10px 15px"}
  danger: {rounded: "{rounded.control}", backgroundColor: "{colors.danger}"}
  link: {textColor: "{colors.ice}", typography: "{typography.label}"}
  navigation: {rounded: "{rounded.navigation}", padding: "0 13px"}
  search: {rounded: "{rounded.control}", padding: "9px 12px"}
  filter: {rounded: "{rounded.control}", padding: "9px 13px"}
---

# Design System: CleanMyWindows

## Overview

**Creative North Star: "Midnight Indigo"**

Cool light draws attention to the current action. Each module has a distinct color and icon in the navigation rail.

The scan view gives the illustration room to move. Review screens use that space for file names, paths and aligned sizes.

**Key Characteristics**
- Blue and violet ribbons behind the laptop
- Compact rows with muted metadata
- Explicit selection and confirmation

## Colors

### Primary
Cyan highlights the next action. Ice blue identifies links. A bright cyan outline indicates keyboard focus.

### Secondary
The active module uses a blue to violet gradient. Red marks permanent deletion.

### Neutral
Indigo anchors the shell. Near-white text identifies files, muted lavender carries paths and dark ink keeps labels legible on cyan.

## Typography

Segoe UI Variable falls back to Segoe UI on Windows. Use the headline for page names, the title for groups and the label for links. File paths use smaller text (12px).

**The Alignment Rule.** Set tabular numerals and right-align file sizes in a fixed column (80px).

## Layout

The navigation rail spans the window height and scales between 228px and 272px. Keep the disk meter at its foot. Scroll the results independently so the header and selection footer stay visible. Narrow windows (up to 1020px) use smaller controls and 24px panel gutters. Short windows tighten rail spacing at 710px and row padding at 700px.

## Elevation & Depth

Thin translucent rules separate flat rows. Module icons use an inset highlight and soft shadow. Confirmation dialogs sit over a dim backdrop with a 6px blur.

## Shapes

Use a pill for scanning, rounded rectangles for controls and a larger radius for dialogs. Keep icon tiles square (27px) with white line icons.

## Components

- **Buttons** lift the scan action on hover (2px). Keep secondary actions translucent and draw a visible focus outline (2px).
- **Search and filters** share rounded corners. Tint the active filter and retain the visible search icon.
- **Navigation** pairs each colored icon with a text label. Utility links use quieter line icons.
- **Scanning** accelerates two orbiting lights and sweeps a beam over the laptop. Show the processed count even with motion disabled.

## Do's and Don'ts

- **Do** keep the file name above its path.
- **Do** show the selected count and size before confirmation.
- **Don't** cover the scan action with notifications.
- **Don't** use animation as the only indication of progress.
