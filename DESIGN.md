---
name: Waterbonia
description: Water delivery and container inventory; every delivery is drawn as a metro line of stops.
colors:
  shell-blue: "#0c2a66"
  cobalt: "#1457d6"
  cobalt-pressed: "#0f47b0"
  cobalt-tint: "#e4ecfb"
  cobalt-ring: "#c7d8f8"
  white: "#ffffff"
  ground: "#f2f5fa"
  active-tint: "#e4ebf7"
  hairline: "#dde4ef"
  rule: "#e9eef5"
  track: "#cdd6e4"
  control-edge: "#8794ab"
  ink: "#0f172a"
  ink-muted: "#475569"
  ink-faint: "#566379"
  shell-ink: "#c9d6f0"
  shell-muted: "#a9bbe0"
  done-green: "#15803d"
  failed-red: "#b91c1c"
  late-amber: "#b45309"
  warning-brown: "#92400e"
  round-teal: "#0e7490"
  round-teal-tint: "#dff1f5"
  slim-amber: "#96620a"
  slim-amber-tint: "#faefd9"
  dispenser-slate: "#4c5a60"
typography:
  display:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "36px"
    fontWeight: 700
    lineHeight: "42px"
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: "32px"
    letterSpacing: "-0.015em"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: "24px"
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: "16px"
rounded:
  stop: "50%"
  sm: "8px"
  control: "10px"
  card: "12px"
  sheet: "14px"
  dialog: "16px"
  pill: "999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  section: "40px"
components:
  button-primary:
    backgroundColor: "{colors.cobalt}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.cobalt-pressed}"
  button-secondary:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.cobalt-tint}"
    textColor: "{colors.cobalt}"
  input:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "44px"
  nav-item:
    textColor: "{colors.shell-ink}"
    rounded: "{rounded.control}"
    height: "44px"
  nav-item-current:
    backgroundColor: "{colors.white}"
    textColor: "{colors.shell-blue}"
  stop:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.stop}"
    size: "28px"
  stop-done:
    backgroundColor: "{colors.done-green}"
    textColor: "{colors.white}"
  stop-current:
    backgroundColor: "{colors.cobalt}"
    textColor: "{colors.white}"
  stop-failed:
    backgroundColor: "{colors.failed-red}"
    textColor: "{colors.white}"
  toast:
    backgroundColor: "{colors.shell-blue}"
    textColor: "{colors.white}"
    rounded: "12px"
---

# Design System: Waterbonia

Recorded from the shipped build (`public/css/app.css`, `public/css/base.css`, `public/js/main.js` and the page modules). Not inspected visually: admin Customers, Gallons, Reports, Settings, the order form, dialogs, receipts, schedule. Their rules below come from the CSS only. The sections "Shapes" and "Do's and Don'ts" list known drift instead of claiming a consistent system.

## Overview

**Creative North Star: "The Route Line"**

Delivery progress is a metro line. A trip is a station followed by numbered stops joined by a thick line, and the same picture explains the admin's Today screen, the driver's trip, and the customer's order tracking. Everything else is quiet: a white working area, one deep-blue shell, one cobalt action colour, system sans.

Density is working-tool, not marketing. Sections are separated by space and a heading, not a box around each (`.panel` is borderless; a border means a decision, a choice or a control). Product truth lives in PRODUCT.md and is not repeated here.

**Key Characteristics:**
- Deep-blue shell (rail, sign-in side, toast, map station pin) around white working screens.
- One action colour, cobalt, used for primary buttons, focus, current stop, selected state.
- Line ink is a fixed vocabulary: done green, current cobalt, late amber, failed red, unfinished grey-blue track.
- Round gallon = teal, slim gallon = amber, always paired with its silhouette and a text label, never colour alone.
- Tabular numerals on every count, price and stop number.

## Colors

Cool and disciplined: one blue family, a green/red/amber status set, white and blue-grey neutrals.

### Primary
- **Cobalt** (`colors.cobalt`): primary buttons, links, focus ring base, selected tab underline, current stop, active segmented control outline.
- **Shell Blue** (`colors.shell-blue`): the navigation rail, the sign-in brand side, toasts, the station marker on maps and at the start of every stop line.

