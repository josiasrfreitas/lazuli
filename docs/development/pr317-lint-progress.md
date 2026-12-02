# PR 317 lint progress

Locked batch: none. Batch 1 is closed.
Original count: 93 errors at `bb4c0b7996863bed522a9198649727055e70933b` (65 API, 28 Web).
Latest measured remaining: 0 across the repository.
Snapshot: `pnpm lint --concurrency=1 --continue=dependencies-successful --output-logs=errors-only`.
Logs: `/tmp/lazuli-pr317-lint-baseline.log` and `/tmp/lazuli-pr317-lint-baseline.json`.
Next gate: GitHub CI for the published fixes and verification of open review threads.

| File                                                              | Baseline errors |
| ----------------------------------------------------------------- | --------------: |
| `apps/web/src/app/login/login-card.tsx`                           |               1 |
| `apps/web/src/features/expenses/expense-reason-field.tsx`         |               3 |
| `apps/web/src/features/expenses/expense-terms.tsx`                |               1 |
| `apps/web/src/features/expenses/list-controls.tsx`                |               1 |
| `apps/web/src/features/expenses/list-filters.ts`                  |               2 |
| `apps/web/src/features/expenses/pages.tsx`                        |              11 |
| `apps/web/src/features/expenses/supplier-payment-dialog.tsx`      |               9 |
| `packages/api/src/finance/internal/expense-lists.ts`              |               7 |
| `packages/api/src/finance/internal/expense-reasons.ts`            |               2 |
| `packages/api/src/finance/internal/payable-balances.ts`           |               1 |
| `packages/api/src/finance/internal/supplier-payments.ts`          |              13 |
| `packages/api/test/finance/expense-lists.integration.test.ts`     |              14 |
| `packages/api/test/finance/expenses.transport.test.ts`            |              14 |
| `packages/api/test/finance/supplier-payments.integration.test.ts` |              14 |

The root run completed 15 of 17 tasks. Only API and Web lint failed.
The PR also has a public API startup regression reported by the previous CI.

The second targeted attempt found one complexity diagnostic in the recurrence
guard added in response to review. The next attempt measured zero with the
guard, its integration test, and the recorded area included.

The API's public health test now passes without a database configuration.
The recurrence test reproduced the missing rejection on the previous code.
The CI formatting step listed two design documents, both formatted in this pass.

## Batch 1 closure

Focused lint reported zero errors on the locked files and the additional
recurrence files. Typecheck passed in all 15 tasks. The 25 focused tests
passed (19 API, 2 worker-handler, 4 Web). Orca confirmed the expense form,
its installment preview, the payable list and payment dialog on desktop.
At 375 px, the preview fit and Escape returned focus to Nova despesa.

Root formatting passed. Full lint after the batch passed all 17 tasks with
`pnpm lint --concurrency=1 --continue=dependencies-successful --output-logs=full`.
Comparison by file, rule, and message found 93 removed errors and zero new
errors or warnings. API and Web kept their 1,144 existing warnings.
Evidence: `/tmp/lazuli-pr317-lint-after.log` and
`/tmp/lazuli-pr317-lint-after.json`.

## Review

The fixed-term recurrence can now refuse an adjustment that cannot affect any
installment. The added integration test checks the rejection and the amounts
shown in both lists. The public health regression and the two files flagged
by formatting were also corrected. The separate retention and teacher workspace
threads remain under review.
