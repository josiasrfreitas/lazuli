# Stream chat from the web process

Status: Proposed
Decision date: 2026-12-14
Supersedes: None. Proposes a narrow exception to [0003](0003-background-work-boundary.md).
Superseded by: None
Implementation evidence: [HTTP route](../../apps/web/src/app/api/chat/route.ts), [stream](../../packages/api/src/chat/run.ts), [limits](../../packages/api/src/chat/limits.ts), [tools](../../packages/api/src/chat/tools.ts), [session and usage records](../../packages/api/src/chat/store.ts)

## Context

A person asks a question in the Início chat and waits for an answer. The model runs at an
external provider. It may request a read before it can answer. The laboratory queries the [read catalog](0030-read-catalog-as-the-only-surface-for-non-app-clients.md)
under the person's permissions. Use only local fixtures until the conditions below are met.

## Decision

Allow the web process to send the question and permitted results to the provider and stream
the answer over the same HTTP request. The person can read the answer as it arrives. A job
queue would require a second channel to deliver that interaction. Limit each answer to five
model steps with at most 800 output tokens per step. A disconnect can leave the bounded
stream finishing on the server so usage is accounted for. Never schedule background retries.
Scheduled work, bulk processing and exports still cross the worker boundary under 0003.

## What the laboratory enforces today

Active SYSTEM_ADMIN and individually selected administrative staff (User.id in
allowedUserIds) can submit questions. TEACHER never participates. Saved allowedRoles grants
are ignored. Home and status use the same rule as each submission, including follow-ups.
Answers and history remain scoped to the current role. Staff can read
availability, relative model costs and their weekly usage. The school stop applies to everyone.
The personal weekly share is the monthly pool divided among eligible people and prorated by
calendar days. SYSTEM_ADMIN is exempt only from this weekly limit. Staff see a neutral
unavailable state when the school budget runs out. Only SYSTEM_ADMIN sees the monthly reason
and renewal date.

A transaction serializes admission against other reservations and settings changes. It reserves
five steps at the chosen price, each budgeting 98,000 input tokens including framing and
800 output tokens. The integration rejects serialized inputs above 96,000 UTF-8 bytes, including the listing. Presentation repair shares the same request budget. Each
completed step updates one cumulative usage row, replacing that step's reservation with reported
cost. The reserved maximum is an estimate from the local price table. Provider billing can
differ because prices and token accounting, including the allowance for framing, can change.

Validate step counters before accumulation. Totals and parts must be nonnegative safe
integers and parts must fit their total. Allow at most the serialized request's UTF-8 byte
count plus 2,000 tokens for framing, capped at 98,000. The 800 output tokens include reasoning.
There is no output tolerance because each additional token could exceed the reservation.
Impossible usage stops the run. The ledger keeps earlier valid steps, books the full estimate
for the failed step and releases the remaining hold in the same transaction. These limits
bound local accounting only. They cannot constrain the provider's invoice. Invalid stored
costs fail explicitly so they cannot become credits.

The weekly meter and admission both count active reservations. A response times out after
two minutes. Unreconciled holds expire after fifteen minutes. The next admission closes stale
rows and preserves reported costs. If a stream breaks or the provider omits usage, the ledger
records the missing step as uncertain and counts the local estimate for that step before
releasing the remaining reservation. Token counts include only reported steps. The stream
reader catches provider failures and emits a fixed message without forwarding exception details.

The registered tools are pinned by a read-only allowlist test. Tool callbacks run inside
PostgreSQL read-only transactions using the transaction client supplied by
[withChatToolRead](../../packages/api/src/chat/tool-read.ts). Session, message, tool-call
and usage bookkeeping runs outside these transactions.

The provider receives the new question, up to six previous turns of text and authorized aggregate evidence from the person's
stored session, instructions, the allowed listing and each query's `forModel` projection.
User questions and conversation text are not redacted.

