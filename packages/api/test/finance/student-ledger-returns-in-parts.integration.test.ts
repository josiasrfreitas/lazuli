import { after } from "node:test";
import { db } from "@lazuli/db";
import { testReceipts } from "../support/ledger-returns.js";

void after(() => db.$disconnect());

testReceipts([
  {
    name: "two receipts",
    charge: "late",
    money: {},
    earlier: 9_000,
    corrections: [{ cents: 5_000, answer: "open" }],
  },
  {
    name: "money kept above the charge",
    charge: "soon",
    money: { cents: 41_000, answer: "keep" },
    corrections: [{ cents: 41_000, answer: "next" }],
  },
]);
