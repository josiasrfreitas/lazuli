# 0028 Adopt the Pedra visual direction and self-hosted webfonts

Status: Accepted
Decision date: 2026-12-10
Supersedes: The no-webfont rule stated in `packages/ui/src/styles/tokens/typography.css`
Superseded by: None
Implementation evidence: Issue #339; `.design/redesign/workshop/` (prototype A, `a-pedra/tokens.css`)

The admin moves from the current monochrome look (one beige surface for background, cards and
table headings, one blue accent, Cambria everywhere, a 1px border on every box) to direction
**A · Pedra**, chosen by the owner after a three-direction workshop. Directions B and C stay in
the workshop folder as rejected alternatives.

Pedra keeps the existing semantic token roles in `packages/ui/src/styles/tokens/` and changes
their values, so components keep consuming roles, not raw colours:

- Surfaces are separated by tone steps (background, surface, raised), not borders. Rules remain
  only on tables and fields; shadows only on floating layers.
- The navigation keeps its current behaviour, restyled in ultramarine and grouped by area: a
  narrow icon rail that opens over the content (on hover, keyboard focus or an open menu) and
  never narrows the page.
- Gold means "needs attention now" and nothing else. It lights only for pending items classified
  `critical` or `attention` by `apps/web/src/lib/pending-urgency.ts`, and is never used for
  buttons or decoration. Gold is only ever a mark (stripe, dot), never text. Warnings keep a
  separate amber role (`--warning`) for text and badges, calibrated apart from gold. A pending
  item's level is never conveyed by colour alone: the fact states it in words ("6 há 90+ dias",
  "Mais antiga há 66 dias") and the stripe adds a mark that is not a hue. The stripe marks the
  group line, not each case inside it.
- Three chart series (`--chart-1..3`) are kept apart from the signature and status colours.
- Light and dark themes are both designed and use the same roles; text keeps 4.5:1 and
  interface elements 3:1 contrast.

Typography switches to Newsreader for headings and highlight numbers and Hanken Grotesk for the
interface and data. Both are self-hosted through `next/font/local` from woff2 files versioned in the
repository (with their OFL licences), bundled with the app at build time: no runtime request leaves for a font CDN and no student data is involved.
This revokes the earlier no-webfont rule. The teacher area (`data-area="teacher"`) keeps its own
styles and is out of scope until revisited.

The change is global and direct because the app is not yet in production: tokens, fonts and
shell change for every route in one foundation step, and screen-specific structure follows module
by module. No behaviour, flow or business rule changes as part of this redesign.
