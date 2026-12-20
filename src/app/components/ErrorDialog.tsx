import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog';
import { Button } from './ui/button';
import { reportError, type Problem } from '../utils/reportError';

export function ErrorDialog() {
  const [queue, setQueue] = useState<Problem[]>([]);
  useEffect(() => {
    const receive = (event: Event) => {
      const item = (event as CustomEvent<Problem>).detail;
      setQueue(old => old.some(p => p.message === item.message) ? old : [...old, item].slice(0, 5));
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
  const item = queue[0];
  if (!item) return null;
  const close = () => setQueue(old => old.slice(1));
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto">
      <DialogTitle>エラーが発生しました</DialogTitle>
      <DialogDescription className="break-words text-red-700">{item.message}</DialogDescription>
      <div className="space-y-1 text-sm"><strong>原因</strong><p>{item.cause}</p></div>
      <div className="space-y-1 text-sm"><strong>対処方法</strong><p>{item.action}</p></div>
      <Button onClick={close}>{queue.length > 1 ? '次のエラーへ' : '閉じる'}</Button>
    </DialogContent>
  </Dialog>;
}
