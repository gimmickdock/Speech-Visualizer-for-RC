import assert from 'node:assert/strict';
import { build } from 'vite';

async function load(entry) {
  const [bundle] = await build({
    configFile: false, logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, lib: { entry, formats: ['es'], fileName: 'test' } },
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.output[0].code).toString('base64'));
}

const originalFetch = globalThis.fetch;
try {
  const { onRequest } = await load('functions/api/rehearsal-miro.ts');
  const api = await load('src/app/utils/api.ts');
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([url, new Headers(options?.headers).get('Authorization')]);
    if (url === '/api/dictionary') return Response.json([]);
    if (url === 'https://api.miro.com/v1/oauth-token') return Response.json({ user: 1 });
    return Response.json({ error: { message: 'unauthorized' } }, { status: 401 });
  };
  const check = headers => onRequest({ request: new Request('https://example.org/api/rehearsal-miro?mode=token', { method: 'POST', headers }) });
  assert.equal((await check({})).status, 401);
  await assert.rejects(api.generateFeedback(['sample']), /APIキー/);
  await assert.rejects(api.processTextToNodes('sample', 0, 'test'), /API_KEY_UNAVAILABLE/);
  assert.deepEqual(calls.filter(([url]) => url !== '/api/dictionary'), []);
  assert.equal((await check({ Authorization: 'Bearer panel-miro' })).status, 200);
  assert.deepEqual(calls.pop(), ['https://api.miro.com/v1/oauth-token', 'Bearer panel-miro']);
  globalThis.window = {};
  globalThis.localStorage = { getItem: key => key === 'speechflow-openai-key' ? 'panel-openai' : null };
  await assert.rejects(api.generateFeedback(['sample']));
  assert.deepEqual(calls.filter(([url]) => url !== '/api/dictionary'), [
    ['https://api.openai.com/v1/chat/completions', 'Bearer panel-openai'],
  ]);
  console.log('Settings credential checks passed');
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.localStorage;
}
