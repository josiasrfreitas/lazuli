import assert from "node:assert/strict";
import { it } from "node:test";
import { createTRPCClient } from "../../src/lib/trpc.js";

void it("keeps large placement uploads and downloads outside tRPC batches for both roles", async (context) => {
  const paths: string[] = [];
  context.mock.method(globalThis, "fetch", (url: string) => {
    paths.push(url);
    return Promise.resolve(Response.json({ result: { data: { json: null } } }));
  });
  const client = createTRPCClient();
  const id = "00000000-0000-4000-8000-000000000001";
  const attachment = {
    id,
    fileName: "teste.pdf",
    contentType: "application/pdf",
    base64: "JVBERi0=",
  } as const;
  await Promise.all([
    client.admissions.placementUpload.mutate(attachment),
    client.admissions.placementDownload.mutate({ id }),
    client.teacherWorkspace.placementUpload.mutate(attachment),
    client.teacherWorkspace.placementDownload.mutate({ id }),
  ]);
  assert.deepEqual(paths.toSorted(), [
    "/api/trpc/admissions.placementDownload",
    "/api/trpc/admissions.placementUpload",
    "/api/trpc/teacherWorkspace.placementDownload",
    "/api/trpc/teacherWorkspace.placementUpload",
  ]);
});
