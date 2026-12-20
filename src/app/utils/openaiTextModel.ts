export const TEXT_MODEL_KEY = 'speechflow-text-model';
export const DEFAULT_MIRO_MODEL = 'gpt-5.4-mini';
export const DEFAULT_TEXT_MODEL = 'gpt-6-luna';

// /models lists IDs without capabilities. Keep general multimodal chat families,
// excluding special endpoints, dated snapshots and reasoning-only variants.
export function isChatModel(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  const match = /^gpt-(\d+)(?:\.\d+)?(?:-(?:mini|nano|luna|sol|astra))?$/.exec(id);
  return !!match && Number(match[1]) >= 5;
}

export function availableModels(data: { id: string }[]) {
  return [...new Set(data.map(item => item.id).filter(isChatModel))].sort().reverse();
}

// The models endpoint has no retirement or replacement metadata.
// Prefer the configured ID, then a newer version in the same family.
export function recommendedModel(ids: string[], preferred: string) {
  if (!ids.length || ids.includes(preferred)) return preferred;
  const family = preferred.slice(preferred.lastIndexOf('-'));
  const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
  return ids.filter(id => isChatModel(id) && id.endsWith(family) && compare(id, preferred) > 0)
    .sort(compare).pop();
}

export function modelChoices(ids: string[], current: string, preferred: string) {
  const recommended = recommendedModel(ids, preferred);
  const choices = ids.length ? ids : [DEFAULT_TEXT_MODEL, DEFAULT_MIRO_MODEL, current];
  const ordered = recommended ? [recommended, ...choices] : choices;
  return [...new Set(ordered)].map(id => ({
    id,
    label: id.replace(/^gpt-/, 'GPT-').replace(/-luna$/, ' Luna').replace(/-mini$/, ' mini')
      + (id === recommended ? '（推奨）' : ''),
  }));
}

export function textModel(value?: string | null): string {
  return isChatModel(value) ? value : DEFAULT_TEXT_MODEL;
}

export function miroModel(value?: string | null): string {
  return isChatModel(value) ? value : DEFAULT_MIRO_MODEL;
}

export function selectedTextModel() {
  return textModel(typeof window === 'undefined' ? undefined : localStorage.getItem(TEXT_MODEL_KEY));
}

export function completionOptions(model: string, maxTokens: number) {
  const id = textModel(model);
  const legacy = /^gpt-5(?:-|$)/.test(id);
  return { model: id, max_completion_tokens: legacy ? maxTokens + 512 : maxTokens,
    reasoning_effort: legacy ? 'minimal' : 'none' };
}

export function textCompletionBody(model: string, messages: object[], maxTokens: number, _temperature: number) {
  return { ...completionOptions(model, maxTokens), messages };
}
