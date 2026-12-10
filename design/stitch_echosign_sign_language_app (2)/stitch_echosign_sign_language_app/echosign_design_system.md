---
name: "EchoSign Uganda"
description: "Calm, high-contrast Material 3 dark design system for an offline Ugandan Sign Language clinic communication app."
---

## Overview

EchoSign is an offline Android healthcare communication app that bridges Deaf patients who use Ugandan Sign Language and clinic staff through a 3D signing avatar, on-device sign recognition, and accessible fallback boards. The interface is calm, reassuring, and clinical without feeling sterile—built for high legibility under varied clinic lighting, large 48px+ touch targets, and clear one-action-per-step hierarchy.

## Colors

The dark-first palette pairs a deep charcoal canvas (`#1F2627`) and elevated slate surfaces (`#273032`) with a soft medical teal primary accent (`#7CCBC5`) for primary actions and active states. Urgent red (`#E5484D`) is reserved strictly for the always-visible HELP button, urgent triage flags, and critical symptoms. Success green (`#30A46C`) indicates offline readiness, good camera framing, and confirmed answers. Navy (`#0B2F6B`) and yellow (`#F4B400`) appear only inside the EchoSign Uganda logo mark.

```yaml
colors:
  primary: "#7CCBC5"
  on-primary: "#0A201F"
  primary-container: "#1C3F3D"
  on-primary-container: "#B9ECE7"
  surface: "#1F2627"
  on-surface: "#F2F5F5"
  surface-container: "#273032"
  surface-container-high: "#313C3E"
  on-surface-variant: "#B8C4C4"
  outline: "#4A585A"
  outline-variant: "#354042"
  error: "#E5484D"
  on-error: "#1A0506"
  error-container: "#4C171A"
  on-error-container: "#FFDAD6"
  success: "#30A46C"
  on-success: "#052113"
  success-container: "#143B28"
  on-success-container: "#A8F0CA"
  logo-navy: "#0B2F6B"
  logo-yellow: "#F4B400"
  logo-card: "#FFFFFF"
```

## Typography

**Lexend Deca** is used across all headings, body copy, and controls for its wide letterforms, open counters, and effortless scanning under stress. Headings are bold (`700`), body copy uses regular to medium weights (`400`–`500`), and every icon is paired with a clear text label.

```yaml
typography:
  display-lg:
    fontFamily: "Lexend Deca"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Lexend Deca"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Lexend Deca"
    fontSize: 34px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Lexend Deca"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: 0px
  headline-md:
    fontFamily: "Lexend Deca"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Lexend Deca"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Lexend Deca"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Lexend Deca"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lexend Deca"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Lexend Deca"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Lexend Deca"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Lexend Deca"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.3px
```

## Layout & Spacing

Mobile screens use a single-column fluid layout (`390px` viewport) with generous `16px`–`20px` outer padding and `48px` minimum touch targets. Tablet landscape screens (`1280x800`) split into a balanced two-pane layout—patient-facing avatar/input on the left, staff controls and clinical checklist on the right—so both people can interact comfortably.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 20px
```

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`surface` `#1F2627` → `surface-container` `#273032` → `surface-container-high` `#313C3E`) paired with subtle `1px` `outline-variant` borders rather than heavy drop shadows. Primary teal cards and buttons stand out through high-contrast tonal fill.

## Shapes

Generous rounded corners (`16px`–`24px`) soften clinical interactions and clearly frame touchable cards, avatar viewports, and keyboard keys. Pills and status badges use full rounding (`9999px`).

```yaml
rounded:
  sm: 8px
  DEFAULT: 16px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are calm, immediate, and predictable. Tactile button presses and chip selections settle in `100ms`, while screen and sheet transitions decelerate smoothly over `220ms`. Nothing loops or pulses decoratively.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is direct, plain-spoken, and reassuring—written for both busy nurses and Deaf patients reading short English prompts. Use sentence case for headings and labels, verb-led actions ("Sign it", "Send to nurse", "End visit"), and never use clinical jargon where a simpler word works.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