**Amendment of 2026-12-14.** The owner approved removing the five-person minimum
(“pode deixar o modelo ver”). The projection includes scalar totals and groups of any size
on non-entity axes. School configuration labels may identify stages by code or name, tracks,
order kinds and semesters. For a class, regenerate the `portalClassName` label from schedule,
format and stage. Omit the teacher and never forward stored portal text. Treat these labels
as data. Keep personal
names and identifiers, entity groupings and filter values, observations, notes, occurrence
text and contract remarks local. Semester period metadata still uses dates only.
When a fixed catalog filter identifies a person, end provider interaction at the tool call
before resolving it locally. Never send a follow-up request, correction or tool history,
whether the filter matches or fails. Only errors detectable from the listing, specification and model projection may trigger a correction. A block that
fails against withheld rows is dropped locally with a generic notice. The browser receives interface rows in the same stream as the
validated blocks. The database keeps text, item keys, authorized query structure, row counts and outcomes.
[Tab storage](../../apps/web/src/features/chat-elements/session-store.ts) keeps text and
chart placeholders. A reload requires a new question to regenerate a chart.

Sharing defaults to off. Every token counts as charged and the daily allowance is disabled.
The owner must keep sharing disabled on the provider project behind `OPENAI_API_KEY`.
The switch selects a separate project via `OPENAI_SHARED_TRAFFIC_API_KEY`. Only that
traffic contributes to the informational daily allowance. The switch cannot change or verify
the provider's own sharing configuration. Both projects request disabled response storage
through `providerOptions.openai.store = false`. This request alone cannot guarantee zero
provider retention or prevent training on an incorrectly configured project.

## Prompt injection and authority

The model has no authority. The server derives capabilities from the authenticated identity
and validates arguments to the single catalog tool, `consultar`. Even a hostile model cannot
expand the listing, change identity or write school records. Claim each step’s read atomically before
awaiting it, and keep PostgreSQL read-only enforcement independent of the prompt.

### Amendment of 2026-12-14

Let the assistant correct its own analytical request once synchronously when the catalog
detects a structural error before reading data. Eligible errors are unknown axes or paths,
an unknown measure or one incompatible with a fact, a missing required axis, invalid periods, more than six
axes or a requested limit above 500 groups. Only a completed pre-read rejection can release
the claim for a corrected request. Audit both attempts using structure only. Send the closed
catalog reason without rejected arguments and render the corrected table locally or show the
final closed reason. An analytical correction shares the provider budget below.
Permission and privacy refusals, personal filters, execution failures and a result exceeding
500 groups after the read are terminal. Parallel calls never gain a second read.

### Amendment of 2026-12-15

The owner requested analysis before publication. A single cut can be insufficient, so allow
three sequential successful catalog or fact reads, one structural correction and a final decision within
five provider requests and the same two-minute timeout. Reserve all five before admission.
After each success, send the permitted aggregate view, never the draft or rejected arguments.
The model chooses the cuts to show and may answer in text alone. Server labels, numerical
validation and duplicate suppression apply before publication. If review fails, keep the
last valid cut and a neutral explanation. Fixed queries use the same review, privacy, history and spending rules as facts.
Legacy blocks still undergo local validation. The cacheable instructions describe the school,
money, enrollment and semester transitions. The role, authorized subjects, first known dates
and active and next semesters come from access checks and a read-only metadata query.
The request must fit the complete authorized groups (up to 500), school context, and
the latest evidence. Reserve up to 32,000 serialized bytes for the complete review and
40,000 bytes for history, leaving 24,000 for instructions, schema, question and framing.
A larger cut asks for refinement before exposing its values to the provider. No prefix
sampling. Luna reserves USD 0.06325 per answer at five requests including the conservative
cache write estimate. The 120-second deadline begins before loading the school context.

Within six turns, retain up to 5,000 bytes of ordinary dialogue plus the evidence in the
person’s own assistant message, using a versioned envelope in its existing text field. The tool audit retains only request structure and status. Keep the latest data answer intact. Validate each plan and the
session's effective role again before reuse. Changing profile starts a separate session.
Hide all assistant text and evidence from the session audit view. Personal filters remain terminal.

