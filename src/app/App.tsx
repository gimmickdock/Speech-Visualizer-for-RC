import { readMiroToken, saveMiroToken } from './utils/miroToken';
import { reportError } from './utils/reportError';
import { TEXT_MODEL_KEY, textModel, miroModel } from './utils/openaiTextModel';
import React, { useState, useEffect, useRef } from 'react';
import { extractMiroBoardId } from './utils/miroBoardId';
import { LiveVisualization } from './components/LiveVisualization';
import { MIRO_NODE_WIDTH, MIRO_STYLES, miroNodeGeometry } from './utils/miroCardStyle';
import { SpeechFlowCanvas } from './components/SpeechFlowCanvas';
import { TextInputForm, InformationLevel, TextDensity, NodeQuantity } from './components/TextInputForm';
import { SessionManager } from './components/SessionManager';
import { FeedbackGenerator } from './components/FeedbackGenerator';
import { Button } from './components/ui/button';
import { Toaster } from './components/ui/sonner';
import { toast } from 'sonner@2.0.3';
import * as api from './utils/api';
import { SettingsDialog } from './components/SettingsDialog';
import { LogViewer } from './components/LogViewer';
import { ChevronDown, ChevronUp, BookOpen } from 'lucide-react';
import { DictionaryDialog } from './components/DictionaryDialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from './components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';

export interface FlowNode {
  id: string;
  type: 'title' | 'fact' | 'insight';
  content: string;
  topicId: string;
}

export interface Session {
  id: string;
  title: string;
  createdAt: Date;
  isActive: boolean;
  inputs: string[];
  nodes: FlowNode[];
  createdBy: string;
  isPublic: boolean;
  draftInput?: string;
}

const MIRO_BOARD_ID = 'uXjVHMCUsVk=';
const MIRO_COLUMN_STEP = 700;
const MIRO_NODE_GAP = 48;

type MiroItemLike = {
  data?: { content?: string; title?: string };
  position: { x: number; y: number; relativeTo?: string };
  geometry?: { width: number; height: number };
  parent?: { id?: string };
};

async function findMiroInitialPosition(boardId: string, token: string): Promise<{ x: number; y: number }> {
  const headers = { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' };
  const enc = encodeURIComponent(boardId);

  // Miro stores ！as &#xff01; and inserts U+200B between CJK chars
  const stripHtml = (s: string) => s
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/[​‌‍﻿­]/g, '');
  const leftEdge = (item: MiroItemLike) => item.position.x - (item.geometry?.width ?? 0) / 2;
  const topEdge  = (item: MiroItemLike) => item.position.y - (item.geometry?.height ?? 0) / 2;
  const OFFSET = 80;

  const matchesImaKoko = (item: MiroItemLike) => {
    const text = stripHtml(item.data?.content ?? item.data?.title ?? '');
    return text.includes('今ここ！') || text.includes('今ここ!');
  };

  // フレームを取得（最大50件、通常十分）
  let frames: MiroItemLike[] = [];
  try {
    const res = await fetch(`https://api.miro.com/v2/boards/${enc}/frames?limit=50`, { headers });
    if (res.ok) {
      const d = await res.json() as { data: MiroItemLike[] };
      frames = d.data ?? [];
    }
  } catch { /* ignore */ }

  // 1. フレームから「今ここ！」を検索
  const imaKokoFrame = frames.find(matchesImaKoko);
  if (imaKokoFrame) return {
    x: imaKokoFrame.position.x + (imaKokoFrame.geometry?.width ?? 0) / 2 + OFFSET,
    y: imaKokoFrame.position.y + (imaKokoFrame.geometry?.height ?? 0) / 2 + OFFSET,
  };

  // /shapes エンドポイントで「今ここ！」を検索（ページ上限なし）
  let firstPageItems: MiroItemLike[] = [];
  let imaKokoItem: MiroItemLike | undefined;
  for (const endpoint of ['shapes', 'sticky_notes', 'items'] as const) {
    let cursor: string | undefined;
    let page = 0;
    do {
      const url = `https://api.miro.com/v2/boards/${enc}/${endpoint}?limit=50${cursor ? `&cursor=${cursor}` : ''}`;
      try {
        const res = await fetch(url, { headers });
        if (!res.ok) break;
        const d = await res.json() as { data: MiroItemLike[]; cursor?: string };
        if (endpoint === 'items' && page === 0) firstPageItems = d.data ?? [];
        imaKokoItem = (d.data ?? []).find(matchesImaKoko);
        cursor = d.cursor;
      } catch { break; }
      page++;
    } while (!imaKokoItem && cursor);
    if (imaKokoItem) break;
  }

  // 1. アイテムから「今ここ！」を検索
  if (imaKokoItem) {
    let absX = imaKokoItem.position.x;
    let absY = imaKokoItem.position.y;

    // 親フレーム相対座標の場合は絶対座標に変換
    if (imaKokoItem.position.relativeTo === 'parent_top_left' && imaKokoItem.parent?.id) {
      try {
        const parentRes = await fetch(
          `https://api.miro.com/v2/boards/${enc}/frames/${imaKokoItem.parent.id}`,
          { headers }
        );
        if (parentRes.ok) {
          const p = await parentRes.json() as { position: { x: number; y: number }; geometry?: { width: number; height: number } };
          const parentLeft = p.position.x - (p.geometry?.width ?? 0) / 2;
          const parentTop  = p.position.y - (p.geometry?.height ?? 0) / 2;
          absX = parentLeft + imaKokoItem.position.x;
          absY = parentTop  + imaKokoItem.position.y;
        }
      } catch { /* fallthrough to relative coords */ }
    }

    return {
      x: absX + (imaKokoItem.geometry?.width ?? 0) / 2 + OFFSET + 310,
      y: absY - 300,
    };
  }

  // 2. 「セッションボード」フレームの左上
  const sessionFrame = frames.find(f => (f.data?.title ?? '').includes('セッションボード'));
  if (sessionFrame) return { x: leftEdge(sessionFrame) + OFFSET, y: topEdge(sessionFrame) + OFFSET };

  // 3. 一番左にあるフレームの左上
  if (frames.length > 0) {
    const leftmost = frames.reduce((a, b) => leftEdge(a) <= leftEdge(b) ? a : b);
    return { x: leftEdge(leftmost) + OFFSET, y: topEdge(leftmost) + OFFSET };
  }

  // 4. 一番左にある要素の左上（1ページ目のみ）
  if (firstPageItems.length > 0) {
    const leftmost = firstPageItems.reduce((a, b) => leftEdge(a) <= leftEdge(b) ? a : b);
    return { x: leftEdge(leftmost) + OFFSET, y: topEdge(leftmost) + OFFSET };
  }

  // 5. デフォルト
  return { x: 0, y: 0 };
}

