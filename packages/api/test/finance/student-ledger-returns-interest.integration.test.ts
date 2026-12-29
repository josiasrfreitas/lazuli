import { after } from "node:test";
import { db } from "@lazuli/db";
import { testReceipts } from "../support/ledger-returns.js";

void after(() => db.$disconnect());

testReceipts([
  { name: "interest of the contract", charge: "late", money: {}, corrections: [{ cents: 12_000 }] },
  {
    name: "less than what was due",
    charge: "late",
    money: { cents: 10_000, answer: "open" },
    corrections: [{ cents: 10_000, answer: "forgive" }],
  },
]);
