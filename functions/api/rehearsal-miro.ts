import { isMiroBoardId } from '../../src/app/utils/miroBoardId';
import { createMiroHandler } from '../../dev/miro-live-handler';

export async function onRequest({ request }: { request: Request }) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: '同じサイトから接続してください。' }, { status: 403 });
  }
  const token = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) {
    return Response.json({ error: '設定画面に Miro のアクセストークンを入力してください。' }, { status: 401 });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const query = new URL(request.url).searchParams;
  if (query.get('mode') === 'token') {
    const reply = (status: number) => Response.json({ ok: status === 200 }, {
      status, headers: { 'Cache-Control': 'no-store' },
    });
    try {
      const result = await fetch('https://api.miro.com/v1/oauth-token', {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000), redirect: 'error',
      });
      if (!result.ok) return reply(result.status);
      const context = await result.json();
      return reply(context && typeof context === 'object' && !Array.isArray(context) && Object.keys(context).length ? 200 : 502);
    } catch (error) {
      return reply((error as Error).name === 'TimeoutError' ? 504 : 502);
    }
  }
  if (query.get('mode') === 'check') {
    const id = query.get('boardId') ?? '';
    if (!isMiroBoardId(id)) return Response.json({ ok: false }, { status: 400 });
    try {
      const result = await fetch(`https://api.miro.com/v2/boards/${encodeURIComponent(id)}/items?limit=10`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000), redirect: 'error',
      });
      const valid = result.ok && Array.isArray(((await result.json()) as { data?: unknown }).data);
      return Response.json({ ok: valid }, { status: valid ? 200 : result.ok ? 502 : result.status,
        headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      return Response.json({ ok: false }, { status: (error as Error).name === 'TimeoutError' ? 504 : 502 });
    }
  }
  const body = await request.text();
  if (body.length > 96000) return new Response(null, { status: 413 });
  try {
    const { update, tracking } = JSON.parse(body) as { update?: object; tracking?: unknown };
    const response = await createMiroHandler(token)(new Request(request.url, {
      method: update ? 'PUT' : 'GET', body: update && JSON.stringify(update),
    }), tracking, true);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return Response.json({ error: 'Miro への接続要求を処理できませんでした。' }, { status: 400 });
  }
}
