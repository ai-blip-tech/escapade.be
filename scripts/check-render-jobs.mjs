import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { createRenderJobsHandler } from '../render-jobs.mjs';

let finish, calls = 0, clock = 0;
const gate = new Promise(resolve => { finish = resolve; });
const handler = createRenderJobsHandler({
  render: async body => { calls++; if (body.fail) throw new Error('private-provider-message'); await gate; return Buffer.from('test-webp'); },
  readBody: async req => { let text = ''; for await (const chunk of req) text += chunk; return JSON.parse(text); },
  now: () => clock, retentionMs: 100,
});
const server = http.createServer(async (req, res) => { await handler(req, res, new URL(req.url, 'http://localhost').pathname); });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const post = key => ({ method: 'POST', headers: { 'Idempotency-Key': key }, body: '{}' });
try {
  const key = randomUUID();
  const accepted = await fetch(`${origin}/api/renders`, post(key));
  assert.equal(accepted.status, 202);
  const { id } = await accepted.json();
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(await (await fetch(`${origin}/api/renders/${id}`)).json(), { state: 'pending' });
  assert.equal((await fetch(`${origin}/api/renders/${id}/image`)).status, 409);
  assert.equal((await (await fetch(`${origin}/api/renders`, post(key))).json()).id, id);
  assert.equal(calls, 1, 'replayed POST must not start another paid render');
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await (await fetch(`${origin}/api/renders/${id}`)).json(), { state: 'completed' });
  assert.equal(await (await fetch(`${origin}/api/renders/${id}/image`)).text(), 'test-webp');
  const failed = await (await fetch(`${origin}/api/renders`, { method: 'POST', body: '{"fail":true}' })).json();
  await new Promise(resolve => setImmediate(resolve));
  const error = await (await fetch(`${origin}/api/renders/${failed.id}`)).json();
  assert.equal(error.state, 'failed');
  assert.ok(!JSON.stringify(error).includes('private-provider-message'));
  clock = 101;
  assert.equal((await fetch(`${origin}/api/renders/${id}`)).status, 404);
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }

// Exercise actual browser helper, including a lost acceptance response and an
// interrupted image body. Neither may cause a second provider generation.
const requests = [];
let posts = 0, polls = 0, downloads = 0;
const context = vm.createContext({ crypto: { randomUUID }, AbortSignal, Blob, Date,
  setTimeout: fn => queueMicrotask(fn),
  fetch: async (url, options) => {
    requests.push({ url, options });
    if (url === '/api/renders') {
      if (++posts === 1) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ id: 'render-test' }));
    }
    if (url.endsWith('/image')) {
      if (++downloads === 1) return { ok: true, blob: async () => { throw new TypeError('Failed to fetch'); } };
      return new Response('render-image');
    }
    return new Response(JSON.stringify({ state: ++polls === 1 ? 'pending' : 'completed' }));
  },
});
vm.runInContext(await readFile(new URL('../dist/render-client.js', import.meta.url), 'utf8'), context);
const result = await context.RenderClient.generate({ operation: 'place' });
assert.equal(await result.text(), 'render-image');
const postRequests = requests.filter(r => r.url === '/api/renders');
assert.equal(posts, 2); assert.equal(downloads, 2);
assert.equal(postRequests[0].options.headers['Idempotency-Key'], postRequests[1].options.headers['Idempotency-Key']);
assert.equal(postRequests[0].options.body, postRequests[1].options.body);
console.log('PASS: background rendering, pending/completed/failed states, private errors, expiry, idempotency, connection and image download recovery.');
