import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync("/mnt/data/lazuli-365/bancada-custo.db");
db.exec(
  "pragma busy_timeout=10000; create table if not exists usage(id integer primary key, name text, reserved real, actual real, at text default current_timestamp)",
);
export class SpendingLimit extends Error {
  constructor() {
    super("Limite de US$ 15 da bancada");
    this.name = "SpendingLimit";
  }
}
export function reserve(name = "leitor", amount = 0.05) {
  db.exec("begin immediate");
  try {
    if (!(amount > 0) || spent().ceiling + amount > 15) throw new SpendingLimit();
    const id = db
      .prepare("insert into usage(name,reserved) values (?,?)")
      .run(name, amount).lastInsertRowid;
    db.exec("commit");
    return (actual: number) => {
      if (!Number.isFinite(actual) || actual < 0) throw Error("Custo inválido");
      db.prepare("update usage set actual=? where id=? and actual is null").run(actual, id);
    };
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}
export function spent() {
  return db
    .prepare(
      "select coalesce(sum(actual),0) as total,coalesce(sum(coalesce(actual,reserved)),0) as ceiling from usage",
    )
    .get() as { total: number; ceiling: number };
}
