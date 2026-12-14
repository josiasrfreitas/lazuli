# 0029 Allow `@shadcn/react` for the message scroller

Status: Accepted
Decision date: 2026-12-13
Decided by: Owner
Supersedes: None. Amends [0015](0015-use-base-ui-primitives-for-the-design-system.md) with one
narrow exception; 0015 otherwise stays in force.
Superseded by: None
Implementation evidence: [`packages/ui/src/components/message-scroller.tsx`](../../packages/ui/src/components/message-scroller.tsx);
the `@shadcn/react` pattern of `no-restricted-imports` in
[`tooling/eslint/base.json`](../../tooling/eslint/base.json) and every package `.oxlintrc.json`,
with the single file exception in [`packages/ui/.oxlintrc.json`](../../packages/ui/.oxlintrc.json);
the `@shadcn/react` entry of the `pnpm-workspace.yaml` catalog; issue #365.

## Context

The chat conversation (issue #365) needs a scroll container that behaves like a conversation:
it follows the answer while it streams, stops following as soon as the person scrolls, uses the
wheel, touches or presses a navigation key, pins each new question to the top of the viewport,
keeps the reading position when older messages are added above, and tracks which messages are
visible. Base UI has no primitive for this; its `ScrollArea` only styles a scroll container.
The shadcn/ui AI Elements `message-scroller` component is built on the headless
`MessageScroller` primitive of `@shadcn/react`, which implements exactly this behavior with
resize, mutation and intersection observers. Rebuilding it from lower-level Base UI parts, as
0015 asks first, would mean reimplementing that engine rather than wrapping a primitive.

## Decision

Allow `@shadcn/react` solely for its `MessageScroller` primitive, imported only by
`packages/ui/src/components/message-scroller.tsx`. Lint enforces it: importing the package or
any subpath anywhere else in the repository is an error. The dependency is declared only in
`packages/ui` and pinned exactly in the pnpm catalog. Every other design-system component stays
on Base UI, and Radix remains forbidden.

## Consequences

The design system carries a second headless dependency, with a surface of one component and no
portal or focus management of its own, so the composition and focus model of 0015 is unchanged.
Revisit this record when Base UI ships an equivalent primitive (then migrate and remove the
dependency), or when a second import of `@shadcn/react` is wanted, which needs a new record
rather than a wider lint exception.
