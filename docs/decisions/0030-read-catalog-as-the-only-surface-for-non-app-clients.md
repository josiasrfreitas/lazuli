# Read catalog as the only surface for non-app clients

Status: Proposed
Decision date: 2026-12-13
Supersedes: None
Superseded by: None
Implementation evidence: [`packages/api/src/catalog/`](../../packages/api/src/catalog/), [`packages/api/src/trpc/init.ts`](../../packages/api/src/trpc/init.ts), [`packages/auth/src/capabilities.ts`](../../packages/auth/src/capabilities.ts), [`packages/api/test/catalog/`](../../packages/api/test/catalog/), [`packages/api/test/trpc/client-boundary.unit.test.ts`](../../packages/api/test/trpc/client-boundary.unit.test.ts)

## Context

The home page is getting a chat that answers questions about the school with charts (issue #365).
The owner's founding requirement is a read-only wrapper of the API, with no new process and its
own credential, whose clients cannot reach the rest of the API. A command-line client with a
personal token may follow. Sensitive data is already separated by capability
(`@lazuli/auth/capabilities`, `capabilityProcedure`, the procedure access table).

## Decision

- **The read catalog is the only surface** of the chat and of any future command-line client. An
  item is one read with a stable key, a Portuguese title and one-line description for a language
  model, the capabilities it requires as a whole and per dimension, filter and column, an input
  generated from its declaration (period, grouping, filters, sort, limit), typed output columns
  with a person-identifying flag, a declared provenance, and an export rule.
- **The person grants, the client restricts.** Effective access is the signed-in person's
  capabilities intersected with the client's scope (`CLIENT_SCOPES`). The `app` client
  carries every capability the person holds. The `chat` and `cli` clients share an explicit allowlist
  of `expenses`, `revenue-totals`, `contracts-receivables` and `teacher-performance`. New capabilities
  stay outside both scopes until explicitly added. The session (later a personal token) proves the
  person's identity. Only server code sets the client. No header or input chooses it.
- **The client boundary is in the base procedure.** Every procedure builder starts from one base
  that refuses any client other than `app` with FORBIDDEN, before authentication, input or
  handler. The catalog reads through existing procedures with a read context only it can create
  (an unforgeable mark that a copy drops). That context keeps the person, narrows the capability
  checks in `rbac.ts` to the client's scope, and reaches queries only; its type removes mutations,
  so an item calling one does not compile. Items get no database handle.
- **The chat calls the catalog in-process.** `createCatalogClientForRequest(context)` returns an object with
  `list` and `run` bound to the person through `chat`; no token travels over HTTP and no new
  process exists. The web application is also a catalog client (`catalog.list`, `catalog.run`)
  for the fixed views on the same page. Resolve the session and build a fresh client on every
  request, including every conversation turn. Never cache the client across requests.
- **Refusals are typed results**, not exceptions: `denied` carries only the data class refused
  (a capability, `administrative`, `pending-validation` or `client`), never rows or a row count;
  `invalid` carries a message the model can act on. A pending item hidden from a client is
  answered like a key that does not exist. A forbidden procedure returns `denied` with class
  `procedure`. Unexpected failures return only `{ status: "error" }`. Server logs retain the request
  ID and sanitized failure details without messages, inputs or student data.
- **The interface and the model receive different things.** The interface receives the requested
  rows. The provider receives the shape and full row count. Compute each column's summary before
  applying the requested limit. Count only rows contributing a non-null value, adding their
  `groupSizeMeasure` counts when declared or counting each row once otherwise. Below five
  observations (`MODEL_MIN_GROUP_SIZE`), send only type, label and null count. At five or more,
  sums and means are allowed. Extrema and frequent values require a grouped result with at least
  five people in every group and no person-identifying column. Pedagogical indicators use
  `alunos`. Rows follow the same group rule and the full result must have at most 50 rows
  (`MODEL_ROW_LIMIT`). Reviewed `population: "school"` items may send grouped rows within that
  limit without a head count. This exception applies only to rows. Monthly revenue qualifies
  because every month covers the entire school.
- **The listing is the same for every profile.** It lists every item offered to the client,
  denied or not, with a compact deterministic prompt text, so the provider's prompt cache holds
  and a restricted person gets a refusal rather than a model unaware the data exists. Only the
  per-item `allowed` flag depends on the caller.
- **Provenance is enforced.** `mirrors` items return what an existing trusted read returns,
  unrounded, and need a parity test on real data. `new-validated` items carry who validated them
  and when. `new-pending` items are open to SYSTEM_ADMIN through `app` only, and are offered to
  other clients only when the server setting `CATALOG_CHAT_PENDING_ITEMS=on` says so. Trusted
  today: the existing pedagogical analytics and the existing finance analytics (there are no
  expense analytics yet).
- **Exports are app actions under the same rule.** `exportAccess` answers whether a person may
  export an item with an input, with the same intersection, gated dimensions and typed refusal,
  plus the item's export requirements and the `TABLE_EXPORT_CAPABILITIES` rule of the listing the
  data comes from. The model never initiates an export: every non-`app` client is refused. An
  export request carries the item key, the input and the block specification to draw, never rows
  from the browser; the job re-runs the item server-side as the requester and checks
  `exportAccess` again at generation time.

## Consequences

- New read surfaces for the chat are catalog items, added by declaration; the access test covers
  every item, profile and client for viewing and exporting, and `catalog.run`'s data classes in
  the procedure access table must equal what its items require.
- A procedure added to the router is refused to the chat without anyone remembering to do so.
- Items are queries; heavy or scheduled work still crosses the worker boundary (ADR 0003).
- The chat carries no staff records. Only the model view may be forwarded to the provider.

## How to add an item

1. Add each required query explicitly in `reads.ts`, document its capability gate and update the
   exact query list test. Never mount a whole sub-router. Review downstream checks before adding
   any path through `table-exports/request.ts`, `reports/get-artifact.ts` or `private-export.ts`.
   Those paths check the role alone and would ignore the client scope.
2. Import only `../definition.js` in the item. Declare provenance, capabilities, export rules and
   identifying columns. Set `groupSizeMeasure` only for a reliable count of people per row.
   Without it the model receives summaries only unless the item qualifies for the reviewed
   `population: "school"` exception. Write the reason beside that declaration and verify that every
   row covers the whole school. Only calendar month grouping and numeric measures are allowed,
   with no filters or person-identifying columns. Test small groups, limits and the model view.
3. Append the item in `registry.ts`. Cover all profiles for app, chat and CLI in the access table,
   update procedure data classes and add real-data parity cases for mirrored queries.

## Alternatives

- **Let the model write SQL.** Rejected: permissions live in the API's procedures and would have
  to be rebuilt in SQL; business rules (what counts as attendance, expected revenue, an overdue
  installment) live in code and would drift; the schema is too large to describe to a model
  cheaply and correctly.
- **A separate read-only service or API key over HTTP.** Rejected: a new process contradicts
  0001 and the owner's requirement, and an HTTP token adds a credential to protect for no gain
  when the chat runs inside the web application.
- **Expose selected router procedures to the chat.** Rejected: procedures return screen-shaped
  payloads with person-level data, mutations sit beside queries, and an allowlist of procedures is
  easy to widen by mistake.
- **Refuse with FORBIDDEN.** Rejected for the catalog: the model must be able to tell the person
  which data class is refused, and a thrown error would carry the stack through the model loop.

## Relation to other decisions

- [0001](0001-runtime-topology.md): no new process; the catalog runs in the web application.
- [0002](0002-typed-bff-and-package-boundaries.md): the tRPC BFF stays the RBAC boundary; the
  catalog reaches data only through its procedures.
- [0012](0012-expose-receivables-through-one-module-api.md) and
  [0018](0018-expose-finance-through-one-module-api.md): finance items read only through the
  finance module's router, never its internals or new SQL.
- [0022](0022-restrict-global-settings-to-system-administrators.md): global settings stay
  SYSTEM_ADMIN only; they are not catalog data, and `finance.readSettings` is unreachable through
  the catalog for any other profile because the procedure's own gate runs.

## Unknowns and non-goals

The command-line client and its personal token, the chat itself, the export job and expense
analytics are not built here. Whether teachers get catalog access later is open; in this version
a teacher is refused every item.

## Model adapter (catalog/model)

The base listing stays profile-independent. The model prefix and single `consultar` enum include
only validated or mirrored items allowed through chat, even when pending items are enabled.
Build both per request and omit the tool for an empty listing. Send only `forModel` to the provider.
Create a fresh `createAnswer(client)` per answer. Its `run(id, input)` retains only this client's successes.
Draw only the parsed specification returned by `validateAnswer(raw, answer)` on success.
