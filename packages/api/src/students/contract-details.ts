import type { Address, Guardian, Student, TransactionClient } from "@lazuli/db";
import { contractSupplementValue, saoPauloDateOnly } from "@lazuli/domain";
import { civilDateSchema, z } from "@lazuli/validators";
import { TRPCError } from "@trpc/server";
import { activityTransaction } from "../activity/record.js";
import { studentSubject } from "../activity/subjects.js";
import { holdsCapability } from "../trpc/rbac.js";
import { adminProcedure } from "../trpc/init.js";
import { badRequest, notFound } from "../trpc/errors.js";
import { readStudentProfile } from "./data.js";
import { isMinorInSaoPaulo, toDateOnlyString } from "./date-rules.js";
import { documentData, personDocuments } from "./documents.js";
import type { StudentProfile } from "./profile.js";
import { STUDENT_NOT_FOUND_MESSAGE } from "./errors.js";

const MAX_LENGTH = 512;
const text = z
  .string()
  .trim()
  .min(1)
  .max(MAX_LENGTH)
  .regex(/^[^\p{Cc}]*$/u);
const field = text.refine((value) => !/^a conferir$/iu.test(value));
const address = z
  .object({
    street: field,
    number: field,
    complement: field,
    neighborhood: field,
    city: field,
    state: text.regex(/^[A-Z]{2}$/u),
    postalCode: text.regex(/^\d{5}-?\d{3}$/u),
  })
  .partial()
  .strict();
const person = z
  .object({
    name: field,
    birthDate: civilDateSchema,
    phone: field,
    email: field,
    cpf: field,
    rg: field,
    address,
  })
  .partial()
  .strict();
const request = z
  .object({
    studentId: z.string().uuid(),
    studentValues: person,
    guardianId: z.string().uuid().optional(),
    guardianValues: person.optional(),
  })
  .strict()
  .refine((input) => Boolean(input.guardianId) === Boolean(input.guardianValues))
  .refine((input) =>
    [input.studentValues, input.guardianValues].some(
      (patch) =>
        patch &&
        Object.values(patch).some(
          (value) => typeof value === "string" || (value && Object.keys(value).length > 0),
        ),
    ),
  );
type Patch = z.infer<typeof person>;
type RecordWithAddress = (Student | Guardian) & {
  address: (Address & { _count: { students: number; guardians: number } }) | null;
};

function conflict(): never {
  throw new TRPCError({
    code: "CONFLICT",
    message: "O cadastro mudou. Atualize a ficha antes de continuar.",
  });
}
function ensureAvailable(current: string | null | undefined, next: string): void {
  if (current?.trim() && !/^a conferir$/iu.test(current.trim()) && current !== next) conflict();
}

async function saveAddress(
  database: TransactionClient,
  {
    current,
    values,
  }: { current: RecordWithAddress["address"]; values: NonNullable<Patch["address"]> },
): Promise<string | undefined> {
  const changes: Partial<Record<keyof typeof values, string>> = {};
  for (const key of Object.keys(values) as (keyof typeof values)[]) {
    const value = values[key];
    if (value === undefined) continue;
    ensureAvailable(current?.[key], value);
    if (value !== current?.[key]) changes[key] = value;
  }
  if (Object.keys(changes).length === 0) return current?.id;
  if (!current) {
    const created = await database.address.create({ data: changes });
    return created.id;
  }
  if (current._count.students + current._count.guardians === 1) {
    await database.address.update({ where: { id: current.id }, data: changes });
    return current.id;
  }
  // Filling one profile must not edit another person's shared address.
  const { street, number, complement, neighborhood, city, state, postalCode } = current;
  const copy = await database.address.create({
    data: { street, number, complement, neighborhood, city, state, postalCode, ...changes },
  });
  return copy.id;
}

type Details = { record: RecordWithAddress; values: Patch; now: Date };
type Updates = Partial<
  Pick<
    Student,
    | "fullName"
    | "birthDate"
    | "phone"
    | "email"
    | "addressId"
    | "documentNumber"
    | "documentType"
    | "additionalRg"
  >
>;
function checkFields({ record, values, now }: Details): void {
  if ((values.cpf || values.rg) && !record.documentType && record.documentNumber?.trim())
    conflict();
  const today = saoPauloDateOnly(now);
  const current = {
    name: record.fullName,
    ...personDocuments(record),
    phone: record.phone,
    email: record.email,
    birthDate: toDateOnlyString(record.birthDate),
  };
  for (const key of Object.keys(current) as (keyof typeof current)[]) {
    const value = values[key];
    if (value === undefined) continue;
    const printable = key === "birthDate" ? value.split("-").toReversed().join("/") : value;
    if (!contractSupplementValue(key, { value: printable, today }))
      throw badRequest("Confira os dados do contrato.");
    ensureAvailable(current[key], value);
  }
}
async function additions(database: TransactionClient, details: Details): Promise<Updates> {
  checkFields(details);
  const { record, values } = details;
  const addressId = values.address
    ? await saveAddress(database, { current: record.address, values: values.address })
    : undefined;
  return {
    ...(values.cpf || values.rg ? documentData(values, record) : {}),
    ...(values.name ? { fullName: values.name } : {}),
    ...(values.birthDate ? { birthDate: new Date(values.birthDate) } : {}),
    ...(values.phone ? { phone: values.phone } : {}),
    ...(values.email ? { email: values.email } : {}),
    ...(addressId ? { addressId } : {}),
  };
}

function checkMinor(birthDate: Date | null | undefined, now: Date): void {
  if (birthDate && isMinorInSaoPaulo({ birthDate, now }))
    throw badRequest("Cadastre um responsável para o aluno menor de idade.");
}

const includeAddress = {
  address: { include: { _count: { select: { students: true, guardians: true } } } },
} as const;
async function save(
  database: TransactionClient,
  { input, now, finance }: { finance: boolean; input: z.infer<typeof request>; now: Date },
): Promise<StudentProfile> {
  const student = await database.student.findUnique({
    where: { id: input.studentId, deletedAt: null },
    include: { ...includeAddress, guardian: { include: includeAddress } },
  });
  if (!student) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  const guardian = student.guardian?.deletedAt ? null : student.guardian;
  if (input.guardianValues) {
    if (!guardian || guardian.id !== input.guardianId) conflict();
    const data = await additions(database, { record: guardian, values: input.guardianValues, now });
    await database.guardian.update({ where: { id: guardian.id }, data });
  }
  const data = await additions(database, { record: student, values: input.studentValues, now });
  if (!guardian) checkMinor(data.birthDate, now);
  if (Object.keys(data).length > 0)
    await database.student.update({ where: { id: student.id }, data });

  return readStudentProfile({ database, finance, id: student.id, now });
}

export const saveContractDetails = adminProcedure
  .input(request)
  .mutation(async ({ ctx, input }) => {
    try {
      return await activityTransaction(ctx, {
        action: "students.updateContact",
        options: { isolationLevel: "Serializable" },
        work: (database) =>
          save(database, {
            finance: holdsCapability(ctx.staffUser, "contracts-receivables"),
            input,
            now: ctx.now ?? new Date(),
          }),
        describe: async (_result, database) => ({
          subject: await studentSubject(database, input.studentId),
        }),
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "P2034") conflict();
      throw error;
    }
  });
