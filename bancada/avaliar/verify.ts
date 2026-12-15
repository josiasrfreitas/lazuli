import { db } from "./db.js";
import { verifyOrigin } from "../../packages/api/test/chat/eval/fixture.js";
try {
  await verifyOrigin(db);
} finally {
  await db.$disconnect();
}
