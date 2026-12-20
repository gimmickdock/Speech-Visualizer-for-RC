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
  const mode = query.get('mode');
  if (mode === 'token' || mode === 'check') {
    const reply = (status: number, error = '') => Response.json({ ok: status === 200, error }, {
      status, headers: { 'Cache-Control': 'no-store' },
    });
    const id = query.get('boardId') ?? '';
    if (mode === 'check' && !isMiroBoardId(id)) return reply(400, 'ボードIDの形式を確認してください。');
    const url = mode === 'token' ? 'https://api.miro.com/v1/oauth-token'
      : `https://api.miro.com/v2/boards/${encodeURIComponent(id)}/items?limit=10`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(url, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          signal: controller.signal, redirect: 'manual',
        });
        if (response.status >= 300 && response.status < 400) return reply(502, 'Miro API が別のURLへの転送を要求しました。');
        if (!response.ok) {
          if (!attempt && [502, 503, 504].includes(response.status)) {
            await response.body?.cancel();
            await new Promise(resolve => setTimeout(resolve, 350));
            continue;
          }
          const status = response.status;
          const reason = status === 401 || (mode === 'token' && status === 400) ? '認証に失敗しました。トークンを確認してください。'
            : status === 403 ? 'アクセス権限を確認してください。'
            : status === 404 ? '接続先が見つかりません。'
            : status === 429 ? 'リクエスト上限です。時間をおいて再試行してください。'
            : 'リクエストに失敗しました。';
          return reply(status, `Miro API（${status}）${reason}`);
        }
        const data = await response.json() as { data?: unknown } | null;
        const valid = mode === 'check' ? Array.isArray(data?.data)
          : !!data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length > 0;
        return valid ? reply(200) : reply(502, 'Miro API の応答形式が想定と異なります。');
      }
    } catch (error) {
      if (controller.signal.aborted) return reply(504, 'Miro API が8秒以内に応答しませんでした。');
      if (error instanceof SyntaxError) return reply(502, 'Miro API の応答をJSONとして読み取れませんでした。');
      return reply(502, error instanceof TypeError ? 'アプリのサーバーから Miro API への通信に失敗しました。'
        : 'アプリのサーバー内で接続確認処理に失敗しました。');
    } finally {
      clearTimeout(timer);
    }
    return reply(502, 'Miro API の再試行に失敗しました。');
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
