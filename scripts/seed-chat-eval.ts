import { createDbClient } from "../packages/db/src/client.js";
import { seedSchool } from "./seed/school.js";

import { getDatabaseUrl } from "../packages/db/src/config.js";
const url = new URL(getDatabaseUrl());
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !/^\/chat_eval(_[a-z0-9]+)?$/u.test(url.pathname)
)
  throw new Error("Use um banco local chat_eval vazio e migrado");
const database = createDbClient();
try {
  if ((await database.user.count()) || (await database.student.count()))
    throw new Error("Base ocupada");
  await seedSchool(database, {
    todayIso: "2026-12-14",
    includeNextSemester: true,
    skipFiles: true,
  });
} finally {
  await database.$disconnect();
}