Quantities in prose refer to a result, row or authorized total, and measure. Resolve those
references and a closed set of decimal operations locally. Show the source beside the value.
Render each fact with its own measure, group, period and filters, including subset limits. Keep commentary separate from claims and restrict sums to disjoint cells of one additive measure in one result. Bare quantities trigger one repair within
the request ceiling, then discard invalid sentences. After a read, publish only complete facts, keyed local openings and follow-up questions without digits. Render dates from cells and label the single unconfirmed amount
from the question only through a dedicated token. Scaling to thousands requires a count or monetary value of at least ten thousand. This does not verify arbitrary natural-language interpretations.
See [0033](0033-camada-de-dados-para-agentes.md) for the projection.

Three risks remain even within that boundary.

- Hostile input can influence the answer. Project only classified values and known period
  dates. Normalize the question, preserve user and assistant roles and omit past tool output.
  Keep fixed instructions separate from the conversation.
  A mistaken `controlled` declaration crosses a trust boundary, so check controlled categories
  against known value sets when practical.
- Hostile output can mislead or disclose authorized data. Validate references against this
  answer and render catalog prose literally. Only exact paths `/` and `/analytics` can be links.
  Render other addresses as text and exclude active HTML and resource-loading elements.
  A person may still copy an address or act on a false claim.
- A request can waste its reservation. Bound steps, output and time independently of model
  cooperation. Log counts of refused calls, discarded blocks and invalid usage steps
  without their content.
  Only the browser knows which elements its renderer neutralized.

Cancel the HTTP stream at 512 KiB per answer, including event framing across all steps.
Before tool dispatch, cap IDs at 128 UTF-16 units and arguments at 2,048. The 8,192-unit
answer limit covers text, distinct IDs and arguments, including streamed and completed copies.
These transport and content limits are independent of the token budget. The browser receives
only a local reference (`1`) and titles from the model listing. The tool audit keeps the catalog
key when known, classification and outcome. On success, record only authorized structure
(filter keys, grouping axes, sort column and direction, limit and whether a period was supplied)
and row count. Never store filter values, period literals, raw arguments or the provider call ID
in this audit.

Conduct instructions guide the answer but cannot enforce these controls. This design cannot
inspect the provider's internal behavior or guarantee truthful or relevant prose.

## Conditions before using real data

Keep production data disconnected until the school approves provider terms for sharing, retention
and training, verifies each project's controls, provisions and rotates production credentials,
and defines retention and deletion for sessions and usage. Restrict any future shared traffic
to explicitly approved activities. Protect free text and prior answers against disclosure of
names and identifiers. Enforce permissions through the catalog and verify group sizes before
sending totals or aggregate rows. Validate provider token accounting and recover interrupted
reservations before widening access.

## Amendment — Anthropic Messages

Use the stateless [Messages API](https://platform.claude.com/docs/en/api/messages/create)
with the same reduced catalog listing, client tool schema and local validation as OpenAI.
Send only the reduced result as a [tool result](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools).
Place a [five-minute cache breakpoint](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
at the end of the system instructions. This covers the preceding tools and instructions,
excluding conversation turns. A short prefix may fall below the provider's caching threshold.
Do not enable hosted conversations, files, server tools or beta features.

Anthropic's [commercial retention policy](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)
says API inputs and outputs are normally deleted within 30 days. Exceptions include other
contractual terms, longer-lived features, policy enforcement and legal obligations. The owner
can request a Zero Data Retention agreement. Verify the organization's contract and
[model and feature eligibility](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)
before relying on it. Stateless requests alone provide no such guarantee.

Each answer's model ID identifies its provider. Charge Claude against a separate USD 100
monthly pool and compute weekly shares separately. Keep the OpenAI monthly override and
complimentary allowance exclusive to OpenAI. Count uncached input, five-minute writes and
cache reads once each, using the stored input price times 1.25 for writes.
