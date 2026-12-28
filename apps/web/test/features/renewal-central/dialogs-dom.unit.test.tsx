import assert from "node:assert/strict";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, it } from "node:test";

import copyPt from "../../../src/i18n/pt";
import { mount, press, settle, waitFor } from "../../support/trpc-dom.js";

const { CloseMembershipDialog } = await import("../../../src/features/classes/close-dialog.js");
const { ConflictNotice } = await import("../../../src/features/renewal-central/conflict-notice.js");
const { Filters } = await import("../../../src/features/renewal-central/central-page.js");
const { PublishRoom } = await import("../../../src/features/renewal-central/publish.js");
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

void it("sends the publication once when the button gets a double click", async () => {
  type Room = Parameters<typeof PublishRoom>[0];
  type Ready = Room["publication"]["ready"][number];
  const semester = { id: ID, startDate: new Date("2085-02-01") };
  const row = { id: ID, version: 1, studentName: "Aluno Exemplo", warnings: [] };
  let sent = 0;
  unmount = await mount(
    <PublishRoom
      formation={Object.assign({} as Room["formation"], { semester })}
      plan={{ id: ID, version: 1, classId: ID } as Room["plan"]}
      publication={{ ready: [Object.assign({} as Ready, row)], held: 0, obstacles: [] }}
      today="2084-12-01"
    />,
    (path) => {
      if (path === "semesterOrganization.publish") sent += 1;
      return { data: path === "semesterOrganization.publish" ? { count: 1, scheduled: [] } : null };
    },
  );
  await settle(() => press("Publicar"));
  const confirm = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === copyPt.renewalPublishConfirm,
  );
  assert.ok(confirm);
  await settle(() => {
    confirm.click();
    confirm.click();
  });
  await waitFor("the request", () => sent > 0);
  await settle();
  assert.equal(sent, 1);
});

void it("keeps the hidden texts of the filters inside the row that scrolls", async () => {
  unmount = await mount(
    <NuqsTestingAdapter>
      <Filters school={undefined} />
    </NuqsTestingAdapter>,
    silent,
  );
  const hidden = [...document.querySelectorAll(".sr-only")];
  assert.ok(hidden.length > 0);
  // They are absolute: without a positioned row, they widen the page on a phone.
  for (const text of hidden) assert.ok(text.closest(".overflow-x-auto.relative"));
});