async function syncNodesToMiro(nodes: FlowNode[], boardId: string, shapeHistory: string[], defaultX = 0, defaultY = 0, useSmartInitial = false, label = 'Miro'): Promise<{ success: boolean; lastShapeId?: string }> {
  const token = import.meta.env.VITE_MIRO_ACCESS_TOKEN as string | undefined;
  if (!token) return { success: false };

  // Find the most recent shape that still exists on the board
  let startX = defaultX;
  let startY = defaultY;
  let foundInHistory = false;
  for (const shapeId of shapeHistory) {
    try {
      const res = await fetch(`https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}/shapes/${shapeId}`, {
        headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' },
      });
      if (res.ok) {
        const data = await res.json() as MiroItemLike;
        let absX = data.position.x;
        let absY = data.position.y;
        if (data.position.relativeTo === 'parent_top_left' && data.parent?.id) {
          try {
            const pr = await fetch(`https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}/frames/${data.parent.id}`, {
              headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' },
            });
            if (pr.ok) {
              const p = await pr.json() as MiroItemLike;
              absX = p.position.x - (p.geometry?.width ?? 0) / 2 + data.position.x;
              absY = p.position.y - (p.geometry?.height ?? 0) / 2 + data.position.y;
            }
          } catch { /* fallthrough */ }
        }
        startX = absX + (data.geometry?.width ?? 0) / 2 + 60 + MIRO_NODE_WIDTH / 2;
        startY = absY;
        foundInHistory = true;
        break;
      }
      // 404 = deleted → try next in history
    } catch {
      // network error → try next
    }
  }

  // 履歴になければスマート初期位置を検索
  if (!foundInHistory && useSmartInitial) {
    const pos = await findMiroInitialPosition(boardId, token);
    console.log('[Miro pos] foundInHistory:', foundInHistory, 'pos:', JSON.stringify(pos));
    startX = pos.x;
    startY = pos.y;
  }

  const topicOrder: string[] = [];
  const grouped: Record<string, FlowNode[]> = {};
  for (const node of nodes) {
    if (!grouped[node.topicId]) { grouped[node.topicId] = []; topicOrder.push(node.topicId); }
    grouped[node.topicId].push(node);
  }
  const typeOrder: Record<string, number> = { title: 0, fact: 1, insight: 2 };
  for (const id of topicOrder) grouped[id].sort((a, b) => (typeOrder[a.type] ?? 1) - (typeOrder[b.type] ?? 1));

  let newLastShapeId: string | undefined;
  let firstError = '';
  for (let col = 0; col < topicOrder.length; col++) {
    let y = startY - 160;
    for (const node of grouped[topicOrder[col]]) {
      const geometry = miroNodeGeometry(node.content, node.type);
      const esc = node.content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
      const content = node.type === 'title' ? `<b>${esc}</b>` : esc;
      try {
        const res = await fetch(`https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}/shapes`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({
            data: { shape: 'round_rectangle', content },
            style: MIRO_STYLES[node.type] ?? MIRO_STYLES.fact,
            position: { x: startX + col * MIRO_COLUMN_STEP, y },
            geometry,
          }),
        });
        if (res.ok) {
          const data = await res.json() as { id: string };
          newLastShapeId = data.id;
        } else {
          const errText = await res.text();
          console.error(`[Miro] ${res.status} (${node.type}):`, errText);
          if (!firstError) firstError = `[${node.type}] ${res.status}: ${errText.slice(0, 100)}`;
        }
      } catch (err) {
        console.error('[Miro] fetch error:', err);
        if (!firstError) firstError = String(err);
      }
      y += geometry.height + MIRO_NODE_GAP;
    }
  }

  if (firstError) { reportError(`${label}エラー: ${firstError}`); return { success: false }; }
  toast.success(`${label}に追加しました`);
  return { success: true, lastShapeId: newLastShapeId };
}

