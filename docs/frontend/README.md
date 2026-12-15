# Frontend guide

This is the starting point for current Lazuli frontend work.

## Mandatory interface and workshop standards

These rules apply to product UI and disposable prototypes.

Browser validation uses Orca's embedded browser through the `orca-cli` skill and CLI.
Use the workspace's running development server. If Orca validation is unavailable, report the
blocker; switching browser tooling requires an explicit user request.

- **Explore before choosing.** A workshop must offer meaningfully different directions so the
  user can choose or combine them. For UI workshops, use three structurally different alternatives
  by default: vary layout, information hierarchy, or interaction flow, not merely colors or copy.
  Exercise the same end-to-end scenarios in each alternative and explain its tradeoffs. For logic
  workshops, make unresolved choices explicit and offer alternative behaviors to compare.
- **Validate the direction with the user.** Keep proposals and assumptions visibly distinct from
  accepted decisions. Browser checks prove that a prototype works, not that its design is accepted.
  Record the user's choice before treating a workshop direction as settled.
- **Establish action hierarchy.** Give each task context one visually dominant primary action.
  Secondary actions use lower-emphasis variants and contextual placement; uncommon or destructive
  actions belong in a menu or a separate confirmation. Avoid stacks of equally prominent buttons.
- **Compose compact, coherent groups.** Use grid and flex layouts to align related information,
  labels, controls, and actions. Size short fields such as dates, times, codes, and counts to their
  content; let names and descriptions take the remaining space. Use spacing to separate meaningful
  groups, avoiding oversized gaps, isolated controls, and stretched forms.
- **Reuse the visual system.** Use existing form and operational-table primitives and semantic
  tokens. A workshop explores composition without inventing a competing table or control style.
- **Inspect before handing over.** Exercise the actual flows in the browser and inspect desktop
  and narrow layouts for action hierarchy, field widths, alignment, empty gaps, overflow, and
  keyboard behavior. Fix observable defects before requesting feedback. If browser validation is
  unavailable, state the limitation; do not report the design as validated.

## Component boundary

**Hard rule: a component implementation file must not exceed 650 physical lines.** Imports,
types, variants, and the component body all count toward the limit. When a component approaches the
limit, extract meaningful subcomponents, hooks, or pure helpers; do not compress formatting or hide
unrelated responsibilities merely to satisfy the count. `pnpm test:component-lines` enforces this
boundary for shared UI components and web React source files.

Keep shared primitives in `packages/ui` and product-specific compositions in `apps/web`. The web app
must not import Prisma or worker handlers.

Standard operational listings use the [DataTable API](data-tables.md). Pages declare columns,
data and actions; the shared component owns the frame, density, states and pagination.

## Design-system workflow

- Add tokens when a real component or state needs them; avoid speculative token catalogs.
- Components consume semantic tokens rather than reference colors or raw color values.
- Keep the Storybook hierarchy shallow: `Foundations/*` for system foundations and `Components/*`
  for shared components.
- Document a component's variants, sizes, meaningful states, and accessibility requirements with
  Controls and focused interaction coverage.
- Keep source code, technical documentation, and Storybook examples in English unless a work item
  explicitly identifies user-facing content that must be localized.

See [semantic colors](semantic-colors.md) for the color roles, status meanings and badge usage.
The teacher workspace has its own scoped palette and composition rules in
[the teacher area guide](teacher-area.md).
The [theme review](auditoria-visual/revisao-cores.html) is historical: it measures the palette
before Pedra. Current contrast lives on `/design-system`.

Use the shared [file attachment components](file-attachments.md) for file selection and
event-bound uploads, including placement and academic assessment proofs.

### Design-system lint

`apps/web/eslint.config.js` owns the `@shadcn/lint` policy for frontend product source. Run it with
`pnpm -F @lazuli/web lint`; the repository-wide `pnpm lint` command exercises the same policy in
the normal Turbo and CI path.

