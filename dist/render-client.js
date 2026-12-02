(function (root) {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  root.RenderClient = {
    async generate(payload) {
      const key = crypto.randomUUID();
      const body = JSON.stringify(payload);
      // A retry always uses the same key, so a connection loss cannot start a
      // second paid generation. Status and image downloads are safe to retry.
      async function request(url, options = {}, format = 'json') {
        for (let attempt = 0; ; attempt++) {
          let response;
          try {
            response = await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) });
            if (response.ok) return await response[format]();
          }
          catch {
            if (attempt < 3) { await pause(1500); continue; }
            throw new Error('Connection interrupted. Please check your internet connection and try again.');
          }
          if ([502, 503, 504].includes(response.status) && attempt < 3) { await pause(1500); continue; }
          if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || `Unable to retrieve the render (${response.status}).`);
        }
      }
      const { id } = await request('/api/renders', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body });
      const deadline = Date.now() + 20 * 60 * 1000;
      while (Date.now() < deadline) {
        const status = await request(`/api/renders/${id}`);
        if (status.state === 'failed') throw new Error(status.error);
        if (status.state === 'completed') return request(`/api/renders/${id}/image`, {}, 'blob');
        await pause(2000);
      }
      throw new Error('The render is taking longer than expected. Please try again later.');
    },
  };
})(typeof window === 'undefined' ? globalThis : window);
