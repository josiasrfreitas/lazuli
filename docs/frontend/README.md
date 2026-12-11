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

See [semantic colors](semantic-colors.md) for the school palettes, status meanings and badge usage.
The teacher workspace has its own scoped palette and composition rules in
[the teacher area guide](teacher-area.md).
The [theme review](auditoria-visual/revisao-cores.html) tracks contrast measurements and the
remaining desktop and mobile comparisons for the school.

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

## Forms

Product forms follow [the form standard](forms.md): a real `form` so Enter submits, first-field
focus, one Tab stop per control, placeholders as format hints, masked dates and phones, pills for a
handful of options, and a per-form contract test. The reference is the `Patterns/DenseForm` story.

Run `pnpm storybook` for visual review. Before finishing frontend changes, run proportionate lint,
typecheck, tests, `git diff --check`, and inspect the final diff.

## In-app guidance

Guided tours for heavy flows and discreet hints for buried actions follow
[the guidance guide](guidance.md). A change to a guided flow updates its `*-guide.ts` file in the
same PR.

## Calendar

Use the shared [ScheduleCalendar contract](schedule-calendar.md) for daily and weekly agendas,
including event rendering, interval selection, availability boundaries, and Storybook examples.

## Record pages

The administrative student, class and teacher records use `DetailHeader`, `RecordTabs` and
`RecordTabsList` for the header, tab-strip overflow and panel transitions.
Each owns the selected URL section, its allowed tabs and edit locks. The teacher record opens
on the overview and accepts both `?secao=` links and previous section fragments.
The compact record title and operational listing title use `--lz-text-h2`.
Section headings using the 18px panel scale read `--lz-text-panel-title` in
`packages/ui/src/styles/tokens/typography.css`.
