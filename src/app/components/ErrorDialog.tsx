import { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { reportError, type Problem } from '../utils/reportError';

type Entry = Problem & { id: number; time: string };

export function ErrorConsole({ collapsed }: { collapsed: boolean }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const sequence = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const receive = (event: Event) => {
      const item = (event as CustomEvent<Problem>).detail;
      const entry = { ...item, id: ++sequence.current, time: new Date().toLocaleTimeString('ja-JP', { hour12: false }) };
      setEntries(old => [entry, ...old].slice(0, 50));
      if (list.current) list.current.scrollTop = 0;
    };
    const unexpected = (event: ErrorEvent | PromiseRejectionEvent) => {
      const reason = 'reason' in event ? event.reason : event.error;
      if (reason?.name === 'AbortError') return;
      reportError(reason?.name === 'QuotaExceededError' ? 'ブラウザへの保存に失敗しました。' : '予期しないエラーで処理が中断されました。', true);
    };
    window.addEventListener('speechflow-error', receive);
    window.addEventListener('error', unexpected);
    window.addEventListener('unhandledrejection', unexpected);
    return () => {
      window.removeEventListener('speechflow-error', receive);
      window.removeEventListener('error', unexpected);
      window.removeEventListener('unhandledrejection', unexpected);
    };
  }, []);

  const latest = entries[0];
  if (collapsed) return latest ? (
    <p role="status" className="truncate pr-12 text-xs text-red-700">エラー（{entries.length}） {latest.message}</p>
  ) : null;

  return (
    <section aria-label="エラーコンソール" className="flex h-28 min-w-0 shrink-0 flex-col rounded-md border border-gray-200 bg-white text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-1.5">
        <span className="flex items-center gap-1.5 font-medium text-gray-700">
          <AlertCircle aria-hidden="true" className={latest ? 'size-4 text-red-600' : 'size-4 text-gray-400'} />
          エラーコンソール{latest && `（${entries.length}）`}
        </span>
        <button type="button" disabled={!latest} onClick={() => setEntries([])}
          className="rounded px-1 text-gray-600 hover:bg-gray-100 disabled:opacity-40">履歴を消去</button>
      </div>
      <div role="status" className="sr-only">{latest && latest.time + ' ' + latest.message}</div>
      <div ref={list} tabIndex={0} aria-label="エラー履歴" className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto overscroll-contain px-3 [overflow-wrap:anywhere]">
        {!latest && <p className="py-3 text-gray-500">エラーはありません</p>}
        {entries.map((entry, index) => (
          <details key={entry.id} open={index === 0} className="py-1.5 leading-5">
            <summary className="cursor-pointer text-red-700">
              <span className="mr-2 tabular-nums text-gray-500">{entry.time}</span>{entry.message}
            </summary>
            <p><strong>原因　</strong>{entry.cause}</p>
            <p><strong>対処方法　</strong>{entry.action}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
