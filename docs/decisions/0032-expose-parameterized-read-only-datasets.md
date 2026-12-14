# Expose parameterized read-only datasets alongside the fixed catalog

Status: Proposed
Decision date: 2026-12-14
Supersedes: None. Extends [0030](0030-read-catalog-as-the-only-surface-for-non-app-clients.md).
Superseded by: None
Implementation evidence: [declaration](../../packages/api/src/catalog/datasets/receivables.ts), [compiler](../../packages/api/src/finance/internal/receivables-dataset.ts), [PostgreSQL proof](../../packages/api/test/catalog/dataset.integration.test.ts)

Direction decided by the owner on 14/12/2026; details below await his reading.

## Context

An item like `parcelas_vencidas` takes 34 lines plus an import and registration in a second file, before parity tests or adding a read. Of 40 keys, 26 await individual validation and stay outside the model listing. Even releasing them all would leave the model unable to group overdue balances and distinct payers by due month.

## Decision

Keep the catalog as the only non-app surface. Prefer the exact named answer for a screen, Analytics card or export. Otherwise let the application, chat or CLI compose one dataset request. The server validates the declared grain, dimensions, measures, time axis, operators, capability and privacy class of each field. It compiles only typed selections with bound values. No joins, expressions or identity from the caller.

Use saved requests behind stable keys after parity for `saldo_vencido`, `meios_pagamento`, both attendance series, pedagogical indicators and coverage, both lead series, contract closings and payment progress, class vacancies, expense categories and largest expenses. Keep the other 27 on their reads, including mixed cash and due dates, retention cohorts, snapshot buckets, health components and beneficiary detail. Preserve each key's gates and export policy.

### Alternatives considered

| Guarantee       | A · Add or release keys                          | B · Fixed plus datasets                                                                            | C · Model SQL on curated views                                                                 |
| --------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Read only       | Query procedures and read-only transaction       | Same wrapper, one compiled select                                                                  | Separate SELECT role, safe functions and read-only transaction                                 |
| Authority       | Session and client scope per item                | Same checks on every projection, predicate, grouping and sort, identical unknown/forbidden refusal | Per-profile grants, restricted views and isolated connection, no router access                 |
| Provider        | Classified projections, audit observation counts | Distinct people per contributing group, local private rows                                         | Requires expression lineage and proof of distinct populations across joins and aliases         |
| Oracle and cost | Bounded tools, review each filter                | Static discovery, one read, fixed private response path, timeout and group cap                     | LIMIT cannot bound scans or adaptive probes. Needs plan gates, timeouts and isolated rendering |
| Definitions     | Screen parity, repeated adapters                 | One measure per meaning with parity                                                                | Arbitrary predicates and arithmetic drift unless restricted to reviewed expressions            |
| Export          | Authorized rerun                                 | Same path with validated request                                                                   | Revalidate SQL, role and view version on every rerun                                           |

Keep the server's existing client boundary, including the exclusion of staff records. Reuse `CatalogResult`, shape, model view, blocks, export authorization and parity tests. Render permitted rows locally. Never forward names, identifiers or free text from school data. Require five distinct people in every group before detail, including before top-N. Suppress non-additive totals. For private groupings, filters and periods, plan blocks before execution and end provider interaction before reading. No row-dependent retry, error, count or history on later turns. The proof passes empty rows to shape for suppressed results. Its zero is a placeholder, never a claim about the database. Export must reauthorize and rerun server-side, including saved views.

Define matrícula through Enrollment and entry rules in dashboard/operational-analytics, distinct from registration and stage placement. Name the active population and cutoff explicitly (student status versus membership at a date). Reuse the relevant dashboard read. Use finance's ledgerQuery for vencido and collectible balance, analytics payment movements for recebido (cancellation at payment, refund at reversal). Compare integer cents, counts, dates and empty periods against the owning reads on temporary PostgreSQL. The proof matches overdue totals of three keys and the due-side columns of monthly revenue. Cash needs its own grain.

### Database indexing

At 60,000 installments, a partial active order index replaced the schedule scan but left the main scan and regressed a narrow overdue range from 281 to 990 ms in one run. Add no index yet. Push native due-date bounds into the ledger before testing a date index. Bound explicit periods to 36 months, groupings and filters to two each, groups to 500 and statements to two seconds. Refuse overflow even for top one.

### Discovery indexing

Change consultar to accept either a key and input or a dataset request. Use compact key/title lines plus permitted dataset fields. Measured o200k_base description tokens per request for 14 visible keys at most and ten proposed datasets follow. On-demand adds the selected description to subsequent requests.

| Profile              | Current | Full | Compact + lookup | Compact + fields |
| -------------------- | ------: | ---: | ---------------: | ---------------: |
| SYSTEM_ADMIN / ADMIN |    1328 | 1732 |   329 + up to 52 |              586 |
| COORDINATOR          |     802 | 1113 |   229 + up to 53 |              412 |
| SECRETARY            |     720 |  977 |   205 + up to 34 |              344 |
| TEACHER              |       0 |    0 |                0 |                0 |

Inline fields usually take two provider requests with a read. Lookup uses all three and requires a metadata tool. Keep the three-step reservation and one data read. Index CLI list/describe by the same permitted keys, titles and fields. Example: `lazuli consultar --dataset recebiveis --group-by mes --measures saldo,pagadores --filter situacao=OVERDUE`.

## Consequences

Estimate four follow-up PRs for the first production slice: shared declarations and query procedure, parity and saved views, tool discovery and private rendering, export replay and transport tests. Each further grain needs its own adapter and evidence. No existing item is released by this proof.

## Open questions and recommendations

1. What should replace manual number approval? Require parity by measure and review each new definition.
2. Which grain goes live first? Receivables, followed by cash separately.
3. May coordination see school totals? Keep revenue-totals mandatory and allow only payer detail otherwise.
4. Should filtered answers receive model commentary? Keep them local until non-interference tests pass.
5. Should pending keys become visible together? Preserve gates until their owning reads pass review.
