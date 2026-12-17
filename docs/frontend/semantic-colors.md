# Semantic colors

Components consume semantic roles from `packages/ui/src/styles/tokens/color.css`. Reference
colors (`--lz-ref-*`) stay inside that file. The same roles apply in both themes; components
should not branch on the theme to choose colors. Values follow direction Pedra
([decision 0028](../decisions/0028-adopt-the-pedra-visual-direction-and-self-hosted-webfonts.md));
the [frontend guide](README.md#visual-direction-pedra) covers the surface, rule and shadow rules.
The `/design-system` page shows the surface, text, accent, status, attention, navigation and chart
roles with their computed values and fourteen contrast pairs, in both themes.

Contrast is WCAG 2.x: text needs 4.5:1, interface marks and outlines 3:1. The pairs below are the
minimum each role must keep; recheck them when a value changes.

## Surfaces, text and rules

| Role               | Light     | Dark      | Use                                                       |
| ------------------ | --------- | --------- | --------------------------------------------------------- |
| `background`       | `#F2F3F6` | `#0B1026` | Page canvas and top bar (`navigation-bar`)                |
| `card`             | `#FFFFFF` | `#131A3A` | Working surface: cards, tables, record summaries          |
| `surface-sunken`   | `#E8EAF0` | `#0E1431` | A well inside a card; same value as `muted`               |
| `popover`          | `#FFFFFF` | `#1B2450` | Raised layers: dialog, sheet, popover, select, ⌘K, toast  |
| `field`            | `#FFFFFF` | `#0E1431` | Editable inputs, selects and textareas                    |
| `foreground`       | `#14182B` | `#E9ECF8` | Content and headings (`heading` aliases it)               |
| `muted-foreground` | `#5A6178` | `#A3ABCB` | Supporting text, table headings' secondary text           |
| `border`           | `#DFE2EA` | `#232C5A` | Table rules and the table heading rule                    |
| `border-subtle`    | `#ECEEF3` | `#1B2350` | Row separators                                            |
| `border-strong`    | `#B9BECD` | `#36417A` | Stronger separators where a rule is allowed               |
| `input`            | `#7D839A` | `#7782B3` | Field outlines; secondary button outline on raised layers |
| `row-hover`        | `#F5F6FA` | `#17204A` | Table row hover                                           |
| `row-selected`     | `#E9EDFB` | `#1E2A62` | Selected table row (with the `interactive` stripe)        |
| `secondary`        | `#E8EAF0` | `#1B2450` | Secondary button fill; neutral badge                      |
| `secondary-hover`  | `#DDE0EA` | `#222C5E` | Secondary button hover                                    |

Minimum pairs: `foreground` on `background` 15.83 / 15.96; `muted-foreground` on `card` 6.15 /
7.48, on `surface-sunken` 5.11 (light) and on `popover` 6.53 (dark); `input` on `card` 3.76 /
4.55 and on `popover` 3.98 (dark).

Do not:

- separate two surfaces with a border; use the next tone step. `card` on `background` is only
  1.11:1, so a card's content, not its edge, carries the structure;
- put a shadow on anything that does not float;
- use `border` or `border-subtle` as the only outline of a control: they are below 3:1. Field and
  control outlines use `input`;
- set text in `muted-foreground` on `surface-sunken` below body size without checking the pair.

## Accent and interaction

| Role                                                     | Light                         | Dark                          | Use                                                                            |
| -------------------------------------------------------- | ----------------------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| `primary`, `primary-hover`, `primary-active`             | `#2740A8` `#1F3590` `#182A75` | `#8FA4FF` `#A9B8FF` `#BCC8FF` | The main action, in ultramarine                                                |
| `primary-foreground`                                     | `#FFFFFF`                     | `#0B1026`                     | Text on `primary`                                                              |
| `accent`, `accent-hover`, `accent-active`                | `#E9EDFB` `#DFE5FA` `#D6DEF8` | `#1E2B66` `#24326F` `#293878` | Soft selection: active filter, selected option, ⌘K highlight (`accent-active`) |
| `accent-foreground`                                      | `#1F3590`                     | `#C7D0F8`                     | Text on the accent tones                                                       |
| `popover-hover`                                          | `#DDE0EA`                     | `#2A3570`                     | Hover on a raised layer                                                        |
| `popover-active`                                         | `#CDD1DE`                     | `#364384`                     | Pressed on a raised layer                                                      |
| `interactive`, `interactive-hover`, `interactive-active` | `#2740A8` `#1F3590` `#182A75` | `#8FA4FF` `#A9B8FF` `#BCC8FF` | Links, checked controls, selected-row stripe, pressed segmented outline        |
| `ring`                                                   | `#2740A8`                     | `#8FA4FF`                     | Focus ring, drawn after a `--focus-gap`                                        |

Minimum pairs: `primary-foreground` on `primary` 8.80 / 7.99; `accent-foreground` on `accent`
9.12 / 8.67 and on `accent-active` 7.95 (light); `interactive` on `card` 8.80 / 7.22; `ring` on
`background` 7.94 / 7.99. `popover-hover` on `popover` is 1.32 / 1.30 and `popover-active` 1.52 /
1.62: these are tone steps, not marks.

Do not:

- introduce a second action blue; ultramarine carries action and selection;
- use `accent` for hover on a raised layer: on `popover` it is 1.17 / 1.13. Use `popover-hover`
  and `popover-active` (`surface.css` and `control-variants.css` already remap the shared
  utilities and buttons there). The `hover:bg-accent` remap applies only under
  `@media (hover: hover)`; the `focus-visible:bg-accent` and `data-highlighted:bg-accent` remaps
  always apply. ⌘K is the exception: its highlighted result uses `accent-active` (1.34 / 1.36 on
  the menu), not `popover-hover`;
- redefine `accent` on a surface to fix a hover: selected states read it;
- use gold, amber or a status color for selection or focus.

## Status

| Role          | Light     | Muted (light) | Dark      | Muted (dark) | Meaning                                  |
| ------------- | --------- | ------------- | --------- | ------------ | ---------------------------------------- |
| `success`     | `#205333` | `#E3F3EA`     | `#6FCF9E` | `#13302A`    | Positive confirmation                    |
| `warning`     | `#A85200` | `#FDF2E8`     | `#FF8A24` | `#33210F`    | Amber: a condition to prepare or resolve |
| `destructive` | `#B3261E` | `#FBE9E7`     | `#F28B82` | `#3A1A1E`    | Failure, blocking condition, destruction |
| `info`        | `primary` | `accent`      | `primary` | `accent`     | Awareness, context                       |

`destructive-foreground` is `#FFFFFF` / `#2A0B08` (6.54 / 7.65 on `destructive`);
`destructive-hover` and `destructive-active` step the fill. `over-capacity` (`#763C98` /
`#CDABE3`) with its muted surface marks a class above capacity.

Minimum pairs: each status on `card` (light / dark) `success` 8.95 / 8.97, `warning` 5.42 / 7.21,
`destructive` 6.54 / 7.11; each status on its own muted surface `success` 7.79 / 7.48, `warning`
4.92 / 6.53, `destructive` 5.58 / 6.53; `info` on `info-muted` 7.54 / 5.60. The tightest pair is
light `warning` on `background` (4.89) and on `surface-sunken` (4.51), just above the text minimum.

Do not:

- use `warning` as gold or gold as a warning: amber is text or badge, gold is only a mark;
- rely on hue alone: in dark mode amber and red differ by about 1:1 in luminance, so the toast
  tells warning (triangle) from error (circle) by shape, and every status carries a label;
- use red for anything but urgency, failure or destruction;
- set `warning` text on `surface-sunken` or any tone darker than it in the light theme: 4.51 has no
  margin left.

## Attention gold

| Role                   | Light     | Dark      | Use                                   |
| ---------------------- | --------- | --------- | ------------------------------------- |
| `attention`            | `#A27810` | `#E2B84C` | Mark on a pending row (stripe or dot) |
| `attention-foreground` | `#7A5A10` | `#E9C46A` | Reserved; no consumer                 |
| `attention-muted`      | `#FBF3DF` | `#2E2814` | Reserved; no consumer                 |
| `navigation-attention` | `#E0B24A` | `#E2B84C` | Dot on the navigation rail            |

Gold means "needs attention now" and nothing else. It lights only for pending items classified
`critical` or `attention` by `apps/web/src/lib/pending-urgency.ts` (bands from PR #350), and the
fact states the level in words. On the home page it marks the pending group line with a stripe;
cases inside an open group keep only the coloured fact. The rail dot arrives with a later module.

Minimum pairs (3:1, mark): `attention` on `card` 4.02 / 9.05, on `background` 3.62 / 10.03;
`navigation-attention` on `navigation` 6.69 / 8.75.

Do not use gold for text, buttons, badges, selection, focus, chart series or decoration.

## Navigation

| Role                    | Light     | Dark      | Use                                      |
| ----------------------- | --------- | --------- | ---------------------------------------- |
| `navigation`            | `#1B2A6B` | `#101A4E` | Ultramarine rail, in both themes         |
| `navigation-hover`      | `#22337A` | `#17225E` | Item hover                               |
| `navigation-active`     | `#2A3A82` | `#1F2C70` | Current item                             |
| `navigation-foreground` | `#FFFFFF` | `#FFFFFF` | Current item text and marker             |
| `navigation-muted`      | `#B8C2EC` | `#B8C2EC` | Item text and icons (`navigation-icon`)  |
| `navigation-group`      | `#9AA6DE` | `#9AA6DE` | Group label                              |
| `navigation-border`     | `#405299` | `#2D3B7C` | Group separator (decorative, as on main) |
| `navigation-focus`      | `#B8C2EC` | `#B8C2EC` | Focus indicator on the rail              |

Minimum pairs on `navigation`: `navigation-foreground` 13.21 / 16.41, `navigation-muted` 7.53 /
9.35, `navigation-group` 5.59 / 6.94. The current item also takes a `selection-indicator` bar.

Do not paint rail content with page roles (`foreground`, `primary`, `ring`): they fail on the
ultramarine rail.

## Charts

| Role                         | Light     | Dark      | Use                                      |
| ---------------------------- | --------- | --------- | ---------------------------------------- |
| `chart-1` (`chart-received`) | `#2F4FD0` | `#7088FF` | Series 1, ultramarine                    |
| `chart-2` (`chart-forecast`) | `#15A09A` | `#1E9A90` | Series 2, teal                           |
| `chart-3`                    | `#CC5FDD` | `#D064C8` | Series 3, orchid                         |
| `chart-gold`                 | `#0F7A74` | `#4CC3B9` | Historical name: a teal series, not gold |
| `chart-grid`                 | `#E6E8EE` | `#1F2852` | Grid lines                               |

Minimum pairs on `card` (3:1, mark): `chart-1` 6.67 / 5.38, `chart-2` 3.22 / 4.92, `chart-3`
3.36 / 5.13, `chart-gold` 5.18 / 7.94. Series stay apart from the attention gold and the status
colors, always with direct labels or a legend, and with a 2px gap between adjacent marks in dark
mode. `financial-received` maps to `chart-1`; `financial-contracts` is `chart-gold` in light
and lavender `#BFADF3` in dark.

`usage-alternate` (`#D97757`, 3.12 / 5.44 on `card`) is the orange Anthropic usage ring in the
chat composer, inside the `primary` OpenAI one, and the Claude symbol beside the provider's name.
`warning` and `destructive` replace either ring's tone near and at the limit, and the details say the
state in words.

Do not use `chart-gold` expecting gold, add a gold or status hue as a series, or name a series
only by its color in copy.

## Other roles in use

| Role                                                  | Light                                                                                                                   | Dark                                                                  | Use and minimum pair                                                                                                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record-summary-surface`                              | `card`                                                                                                                  | `card`                                                                | Filled summaries on student and class records; `foreground` on it 17.57 / 14.41                                                                                  |
| `table-heading`, `-foreground`, `-border`             | `card`, `foreground`, `border`                                                                                          | same                                                                  | Calendar and panel headings, no longer a colored band; text 17.57 / 14.41, rule decorative. Admin `TableHead` labels use `muted-foreground` (6.15 / 7.48)        |
| `toolbar`                                             | mix of `table-heading` and `card` (= `card`)                                                                            | same                                                                  | Header band of `DataTablePage` in the teacher area only; the admin sets that toolbar straight on `background`, where its secondary controls take the `card` fill |
| `brand`, `brand-foreground`                           | `primary`, `primary-foreground`                                                                                         | same                                                                  | Identity accent; 8.80 / 7.99 as `primary`                                                                                                                        |
| `brand-rule`                                          | `border`                                                                                                                | `border`                                                              | Quiet dividers; decorative, never a control outline                                                                                                              |
| `icon`                                                | `primary`                                                                                                               | `interactive`                                                         | Supporting interface icons; 8.80 / 7.22 on `card`                                                                                                                |
| `selection-indicator` (`icon-active`)                 | `primary`                                                                                                               | `primary`                                                             | Current-position marker (agenda time line, selected items); 8.80 / 7.22 on `card`. In the rail it resolves to `navigation-marker` (white)                        |
| `occurrence-foreground`                               | `#8E3A9E`                                                                                                               | `#E09AE8`                                                             | Occurrence text (orchid, apart from the gold); 6.46 / 8.05 on `card`                                                                                             |
| `financial-panel`, `financial-ink`, `financial-muted` | `card`, `foreground`, `muted-foreground`                                                                                | same                                                                  | Finance panels; ink 17.57 / 14.41, muted 6.15 / 7.48                                                                                                             |
| `agenda-*-surface` with `agenda-event-foreground`     | regular `#2F4FD0`, personalized `#7041AA`, VIP `#007378`, appointment `#AB4915`, experimental `#168052`; text `#FFFFFF` | `#284366`, `#453457`, `#1E494F`, `#573D30`, `#244B3E`; text `#F0F3FA` | Filled agenda events by type; tightest text pair 4.95 (experimental, light) / 8.79 (experimental, dark). Dark adds an `agenda-*-edge` per type                   |

Do not use `agenda-*` or `occurrence-foreground` for status, and do not reuse a category hue for a
new meaning.

## Themes and fixed surfaces

Both staff contexts share the header theme button. A fresh browser starts in dark mode. An explicit
choice is stored under `lazuli-theme` and applied in the document head before paint. With storage
blocked, switching still works for the open document. Login, password recovery and the 403 keep
their navy `marquee-*` surface in both themes. Projected attendance codes keep black modules on
white with a four-module quiet zone.

The teacher area overrides these roles on `<html data-area="teacher">`; see
[the teacher area guide](teacher-area.md) for its palette and the `mark-*` and `highlight` roles.

### Academic reading panels

The class page's reading panels (performance, lessons) are ordinary cards in both themes: a tone
step over the page, with the shared roles inside. The aliases resolve on the root, so they follow
the active theme.

| Role                        | Light and dark     | Use                                                |
| --------------------------- | ------------------ | -------------------------------------------------- |
| `academic-panel-surface`    | `card`             | Panel background                                   |
| `academic-panel-foreground` | `foreground`       | Titles, names, main content, selected-student bars |
| `academic-panel-muted`      | `muted-foreground` | Dates, authors, supporting labels                  |
| `academic-panel-accent`     | `chart-gold`       | Teal series for the class average and empty states |
| `academic-panel-divider`    | `border`           | Separators                                         |

Titles and names stay `academic-panel-foreground`, including student names that link to profiles.
The accent marks data and interaction, not severity or status; keep status explicit in text with
the ordinary status roles.

## Status meanings

Use the matching `Badge` variants for status labels. These meanings apply in both themes.

| Meaning                       | Intended feeling                                  | Badge variant | Use                                            |
| ----------------------------- | ------------------------------------------------- | ------------- | ---------------------------------------------- |
| Rest or inactivity            | Calm, no action required                          | `neutral`     | Inativa, Não habilitado, Arquivado             |
| Information                   | Awareness, context                                | `info`        | Substituição, Em análise                       |
| Positive confirmation         | Confidence, readiness                             | `success`     | Ativa, Habilitado, Pago                        |
| Attention                     | Caution, a pending decision or approaching change | `warning`     | Saída programada, Vence hoje, Sem professor    |
| Failure or blocking condition | Urgency, intervention required                    | `destructive` | Erro ao salvar, Conflito de horário, Em atraso |

Badges are tone and text, without an outline. On a raised layer the neutral badge steps up to
`secondary-hover`.

## Attention hierarchy

### Action buttons

`Button` exposes semantic variants for actions with an explicit operational meaning:

- `success`: positive confirmation, such as recording attendance; filled emphasis.
- `info`: informational adjustments, such as rescheduling; outlined emphasis.
- `warning`: correcting an existing record; outlined emphasis.
- `destructive-ghost`: entering a cancellation or deletion flow; red text with a tinted hover.
- `destructive-outline`: the same destructive intent beside other outlined actions; red outline and text.
- `destructive`: the final cancellation or deletion confirmation; filled red emphasis.

Destructive styling communicates the effect on the record. Closing a dialog or abandoning an
unsaved form uses `secondary` or `ghost`, even when its label is “Cancelar”. Keep an explicit
action label, retain the ordinary focus/disabled/loading behavior, and use the filled destructive
variant on the confirmation that actually changes the record. See `Components/Button` →
`SemanticActions` in Storybook.

### Status attention

Neutral states form the quiet baseline. Information and positive confirmation provide context
without demanding intervention. Warnings draw attention to a condition that needs preparation
or resolution. Errors and blocking conditions receive the strongest emphasis.

This hierarchy describes operational attention, not a numeric severity scale. A disabled login
can be intentional and needs no warning treatment. Use warning when access still needs to be
enabled for an upcoming task; use destructive when an actual failure or blocking condition occurs.
An inactive teacher is an ordinary lifecycle state. A scheduled departure deserves warning
treatment because it announces a forthcoming change.

## Composition

- Always include an explicit status label; color alone cannot convey the state.
- Use tinted backgrounds and semantic text colors for status badges. Reserve filled primary
  buttons for the page's main action; a status badge should not compete with that action.
- Use `Badge` variants instead of setting badge colors in feature components. Other status
  surfaces pair `success`, `warning`, `info`, or `destructive` with their `*-muted` backgrounds.
  Neutral surfaces use `muted` and `muted-foreground`.
- Choose colors by meaning across features. Do not assign a new hue to each domain status.
- Keep lifecycle and access separate: Ativa / Saída programada / Inativa describes teaching
  activity; Habilitado / Não habilitado describes effective system access.

The `Components/Badge` semantic hierarchy story shows these meanings together in both themes.

## Lesson calendar categories

The timeline uses `lesson-regular-surface` / `lesson-regular-foreground` for regular lessons
(the accent blue) and `lesson-personalized-surface` / `lesson-personalized-foreground` for PPT
lessons (purple). Individual experimental lessons use `experimental-surface` /
`experimental-foreground` (teal); appointments use `appointment-surface` / `appointment-foreground`
(terracotta). These category tokens apply in both themes and accompany explicit text in the agenda
legend and cards. They identify event type, not attendance or warning status. Lesson status retains
its separate text and status surface; recording a lesson does not change its modality color.
Selection uses an outline, and the current time line uses `selection-indicator` rather than a
warning role.

## Pending areas

The home Pendências list tints each group's icon by its area, an identity color by meaning:
`pending-area-finance-*` (green, money), `pending-area-pedagogical-*` (violet, occurrences and
score), `pending-area-registration-*` (blue, registration, placement and class entry),
`pending-area-lessons-*` (rose, lessons, coverage and planning) and
`pending-area-appointments-*` (teal). Each area has `-ink` and `-surface` values in both themes,
with ink on surface at least 5.6:1 (light) and 6.7:1 (dark). The area never changes with urgency.
Urgency stays on the status roles: the group's count takes the color of its worst tier and every
case shows a labelled fact in its own tier color (`destructive`, `warning`, `info`, or muted when
calm). Gold, when wired, adds only the mark described in [Attention gold](#attention-gold).