### Secondary (line status)
- **Done Green** (`colors.done-green`): delivered stops and completed tracker steps.
- **Late Amber** (`colors.late-amber`) and **Failed Red** (`colors.failed-red`): late and failed stops. Failed red is also the error text colour. A late state is defined as a token; whether any screen draws it was not verified.
- **Round Teal** (`colors.round-teal`) and **Slim Amber** (`colors.slim-amber`): the two gallon types, with their tints for chips and selected choice borders. **Dispenser Slate** is the third container type.

### Neutral
- **White** working screens; **Ground** (`#f2f5fa`) for wells and tone panels; **Hairline** and **Rule** for borders and row rules; **Track** for the unfinished segment of a line; **Control Edge** (3:1 on white) for input and button edges; **Ink**, **Ink Muted**, **Ink Faint** for text.

### Named Rules
**The Line Ink Rule.** Stop state is told by fill and glyph together: done is green, current is cobalt with a ring, failed is red, upcoming is a white circle with a grey edge. Never invent another status colour for a stop.
**The Two Gallons Rule.** Round is teal, slim is amber, on every screen, with the silhouette and the word beside the colour.
**The One Action Rule.** Cobalt is the only action colour. Shell blue is structure, not action.

## Typography

**Font:** the system stack (`system-ui`, Segoe UI, Roboto, Helvetica Neue, Arial). **Mono:** ui-monospace/Cascadia/Consolas, for order codes only.

**Character:** plain and legible; hierarchy comes from weight and size, not from a second face. Note: `base.css` still declares `"Inter"` first, but `app.css` overrides `--font` to the system stack, so the system stack is what ships.

### Hierarchy
- **Display** (700, 36px/42px, -0.02em): sign-in headline only (26px/32px on phone).
- **Headline** (700, 26px/32px, -0.015em; 24px/30px on phone): screen titles and the sign-in form heading.
- **Title** (600-700, 17px/24px): section headings, group headings, choice names.
- **Body** (400, 15px/1.45): everything else; sub-lines 15px muted; max 72ch for screen subtitles. Inputs are 16px (also prevents phone zoom).
- **Label** (600, 13-14px): field labels, stop numbers (13px/700), small meta in muted ink.

### Named Rules
**The Tabular Rule.** Counts, prices, stop numbers and KPIs use tabular numerals.

## Layout

Desktop: a two-column frame, 244px deep-blue rail and a white sheet. The sheet pads 32px by 40px and caps content at 1160px. Sections stack with a 40px gap (32px on phone); inside a section the gap is 12-24px; controls sit on 8/12/16px steps. Two- and three-part layouts use fractional columns (2:1, 3:2, order form with a 340px aside) and collapse to one column at 1180px.

Phone (860px and below): the rail becomes a full-screen menu; customers and drivers get a bottom tab bar, staff use the menu. The primary action sits in a sticky bottom action bar above the bottom bar. Touch targets are 44px or more. Toasts move to the top so the bottom stays free for the main button. Tables become stacked rows.

## Elevation & Depth

Flat by default. Depth is told by tone (white sheet, blue-grey tone panels) and hairline borders. Shadows exist only on things that float above the page: dialogs, toasts, menus, map pins, the station pin. The older "tasteskill" dark theme tokens remain in `base.css` but no screen sets `data-theme`, so dark mode is not part of this system.

### Shadow Vocabulary
- **Dialog** (`0 24px 64px rgba(12, 42, 102, 0.28)`, backdrop `rgba(12,42,102,0.5)`): modal dialogs.
- **Toast** (`0 6px 20px rgba(0,0,0,0.2)`): messages.
- **Menu** (`0 8px 24px rgba(14,30,36,0.14)`): small dropdown menus.
- **Map pin** (`0 1px 4px rgba(0,0,0,0.35)`): markers that must read over map tiles.
- **Current-stop halo** (`0 0 0 4px` cobalt ring, no blur): a ring, not a shadow; marks the current stop.

### Named Rules
**The Floating Only Rule.** A shadow means the thing floats over other content. Resting surfaces get a hairline or nothing.

## Shapes

Circles for stops and avatars, pills for counts and status, and a small set of corner radii for surfaces. Stops are always 28px circles (22px on the customer tracker) joined by a 4px rounded line; the line is `track` until covered, then done green.

Radii actually in the file: 4px, 6px, 8px, 9px, 10px (`--radius-control`, controls), 12px (`--radius-card`, cards, buttons-big, toast), 14px (next-stop card, repeat card), 16px (dialogs), 999px (pills, counts, meters), 50% (stops). This is more steps than the direction contract's "small radius"; treat 10 / 12 / 16 as the current vocabulary and do not add new steps.

