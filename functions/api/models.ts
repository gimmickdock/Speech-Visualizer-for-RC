import { availableModels } from '../../src/app/utils/openaiTextModel';

export async function onRequestGet({ env }: { env: { OPENAI_API_KEY?: string } }) {
  if (!env.OPENAI_API_KEY) return Response.json({ error: 'No server key' }, { status: 503 });
  const response = await fetch('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) return Response.json({ error: 'Models unavailable' }, { status: 502 });
  const { data } = await response.json() as { data: { id: string }[] };
  return Response.json({ models: availableModels(data) }, { headers: { 'Cache-Control': 'no-store' } });
}