| Rule                            | Severity |
| ------------------------------- | -------- |
| `shadcn/no-inline-styles`       | error    |
| `shadcn/no-restyle`             | warning  |
| `shadcn/no-arbitrary-values`    | warning  |
| `shadcn/no-raw-colors`          | warning  |
| `shadcn/no-unknown-classes`     | warning  |
| `shadcn/require-static-classes` | warning  |

Consumers may control layout around shared components. Internal spacing, shape, typography,
color, and state styling belong to the primitive and should use its existing size or variant.
The active contract and diagnostic guidance live in `apps/web/eslint.config.js`.

Warnings are a bounded migration inventory, not blanket permission for new violations. For a
justified exception, first check whether an existing variant, semantic token, or parent layout
expresses the intent. If not, document the visual reason in the work item and propose either a
narrow component contract or a reusable shared API. Do not add inline ESLint disables: this
repository forbids them.

## Visual direction: Pedra

The admin follows direction **A · Pedra**
([decision 0028](../decisions/0028-adopt-the-pedra-visual-direction-and-self-hosted-webfonts.md)).
It changes token values, not role names, so components keep consuming roles.

- **Tone steps, not rules.** Surfaces separate by tone: `--background` → `--card` → `--popover`,
  with `--surface-sunken` as a well inside a card. Rules stay only on tables and fields. Shadows
  are only for what floats: dialog, sheet, popover, select and combobox popups, tooltip, ⌘K,
  toast and the floating toolbar. One exception: the switch thumb keeps `shadow-sm`, as a knob
  raised over its track.
- **Typography.** Newsreader (`font-display`) for page titles and highlight numbers; Hanken
  Grotesk (`font-body`) for the interface and data. Both are self-hosted woff2 files in
  `apps/web/src/app/fonts/`, loaded by `apps/web/src/app/fonts.ts`; no request goes to a font CDN.
  Control (13.5px), caption (13px), micro (11px), h1 (32px) and display (48px) keep main's sizes.
  The leadings of display, h1, h2, h3, body, control, caption and micro in
  `packages/ui/src/styles/tokens/typography.css` give main's line height in px (h2 30px, h3
  24.7px, body 24px, caption 18px), so rows, rails and grids keep their geometry. `page-title`
  (22px) is new, for the compact page header; `panel-title` went from 18px to 17px. **Do not
  change a size or leading without measuring what still fits on screen** at 1366×768 and
  1440×900.