export default function App() {
  const getUserId = (): string => {
    if (typeof window === 'undefined') return 'user-' + Date.now().toString();
    try {
      let storedId = localStorage.getItem('speechflow-user-id');
      if (storedId) return storedId;
      const newId = 'user-' + Date.now().toString();
      localStorage.setItem('speechflow-user-id', newId);
      return newId;
    } catch {
      return 'user-fallback-' + Date.now().toString();
    }
  };

  const currentUserId = getUserId();

  const [sessions, setSessions] = useState<Session[]>([]);
  const [inputHistory, setInputHistory] = useState<string[]>([]);
  const [currentInput, setCurrentInput] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [liveTranscript, setLiveTranscript] = useState({ pending: [] as string[], interim: '' });
  const [liveActive, setLiveActive] = useState(false);
  const [liveRecording, setLiveRecording] = useState(false);
  const [liveStatusTarget, setLiveStatusTarget] = useState<HTMLDivElement | null>(null);
  const [liveStartTarget, setLiveStartTarget] = useState<HTMLDivElement | null>(null);
  const [feedback, setFeedback] = useState<{ comments: string[], questions: string[] }>({ comments: [], questions: [] });
  const [isProcessing, setIsProcessing] = useState(false);
  const [isGeneratingFeedback, setIsGeneratingFeedback] = useState(false);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [serverError, setServerError] = useState(false);
  const [isLogViewerOpen, setIsLogViewerOpen] = useState(false);
  const [isDictionaryOpen, setIsDictionaryOpen] = useState(false);
  const [showPanels, setShowPanels] = useState(true);
  const [isInputCollapsed, setIsInputCollapsed] = useState(false);
  const [horizontalScroll, setHorizontalScroll] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('speechflow-horizontal-scroll') === 'true';
    }
    return false;
  });
  const [pendingVisualContext, setPendingVisualContext] = useState<string | null>(null);
  const isAnalyzingFrameRef = useRef(false);
  const latestFrameRef = useRef<string | null>(null);
  const miroShapeHistoryRef = useRef<string[]>([]);
  const venueShapeHistoryRef = useRef<string[]>([]);
  const [venueUrl, setVenueUrl] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem('miro-venue-url') || '' : ''
  );
  const [venueIframeSrc, setVenueIframeSrc] = useState('');
  const [venueError, setVenueError] = useState('');
  const [activeTab, setActiveTab] = useState<'html' | 'miro' | 'venue'>('venue');
  const venueEnabled = activeTab === 'venue' && !!venueIframeSrc;
  const enteredVenueBoard = extractMiroBoardId(venueUrl);
  const confirmedVenueBoard = enteredVenueBoard && enteredVenueBoard === extractMiroBoardId(venueIframeSrc)
    ? enteredVenueBoard : null;
  const [venueConnectDialogOpen, setVenueConnectDialogOpen] = useState(false);
  const [pendingAddArgs, setPendingAddArgs] = useState<{ text: string; informationLevel: InformationLevel } | null>(null);
  const [venueDialogUrl, setVenueDialogUrl] = useState('');

  const [informationLevel, setInformationLevel] = useState<InformationLevel>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('speechflow-information-level') as InformationLevel) || 'high';
    }
    return 'high';
  });

  const [nodeQuantity, setNodeQuantity] = useState<NodeQuantity>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('speechflow-node-quantity') as NodeQuantity) || 'medium';
    }
    return 'medium';
  });

  const [textDensity, setTextDensity] = useState<TextDensity>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('speechflow-text-density') as TextDensity) || 'medium';
    }
    return 'medium';
  });

  const [feedbackTextDensity, setFeedbackTextDensity] = useState<TextDensity>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('speechflow-feedback-text-density') as TextDensity) || 'high';
    }
    return 'high';
  });

  const [openaiApiKey, setOpenaiApiKey] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('speechflow-openai-key') || '';
    }
    return '';
  });

  const [miroToken, setMiroToken] = useState(readMiroToken);
  useEffect(() => {
    if (!miroToken) return;
    try {
      if (sessionStorage.getItem('speechflow-miro-token')) saveMiroToken(miroToken);
    } catch { reportError('ブラウザへのトークン保存に失敗しました。'); }
  }, [miroToken]);
  const [deepgramApiKey, setDeepgramApiKey] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('speechflow-deepgram-key') || '';
    }
    return '';
  });

  const [nodeModel, setNodeModel] = useState(() =>
    textModel(typeof window === 'undefined' ? undefined : localStorage.getItem(TEXT_MODEL_KEY)),
  );

  const [aiModel, setAiModel] = useState(() => {
    if (typeof window !== 'undefined') {
      return miroModel(localStorage.getItem('speechflow-ai-model'));
    }
    return miroModel();
  });

  const handleInformationLevelChange = (level: InformationLevel) => {
    setInformationLevel(level);
    localStorage.setItem('speechflow-information-level', level);
  };

  const handleNodeQuantityChange = (quantity: NodeQuantity) => {
    setNodeQuantity(quantity);
    localStorage.setItem('speechflow-node-quantity', quantity);
  };

  const handleTextDensityChange = (density: TextDensity) => {
    setTextDensity(density);
    localStorage.setItem('speechflow-text-density', density);
  };

  const handleFeedbackTextDensityChange = (density: TextDensity) => {
    setFeedbackTextDensity(density);
    localStorage.setItem('speechflow-feedback-text-density', density);
  };

  const handleOpenaiApiKeyChange = (key: string) => {
    setOpenaiApiKey(key);
    localStorage.setItem('speechflow-openai-key', key);
  };

  const handleDeepgramApiKeyChange = (key: string) => {
    setDeepgramApiKey(key);
    localStorage.setItem('speechflow-deepgram-key', key);
  };

  const handleTranscript = (text: string) => {
    setInterimTranscript('');
    setCurrentInput(prev => prev ? prev + text : text);
  };

  const handleInterimTranscript = (text: string) => {
    setInterimTranscript(text);
  };

  const handleNewFrame = async (base64: string) => {
    latestFrameRef.current = base64;
    if (isAnalyzingFrameRef.current) return;
    isAnalyzingFrameRef.current = true;
    try {
      const description = await api.analyzeVideoFrame(base64);
      setPendingVisualContext(description);
    } catch {
      // vision analysis is best-effort; don't surface errors
    } finally {
      isAnalyzingFrameRef.current = false;
    }
  };

  const handleAiModelChange = (model: string) => {
    setAiModel(model);
    localStorage.setItem('speechflow-ai-model', model);
  };

  const activeSession = sessions.find(s => s.isActive);

  const currentViewingSession = activeSession || sessions.find(s =>
    JSON.stringify(s.inputs) === JSON.stringify(inputHistory)
  );

  const isViewingOtherUserSession = currentViewingSession && currentViewingSession.createdBy !== currentUserId;

  const saveSessionsToLocal = (sessionsToSave: Session[]) => {
    try {
      const serializable = sessionsToSave.map(session => ({
        ...session,
        createdAt: session.createdAt.toISOString()
      }));
      localStorage.setItem('speechflow-local-sessions', JSON.stringify(serializable));
    } catch (error) {
      reportError('ブラウザへのセッション保存に失敗しました。', true);
      console.warn('Failed to save sessions to local storage:', error);
    }
  };

  const loadSessionsFromLocal = (): Session[] => {
    try {
      const localSessions = localStorage.getItem('speechflow-local-sessions');
      if (localSessions) {
        const parsed = JSON.parse(localSessions);
        return parsed.map((session: any) => ({
          ...session,
          createdAt: new Date(session.createdAt)
        }));
      }
    } catch (error) {
      console.warn('Failed to load from local storage:', error);
    }
    return [];
  };

  const saveToServer = (session: Session) => {
    if (serverError) return;
    api.saveSession(session).catch((err: any) => {
      reportError('セッションをサーバーに保存できませんでした。', true);
      setServerError(true);
    });
  };

  const createNewSession = async (baseSessions?: Session[]) => {
    if (isCreatingSession) return;
    setIsCreatingSession(true);
    try {
      const newSession: Session = {
        id: Date.now().toString(),
        title: new Date().toLocaleString('ja-JP').replace(/[\/\s]/g, '/'),
        createdAt: new Date(),
        isActive: true,
        inputs: [],
        nodes: [],
        createdBy: currentUserId,
        isPublic: true
      };

      const base = baseSessions ?? sessions;
      const sessionsWithDraft = base.map(s =>
        s.isActive && currentInput.trim()
          ? { ...s, isActive: false, draftInput: currentInput }
          : { ...s, isActive: false }
      );
      const updatedSessions = [...sessionsWithDraft, newSession];
      setSessions(updatedSessions);
      setInputHistory([]);
      setCurrentInput('');
      setFeedback({ comments: [], questions: [] });
      saveSessionsToLocal(updatedSessions);
      saveToServer(newSession);
      toast.success('新しいセッションを作成しました');
    } catch (error) {
      reportError('セッション作成中にエラーが発生しました');
    } finally {
      setIsCreatingSession(false);
    }
  };

  // Load sessions on app start (from server, fallback to localStorage)
  useEffect(() => {
    setIsLoadingSessions(true);
    const applySessionsOrCreate = (loadedSessions: Session[]) => {
      const filtered = loadedSessions.filter(s => s.inputs.length > 0);
      if (filtered.length > 0) {
        const userSessions = filtered
          .filter(s => s.createdBy === currentUserId)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        if (userSessions.length > 0) {
          const newestSession = userSessions[0];
          const withActive = filtered.map(s => ({ ...s, isActive: s.id === newestSession.id }));
          setSessions(withActive);
          setInputHistory(newestSession.inputs || []);
        } else {
          const inactivated = filtered.map(s => ({ ...s, isActive: false }));
          createNewSession(inactivated);
        }
      } else {
        createNewSession();
      }
    };

    api.loadAllSessions()
      .then(serverSessions => {
        saveSessionsToLocal(serverSessions);
        applySessionsOrCreate(serverSessions);
      })
      .catch(() => {
        setServerError(true);
        reportError('セッションをサーバーから読み込めないため、ブラウザのデータを使用します。', true);
        applySessionsOrCreate(loadSessionsFromLocal());
      })
      .finally(() => setIsLoadingSessions(false));
  }, []);

  useEffect(() => {
    if (venueError) reportError('Miro ボードを開けません。' + venueError);
  }, [venueError]);

  const handleVenueGo = async (url: string) => {
    setVenueError('');
    const boardId = extractMiroBoardId(url);
    if (boardId) {
      setVenueUrl(url);
      localStorage.setItem('miro-venue-url', url);
      setVenueIframeSrc(`https://miro.com/app/live-embed/${boardId}/`);
      return;
    }
    if (!url.startsWith('http')) { reportError('Miro の URL が正しくありません。'); return; }
    try {
      const res = await fetch('/api/find-miro-iframe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (!res.ok) { setVenueError('ページの取得に失敗しました'); return; }
      const data = await res.json() as { miroUrls?: string[]; error?: string };
      if (data.miroUrls && data.miroUrls.length > 0) {
        const foundUrl = data.miroUrls[0];
        const foundBoardId = extractMiroBoardId(foundUrl);
        if (foundBoardId) {
          setVenueUrl(foundUrl);
          localStorage.setItem('miro-venue-url', foundUrl);
          setVenueIframeSrc(`https://miro.com/app/live-embed/${foundBoardId}/`);
          toast.success('MiroボードのURLを検出しました');
          return;
        }
      }
      setVenueError(data.error ? `取得エラー: ${data.error}` : 'このURLはMiroでありません');
    } catch {
      setVenueError('ページの取得に失敗しました');
    }
  };

  const handleSubmitWithVenueCheck = (text: string, informationLevel: InformationLevel) => {
    if (activeTab !== 'venue') {
      handleAddToFlow(text, informationLevel);
      return;
    }
    if (!venueIframeSrc) {
      setVenueDialogUrl(venueUrl);
      setPendingAddArgs({ text, informationLevel });
      setVenueConnectDialogOpen(true);
      return;
    }
    handleAddToFlow(text, informationLevel);
  };

  useEffect(() => {
    if (liveActive) setIsInputCollapsed(false);
  }, [liveActive]);

  const generateFlowNodes = async (
    text: string, session: Session, level: InformationLevel, visualContext?: string,
  ): Promise<FlowNode[]> => {
    const topicCount = new Set(session.nodes.map(node => node.topicId)).size;
    try {
      const nodes = await api.processTextToNodes(text, topicCount, session.id, level, nodeQuantity, textDensity, visualContext);
      return nodes.filter(node => node.type !== 'insight' || node.content !== '追加の分析が必要です');
    } catch (error) {
      if (!(error instanceof Error) || !error.message.toLowerCase().includes('rate limit')) throw error;
      reportError('OpenAI APIのレート制限に達しました。しばらくしてから再試行してください。');
      return api.generateFallbackNodes(text, topicCount);
    }
  };

  const handleAddToFlow = async (text: string, informationLevel: InformationLevel) => {
    if (!text.trim() || !activeSession || isProcessing) return;

    setIsProcessing(true);

    try {
      const newHistory = [...inputHistory, text];
      setInputHistory(newHistory);

      const updatedSessions = sessions.map(session =>
        session.isActive
          ? { ...session, inputs: [...session.inputs, text] }
          : session
      );
      setSessions(updatedSessions);

      setCurrentInput('');

      let newNodes: FlowNode[];
      try {
        newNodes = await generateFlowNodes(text, activeSession, informationLevel, pendingVisualContext ?? undefined);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        reportError(message === 'API_KEY_UNAVAILABLE' ? 'APIキーを設定してください' : `処理中にエラーが発生しました: ${message}`);
        return;
      }

      const updatedSessionsWithNodes = updatedSessions.map(session =>
        session.isActive
          ? { ...session, nodes: [...session.nodes, ...newNodes] }
          : session
      );
      setSessions(updatedSessionsWithNodes);
      saveSessionsToLocal(updatedSessionsWithNodes);
      const savedSession = updatedSessionsWithNodes.find(s => s.isActive);
      if (savedSession) saveToServer(savedSession);

      // バックグラウンドで固有名詞を映像フレームと照合・補正
      const frameForCorrection = latestFrameRef.current;
      if (frameForCorrection) {
        api.correctProperNounsFromFrame(newNodes, frameForCorrection).then(correctedNodes => {
          const hasChanges = correctedNodes.some((n, i) => n.content !== newNodes[i]?.content);
          if (!hasChanges) return;
          setSessions(prev => {
            const updated = prev.map(session =>
              session.isActive
                ? {
                    ...session,
                    nodes: session.nodes.map(node => {
                      const corrected = correctedNodes.find(c => c.id === node.id);
                      return corrected ?? node;
                    }),
                  }
                : session
            );
            saveSessionsToLocal(updated);
            return updated;
          });
        }).catch(() => {});
      }

      toast.success('スピーチフローに追加しました');

      // メインMiroボードに非同期でシェイプを追加
      syncNodesToMiro(newNodes, MIRO_BOARD_ID, miroShapeHistoryRef.current, 0, 0, false, 'Miroカード置き場').then(({ success, lastShapeId }) => {
        if (success && lastShapeId) {
          miroShapeHistoryRef.current = [lastShapeId, ...miroShapeHistoryRef.current].slice(0, 50);
        }
      }).catch(e => reportError('Miroエラー(main): ' + String(e)));

      // Miro会場ボードにも追加（有効な場合）
      if (venueEnabled) {
        const venueBoardId = extractMiroBoardId(venueUrl);
        if (venueBoardId) {
          syncNodesToMiro(newNodes, venueBoardId, venueShapeHistoryRef.current, 0, 0, true, 'Miro会場').then(({ success, lastShapeId }) => {
            if (success && lastShapeId) {
              venueShapeHistoryRef.current = [lastShapeId, ...venueShapeHistoryRef.current].slice(0, 50);
            }
          }).catch(e => reportError('Miroエラー(venue): ' + String(e)));
        }
      }
    } catch (error) {
      reportError('処理中にエラーが発生しました: ' + (error instanceof Error ? error.message : 'Unknown error'));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateFeedback = async () => {
    if (isGeneratingFeedback) {
      toast.info('感想・質問を生成中です。しばらくお待ちください。');
      return;
    }

    let currentSession = activeSession || currentViewingSession;

    if (inputHistory.length === 0) {
      toast.info('感想・質問を生成するためのテキストがありません。まずスピーチ内容を入力してください。');
      return;
    }

    if (!currentSession) {
      reportError('セッションが見つかりません。ページを再読み込みしてください。');
      return;
    }

    setIsGeneratingFeedback(true);

    try {
      let generatedFeedback: { comments: string[], questions: string[] };

      try {
        generatedFeedback = await api.generateFeedback(inputHistory, feedbackTextDensity);
      } catch (apiError) {
        const errorMessage = (apiError instanceof Error ? apiError.message : 'Unknown error').toLowerCase();
        generatedFeedback = api.generateFallbackFeedback(inputHistory);
        reportError('OpenAI の感想・質問生成に失敗したため、基本的な候補を表示します。' + errorMessage);
        setFeedback(generatedFeedback);
        return;
      }

      setFeedback(generatedFeedback);
      toast.success(`感想${generatedFeedback.comments.length}件と質問${generatedFeedback.questions.length}件を生成しました`);
    } catch (error) {
      reportError('感想・質問生成中にエラーが発生しました: ' + (error instanceof Error ? error.message : 'Unknown error'));
    } finally {
      setIsGeneratingFeedback(false);
    }
  };

  const deleteSession = async (sessionId: string) => {
    const sessionToDelete = sessions.find(s => s.id === sessionId);
    if (!sessionToDelete) {
      reportError('セッションが見つかりません');
      return;
    }

    if (sessionToDelete.createdBy !== currentUserId) {
      reportError('このセッションを削除する権限がありません');
      return;
    }

    const updatedSessions = sessions.filter(s => s.id !== sessionId);

    if (sessionToDelete.isActive && updatedSessions.length > 0) {
      updatedSessions[0].isActive = true;
      setInputHistory(updatedSessions[0].inputs || []);
    } else if (updatedSessions.length === 0) {
      setSessions([]);
      saveSessionsToLocal([]);
      await createNewSession();
      return;
    }

    setSessions(updatedSessions);
    saveSessionsToLocal(updatedSessions);
    setFeedback({ comments: [], questions: [] });
    api.deleteSession(sessionId).catch(() => reportError('サーバーのセッションを削除できませんでした。', true));
    toast.success('セッションを削除しました');
  };

  const bulkDeleteSessions = async (sessionIds: string[]) => {
    if (sessionIds.length === 0) {
      reportError('削除するセッションが選択されていません');
      return;
    }

    const sessionsToDelete = sessions.filter(s => sessionIds.includes(s.id));
    const updatedSessions = sessions.filter(s => !sessionIds.includes(s.id));

    const activeSessionWasDeleted = sessionsToDelete.some(s => s.isActive);
    if (activeSessionWasDeleted && updatedSessions.length > 0) {
      const userSessions = updatedSessions.filter(s => s.createdBy === currentUserId);
      if (userSessions.length > 0) {
        userSessions[0].isActive = true;
        setInputHistory(userSessions[0].inputs || []);
      }
    } else if (updatedSessions.filter(s => s.createdBy === currentUserId).length === 0) {
      setSessions(updatedSessions);
      saveSessionsToLocal(updatedSessions);
      await createNewSession();
      return;
    }

    setSessions(updatedSessions);
    saveSessionsToLocal(updatedSessions);
    setFeedback({ comments: [], questions: [] });
    sessionIds.forEach(id => api.deleteSession(id).catch(() => reportError('サーバーのセッションを削除できませんでした。', true)));
    toast.success(`${sessionIds.length}件のセッションを削除しました`);
  };

  const switchSession = (sessionId: string) => {
    const selectedSession = sessions.find(s => s.id === sessionId);
    if (!selectedSession) return;

    if (selectedSession.createdBy === currentUserId) {
      const updatedSessions = sessions.map(s => ({ ...s, isActive: s.id === sessionId }));
      setSessions(updatedSessions);
      setInputHistory(selectedSession.inputs);
      setCurrentInput(selectedSession.draftInput || '');
      setFeedback({ comments: [], questions: [] });
      saveSessionsToLocal(updatedSessions);
    } else {
      setSessions(sessions.map(s => ({ ...s, isActive: false })));
      setInputHistory(selectedSession.inputs);
      setCurrentInput(selectedSession.draftInput || '');
      setFeedback({ comments: [], questions: [] });
      toast.info('他のユーザのセッションを閲覧しています（読み取り専用）');
    }
  };

  const handleSessionUpdate = (updatedSession: Session) => {
    setSessions(sessions.map(s =>
      s.id === updatedSession.id ? updatedSession : s
    ));
    if (updatedSession.isActive) {
      setInputHistory(updatedSession.inputs);
    }
  };

  return (
    <div className="speech-flow-app h-screen overflow-hidden bg-gray-50">
      {/* Header */}
      <header className="speech-flow-header bg-white border-b border-gray-200 px-6 py-0 h-[56px]">
        <div className="flex items-center justify-between h-full gap-3 min-w-0">
          <div className="flex items-center gap-0 min-w-0 overflow-hidden h-full">
            <h1 className="text-xl whitespace-nowrap shrink-0 mr-4">スピーチフロー可視化ツール</h1>
            <div className="flex h-full items-stretch">
              {(['venue', 'miro', 'html'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 text-sm border-b-2 transition-colors whitespace-nowrap ${
                    activeTab === tab
                      ? 'border-blue-500 text-blue-600 font-medium'
                      : 'border-transparent text-gray-400 hover:text-gray-600'
                  }`}
                >
                  {tab === 'html' ? 'HTMLオブジェクト' : tab === 'miro' ? 'Miroカード置き場' : 'Miro会場'}
                </button>
              ))}
            </div>
            {serverError && (
              <span className="text-xs text-amber-600 truncate min-w-0">
                サーバーに接続できません。データはローカルに保存されます。
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Button variant="ghost" size="icon" onClick={() => setIsDictionaryOpen(true)} className="text-gray-500" title="用語辞書">
              <BookOpen className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setIsLogViewerOpen(true)} className="text-sm text-gray-500">
              ログ
            </Button>
            <label className="flex items-center gap-1.5 text-sm text-gray-500 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showPanels}
                onChange={(e) => setShowPanels(e.target.checked)}
                className="w-3.5 h-3.5 cursor-pointer"
              />
              左右パネル表示
            </label>
            <LiveVisualization openaiKey={openaiApiKey} deepgramKey={deepgramApiKey} miroToken={miroToken} model={aiModel}
              venueBoardId={confirmedVenueBoard}
              startTarget={liveStartTarget}
              onMiroDestination={(boardId, viewport) => {
                const embed = new URL(`https://miro.com/app/live-embed/${encodeURIComponent(boardId)}/`);
                embed.searchParams.set('autoplay', 'true');
                embed.searchParams.set('moveToViewport', [viewport.x, viewport.y, viewport.width, viewport.height].join(','));
                setVenueIframeSrc(embed.href);
                setActiveTab('venue');
              }}
              canStart={!!activeSession && activeSession.createdBy === currentUserId}
              onLiveState={setLiveActive}
              onRecordingState={setLiveRecording}
              statusTarget={liveStatusTarget}
              onManualTranscript={handleTranscript}
              onManualInterimTranscript={handleInterimTranscript}
              onManualFrame={handleNewFrame}
              generateNodes={async (sessionId, text, frame) => {
                const session = sessions.find(candidate => candidate.id === sessionId && candidate.createdBy === currentUserId);
                if (!session) throw Error('ライブ可視化のセッションが見つかりません。');
                const visualContext = frame ? await api.analyzeVideoFrame(frame.split(',')[1]).catch(() => undefined) : undefined;
                return generateFlowNodes(text, session, informationLevel, visualContext);
              }}
              sessionId={activeSession?.id}
              onLiveTranscript={update => setLiveTranscript(previous => {
                if (!update) return { pending: [], interim: '' };
                if ('consumed' in update) return { ...previous, pending: previous.pending.slice(update.consumed) };
                return update.final
                  ? { pending: [...previous.pending, update.text], interim: '' }
                  : { ...previous, interim: update.text };
              })} />
            <SettingsDialog
              openaiApiKey={openaiApiKey}
              onOpenaiApiKeyChange={handleOpenaiApiKeyChange}
              nodeModel={nodeModel}
              onNodeModelChange={model => {
                setNodeModel(model);
                localStorage.setItem(TEXT_MODEL_KEY, model);
              }}
              aiModel={aiModel}
              onAiModelChange={handleAiModelChange}
              miroToken={miroToken}
              onMiroTokenChange={token => {
                saveMiroToken(token);
                setMiroToken(token);
              }}
              deepgramApiKey={deepgramApiKey}
              onDeepgramApiKeyChange={handleDeepgramApiKeyChange}
            />
          </div>
        </div>
      </header>

      <DictionaryDialog open={isDictionaryOpen} onClose={() => setIsDictionaryOpen(false)} />
      <LogViewer
        isOpen={isLogViewerOpen}
        onClose={() => setIsLogViewerOpen(false)}
      />

      <div className="speech-flow-main flex h-[calc(100vh-56px)]">
        {/* Left Sidebar - Session Management */}
        <div className={`speech-flow-sidebar flex-shrink-0 ${showPanels ? 'w-[280px]' : 'w-12'} bg-white border-r border-gray-200 transition-all duration-200`}>
          <SessionManager
            sessions={sessions}
            currentUserId={currentUserId}
            currentViewingSession={currentViewingSession}
            onCreateSession={createNewSession}
            onSwitchSession={switchSession}
            onDeleteSession={deleteSession}
            onBulkDeleteSessions={bulkDeleteSessions}
            isLoading={isLoadingSessions}
            isCreatingSession={isCreatingSession}
            isCompact={!showPanels}
          />
        </div>

        {/* Main Content Area - Flexible width */}
        <div className="speech-flow-content flex-1 min-w-0 flex flex-col">
          {/* Speech Flow Canvas - hidden when viewing other user's session to keep Miro iframe alive */}
          <div className={`speech-flow-canvas-container flex-1 min-h-0 bg-white border-b border-gray-200 ${isViewingOtherUserSession ? 'hidden' : ''}`}>
            <SpeechFlowCanvas
              nodes={activeSession?.nodes || []}
              currentSession={currentViewingSession || activeSession}
              currentUserId={currentUserId}
              horizontalScroll={horizontalScroll}
              onHorizontalScrollChange={(v) => {
                setHorizontalScroll(v);
                localStorage.setItem('speechflow-horizontal-scroll', String(v));
              }}
              venueUrl={venueUrl}
              onVenueUrlChange={(url) => {
                setVenueUrl(url);
                localStorage.setItem('miro-venue-url', url);
                setVenueError('');
              }}
              venueIframeSrc={venueIframeSrc}
              venueUrlConfirmed={!!confirmedVenueBoard}
              liveRecording={liveRecording}
              liveStartRef={setLiveStartTarget}
              onVenueGo={() => handleVenueGo(venueUrl)}
              onVenueDisconnect={() => setVenueIframeSrc('')}
              venueError={venueError}
              activeTab={activeTab}
            />
          </div>

          {/* Input Form */}
          <div className={`speech-flow-input-section bg-white ${isViewingOtherUserSession ? 'flex-1 min-h-0 flex flex-col' : ''}`}>
            <div className={`relative ${isInputCollapsed ? 'px-6 py-3 border-t border-gray-200' : `p-6${isViewingOtherUserSession ? ' flex-1 min-h-0 flex flex-col' : ''}`}`}>
              <button
                type="button"
                onClick={() => setIsInputCollapsed(prev => !prev)}
                className="absolute top-3 right-3 p-2 text-gray-500 bg-gray-100 hover:bg-gray-200 hover:text-gray-700 rounded z-10"
              >
                {isInputCollapsed ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
              </button>
              <TextInputForm
                value={liveActive ? [...liveTranscript.pending, liveTranscript.interim].filter(Boolean).join('\n') : currentInput + interimTranscript}
                onChange={(v) => { if (!liveActive) { setCurrentInput(v); setInterimTranscript(''); } }}
                onSubmit={handleSubmitWithVenueCheck}
                inputHistory={inputHistory}
                informationLevel={informationLevel}
                onInformationLevelChange={handleInformationLevelChange}
                nodeQuantity={nodeQuantity}
                onNodeQuantityChange={handleNodeQuantityChange}
                textDensity={textDensity}
                onTextDensityChange={handleTextDensityChange}
                isProcessing={isProcessing}
                liveReadOnly={liveActive}
                liveStatusRef={setLiveStatusTarget}
                isInputDisabled={!activeSession || activeSession.createdBy !== currentUserId}
                userRole={isViewingOtherUserSession ? 'viewer' : null}
                collapsed={isInputCollapsed}
              />
            </div>
          </div>
        </div>

        {/* Right Sidebar - Feedback */}
        {showPanels && (
          <div className="speech-flow-feedback flex-shrink-0 w-[280px] bg-white border-l border-gray-200">
            <FeedbackGenerator
              feedback={feedback}
              onGenerateFeedback={handleGenerateFeedback}
              isGeneratingFeedback={isGeneratingFeedback}
              feedbackTextDensity={feedbackTextDensity}
              onFeedbackTextDensityChange={handleFeedbackTextDensityChange}
              isFeedbackDisabled={false}
            />
          </div>
        )}
      </div>

      {/* Venue: Miro未接続ダイアログ */}
      <Dialog open={venueConnectDialogOpen} onOpenChange={setVenueConnectDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Miroに接続していません</DialogTitle>
            <DialogDescription>
              Miro会場のURLを入力してConnectしてください。
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 py-2">
            <input
              type="text"
              value={venueDialogUrl}
              onChange={e => setVenueDialogUrl(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && (async () => {
                await handleVenueGo(venueDialogUrl);
                setVenueConnectDialogOpen(false);
                setPendingAddArgs(null);
              })()}
              placeholder="https://miro.com/app/board/..."
              className="flex-1 text-sm border border-gray-300 rounded px-3 h-9 min-w-0"
            />
            <Button
              onClick={async () => {
                await handleVenueGo(venueDialogUrl);
                setVenueConnectDialogOpen(false);
                setPendingAddArgs(null);
              }}
              className="shrink-0"
            >
              Connect
            </Button>
          </div>
          {venueError && <p className="text-sm text-red-500">{venueError}</p>}
        </DialogContent>
      </Dialog>

<Toaster />
    </div>
  );
}
