---
name: PDL-145T Births — app identity
colors:
  page-from: '#F9DCCB'      # peach gradient, top
  page-to: '#F3C7B0'        # peach gradient, bottom
  surface: '#FFFFFF'        # cards and screens
  subtle: '#F5F5F5'         # sub-panels, value cards, inactive tiles
  accent-50: '#FFF1E8'      # icon tiles, tints
  accent-100: '#FFE0CC'
  accent-400: '#FF6A13'     # decoration only — never text or behind text
  accent-600: '#C8460A'     # primary fill (white text 4.84:1), active pill, KPI numbers on white
  accent-700: '#A3380A'     # small orange text on tints / grey, hover
  heading: '#1A1A1A'
  muted: '#6B6B6B'          # labels and secondary text on white or #F5F5F5
  line: '#ECE4DE'           # decorative separators
  line-strong: '#8E857E'    # control borders (3.62:1 on white)
  warn-bg: '#FEF3C7'
  warn-fg: '#92400E'
  ok-bg: '#DCFCE7'
  ok-fg: '#166534'
  danger-bg: '#FEE2E2'
  danger-fg: '#B91C1C'
typography:
  family: Plus Jakarta Sans (400, 500, 600, 700, 800), self-hosted with @fontsource
  ids: JetBrains Mono (500, 600), self-hosted — identifiers, NIN, act numbers
  kpi: 40px / 44px, 700
  kpi-sm: 28px / 32px, 700
  scale: display-lg … label-sm kept from the previous system (tailwind.config.ts)
rounded:
  card: 24px
  tile: 20px
  field: 16px
  pill: 9999px
shadow:
  card: 0 8px 24px rgba(120, 60, 20, 0.08)
  float: 0 12px 32px rgba(200, 70, 10, 0.18)
spacing:
  gutter-phone: 16px
  gutter-desktop: 24px
  card-padding: 16px (phone) / 20px
  touch-target: 44px minimum, 52px for fields and main buttons
---

## Character

A professional clinical and civil-registry tool for the Programme PDL-145T (Democratic Republic of
the Congo), used by doctors, nurses and maids in clinics and by civil registrars. The look is warm
and calm — soft peach page, white rounded surfaces, one vivid orange accent — while every legal
state keeps its own unmistakable colour. The interface is in French.

## Colour rules

- **Accent (orange)** marks what you can act on and where you are: primary buttons, the active
  navigation item, the current step, active filter pills, KPI numbers.
  - `accent-600` `#C8460A` is the only orange allowed behind white text (4.84:1) and for orange
    text on white.
  - `accent-700` `#A3380A` is used for small orange text on tinted or grey panels.
  - `accent-400` `#FF6A13` (the reference orange) fails contrast with white (2.87:1): decoration
    only (glows, bars, rules).
- **States never use the accent.** Amber = pre-registration, drafts, offline, warnings
  (`warn-*`); green = validated, synced, success (`ok-*`); red = refused, cancelled, duplicates,
  errors (`danger-*`). Every state also has a text label or icon, never colour alone.
- Text directly on the peach page uses `heading` (or `heading` at 80% opacity for descriptions);
  `muted` grey is only for text on white or `#F5F5F5` surfaces.
- Control borders use `line-strong` so inputs and outlined buttons stay identifiable (WCAG 1.4.11).

| Pair | Ratio |
|---|---|
| white on `#C8460A` | 4.84 |
| `#C8460A` on white | 4.84 |
| `#A3380A` on `#FFF1E8` / `#F5F5F5` | 6.08 / 6.16 |
| `#6B6B6B` on white / `#F5F5F5` | 5.33 / 4.89 |
| `#1A1A1A` on `#F3C7B0` | 11.28 |
| `#92400E` on `#FEF3C7` | 6.37 |
| `#166534` on `#DCFCE7` | 6.49 |
| `#B91C1C` on `#FEE2E2` / white | 5.30 / 6.47 |
| `#8E857E` border on white | 3.62 |

## Typography

Plus Jakarta Sans everywhere: bold titles, semibold labels, oversized numerals for KPIs and
clinical values (`text-kpi`, `text-kpi-sm`). JetBrains Mono (`font-id`) for identifiers, NIN and
act numbers, so characters cannot be confused. Fonts are bundled with the app (no CDN): Births
works offline.

## Shapes and depth

Cards 24px, tiles 20px, fields 16px; buttons, tabs, chips and filters are fully pill-shaped.
Shadows are soft and warm (`shadow-card`); the floating navigation and primary buttons use
`shadow-float`. Every interactive element shows a 2px `accent-600` focus ring on keyboard focus.

## Components (src/components)

| Component | Use |
|---|---|
| `ui/Button` | `primary` (orange pill), `secondary` (outlined pill), `ghost`, `danger` (red fill), `danger-outline` |
| `ui/Input`, `ui/Select` | 52px fields, 16px radius, optional left `icon` and right `trailing` slot |
| `ui/RadioGroup` | radio options drawn as pills; the native radio input stays (visually hidden) |
| `ui/ValueInput` | clinical value card: label left, large number field right (Apgar, SpO₂) |
| `ui/Card` | `Card`, `SectionCard` (titled card with icon tile), `IconTile`, `Notice` (state banner) |
| `ui/Tile` | dashboard category tile with count badge (count also read out as " (n)") |
| `ui/Display` | `StatusChip`, `Avatar` (initials), `ValueCard` (KPI), `StatPair`, `FilterPills`, `PageHeader`, `StepTitle`, `EmptyState` |
| `layout/TopBar` | logos, user, logout, and the navigation: floating bottom bar on phones, inline pills from 768px |
| `layout/StepperNav` | scrollable step pills (current orange, done with a check, upcoming grey) |
| `layout/NavDock` | floating Précédent (outlined) / Suivant (orange) dock of the registration steps |
| `layout/AuthShell` | welcome-screen card for sign-in and unlock |

Navigation shows only the pages each role could already open: clinic staff — Accueil (tableau de
bord), Nouvel enregistrement, Synchronisation; civil registrars — Actes à valider,
Synchronisation. Queues (drafts, duplicates, refused acts) are reached from dashboard tiles.

## Clinical and legal rules (unchanged)

- Vitamin K and ophthalmic ointment are **preventive care**, shown in their own card, separate
  from vaccines (Hep B, BCG), with the banner « La vitamine K est un soin préventif et non un
  vaccin. »
- Pre-registration documents always carry the amber notice that they are not a legally valid
  birth certificate (Loi n°87-010 du 1er août 1987).
- No clinical thresholds are applied by the forms; values are recorded as entered.
- No coat of arms, seal, stamp or signature block until the ministries validate them.

## Birth certificate PDF (backend/src/services/pdf.service.ts)

A4, white page, printable. The accent appears only in the thin page frame, the header and footer
rules and the section titles. State banners keep their own colours: amber « DOCUMENT DE
PRÉ-ENREGISTREMENT », green « ACTE VALIDÉ PAR L'OFFICIER D'ÉTAT CIVIL ». Text is set in Plus
Jakarta Sans embedded with `@pdf-lib/fontkit` (fonts in backend/assets/fonts, SIL OFL; Helvetica
if they are missing). Content, fields, QR code and the SHA-256 hash are unchanged; stored PDFs are
never regenerated by a layout change.
