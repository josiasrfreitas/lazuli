import { after } from "node:test";
import { db } from "@lazuli/db";
import { testReceipts } from "../support/ledger-returns.js";

void after(() => db.$disconnect());

testReceipts([
  {
    name: "late fee and interest typed",
    charge: "late",
    money: { fee: 700, interest: 123 },
    corrections: [
      { fee: 200, interest: 723 },
      { fee: 900, interest: 0 },
    ],
  },
  {
    name: "late fee and interest forgiven",
    charge: "late",
    money: { cents: 30_000, withoutFees: true },
    corrections: [{}],
  },
]);
