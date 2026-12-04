# PR 329 lint progress

Locked batch: API and web errors at f151f323.
Original: 41 errors. Remaining in the locked batch: 0.
Inventory: `pnpm lint`, CI static job 144690780061, snapshot `/tmp/pr329-ci-static.log`.
Targeted checks: 0 API errors and 0 web errors across all recorded files.
Batch closed. Full repository gate passed with 17/17 tasks and zero errors (`pnpm lint --concurrency=1`, /tmp/pr329-full-final.log). No new errors.
Type checks passed for API and web. Focused suites passed with 22 web unit tests and 35 API integration tests.

- `packages/api/test/enrollment/actions.integration.test.ts` — 1
- `packages/api/test/finance/contract-materials.integration.test.ts` — 10
- `packages/api/src/classes/read.ts` — 2
- `packages/api/src/finance/internal/contracts.ts` — 1
- `packages/api/src/finance/internal/contracts-select.ts` — 1
- `packages/api/src/occurrences/read.ts` — 1
- `apps/web/src/features/classes/class-page.tsx` — 3
- `apps/web/src/features/classes/roster-list.tsx` — 1
- `apps/web/src/features/classes/class-pending.tsx` — 3
- `apps/web/src/features/classes/class-overview.tsx` — 1
- `apps/web/src/features/contracts/contracts-page.tsx` — 2
- `apps/web/src/features/contracts/contract-renewal-dialog.tsx` — 2
- `apps/web/src/features/classes/class-roster-averages.tsx` — 1
- `apps/web/src/features/stage-planning/journey.tsx` — 1
- `apps/web/src/features/students/profile/student-materials.tsx` — 1
- `apps/web/src/features/contracts/contracts-table.tsx` — 4
- `apps/web/src/features/contracts/contract-material-status.tsx` — 6
