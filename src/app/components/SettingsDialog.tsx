import { reportError } from '../utils/reportError';
import { availableModels, modelChoices, recommendedModel, DEFAULT_MIRO_MODEL, DEFAULT_TEXT_MODEL } from '../utils/openaiTextModel';
import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Badge } from './ui/badge';
import { Settings, Check, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner@2.0.3';

interface SettingsDialogProps {
  openaiApiKey: string;
  onOpenaiApiKeyChange: (key: string) => void;
  nodeModel: string;
  onNodeModelChange: (model: string) => void;
  aiModel: string;
  onAiModelChange: (model: string) => void;
  miroToken: string;
  onMiroTokenChange: (token: string) => void;
  deepgramApiKey: string;
  onDeepgramApiKeyChange: (key: string) => void;
}

export function SettingsDialog({
  openaiApiKey,
  onOpenaiApiKeyChange,
  nodeModel,
  onNodeModelChange,
  aiModel,
  onAiModelChange,
  miroToken,
  onMiroTokenChange,
  deepgramApiKey,
  onDeepgramApiKeyChange,
}: SettingsDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [openaiStatus, setOpenaiStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  const [deepgramStatus, setDeepgramStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');

  const [localOpenaiApiKey, setLocalOpenaiApiKey] = useState(openaiApiKey);
  const [localNodeModel, setLocalNodeModel] = useState(nodeModel);
  const [localAiModel, setLocalAiModel] = useState(aiModel);
  const [localMiroToken, setLocalMiroToken] = useState(miroToken);
  const [localDeepgramApiKey, setLocalDeepgramApiKey] = useState(deepgramApiKey);

  useEffect(() => {
    setLocalOpenaiApiKey(openaiApiKey);
    setLocalNodeModel(nodeModel);
    setLocalAiModel(aiModel);
    setLocalMiroToken(miroToken);
    setLocalDeepgramApiKey(deepgramApiKey);
  }, [openaiApiKey, nodeModel, aiModel, deepgramApiKey, miroToken]);

  const [models, setModels] = useState<string[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const key = localOpenaiApiKey.trim();
    const controller = new AbortController();
    setModels([]);
    if (!key) {
      setOpenaiStatus('idle');
      return;
    }
    setOpenaiStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) throw new Error('Model list unavailable');
        const result = await response.json();
        const ids: string[] = availableModels(result.data);
        if (!Array.isArray(ids)) throw new Error('Invalid model list');
        if (controller.signal.aborted) return;
        setModels(ids);
        const text = recommendedModel(ids, DEFAULT_TEXT_MODEL);
        const miro = recommendedModel(ids, DEFAULT_MIRO_MODEL);
        if (text) setLocalNodeModel(value => value === DEFAULT_TEXT_MODEL ? text : value);
        if (miro) setLocalAiModel(value => value === DEFAULT_MIRO_MODEL ? miro : value);
        setOpenaiStatus('valid');
      } catch {
        if (!controller.signal.aborted) {
          setOpenaiStatus('invalid');
          reportError('OpenAI のモデル一覧を取得できませんでした。', true);
        }
      }
    }, 450);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [isOpen, localOpenaiApiKey, reload]);

  const modelOptions = (current: string, preferred: string) => {
    const choices = modelChoices(models, current, preferred);
    return <>
      {choices.map(({ id, label }) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
      {!choices.some(item => item.id === current) &&
        <SelectItem value={current} disabled>{current}（一覧にありません）</SelectItem>}
    </>;
  };

  const [miroError, setMiroError] = useState('');
  const [miroStatus, setMiroStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  const miroCheck = React.useRef<AbortController | null>(null);
  useEffect(() => {
    setMiroError('');
    setMiroStatus('idle');
    return () => miroCheck.current?.abort();
  }, [isOpen, localMiroToken]);

  async function checkMiroToken() {
    setMiroError('');
    const token = localMiroToken.trim();
    if (!/^[!-~]+$/.test(token)) {
      setMiroStatus('invalid');
      setMiroError('Miro アクセストークンを半角英数字・記号で入力してください。');
      return;
    }
    const controller = new AbortController();
    miroCheck.current = controller;
    setMiroStatus('checking');
    try {
      const response = await fetch('/api/rehearsal-miro?mode=token', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      const result = await response.json().catch(() => null);
      const valid = response.ok && result?.ok === true;
      if (controller.signal.aborted) return;
      setMiroStatus(valid ? 'valid' : 'invalid');
      if (valid) toast.success('Miro アクセストークンが有効です。');
      else setMiroError(result?.error || `接続確認サーバーから正常な応答がありません（${response.status}）。`);
    } catch (error) {
      if (controller.signal.aborted) return;
      setMiroStatus('invalid');
      setMiroError((error as Error).name === 'TimeoutError' ? '接続確認がタイムアウトしました。' : 'ブラウザから接続確認サーバーへの通信に失敗しました。');
    }
  }

  const checkDeepgramApiKey = (apiKey: string) => {
    if (!apiKey.trim()) {
      setDeepgramStatus('invalid');
      return;
    }

    setDeepgramStatus('checking');

    let ws: WebSocket;
    try {
      ws = new WebSocket(
        'wss://api.deepgram.com/v1/listen',
        ['token', apiKey]
      );
    } catch {
      setDeepgramStatus('invalid');
      reportError('Deepgram APIキーが無効です');
      return;
    }

    const timer = setTimeout(() => {
      ws.close();
      setDeepgramStatus('invalid');
      reportError('Deepgram API接続エラー');
    }, 5000);

    ws.onopen = () => {
      clearTimeout(timer);
      ws.close();
      setDeepgramStatus('valid');
      toast.success('Deepgram APIキーが有効です');
    };

    ws.onerror = () => {
      clearTimeout(timer);
      setDeepgramStatus('invalid');
      reportError('Deepgram APIキーが無効です');
    };
  };

  const handleSave = () => {
    try {
      onOpenaiApiKeyChange(localOpenaiApiKey.trim());
      onNodeModelChange(localNodeModel);
      onAiModelChange(localAiModel);
      onDeepgramApiKeyChange(localDeepgramApiKey);
      onMiroTokenChange(localMiroToken.trim());
      setIsOpen(false);
      toast.success('設定を保存しました');
    } catch { reportError('ブラウザへの設定の保存に失敗しました。'); }
  };

  const handleCancel = () => {
    setLocalOpenaiApiKey(openaiApiKey);
    setLocalNodeModel(nodeModel);
    setLocalAiModel(aiModel);
    setLocalMiroToken(miroToken);
    setLocalDeepgramApiKey(deepgramApiKey);
    setIsOpen(false);
  };

  const renderStatus = (status: string) => {
    switch (status) {
      case 'checking':
        return <Badge variant="secondary"><Loader2 className="w-3 h-3 mr-1 animate-spin" />確認中</Badge>;
      case 'valid':
        return <Badge variant="default" className="bg-green-500"><Check className="w-3 h-3 mr-1" />接続OK</Badge>;
      case 'invalid':
        return <Badge variant="destructive"><X className="w-3 h-3 mr-1" />エラー</Badge>;
      default:
        return <Badge variant="outline">未確認</Badge>;
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
          <Settings className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>設定</DialogTitle>
          <DialogDescription>アプリケーションの設定を変更してください。</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="openai-api-key">OpenAI APIキー</Label>
              <div className="flex items-center gap-2">
                {renderStatus(openaiStatus)}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReload(n => n + 1)}
                  disabled={!localOpenaiApiKey.trim() || openaiStatus === 'checking'}
                >
                  接続確認
                </Button>
              </div>
            </div>
            <Input
              id="openai-api-key"
              type="password"
              value={localOpenaiApiKey}
              onChange={(e) => setLocalOpenaiApiKey(e.target.value)}
              placeholder="sk-proj-..."
              className="font-mono text-sm"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="node-model">テキスト処理モデル</Label>
            <Select value={localNodeModel} onValueChange={setLocalNodeModel}>
              <SelectTrigger id="node-model"><SelectValue /></SelectTrigger>
              <SelectContent>
                {modelOptions(localNodeModel, DEFAULT_TEXT_MODEL)}
              </SelectContent>
            </Select>
            {openaiStatus === 'checking' && <p className="text-xs text-muted-foreground">モデル一覧を取得中…</p>}
            {openaiStatus === 'invalid' && <p className="text-xs text-amber-700">一覧を取得できないため、保存済みの設定と標準候補を表示しています。接続確認で再試行できます。</p>}
            {openaiStatus === 'valid' && !models.length && <p className="text-xs text-amber-700">対応モデルが見つかりません。標準候補の利用可否は未確認です。</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="ai-model">Miro の配置・再整理モデル</Label>
            <Select value={localAiModel} onValueChange={setLocalAiModel}>
              <SelectTrigger id="ai-model">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {modelOptions(localAiModel, DEFAULT_MIRO_MODEL)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="deepgram-api-key">Deepgram APIキー</Label>
              <div className="flex items-center gap-2">
                {renderStatus(deepgramStatus)}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => checkDeepgramApiKey(localDeepgramApiKey)}
                  disabled={deepgramStatus === 'checking'}
                >
                  接続確認
                </Button>
              </div>
            </div>
            <Input
              id="deepgram-api-key"
              type="password"
              value={localDeepgramApiKey}
              onChange={(e) => setLocalDeepgramApiKey(e.target.value)}
              placeholder="..."
              className="font-mono text-sm"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="miro-token">Miro アクセストークン</Label>
              <div className="flex items-center gap-2">
                {renderStatus(miroStatus)}
                <Button type="button" variant="outline" size="sm" onClick={checkMiroToken}
                  disabled={miroStatus === 'checking' || !localMiroToken.trim()}>
                  接続確認
                </Button>
              </div>
            </div>
            <Input id="miro-token" type="password" value={localMiroToken} autoComplete="off"
              onChange={event => setLocalMiroToken(event.target.value)} />
            {miroError && <p role="alert" className="text-xs text-red-700">{miroError}</p>}
            <p className="text-xs text-muted-foreground">Miroへの手動投稿と自動描画に使用します。このブラウザに保存されます。共有端末では使用後に空欄にして保存してください。</p>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button variant="outline" onClick={handleCancel}>キャンセル</Button>
            <Button onClick={handleSave}>保存</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
