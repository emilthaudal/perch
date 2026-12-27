# Design

Covers what Perch draws itself: the popup (`extension/popup/`) and the app window (`Perch/Shared (App)/Resources/`). On x.com, Perch mostly removes things and keeps X's own look.

**Feels:** a quiet native settings panel with one small scene at the top.

## Signature

The bird from the icon, sitting on a branch that runs edge to edge across a night sky. It appears once per window, at the top, and nothing else competes with it. The bird and branch are inline SVG; keep the feet touching the branch at every width.

## Type

The system font everywhere, because both surfaces sit inside Safari.

| Role | Size | Weight |
| --- | --- | --- |
| Title, app message | 17px, −0.015em, line height 1.2–1.3 | 600 |
| Everything else | 13px, line height 1.4 | 400 |

On iPhone the app window follows the system text size instead. Rank comes from tone: a sentence starts in ink and goes on in muted at the same size.

## Palette

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--bg` | `#fbfaf7` | `#12171d` | Window |
| `--ink` | `#161c24` | `#f1ede5` | Text |
| `--muted` | `#626870` | `#9aa1a9` | Group names, notes, disabled rows |
| `--accent` | `#b9761f` | `#e8a33d` | Switches that are on |
| `--night-top`, `--night-bottom` | `#22303f`, `#0e141b` | same | The sky |
| `--cream`, `--cream-muted` | `#f4efe6`, `#a9b0b6` | same | Bird, text on the sky |

The branch is `#c9a26b` and the beak `#e8a33d`.

## Layout

Spacing is 4, 8, 12, 16 or 24px. Popup rows are 34px high, 44px for touch. The whole row is the click target. Hover and press only change the row's fill; press responds at once.

## Avoid

Custom switches or menus (use the browser's own), cards, borders, shadows, icons beside settings, a second accent colour, and helper text that repeats a label. A setting with no effect is disabled, not hidden.
