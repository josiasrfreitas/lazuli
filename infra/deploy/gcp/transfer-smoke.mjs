// Runs only in the isolated Docker smoke namespace. Never send these requests to a service.
import { once } from "node:events";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { connect } from "node:http2";

const session = connect("http://127.0.0.1:8181");
const deadline = setTimeout(() => {
  session.destroy();
  throw new Error("h2c transfer timed out");
}, 90_000);
const send = async (path, body) => {
  const stream = session.request({
    ":authority": "smoke.invalid",
    ":path": path,
    ":method": body ? "POST" : "GET",
    "content-type": "application/json",
    origin: "https://smoke.invalid",
    "x-forwarded-proto": "http",
    "x-forwarded-host": "wrong.invalid",
    "x-forwarded-for": "203.0.113.2, 192.0.2.3",
    forwarded: "host=wrong.invalid",
  });
  let headers;
  stream.on("response", (values) => {
    headers = values;
  });
  if (body) {
    const chunkSize = 64 * 1024;
    for (let start = 0; start < body.length; start += chunkSize) {
      if (!stream.write(body.subarray(start, start + chunkSize))) await once(stream, "drain");
    }
  }
  stream.end();
  const hash = createHash("sha256");
  for await (const chunk of stream) hash.update(chunk);
  return {
    status: headers[":status"],
    hash: hash.digest("hex"),
    length: headers["content-length"],
  };
};

try {
  const bytes = Buffer.alloc(50 * 1024 * 1024, 97);
  bytes.write("%PDF-");
  const expected = createHash("sha256").update(bytes).digest("hex");
  const encoded = Buffer.from(JSON.stringify({ json: { base64: bytes.toString("base64") } }));
  if (process.argv.includes("--echo")) {
    for (const body of [bytes, encoded]) {
      const response = await send("/api/assessment-files/synthetic", body);
      assert.equal(response.status, 200);
      assert.equal(response.hash, expected);
      assert.equal(response.length, undefined);
    }
  } else {
    assert.equal((await send("/login")).status, 200);
    // The real server must enforce authorization for both large requests.
    const results = await Promise.all(
      [1, 2].map(() => send("/api/trpc/admissions.placementUpload", encoded)),
    );
    for (const response of results) assert.equal(response.status, 401);
  }
} finally {
  clearTimeout(deadline);
  session.close();
}
