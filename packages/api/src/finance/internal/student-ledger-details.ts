import { studentStatusSchema, type StudentLedger } from "@lazuli/validators";
import { placesOf, statusAfterUndoing } from "@lazuli/domain/student-ledger";
import { endedOnLedger, recordedAtOf, terminationKind } from "./termination-snapshot.js";
import type { LedgerRows } from "./student-ledger-query.js";

type Details = StudentLedger["details"];

function returnsTo({ status, statusChanges }: LedgerRows): Details["returnsTo"] {
  const back = (changeId: string, since: boolean): Details["status"] | null =>
    studentStatusSchema
      .nullable()
      .parse(statusAfterUndoing(statusChanges, { changeId, status, since }));
  return Object.fromEntries(
    statusChanges.map(({ id }) => [id, { only: back(id, false), since: back(id, true) }]),
  );
}

/** Older screens end a contract too, and only they can undo it. */
function endedElsewhere(
  { contracts }: LedgerRows,
  enrollmentOf: ReadonlyMap<string, string>,
): Details["endedElsewhere"] {
  return contracts
    .flatMap(({ id, endedOn, endedAt, termination }) =>
      endedOn && endedAt && !endedOnLedger(termination)
        ? [
            {
              contractId: id,
              enrollmentId: enrollmentOf.get(id) ?? id,
              on: endedOn,
              at: recordedAtOf(termination) ?? endedAt,
              kind: terminationKind(termination),
            },
          ]
        : [],
    )
    .toSorted((left, right) => right.at.localeCompare(left.at));
}

/** What surrounds the money: who pays, signatures, proofs and what was negotiated. */
export function ledgerDetails(
  rows: LedgerRows,
  enrollmentOf: ReadonlyMap<string, string>,
): Omit<Details, "semesters"> {
  const newest = rows.contracts.toSorted((left, right) =>
    (right.startsOn ?? right.createdOn).localeCompare(left.startsOn ?? left.createdOn),
  )[0];
  const contracts: Details["contracts"] = {};
  for (const row of rows.contracts) {
    const { payer, signedOn, signatureVersion, signedPlan, scholarshipPct, scholarshipAgreement } =
      row;
    contracts[enrollmentOf.get(row.id) ?? row.id] = {
      payer,
      signedOn,
      signatureVersion,
      signedPlan,
      scholarshipPct,
      scholarshipAgreement,
    };
  }
  const elsewhere = new Map(
    rows.registeredElsewhere.map(({ receiptId, ...student }) => [receiptId, student]),
  );
  return {
    payer: newest?.payer ?? rows.lastPayer,
    status: rows.status,
    openStays: Object.fromEntries(rows.stays.flatMap(({ id, open }) => (open ? [[id, open]] : []))),
    returnsTo: returnsTo(rows),
    endedElsewhere: endedElsewhere(rows, enrollmentOf),
    contracts,
    payments: Object.fromEntries(
      rows.charges.flatMap(({ receipts }) =>
        receipts.map(({ id, payment }) => [
          id,
          { ...payment, registeredIn: elsewhere.get(id) ?? null },
        ]),
      ),
    ),
    order: Object.fromEntries(rows.orders.map(({ enrollmentId, ids }) => [enrollmentId, ids])),
    planned: Object.fromEntries(
      rows.charges.flatMap(({ id, planned }) => (planned ? [[id, planned]] : [])),
    ),
    places: Object.fromEntries(placesOf(rows.charges.filter(({ kind }) => kind === "TUITION"))),
    sales: Object.fromEntries(
      rows.charges.flatMap(({ id, kind, orderId }) => (kind === "TUITION" ? [] : [[id, orderId]])),
    ),
    chargePayers: Object.fromEntries(
      rows.charges.flatMap(({ id, payer }) => (payer ? [[id, payer]] : [])),
    ),
    soldBooks: rows.soldBooks,
    agreements: rows.charges
      .flatMap(({ id, agreements }) => agreements.map((row) => ({ ...row, chargeId: id })))
      .toSorted((left, right) => right.on.localeCompare(left.on)),
    contractEdits: rows.contractEdits.map((row) => ({
      ...row,
      enrollmentId: enrollmentOf.get(row.contractId) ?? row.contractId,
    })),
    renegotiations: rows.renegotiations.map(({ contractId, ...row }) => ({
      ...row,
      enrollmentId: enrollmentOf.get(contractId) ?? contractId,
    })),
  };
}
