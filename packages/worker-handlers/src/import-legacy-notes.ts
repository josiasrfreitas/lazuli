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
    console.info({ imported });
  } finally {
    await db.$disconnect();
  }
}
void run().catch(() => {
  console.error("Falha ao importar observações.");
  process.exitCode = 1;
});
