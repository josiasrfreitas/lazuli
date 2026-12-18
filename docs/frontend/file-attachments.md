# File attachments

`FileUpload` and `FileAttachmentDialog` are shared primitives exported by `@lazuli/ui`.
Their examples live in `Components/FileUpload` and `Components/FileAttachmentDialog` in Storybook.

## File selection

`FileUpload` controls a `File[]` through `value` and `onValueChange`. Supply `accept`,
`acceptLabel` and `maxSize` to match the server's constraints. `multiple` enables additive
selection; duplicate selections are ignored. Empty, unsupported and oversized files are
rejected with an announced message. `onValidationError` lets a containing form prevent
submission until the selection is valid again.

`maxSizeByType` optionally applies stricter MIME-specific limits within `maxSize`.
Use `sizeLabel` to describe mixed limits accurately, such as 25 MB source images and 5 MB PDFs.
The upload API remains responsible for validating the final bytes and their size.

Placement and academic assessment uploads allow **50 MB per file**. Product consumers and
APIs share `MAX_UPLOAD_FILE_BYTES` from `@lazuli/validators`; the generic picker remains
configurable through `maxSize`.

With `multiple`, `rejection="each"` keeps the good files of a choice and refuses only the bad ones.
`fileProblem(file, limits)` is the same check for a composition with its own file list.

The picker button supports keyboard input. Drag and drop is an additional desktop input;
it is never required. `camera` exposes a camera action on narrow or touch screens using
the device's native file capture support. Image previews use temporary object URLs that
are released when the selected file changes or the component unmounts.

`fill` stretches the drop area over its container and drops the area's own background, for a
panel whose only content is the pending file, such as a record's document slot. The container
sets the size.

`renderTrigger({ open, disabled })` replaces the default picker surface for contextual controls
such as an avatar or a section-header attachment button. File type/size validation, selection,
and error announcements remain owned by `FileUpload`.

The states are idle, selected, dragging, invalid, disabled, uploading and success.
`progress` is optional: only pass a percentage measured by the upload transport.
Without it, the transfer uses an indeterminate indicator. Motion respects reduced-motion
preferences.

## Attachment dialog

`FileAttachmentDialog` supplies the event context, selection, submission, retry and completion.
`target` identifies the person or record and the event before submission. Optional children
provide contextual fields, such as an assessment phase. `onAttach` is the upload adapter;
the shared component has no API or storage dependencies.
`compact` uses the compact picker, smaller heading, and closer spacing for focused operational
forms. The default presentation remains available for standalone attachment tasks.

The footer stays outside the scrolling body. While the upload is pending, dismissal and
duplicate submission are blocked. An unsuccessful request retains the selected files.
On success, focus moves to the completion action. `onComplete` can return to the event
to continue another task.

Success copy must describe the milestone actually reached:

- Placement assessments resolve after the server has stored the proof.
- Academic assessments resolve after the files have entered the persistent upload queue.
  Their dialog says that the files are queued, and directs the user to the existing queue
  for transfer progress, interrupted uploads and processing.

## Product entry points

The lead's appointment card opens the placement upload or correction appropriate to its
current state. Teacher placement appointments use the same upload dialog.
Placement corrections may include one optional corrected proof, stored separately from
the applied proof. It uses the same upload flow and file limits. Recording the stage never
requires this extra attachment; opening the upload from the correction form preserves its draft.
Each academic assessment row opens one editing dialog for its competence. The dialog selects
only the unit and groups the grade, optional observations and compact `FileUpload`.
Written and Listening accept proofs; Oral and Participation do not reserve upload space.
New uploads identify the phase and competence without asking for an appointment. Legacy
unclassified files remain visible for explicit identification. Existing authorization, file limits,
storage and processing rules remain owned by their respective APIs.

## Mobile upload UI

`apps/web/src/features/mobile-upload` holds the reusable browser UI:

- `MobileUploadLink` renders the QR code, copy and open actions. Student document capture and
  employee registration share it. In local development the authenticated origin endpoint supplies
  a private LAN address so a phone on the same network can reach the web server; production uses
  the page origin. Native camera capture is selected through `FileUpload`.
- `MobileFileEditor` receives an upload category and an async `onSend` adapter. It owns the label,
  file selection, pending/error state and retry. A rejected request retains the selection.
- `MobileUploadPage` receives categories and a capability endpoint. It shows receipts without
  requiring a staff login on the phone. Student OCR and document cropping remain in their existing
  capture flow; only the QR presentation is shared with that flow.

Employee upload sessions use random bearer tokens stored only as hashes in PostgreSQL. The URL
carries the token in its fragment; requests send it in Authorization. Sessions expire after one
hour and close when the owning UI unmounts or the registration is saved. Closing never removes
received files. A draft's files attach to the employee in the registration transaction. Existing
employee files require administrative access. A phone session can list its own uploads.

Employee registration owns the photo and document collection. The teacher record's Cadastro tab
uses the same collection as the employee dialog and offers direct upload slots for missing
identification and contract files. New teaching profiles are created through Colaboradores.

## Files attached to something being written

`useAttachments(initial, { upload, limits })` takes chosen, dropped and pasted files in one place,
checks each on its own, sends it and lets a failed one try again. `upload` must stop when its
`signal` is aborted: that happens when the file is removed or the screen closes. A draft that comes
back starts over what was still on its way. `AttachButton` opens the picker, `AttachmentEditor`
shows the files while they are written and `AttachmentList` opens the ones already kept. The stories
are in `Components/Attachments`.

## Notes

`Notes` is the shared block for notes about anything, with files, in `Patterns/Notes`. It knows
nothing about whose notes they are:

- `notes` carries only what this person may see, newest first, and `editable` what they may change.
  The server decides both. `undefined` means loading; `onRetry` means it failed.
- `subjects` carries only the subjects this person may use, the usual one first. `audience` gives,
  in words, who sees each one, and lets the editor warn when a change opens the note to more people.
- `reference` is a short text for what the note explains elsewhere, such as a risk. The caller keeps
  the real link.
- `onAdd` and `onEdit` reject when they fail, and the text stays in the editor. `describeError` gives
  words for a failure worth telling apart, such as a version conflict.
- Closing the editor never asks first; a toast brings the text back. Keep `draft` and `edits`
  outside the page so leaving it loses nothing.
- The body is the literal text that was typed. Only `**bold**`, `*italic*` and `- ` or `1. ` lists
  get a shape, and opening and saving never changes a character.
- The editor (Tiptap) loads only when someone is about to write.

`NoteCount` and `NoteGlimpse` show that there is something written, for lists and tooltips.

## Registration attachment panels

`AttachmentPanel`, `AttachmentUploadRow`, `AttachmentRow`, and `AttachmentAdd` are exported
by `@lazuli/ui`, with the interactive `Components/AttachmentPanel` Storybook example.
Employee registration and the teacher record use the themed card surface. Registration offers direct file selection for the first attachment. Saved documents expand in a scrollable list with metadata and download actions. Student intake uses the sidebar variant. The back action stays beside the heading.
Each upload row is a dashed drop target built on `FileUpload`: dropping and clicking use identical
format, size, disabled, and error behavior. Consumers supply upload adapters and review content;
the design system has no knowledge of storage, OCR, sessions, or authentication.
`AttachmentRow` takes an optional `file` to show its thumbnail and the state of its transfer.
Custom student attachments have independent identifiers and persisted title/subtitle metadata.
Only the standard identity categories trigger extraction. Employee attachments retain their
existing categories and persist the subtitle alongside the label.
