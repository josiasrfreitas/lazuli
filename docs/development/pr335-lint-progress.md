# PR 335 lint progress

Locked batch: API review fixes on 6298d336. Original errors: 4. Remaining: 0.
Inventory: `pnpm lint`, CI job 146765724075, local snapshot `/tmp/pr335-static.log`.
Targeted gate: both files passed together with zero errors. Prior batch closed. API targeted gate passed with zero errors. Full repository lint passed (17/17 tasks; /tmp/pr335-green-full.log). No new errors. Next gate: remote PR checks.

- `apps/web/src/features/teachers/teacher-sections.tsx` — 1 (complexity).
- `apps/web/src/features/teachers/teacher-record-documents.tsx` — 1 (unicorn/no-nested-ternary).

Full inventory: `pnpm lint --concurrency=1`, /tmp/pr335-full-lint.json. Both original failures cleared. Four new errors came from the enrollment review changes, recorded below.

- `packages/api/src/students/status-options.ts` — 1 (max-params).
- `packages/api/test/students/status.integration.test.ts` — 3 (unicorn/no-await-expression-member).
