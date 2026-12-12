# In-app guidance: tours and hints

Staff ask for tutorials, but long tutorials go stale as flows change. The product instead carries
two kinds of short, living guidance. Both live in `apps/web/src/features/guidance`.

- **Tour**: a few anchored steps for a heavy multi-step flow. It opens only when someone clicks
  **Como funciona** on the screen or picks "Como funciona: …" in the command palette (`⌘ K`). A
  small dot on the button marks a tour this user has never opened. Tours never start by themselves.
- **Hint**: a quiet, question-like link ("Precisa renegociar?") next to an action that is buried
  in a menu, only shown in some states, or easy to miss. It opens a short popover only on click.
  **Não mostrar mais** hides it for that user; searching "dicas" in the palette brings every hint
  back.

Plain listings and forms that explain themselves get no guidance. Prefer fixing a confusing screen
over adding a hint.

## Where guidance lives

Definitions are typed data next to the feature they explain, in a `*-guide.ts` file:

| Guidance                 | Definition                                           |
| ------------------------ | ---------------------------------------------------- |
| Matrícula tour           | `features/students/new-student/enrollment-guide.ts`  |
| Contract setup anchors   | `features/contracts/contract-guide.ts`               |
| Revisão de vínculos tour | `features/class-organization/review-guide.ts`        |
| Student finance hints    | `features/students/profile/student-finance-guide.ts` |
| Makeup hint              | `features/students/profile/attendance-guide.ts`      |
| Receivables and payment  | `features/installments/installments-guide.ts`        |
| Negotiation dialog hint  | `features/financial-treatments/treatment-guide.ts`   |
| Class roster hint        | `features/classes/roster-guide.ts`                   |

**When you change a flow, update its guide file in the same PR.** If a step or hint describes a
label, menu or rule you changed, rewrite or delete it. A guide that describes an old screen is
worse than none.

## Adding or changing a tour step

1. Mark the target element with `{...guideAnchor(featureAnchors.someId)}`. Anchor ids are plain
   strings declared once in the guide file; never anchor to classes, text or DOM structure.
   Components that spread props (`Button`, `PopoverTrigger`, `Stepper`) accept it directly.
2. Add a step `{ anchor, title, body }` to the tour. Keep the title to a few words and the body
   to two short sentences: what the user can do here and where to click.
3. A new tour also needs one line in `features/guidance/registry.ts` (palette entry), an `entry`
   path where its anchors live, and a `<TourButton tour={...} />` on that screen.

Steps whose anchor is missing or hidden are skipped, so one tour can cover a wizard: opened on one
stage, it shows only that stage's steps. If no anchor is on screen the tour does not open. This
also means a removed anchor fails silently; check the tour still makes sense after layout changes.

## Adding a hint

Declare a `HintDefinition` (`id`, `label`, `title`, `body`, optional `steps`) in the feature's guide
file and render `<Hint hint={...} />` next to the action it reveals. Ids must be unique and stable:
the dismissal is stored under the id. Change the id only when the advice changes enough that users
who dismissed the old one should see it again.

## Behaviour and storage

- Memory is per user and per browser: `localStorage` key `lazuli.guidance.v1:<userId>` holds the
  tours seen and the hints dismissed. There is no server state; clearing the browser resets it.
- `?guia=<tour id>` starts a tour once its anchors appear (about three seconds at most);
  `?guia=dicas` restores dismissed hints. Both are removed from the URL after use.
- Tours and hints use the shared `Popover`, so they are keyboard reachable, close with `Esc` and
  return focus to their trigger. The highlighted anchor uses the `--ring` token and scrolling
  respects `prefers-reduced-motion`.
- Pure rules are covered by `apps/web/test/features/guidance.unit.test.ts`.