- **Gold means "needs attention now".** `--attention` and `--navigation-attention` are only a mark
  (a stripe on a row, a dot on the rail), never text, a button or decoration. They light only for
  pending group lines classified `critical` or `attention` by `apps/web/src/lib/pending-urgency.ts`
  (bands from PR #350); cases inside an open group show their level by the colour of the fact.
  The level is also stated in words by the fact, never by colour alone. Warnings use the separate
  amber `--warning`.
- **Light and dark** use the same roles; text keeps 4.5:1 and interface marks 3:1.

### Behavior parity

The redesign changes appearance, never behavior. Compared with `main`, a screen keeps its usable
width and height, what scrolls, what overlays what, every trigger (hover, focus, click, key), the
position of actions and menus, the Tab order, Enter and Esc, and what each breakpoint
(640/1024/1280) shows. Measure usable width and height against `main` at 1024, 1366 and 1440px
wide (what pushes, what overlays). A difference that is not only color, type, radius, rule, shadow
or spacing is a blocking defect, even when the prototype asks for it: the workshop prototype is a
visual contract, not a behavioral one. A behavior change needs an explicit request from the owner.
The navigation stays main's narrow icon rail that opens over the content on
hover, keyboard focus or an open menu, without narrowing the page.

### Mechanisms a module must know

- **Stable `lz-button` and `lz-badge` classes.** `Button` and `Badge` carry them because a trigger
  that renders the control (`PopoverTrigger`, `TooltipTrigger`, `DialogTrigger` with
  `render={<Button />}`) replaces its `data-slot`. The Pedra values that differ from the teacher
  area live as `--lz-button-*` and `--lz-badge-*` properties on these classes in
  `packages/ui/src/styles/components/control-variants.css`, so a consumer's own utility still
  wins. Select them by class, not by `data-slot`.
- **`--focus-gap`.** Focus is a double ring: a 2px gap in the color of the surface, then a 2px
  `--ring`. `effects.css` sets the gap to `--background` and redefines it on `.bg-card` (`--card`)
  and on `.bg-popover` and `.lz-command-menu` (`--popover`). A custom property resolves where it
  is declared, so each of those surfaces also redeclares `--lz-shadow-focus` and
  `--lz-shadow-focus-invalid`. A CSS module that paints its own card with `var(--card)` and holds
  focusable controls must declare `--focus-gap: var(--card)` **and** repeat both focus shadows, or
  use the `bg-card` class; otherwise the gap shows the page tone. A control on `bg-background`
  inside a card inherits the card's gap. The admin shell follows the same rule:
  `apps/web/src/app/globals.css` sets the gap to `--navigation` on `[data-navigation-surface]` and
  to `--navigation-bar` on the dark top bar. The teacher area keeps its single 3px ring. A row,
  link or custom trigger that draws its own focus uses `outline: 2px solid var(--ring)` with
  `outline-offset: 2px`, which reads as the same ring with the surface as the gap, or a negative
  offset where its container clips.
- **Utility cards without a rule.** `packages/ui/src/styles/components/surface.css` makes the
  border of `bg-card border-border rounded-*` transparent (the width stays, so nothing moves),
  including `TableContainer`. It keeps the rule on interactive cards with a `hover:border*`
  class, inside a dialog or popover, in the teacher area, and on a control group: a box whose
  direct children are controls (`button`, `a[href]`, `input`, `select`, `textarea`,
  `[role=button]`).
- **Hover and pressed on raised surfaces.** Inside `.bg-popover` and `.lz-command-menu` the
  secondary and ghost buttons use `--popover-hover` and `--popover-active`, and the secondary gains
  the `--input` outline. `hover:bg-accent`, `focus-visible:bg-accent` and highlighted
  `data-highlighted:bg-accent` resolve to `--popover-hover` there, except on checked, selected,
  pressed or invalid controls. The `hover:` remap applies only under `@media (hover: hover)`; the
  `focus-visible:` and `data-highlighted` remaps always apply. `--accent` itself is not
  redefined, so selected states keep it. ⌘K is the exception: its highlighted result
  (`.lz-command-item[data-highlighted]` in `command-menu.css`) uses `--accent-active`, not
  `--popover-hover`; the teacher area keeps `--accent` there. `--popover-hover` covers only the
  hover and focus utilities and the buttons.
- **Table rows.** `TableRow` reads `--lz-row-hover`, `--lz-row-action-hover`,
  `--lz-row-selected` and `--lz-row-selected-outline`, set in `surface.css`. In the admin a
  selected row carries a 3px `--interactive` stripe on its first cell instead of an outline, and
  the heading rule is an inset shadow on the `thead`.
- **Underline tabs** draw focus as a 2px inset ring (`styles/components/tabs.css`), because the
  record tab strip scrolls horizontally and clips an outer ring.
- **Teacher area.** `<html data-area="teacher">` keeps its previous look.
  `tokens/area-teacher.css` overrides the color roles; `tokens/area-teacher-baseline.css` pins the
  fonts, sizes, radii, shadows and focus ring it inherited before Pedra. Every Pedra rule above is
  scoped with `html:not([data-area="teacher"])` or has a teacher counterpart. In components, the
  `teacher:` Tailwind variant restores a previous value; it outranks a consumer's override, so use
  it only where consumers do not restyle the same property, and use a `control-variants.css`
  property otherwise.

### Living reference

`/design-system` (admin only, outside the navigation; code in `apps/web/src/features/design-system/`)
shows the color roles, contrast pairs, type scale, radii, shadows, focus rings and the real
components in their states. It reads values from the CSS tokens at runtime, in both themes.
Storybook loads the same woff2 files through `apps/storybook/.storybook/globals.css`.

### Left for the modules

The module pass is done. What remains:

- 49 CSS modules in `apps/web/src` use `var(--card)`; 34 of them still draw `1px solid
  var(--border)`, 17 on the same rule as the card tone. Most of these are boxes nested inside a
  card, dialog or popover (list items, proposals, notices, summaries), where tone alone does not
  separate them from their parent, so the rule stays, as `surface.css` keeps it inside overlays.
  The rest are modules shared with the teacher area (`stage-planning`,
  `pedagogical-follow-up`) and the `follow-up-workshop` prototypes, which keep their rules. Two
  are not nested and were not reviewed: `.panel` in `class-organization/formation.module.css` and
  the floating `.rail` in `components/record-tabs-rail.module.css`.
- About 100 focus rules in `apps/web/src` CSS modules draw `outline: 2px solid var(--ring)` with
  offsets from -2px to 4px. The 3px and 4px ones were not normalized to 2px, because some of those
  modules are shared with the teacher area.
- The gold stripe is wired: `--attention` marks pending groups on Início
  (`admin-home/home-pending.module.css`). The gold dot on the rail is not; `--navigation-attention`
  has no consumer outside `/design-system`.

## Loading and arrival

`InlineSkeleton` owns the loading motion: it lives inside the block, every block on the page shares
one clock, and a block waits 160ms before it appears, so a quick answer shows no placeholder. Do not
paint a gradient over a card or a page.

- **One tree for both states.** The component takes its data as `undefined` while it loads and puts an
  `InlineSkeleton` inside the same element that will hold the value, shorter than its line box.
  Cards, titles, labels, icons and actions are then the same nodes, and nothing moves. A separate
  loading component is only for code that has not arrived yet (`dynamic`), and mirrors that tree.
- **Only the value arrives.** `useArrival(ready)` returns the class for the value that replaces a
  block, and nothing when the data was already in cache. Never put it on a card, title or label.
- What cannot be known before the data (an action that depends on it, a section that may not exist)
  holds its place with a block, or arrives below what is already on screen.
- Start the reads a section needs together, without waiting for the record: they share one request
  and land at once.

The tab entrance belongs to `useSectionCarousel` and runs only when the tab changes.

## Forms

Product forms follow [the form standard](forms.md): a real `form` so Enter submits, first-field
focus, one Tab stop per control, placeholders as format hints, masked dates and phones, pills for a
handful of options, and a per-form contract test. The reference is the `Patterns/DenseForm` story.

Run `pnpm storybook` for visual review. Before finishing frontend changes, run proportionate lint,
typecheck, tests, `git diff --check`, and inspect the final diff.

## Calendar

Use the shared [ScheduleCalendar contract](schedule-calendar.md) for daily and weekly agendas,
including event rendering, interval selection, availability boundaries, and Storybook examples.

## Record pages

The administrative student, class and teacher records use `DetailHeader`, `RecordTabs` and
`RecordTabsList` for the header, tab-strip overflow and panel transitions.
Each owns the selected URL section, its allowed tabs and edit locks. The teacher record opens
on the overview and accepts both `?secao=` links and previous section fragments.
The compact record title uses `--lz-text-h2` (28px, `DetailHeader size="sm"`). Every other page
title uses `--lz-text-page-title` (22px, display face, weight 500): `PageFrame`, `DataTablePage`,
and `DetailHeader size="page"` for a listing that reuses the record header (`/estagios`).
Section headings inside a record use the body face, weight 600, at `--lz-text-panel-title` (17px)
at most; a heading that must stay on one line in a narrow card may go down to 15px. An empty state
inside a record uses `--lz-text-h3`, so it stays below the record name.
