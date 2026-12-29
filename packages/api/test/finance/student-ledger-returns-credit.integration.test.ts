import { after } from "node:test";
import { db } from "@lazuli/db";
import { testReceipts } from "../support/ledger-returns.js";

void after(() => db.$disconnect());

testReceipts([
  {
    name: "credit for the next one",
    charge: "soon",
    money: { cents: 41_000, answer: "next" },
    corrections: [{ cents: 41_000, answer: "keep" }, { cents: 33_000, answer: "next" }, {}],
  },
  {
    name: "a discount for paying on time",
    charge: "soon",
    money: {},
    corrections: [{ cents: 26_500, answer: "open" }],
  },
]);
