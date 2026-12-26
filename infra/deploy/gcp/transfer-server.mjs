// Temporary synthetic origin, mounted only in the isolated smoke container.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";

createServer(async (request, response) => {
  assert.equal(request.httpVersion, "1.1");
  assert.equal(request.headers.host, "smoke.invalid");
  assert.equal(request.headers.origin, "https://smoke.invalid");
  assert.equal(request.headers["x-forwarded-proto"], "https");
  assert.equal(request.headers["x-forwarded-host"], "smoke.invalid");
  assert.equal(request.headers["x-forwarded-for"], "192.0.2.3");
  assert.equal(request.headers.forwarded, undefined);
  const data = await buffer(request);
  const bytes =
    data[0] === 123 ? Buffer.from(JSON.parse(data.toString()).json.base64, "base64") : data;
  response.writeHead(200, { "Content-Length": bytes.length, "Cache-Control": "private, no-store" });
  response.end(bytes);
}).listen(3000, "127.0.0.1");
