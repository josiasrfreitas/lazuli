#!/usr/bin/env bash
# Synthetic SSE, no published ports, mounted credentials, cloud calls or DB.
set -euo pipefail
image=${1:?Usage: bash infra/deploy/gcp/smoke-vm-sse.sh IMAGE [rendered-Caddyfile]}
config=${2:-/run/lazuli/Caddyfile}
test -s "$config"
! grep -q LOAD_BALANCER_IP "$config" || { echo 'Render Caddyfile before test' >&2; exit 1; }
docker run --rm -i --pull never --network none --cap-drop ALL --security-opt no-new-privileges \
  --user 1000:1000 --memory 512m --mount "type=bind,source=$config,target=/tmp/Caddyfile,readonly" \
  --entrypoint node "$image" --input-type=module - <<'JS'
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { request, createServer } from 'node:http';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const api = createRequire('/app/packages/api/package.json');
const web = createRequire('/app/apps/web/package.json');
const { createUIMessageStream, createUIMessageStreamResponse } = await import(api.resolve('ai'));
const { pipeToNodeResponse } = web('next/dist/server/pipe-readable');
const host = 'lazuli.fisklagarto.com.br';
const deadline = setTimeout(() => {console.error('FAIL SSE timeout or buffered events'); process.exit(1)}, 20000);
const first = Promise.withResolvers();
const second = Promise.withResolvers();
const origin = createServer(async (req, res) => {
  if (req.url === '/ready') { res.end('ok'); return; }
  assert.equal(req.method,'POST');
  assert.equal(req.url,'/api/chat');
  assert.equal(req.headers.host,host);
  assert.equal(req.headers['x-forwarded-proto'],'https');
  assert.equal(req.headers['x-forwarded-host'],host);
  assert.equal(req.headers.forwarded,undefined);
  assert.equal(req.headers['x-real-ip'],undefined);
  for await (const _ of req) {}
  const response = createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: async ({writer}) => {
        writer.write({type:'start'});
        writer.write({type:'text-start', id:'test'});
        writer.write({type:'text-delta', id:'test', delta:'one'});
        // Only the client reading the first event through Caddy releases the second.
        await first.promise;
        await delay(200);
        writer.write({type:'text-delta', id:'test', delta:'two'});
        await second.promise;
        writer.write({type:'text-end', id:'test'});
        writer.write({type:'finish'});
      }
    })
  });
  response.headers.forEach((value, key) => res.setHeader(key, value)); await pipeToNodeResponse(response.body,res);
});
origin.listen(3000,'127.0.0.1');
await once(origin,'listening');
const proxy = spawn('/usr/bin/caddy',['run','--config','/tmp/Caddyfile'],{
  env:{HOME:'/tmp',GOMAXPROCS:'1'}, stdio:['ignore','ignore','inherit']
});
function send(path) {
  return new Promise((resolve,reject) => {
    const req = request({
      hostname:'127.0.0.1',port:8181,path,method:'POST',agent:false,
      headers:{ Host:host, Origin:'https://'+host, Accept:'text/event-stream',
        'Content-Type':'application/json', 'X-Forwarded-Proto':'http',
        'X-Forwarded-Host':'test.invalid','X-Real-IP':'192.0.2.3', Forwarded:'proto=http' },
    },resolve);
    req.on('error',reject);
    req.end('{}');
  });
}
try {
  for (let i = 0; i < 80; i++) {
    assert.equal(proxy.exitCode,null);
    const ready = await send('/ready').catch(()=>null);
    if (ready) {
      ready.resume();
      assert.equal(ready.statusCode,200);
      break;
    }
    await delay(100);
  }
  const res = await send('/api/chat');
  assert.equal(res.statusCode,200);
  assert.match(res.headers['content-type'],/^text\/event-stream/);
  res.setEncoding('utf8');
  const events = [];
  let pending = '';
  for await (const chunk of res) {
    pending += chunk;
    const frames = pending.split(/\r?\n\r?\n/);
    pending = frames.pop();
    for (const frame of frames) {
      assert.ok(frame.startsWith('data: '));
      const value = frame.slice(6);
      if (value === '[DONE]') { events.push(value); continue; }
      const event = JSON.parse(value);
      events.push(event.type === 'text-delta' ? event.delta : event.type);
      if (event.delta === 'one') first.resolve();
      if (event.delta === 'two') second.resolve();
    }
  }
  assert.equal(pending.trim(),'');
  assert.deepEqual(events,['start','text-start','one','two','text-end','finish','[DONE]']);
  console.log('PASS isolated Caddy SSE, Next.js stream pipe, two client-acknowledged deltas before EOF, final DONE');
} finally {
  proxy.kill('SIGTERM');
  origin.closeAllConnections();
  origin.close();
  clearTimeout(deadline);
}
JS