## Components

### Buttons
- **Shape:** 10px radius, 40px high (44px on phone, 52px `big`), weight 600, 0 16px padding.
- **Primary:** cobalt fill, white text; hover darkens to `cobalt-pressed`; disabled becomes a pale grey-blue fill with muted text.
- **Secondary:** white with a control-edge border and ink text; hover turns cobalt-tint with a cobalt border and text.
- **Danger / text buttons:** red text; text buttons are cobalt, weight 600, underline on hover.
- **Focus:** 3px cobalt-ring outline at 2px offset on every focusable.

### Inputs / Fields
44px high, 16px text, 10px radius, control-edge border; hover darkens the edge to ink; focus is a 3px cobalt-ring outline with a cobalt border. Labels are 14px/600 above. Errors are red 500-weight text under the field.

### Navigation
Rail: 44px items, 10px radius, shell-ink text on shell blue; hover is a faint white wash; current is a white pill with shell-blue text, weight 600. Counts are amber (`#fbbf24`) pills. The signed-in user sits at the foot under a faint rule. Phone: white top bar and a white bottom bar with a 3px cobalt tab on the current item.

### Segmented control and tabs
Segments sit in a blue-grey track; the selected one is white with a 2px cobalt outline and cobalt text. Section tabs are plain text with a 2px cobalt underline on the current one, plus a count pill.

### Route line (signature)
Three forms share one grammar. (1) Horizontal, on admin Today: a shell-blue square (the station), then 28px numbered circles joined by 4px segments. (2) Vertical, on the driver's trip: the same circles stacked, joined by a line. (3) Customer tracker: four steps (received, confirmed, on the way, delivered) with 22px nodes; done nodes carry a white check, the current node is cobalt with a 5px ring. The sign-in side repeats it as a three-step "how it works" route in white on shell blue.

### Gallon marks
Round and slim gallon silhouettes (SVG) in teal and amber with a tint, used in chips, choices, the gallon loop and the sign-in side. Chips carry the count in the type colour next to the name.

### Sign-in
Split screen: a shell-blue side (logo, headline, three-step route) and a white form side with a two-tab sign-in/sign-up switch, fields, one cobalt button and a password-help line. There are no demo buttons; every login is typed. On phone only the headline and form remain. The direction contract described a single centred card on white; the build chose the split.

### Dialogs, toasts, cards
Dialogs: 16px radius, 20px padding, a sticky footer so Save is always reachable. Toasts: shell blue, 12px radius, white text. Cards that carry a decision (batch, choice, address option, row link, count card) use a hairline border and 12px radius; the selected state is a cobalt border or a cobalt-tint fill.

## Do's and Don'ts

### Do:
- **Do** draw any sequence of deliveries as the route line, with the existing stop states.
- **Do** keep cobalt as the only action colour and use it sparingly per screen.
- **Do** pair every gallon colour with its silhouette and name.
- **Do** keep touch targets at 44px or more on phone and put the main action in the sticky bottom bar.
- **Do** separate sections with space and a heading before reaching for a box.

### Don't:
- **Don't** add a new stop or status colour beyond green, cobalt, amber, red and the grey track.
- **Don't** put a shadow on a resting surface.
- **Don't** introduce a second typeface or a new radius step.
- **Don't** build a grid of same-size cards as the home for a screen.

### Known drift (recorded, not repaired, not canonized)
- Layers in `app.css` before the "Route line redesign" block still carry the older teal-era values (`#cfe5ea`, `#eef6f8`, `#dcedf2`, `rgba(18,63,76,0.06)`, `#7f8b90`) and an older `.pill.teal`, `.stop-seg`, `.panel` and `.tabs` set. The final layer overrides most but not all; some are still live (selection colour, `.count-card[aria-pressed]` border and `.big-check` backgrounds are partly overridden, hover on `.nav-item` in the phone drawer).
- The direction contract says 16px body and small radius, no decorative shadows. The build ships 15px body (inputs 16px), radii up to 16px, and a station pin with a drop shadow.
- `base.css` is a copied neutral foundation: it declares Inter, a dark theme, `--radius-card: 8px` and unused classes (`.grid`, `.segmented`, `.switch`). They are not part of this system.
- Whether the `--late` amber state is drawn on any screen was not verified.
- Admin Customers, Gallons, Reports, Settings, the order form, dialogs, receipts and the schedule were not inspected visually.
