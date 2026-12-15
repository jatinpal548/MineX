# MineX Command design system

**Direction:** a control-room instrument for people who make safety decisions. The interface is
quiet and dense, and nothing on screen is decorative. Every colour carries meaning, and every figure
links to the list that explains it.

## Tokens (`apps/command/src/styles.css`, Tailwind v4 `@theme`)

| Token | Value | Use |
|---|---|---|
| `paper` | `#f4f3ef` | App ground (warm, low-glare for long shifts) |
| `surface` / `sunken` | `#ffffff` / `#f9f8f5` | Panels / table headers, hovered rows |
| `line` / `line-strong` | `#e2dfd7` / `#cbc7bc` | Hairline rules / control borders |
| `ink`, `ink-2`, `ink-3` | `#16181b`, `#474c52`, `#6f747a` | Text hierarchy (all AA on paper) |
| `shell*` | `#16181b`… | Navigation rail only |
| `signal` | `#f0a92e` | Brand mark, active navigation marker. Never used for status. |
| `critical` | `#b42318` on `#fcebe9` | Needs action now (critical risk, overdue, rejected) |
| `high` | `#c2410c` on `#fdefe4` | High attention (high risk, open) |
| `medium` | `#8a5a00` on `#fbf3dc` | Waiting on someone (submitted, pending review) |
| `low` / done | `#3b6212` on `#edf4e4` | Safe / closed / compliant |
| `info` | `#1d4f91` on `#e7effa` | Moving (assigned, in progress) |
| Radii | 2 / 4 / 6 px | Tags / controls / panels; no pills |

**Type:** IBM Plex Sans (text) and JetBrains Mono (identifiers, codes, coordinates), both
self-hosted under the OFL with one preloaded file. The base size is 14 px and tables use 13 px.
Figures use tabular numerals.

## Components

- **Tag:** a square status marker with a leading bar. The label carries the meaning, so it never depends on colour alone.
- **MetricStrip:** a single row of figures separated by rules, used instead of a grid of KPI cards. At most one per screen.
- **Section:** a hairline panel with a 40 px header. Elevation is used only for overlays (dialogs, menus, toasts).
- **DataTable:** 44 px rows. The primary cell is a link, and lower-priority columns collapse on narrow screens. During pagination the previous page stays on screen at 60% opacity instead of blanking.
- **FilterBar:** every filter writes to the URL. The search box is debounced (250 ms), and "Clear" resets the filters.
- **Charts** (`components/ui/charts.tsx`): three forms only (proportion bar, column series, two-series trend), each with a screen-reader table. A chart must answer a decision question, for example "are we closing findings as fast as we raise them?".
- **Feedback:** toasts for mutation results, an inline `ErrorState` with Retry, and `EmptyState` that says *why* a view is empty.
- **Command palette:** Ctrl/⌘-K or "/": jump to any permitted page, or search inspections, findings and actions.

## Motion

Transitions are limited to colour and opacity changes of 100–150 ms and the sidebar width. No
animation runs on data. `prefers-reduced-motion` reduces every transition to effectively zero. The
legacy 3D mine scene (three.js) and its decorative motion were removed: they carried no workflow
information and cost about 150 kB.

## Accessibility

- **Navigation:** a skip link, landmarks (`aside` "Primary", `nav` "Sections", `main`), and `aria-current` on the active nav item.
- **Forms:** every control has a programmatic label. Errors use `role="alert"`, and toasts use `aria-live`.
- **Keyboard:** dialogs (Radix) trap focus and close on Escape. The palette supports arrow keys and Enter, and issue assignment works by keyboard as well as drag-and-drop.
- **Contrast:** all text tokens reach WCAG AA on their backgrounds, and the focus ring is a visible 2 px amber-deep outline.
