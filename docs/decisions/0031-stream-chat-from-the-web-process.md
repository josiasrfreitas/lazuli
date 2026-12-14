# Stream chat from the web process

Status: Proposed
Decision date: 2026-12-14
Supersedes: None. Proposes a narrow exception to [0003](0003-background-work-boundary.md).
Superseded by: None
Implementation evidence: [HTTP route](../../apps/web/src/app/api/chat/route.ts), [stream](../../packages/api/src/chat/run.ts), [limits](../../packages/api/src/chat/limits.ts), [tools](../../packages/api/src/chat/tools.ts), [session and usage records](../../packages/api/src/chat/store.ts)

## Context

A person asks a question in the Início chat and waits for an answer. The model runs at an
external provider. It may request a read before it can answer. The laboratory uses fictitious
queries. Real school reads would have to go through the [read catalog](0030-read-catalog-as-the-only-surface-for-non-app-clients.md)
under the person's permissions. This proposal sets conditions for that future connection.

## Decision

Allow the web process to send the question and permitted results to the provider and stream
the answer over the same HTTP request. The person can read the answer as it arrives. A job
queue would require a second channel to deliver that interaction. Limit each answer to four
model steps with at most 800 output tokens per step. A disconnect can leave the bounded
stream finishing on the server so usage is accounted for. Never schedule background retries.
Scheduled work, bulk processing and exports still cross the worker boundary under 0003.

Divide the shared monthly pool among eligible people and prorate each share to a weekly
limit. Check that limit and the school-wide monthly stop before admitting another question.
The laboratory measures SYSTEM_ADMIN usage but exempts that role from blocking. Record usage
after each completed step by updating the answer's cumulative usage row. A failed final step
must preserve earlier charges. Concurrent requests can cross a threshold before the next
admission check.

Send questions and the authorized result's shape and totals. Send aggregate rows only if the
result contains at most 50 rows and **every** group represents at least five people. Otherwise
omit all rows. Apply the same rule to history on later turns. Never send names, individual
records or identifiers. Free text can contain names too, so real use requires a safeguard
before questions leave the school.

Never store tool results. Session records may contain the question, answer text, tool name,
arguments and outcome. Usage records contain accounting metadata. The laboratory currently
restores full UI messages from [tab storage](../../apps/web/src/features/chat-elements/session-store.ts).
Keep that behavior confined to fixtures and exclude tool outputs before enabling real reads.

## Consequences

The web process holds a connection while the provider answers and must account for partial
work. Before using real data, approve the provider's data-sharing terms, decide how to provision
and rotate the production key, and define retention and deletion periods for sessions and usage.
