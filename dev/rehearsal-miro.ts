import type { Plugin } from 'vite';
import { onRequest } from '../functions/api/rehearsal-miro';

export function rehearsalMiroPlugin(): Plugin {
  return {
    name: 'rehearsal-miro-local',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/rehearsal-miro', async (req, res) => {
        if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') ||
            (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'ローカル専用です。' }));
          return;
        }
        let body: string | undefined;
        if (req.method === 'POST') {
          body = '';
          for await (const chunk of req) {
            body += String(chunk);
            if (body.length > 96000) {
              res.writeHead(413, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: '編集案が大きすぎます。' }));
              return;
            }
          }
        }
        const request = new Request(new URL(req.url || '/', 'http://localhost'), {
          method: req.method, body, headers: { Authorization: req.headers.authorization ?? '' },
        });
        const response = await onRequest({ request });
        res.writeHead(response.status, { 'Content-Type': 'application/json' });
        res.end(await response.text());
      });
    },
  };
}
