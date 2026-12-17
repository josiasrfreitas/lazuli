import type { DatabaseClient, Prisma } from "@lazuli/db";
import { getStorage, type Storage } from "@lazuli/storage";

const LEASE_MS = 600_000;
export async function cleanExpiredFiles(
  db: DatabaseClient,
  { now = new Date(), storage }: { now?: Date; storage?: Pick<Storage, "remove"> } = {},
): Promise<void> {
  const expired = {
    expiresAt: { lte: now },
    state: { in: ["UPLOADING", "READY", "TRASH", "PURGING"] },
    NOT: { attachment: { is: { deletedAt: null } } },
  } satisfies Prisma.StoredFileWhereInput;
  const due = await db.storedFile.findMany({
    where: { deletedAt: {}, ...expired },
    orderBy: { expiresAt: "asc" },
    take: 100,
    select: { id: true, bucket: true, key: true },
  });
  for (const { id, ...reference } of due) {
    const lease = new Date(now.getTime() + LEASE_MS);
    const claim = await db.storedFile.updateMany({
      where: { id, ...expired },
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
