import assert from "node:assert/strict";
import { afterEach, it } from "node:test";

import copyPt from "../../../src/i18n/pt";
import { mount, press, settle } from "../../support/trpc-dom.js";

const { CloseMembershipDialog } = await import("../../../src/features/classes/close-dialog.js");
const { ConflictNotice } = await import("../../../src/features/renewal-central/conflict-notice.js");
const { IncludeInSemester } =
  await import("../../../src/features/renewal-central/include-student.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const noop = (): void => {};
const ID = "48900000-0000-4000-8000-000000000001";
const silent = (): { data: null } => ({ data: null });
const chosen = (): string | undefined =>
  document.querySelector('[aria-pressed="true"],[aria-checked="true"]')?.textContent;

void it("opens on ending the enrollment from a conflict, and on pausing from the class", async () => {
  type Notice = Parameters<typeof ConflictNotice>[0];
  const conflict = { enrollmentId: ID, classId: ID, className: "Turma A", semesterName: "2085.1" };
  const row = { studentId: ID, studentName: "Aluno Exemplo", conflict } as Notice["row"];
  unmount = await mount(<ConflictNotice formation={{} as Notice["formation"]} row={row} />, silent);
  await settle(() => press(copyPt.closeEnrollment));
  assert.equal(chosen(), copyPt.endAction);
  await unmount();
  unmount = await mount(
    <CloseMembershipDialog
      classId={ID}
      enrollment={{ id: ID, studentName: "Aluno Exemplo" }}
      onOpenChange={noop}
    />,
    silent,
  );
  assert.equal(chosen(), copyPt.pause2);
});

void it("shows the form loading while the classes have not arrived", async () => {
  const mounting = mount(
    <IncludeInSemester onClose={noop} semesterId={ID} studentId={ID} />,
    silent,
  );
  // The server never answers.
  globalThis.fetch = () => new Promise<never>(() => {});
  unmount = await mounting;
  const progress = document.querySelector('[role="progressbar"]');
  assert.equal(progress?.getAttribute("aria-label"), copyPt.searchingStudentData);
});
