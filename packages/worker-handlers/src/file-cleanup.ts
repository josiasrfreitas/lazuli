import type { DatabaseClient } from "@lazuli/db";
import { getStorage, type Storage } from "@lazuli/storage";

export async function cleanExpiredFiles(
  db: DatabaseClient,
  now = new Date(),
  storage?: Pick<Storage, "remove">,
): Promise<void> {
  const due = await db.storedFile.findMany({
    where: { deletedAt: {}, expiresAt: { lte: now } },
    orderBy: { expiresAt: "asc" },
    take: 100,
    select: { id: true, bucket: true, key: true },
  });
  for (const { id, ...reference } of due) {
    const lease = new Date(now.getTime() + 600000);
    const claim = await db.storedFile.updateMany({
      where: {
        id,
        expiresAt: { lte: now },
        state: { in: ["UPLOADING", "READY", "TRASH", "PURGING"] },
      },
      data: { state: "PURGING", expiresAt: lease },
    });
    if (!claim.count) continue;
    try {
      await (storage ?? getStorage()).remove(reference);
    } catch {
      continue;
    }
    await db.storedFile.updateMany({
      where: { id, state: "PURGING", expiresAt: lease },
      data: { state: "PURGED", expiresAt: null, deletedAt: now, fileName: "", sha256: "" },
    });
  }
}
