# Início and Analytics workshop

Status: **decisão do dono: pendente**. Part of issue #365. Three structurally different
alternatives are browsable at `/laboratorio/inicio` (SYSTEM_ADMIN only). Fictional data only: no
model calls, no new API procedures, no migrations. Nothing here is the shipped Início.

## Settled by the owner before the workshop

These were not reopened:

- **Início with chat**: the conversation is the main view. Pendências stays, expandable inside it.
- **Início without chat**: the main view is the fixed analytics chosen for the access profile, with
  Pendências expandable.
- **Analytics** is one page in the same sidebar group as Início, with a module switch
  (pedagógico, financeiro, comercial). It replaces the analytics entries scattered across the menu.
- Access per profile follows `packages/auth/src/capabilities.ts`:
  - Administração and Dev see everything.
  - Coordenação sees contracts and receivables rows, but no revenue totals, expenses, teacher
    performance or staff records.
  - Secretaria sees no financial data.
  - The layout re-composes: no block, tab, number or empty frame reveals data the profile cannot
    see.
- Motion: every element enters, changes value and changes state with the motion tokens, and
  honours reduced motion.
- Composer usage ring: no number at rest, the percentage on hover. Money and tokens are shown only
  to Dev. The model selector shows relative consumption (1×, 10×, 20×), never prices, to anyone
  else.
- Answers are composed from generic blocks (chart with bar, line and area series over one category;
  stat; table; text). Each rendered block offers "Baixar planilha".
- One conversation, clearable, read-only. No history.
- Only trusted numbers: the existing pedagogical and financial analytics. Expenses do not exist.

## How to browse

The dashed Dev bar at the top switches the alternative, profile, surface (Início com chat, Início
sem chat, Analytics, Menu) and scenario or view state. "Repetir animação" remounts the stage. The
state lives in the URL, so every screenshot below can be reopened:

| Key          | Values                                                                            |
| ------------ | --------------------------------------------------------------------------------- |
| `alt`        | `a`, `b`, `c`                                                                     |
| `perfil`     | `admin`, `coordenacao`, `secretaria`, `dev`                                       |
| `tela`       | `chat`, `fixo`, `analytics`, `menu`                                               |
| `cenario`    | `vazio`, `respondendo`, `resposta`, `recusa`, `sem-metrica`, `invalida`, `limite` |
| `estado`     | `pronto`, `carregando`, `vazio`, `erro` (fixed views)                             |
| `modulo`     | `pedagogico`, `financeiro`, `comercial`                                           |
| `periodo`    | `ano`, `semestre`, `trimestre`                                                    |
| `pendencias` | `1` opens Pendências                                                              |
| `barra`      | `0` hides the Dev bar                                                             |

Administração and Dev hold every capability, so the refusal scenario renders the page as
Coordenação; the bar says so.

## Scenarios covered by every alternative

- Início with chat:
  - empty, with suggestions per module;
  - streaming answer (text, trace, first block, chart still arriving);
  - answer with a combined bar and line chart, a stat and a table;
  - refusal for lack of permission ("Nenhum valor foi consultado nem enviado ao assistente");
  - no metric covers the question, with nearby questions;
  - invalid request (a period outside the data);
  - weekly limit reached;
  - Pendências collapsed and expanded.
- Início without chat: Administração, Coordenação and Secretaria, each with Pendências collapsed and
  expanded; loading, empty and error states with retry.
- Analytics: the module switch per profile (an unavailable module is not offered), the period
  control and the spreadsheet action (spinner, then a toast describing the two sheets).
- The sidebar group "Início / Analytics", collapsed and expanded.
- Mobile width for both Início variants.

## What each profile is offered

| View (inventory code)                        | Admin / Dev | Coordenação    | Secretaria     |
| -------------------------------------------- | ----------- | -------------- | -------------- |
| Cobranças e recebimentos (I1 · F6)           | yes         | no             | no             |
| Saldo vencido e tempo de atraso (F3 · F10)   | yes         | no             | no             |
| Liquidação (F4), saldo a receber (F5)        | yes         | no             | no             |
| Contratos fechados (C3–C7), Analytics only   | yes         | no             | no             |
| Renovação (G4)                               | yes         | yes            | no             |
| Saídas (G1–G3), fila (G11 · G12), idade (I2) | yes         | yes            | yes            |
| Score e frequência (G6), Analytics only      | per teacher | per group only | per group only |
| Matrículas (C2), conversão (C1, I3)          | yes         | yes            | yes            |
| Financeiro module                            | offered     | not offered    | not offered    |

Pendências follow the same rule: overdue instalments need the finance pair; contracts to create or
renew need contracts-receivables; unrecorded lessons are listed per teacher, so they need
teacher-performance.

## The three alternatives

### A · Conversa ao centro

A single centred column, like a chat product: the greeting and composer sit in the middle when
empty, and answers stack under the question with the composer docked at the bottom. Pendências is a
button with a count and a gold dot in the page header; it opens a side panel (a bottom sheet on a
narrow screen). Without chat, the same frame shows a grid of view cards; Analytics uses underline
tabs for the modules.

