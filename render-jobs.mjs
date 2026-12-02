import { randomUUID } from 'node:crypto';

// IDs are unguessable capabilities. Never include input photos or provider errors
// in status responses or logs. Completed images expire rather than accumulating.
export function createRenderJobsHandler({ render, readBody, retentionMs = 30 * 60 * 1000, now = Date.now }) {
  const jobs = new Map();
  const keys = new Map();
  const json = (res, status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  const sweep = () => {
    for (const [id, job] of jobs) {
      if (job.finishedAt !== null && now() - job.finishedAt >= retentionMs) {
        jobs.delete(id);
        if (job.key) keys.delete(job.key);
      }
    }
  };
  const timer = setInterval(sweep, 60_000);
  timer.unref();
  return async (req, res, pathname) => {
    if (pathname !== '/api/renders' && !pathname.startsWith('/api/renders/')) return false;
    sweep();
    if (req.method === 'POST' && pathname === '/api/renders') {
      let body;
      try { body = await readBody(req); }
      catch { json(res, 400, { error: 'Unable to read the render request. Please use a smaller photo.' }); return true; }
      const suppliedKey = String(req.headers['idempotency-key'] || '');
      const key = /^[a-f0-9-]{36}$/i.test(suppliedKey) ? suppliedKey : null;
      const previous = key && keys.get(key);
      if (previous) { json(res, 202, { id: previous }); return true; }
      const id = randomUUID();
      const job = { key, state: 'pending', finishedAt: null, image: null };
      jobs.set(id, job);
      if (key) keys.set(key, id);
      json(res, 202, { id });
      console.info(`[Nor Image Generation] render ${id} started`);
      Promise.resolve().then(() => render(body)).then(image => {
        job.image = image;
        job.state = 'completed';
        console.info(`[Nor Image Generation] render ${id} completed`);
      }).catch(error => {
        job.state = 'failed';
        console.error(`[Nor Image Generation] render ${id} failed`, { name: error.name, code: error.cause?.code || error.code || 'render_error' });
      }).finally(() => { job.finishedAt = now(); });
      return true;
    }
    const match = pathname.match(/^\/api\/renders\/([a-f0-9-]{36})(\/image)?$/i);
    const job = match && jobs.get(match[1]);
    if (req.method !== 'GET' || !job) {
      json(res, 404, { error: 'This render has expired or the server restarted. Please create a new render.' });
    } else if (!match[2]) {
      json(res, 200, { state: job.state, ...(job.state === 'failed' ? { error: 'Nor Image Generation could not complete the render. Please try again.' } : {}) });
    } else if (job.state === 'completed') {
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': job.image.length, 'Cache-Control': 'no-store' });
      res.end(job.image);
    } else {
      json(res, 409, { error: 'The render is not ready yet.' });
    }
    return true;
  };
}
