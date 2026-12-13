import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADULT_BIRTH_DATE_OBJECT,
  caller,
  cleanDatabase,
  createAdultFixture,
  ensureStudentAdmin,
  TEST_PREFIX,
} from "../support/student-test-support.js";

void before(ensureStudentAdmin);
void after(async () => {
  await cleanDatabase();
  await db.$disconnect();
});

const student = {
  fullName: TEST_PREFIX + "Aluno",
  birthDate: ADULT_BIRTH_DATE_OBJECT,
  phone: "82999991111",
};
const cpf = "529.982.247-25";
const rg = "12.345.678-X";
void it("saves missing fields to the selected profiles and preserves shared address values", async () => {
  const api = caller().students;
  const { id } = await api.create({
    ...student,
    documentType: "RG",
    documentNumber: rg,
    address: { street: "Rua Um", state: "AL" },
    guardian: {
      mode: "create",
      useStudentAddress: true,
      input: { fullName: TEST_PREFIX + "Responsável", phone: "82999992222", cpf },
    },
  });
  const old = await api.byId({ id });
  assert.equal(old.contact.rg, rg);
  assert.equal(old.contact.cpf, null);
  const guardianId = old.guardian?.id;
  assert.ok(guardianId);
  const saved = await api.saveContractDetails({
    studentId: id,
    guardianId,
    studentValues: { cpf, address: { city: "Maceió", number: "10" } },
    guardianValues: { rg, birthDate: "1970-01-31", email: "guardian@example.org" },
  });
  assert.equal(saved.contact.cpf, cpf);
  assert.equal(saved.contact.rg, rg);
  assert.equal(saved.contact.email, null);
  assert.ok(saved.address);
  assert.ok(saved.guardian);
  assert.ok(saved.guardian.address);
  assert.ok(old.address);
  assert.equal(saved.address.city, "Maceió");
  assert.equal(saved.address.street, "Rua Um");
  assert.equal(saved.address.state, "AL");
  assert.equal(saved.guardian.address.id, old.address.id);
  assert.equal(saved.guardian.address.city, null);
  assert.equal(saved.guardian.address.number, null);
  const fresh = await api.byId({ id });
  assert.ok(fresh.guardian);
  assert.equal(fresh.guardian.birthDate, "1970-01-31");
  assert.equal(fresh.guardian.email, "guardian@example.org");
  assert.equal(fresh.guardian.cpf, cpf);
  assert.equal(fresh.guardian.rg, rg);
  assert.equal(fresh.address?.number, "10");
  const corrected = "11144477735";
  await api.updateContact({ id, input: { cpf: corrected } });
  const revised = await api.byId({ id });
  assert.equal(revised.contact.cpf, corrected);
  assert.equal(revised.contact.rg, rg);
  assert.equal(revised.guardian?.cpf, cpf);
  await api.updateContact({
    id,
    input: { cpf: null, guardian: { mode: "update", input: { rg: null } } },
  });
  const updated = await api.byId({ id });
  assert.equal(updated.contact.cpf, null);
  assert.equal(updated.contact.documentType, "RG");
  assert.equal(updated.contact.documentNumber, rg);
  assert.equal(updated.guardian?.rg, null);
  assert.equal(updated.guardian?.cpf, cpf);
  await assert.rejects(api.updateContact({ id, input: { rg: null } }), /CPF ou RG do aluno/u);
  await assert.rejects(
    api.updateContact({ id, input: { guardian: { mode: "update", input: { cpf: null } } } }),
    /CPF ou RG do responsável/u,
  );
  const preserved = await api.byId({ id });
  assert.equal(preserved.contact.rg, rg);
  assert.equal(preserved.guardian?.cpf, cpf);
});

void it("refuses stale data and disconnected guardians without saving partial changes", async () => {
  const api = caller().students;
  const { id } = await api.create({
    ...student,
    cpf,
    rg,
    guardian: {
      mode: "create",
      input: { fullName: TEST_PREFIX + "Guardião", rg, phone: "82999992222" },
    },
  });
  const initial = await api.byId({ id });
  const guardianId = initial.guardian?.id;
  assert.ok(guardianId);
  const request = {
    studentId: id,
    studentValues: { email: "student@example.org" },
    guardianValues: { cpf },
  };
  await assert.rejects(api.saveContractDetails({ ...request, guardianId: randomUUID() }), {
    code: "CONFLICT",
  });
  await assert.rejects(
    api.saveContractDetails({ ...request, guardianId, studentValues: { phone: "82999990000" } }),
    { code: "CONFLICT" },
  );
  const current = await api.byId({ id });
  assert.equal(current.contact.email, null);
  assert.equal(current.contact.phone, student.phone);
  assert.equal(current.guardian?.cpf, null);
  await api.updateContact({ id, input: { documentNumber: "1234567", documentType: "RG" } });
  const edited = await api.byId({ id });
  assert.equal(edited.contact.rg, "1234567");
  assert.equal(edited.contact.cpf, cpf);
  await db.guardian.update({ where: { id: guardianId }, data: { deletedAt: new Date() } });
  const withoutGuardian = await api.byId({ id });
  assert.equal(withoutGuardian.guardian, null);
  await assert.rejects(api.saveContractDetails({ ...request, guardianId }), { code: "CONFLICT" });
});

void it("allows incremental completion of a historical profile before either document is known", async () => {
  const { id } = await createAdultFixture();
  const api = caller().students;
  const saved = await api.saveContractDetails({
    studentId: id,
    studentValues: { address: { street: "Rua Dois" } },
  });
  assert.equal(saved.address?.street, "Rua Dois");
  assert.equal(saved.contact.cpf, null);
  assert.equal(saved.contact.rg, null);
  await assert.rejects(api.saveContractDetails({ studentId: id, studentValues: { cpf: "123" } }), {
    code: "BAD_REQUEST",
  });
  const updated = await api.saveContractDetails({
    studentId: id,
    studentValues: { rg, address: { city: "Recife", state: "PE" } },
  });
  assert.equal(updated.address?.id, saved.address?.id);
  assert.equal(updated.address?.street, "Rua Dois");
  assert.equal(updated.address?.city, "Recife");
  assert.equal(updated.contact.rg, rg);
});

void it("corrects a guardian address without changing the student's shared address", async () => {
  const api = caller().students;
  const { id } = await api.create({
    ...student,
    cpf,
    address: { street: "Rua Um", number: "12" },
    guardian: {
      mode: "create",
      useStudentAddress: true,
      input: { fullName: TEST_PREFIX + "Responsável", phone: "82999992222", rg },
    },
  });
  const beforeEdit = await api.byId({ id });
  assert.ok(beforeEdit.address);
  assert.equal(beforeEdit.guardian?.address?.id, beforeEdit.address.id);
  await api.updateContact({
    id,
    input: {
      guardian: { mode: "update", input: { address: { street: "Rua Dois", number: "12" } } },
    },
  });
  const edited = await api.byId({ id });
  assert.equal(edited.address?.street, "Rua Um");
  assert.equal(edited.guardian?.address?.street, "Rua Dois");
  assert.equal(edited.guardian?.address?.number, "12");
});
