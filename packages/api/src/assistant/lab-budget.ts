import { DatabaseSync } from "node:sqlite";
import type { Reserve, Settle } from "./meter.js";

const limitUsd = 20;
const ledgerPath = "/mnt/data/lazuli-365/bancada-custo.db";
function open(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout=10000");
  return db;
}
// Uses the bench's existing ledger. Never replace a missing or unreadable ledger.
export function labReserve(path = ledgerPath): Reserve {
  return (amount) => {
    const db = open(path);
    try {
      db.exec("BEGIN IMMEDIATE");
      const row = db
        .prepare("SELECT coalesce(sum(coalesce(actual,reserved)),0) AS ceiling FROM usage")
        .get();
      if (typeof row?.ceiling !== "number" || !(amount > 0) || row.ceiling + amount > limitUsd)
        throw new Error("Limite de US$ 20 da bancada");
      const id = db
        .prepare("INSERT INTO usage(name,reserved) VALUES (?,?)")
        .run("lapis", amount).lastInsertRowid;
      db.exec("COMMIT");
      return Promise.resolve(settle(path, id));
    } finally {
      db.close();
    }
  };
}
function settle(path: string, id: number | bigint): Settle {
  return (cost) => {
    if (!Number.isFinite(cost) || cost < 0) throw new Error("Invalid usage");
    const db = open(path);
    try {
      db.prepare("UPDATE usage SET actual=? WHERE id=? AND actual IS NULL").run(cost, id);
      return Promise.resolve();
    } finally {
      db.close();
    }
  };
}
