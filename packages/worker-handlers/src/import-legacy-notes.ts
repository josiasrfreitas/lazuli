import { db, importLegacyNotes } from "@lazuli/db";

// Explicit cutover command. Never run from periodic recovery during a rolling deployment.
async function run(): Promise<void> {
  try {
    let imported = 0;
    for (;;) {
      const count = await importLegacyNotes(db);
      imported += count;
      if (!count) break;
    }
    process.stdout.write(JSON.stringify({ imported }) + "\n");
  } finally {
    await db.$disconnect();
  }
}
try {
  await run();
} catch {
  process.stderr.write("Falha ao importar observações.\n");
  process.exitCode = 1;
}