- Strengths: the most familiar shape; the answer reads top to bottom; the smallest change per
  profile, because the column simply has fewer blocks or cards.
- Costs: charts are capped by the 48rem column. Pendências is one click away and easy to forget,
  and the side panel competes with the answer for width.
- Per profile: Secretaria's fixed grid is short but complete. Coordenação loses the finance cards
  without a gap. Administração gets the densest grid, which starts to scroll.

### B · Relatório em faixas

The page is a report. Pendências is a full-width band under the title, always visible: summary, the
three most urgent items as chips, and "Ver todas" expanding it into columns by area. Each question
becomes a report section with the question as a display heading and large stat tiles, then the
chart and the table (side by side from 1600px wide). The composer floats at the bottom. Without chat, views are grouped by area in
sections with one lead card; Analytics has a module list on the left with the number of views.

- Strengths: Pendências is never hidden; answers get the most room; it reads like the current
  financial reports, so the move to Analytics is natural.
- Costs: the band takes vertical space on every screen; the floating composer covers content while
  scrolling; long answers make the page long.
- Per profile: with fewer views the sections shrink to one row (Secretaria has only Pedagógico and
  Comercial). The band's chips change with the profile, so Secretaria never sees a finance chip.

### C · Mesa dividida

Master and detail. A narrow left pane holds Pendências as an accordion on top, then the
conversation, then the composer. Each answer lists its blocks as chips; the selected answer is laid
out at full size on the "mesa" (desk) on the right, with "Baixar planilha" for the whole answer.
Without chat, the left pane lists the views with their headline number and the desk shows the
selected one. Analytics adds the module switch and period control to the pane.

- Strengths: the conversation and the full-size answer stay visible together; switching between
  earlier answers is one click; the view list doubles as a compact dashboard of headline numbers.
- Costs: two panes compete for attention, and the narrow pane makes long text answers tall. The
  Pendências accordion pushes the conversation down when open. On a narrow screen the desk
  disappears and the blocks return inline, so mobile is a different layout.
- Per profile: the list shortens and the desk never shows a frame the profile cannot fill.
  Secretaria starts on Saídas. Coordenação's list has no finance lines.

## Recommendation

**B for Início, with C's view list for Analytics** — subject to the owner's choice.

- Pendências is operational work. B keeps it visible without stealing the main view, and that
  matches the owner's decision to keep it inside the chat view.
- B gives answers the room charts need. A's column is too narrow for a bar and line chart with a
  table.
- C's master and detail is the best Analytics: the headline numbers work as an index, and one view
  at a time avoids a wall of charts. In the chat it splits attention.

If the owner prefers one pattern everywhere, B is the safer single choice.

## What the chosen direction needs that does not exist yet

Already on main, to build on rather than recreate:

- The read catalog, `packages/api/src/catalog/` (merged from pull request #371). Its router offers
  `list`, `run` and `exportAccess`. Results are `ok`, `denied`, `invalid` or `error`. The model
  receives rows only for aggregated results of at most 50 rows whose groups each have at least 5
  people. It lists 14 trusted items for pedagogical and financial analytics; 21 more stay hidden
  until the owner validates them. The prototype models `ok`, `denied` and `invalid`. The `error`
  state still needs a design in the chat; the fixed views' error state can serve as a base.
- The export permission seam, `packages/api/src/catalog/export.ts` (ADR 0030): an export is always
  an `app` action, carries the item key, input and block specification (never rows), and is
  re-authorised at generation time.
- The spreadsheet writer, `buildChartWorkbook` in
  `packages/worker-handlers/src/exports/chart-workbook.ts`. Its series kinds (bar, line, area)
  match the chart block.

Still missing:

- A chat procedure that streams text, a trace and blocks over the catalog reads.
- Weekly usage per person: the percentage for everyone; cost and tokens only for SYSTEM_ADMIN.
- The model list with relative multipliers.
- Clearing the single conversation.
- Fixed views mapped onto catalog items with a period input, listed per profile through the
  catalog's `list`. The workshop's 13 fictional views must be cut down to what the 14 trusted
  items actually cover.
- The export job itself: a "Baixar planilha" request that passes `exportAccess`, crosses the worker
  boundary, re-runs the item and calls `buildChartWorkbook`. The result is a private file with a
  short-lived link.
- A Pendências summary split by capability. Today's home builds it for administrators only.
- Menu: replace the scattered analytics entries with the single Analytics entry.

## Open questions

- Should Coordenação get a "Cobrança" slice of overdue contracts (F10/F11 without totals)?
  Suggested: no, for now; it needs a new capability decision.
- Should Analytics remember the last module and period? Suggested: yes, per person, in local
  storage.
- Should a refusal offer a request-access path? Suggested: no; it names the Administração.

## Prototype notes

- Code: `apps/web/src/features/inicio-workshop/`, route `apps/web/src/app/(app)/laboratorio/inicio`.
- The chart block's category key is named `category` here (`x` in the chat block spec) to satisfy
  the identifier-length rule.
- Some shadcn restyle warnings remain in the prototype's composer pieces (copied from the chat
  spike); they are warnings, not errors, and would be resolved when the composer becomes a shared
  component.
