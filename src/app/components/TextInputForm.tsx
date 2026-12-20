import { ErrorConsole } from './ErrorDialog';
import { reportError } from '../utils/reportError';
import React, { useState, useRef, useEffect } from 'react';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { ChevronDown, ChevronUp, Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner@2.0.3';

export type InformationLevel = 'high' | 'medium' | 'low';
export type TextDensity = 'high' | 'medium' | 'low';
export type NodeQuantity = 'high' | 'medium' | 'low';

interface TextInputFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string, informationLevel: InformationLevel) => void;
  inputHistory: string[];
  informationLevel: InformationLevel;
  onInformationLevelChange: (level: InformationLevel) => void;
  nodeQuantity?: NodeQuantity;
  onNodeQuantityChange?: (quantity: NodeQuantity) => void;
  textDensity?: TextDensity;
  onTextDensityChange?: (density: TextDensity) => void;
  isProcessing?: boolean;
  isInputDisabled?: boolean;
  liveReadOnly?: boolean;
  liveStatusRef?: (element: HTMLDivElement | null) => void;
  userRole?: 'input' | 'feedback' | 'viewer' | null;
  collapsed?: boolean;
}

export function TextInputForm({
  value,
  onChange,
  onSubmit,
  inputHistory,
  informationLevel,
  onInformationLevelChange,
  nodeQuantity = 'medium',
  onNodeQuantityChange,
  textDensity = 'medium',
  onTextDensityChange,
  isProcessing = false,
  isInputDisabled = false,
  liveReadOnly = false,
  liveStatusRef,
  userRole = null,
  collapsed = false
}: TextInputFormProps) {
  const [isHistoryOpen, setIsHistoryOpen] = useState(userRole === 'viewer');

  useEffect(() => {
    if (userRole === 'viewer') setIsHistoryOpen(true);
  }, [userRole]);
  const [canRestore, setCanRestore] = useState(false);
  const clearedTextRef = useRef<string | null>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  useEffect(() => { valueRef.current = value; }, [value]);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  useEffect(() => {
    const handleUndo = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && clearedTextRef.current !== null) {
        e.preventDefault();
        e.stopPropagation();
        onChangeRef.current(clearedTextRef.current + valueRef.current);
        clearedTextRef.current = null;
        setCanRestore(false);
      }
    };
    document.addEventListener('keydown', handleUndo, true);
    return () => document.removeEventListener('keydown', handleUndo, true);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveReadOnly && value.trim()) {
      onSubmit(value, informationLevel);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!liveReadOnly && value.trim()) {
        onSubmit(value, informationLevel);
      }
    }
  };

  const handleClear = () => {
    if (value.trim()) {
      clearedTextRef.current = value;
      onChange('');
      setCanRestore(true);
    }
  };

  const handleRestore = () => {
    if (clearedTextRef.current !== null) {
      onChange(clearedTextRef.current + valueRef.current);
      clearedTextRef.current = null;
      setCanRestore(false);
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      // First try the modern clipboard API
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(text);
          toast.success('コピーしました');
          return;
        } catch (clipboardError) {
          // If clipboard API fails due to permissions, fall back to execCommand
          console.log('Clipboard API failed, trying fallback:', clipboardError);
        }
      }
      
      // Fallback method using document.execCommand
      const textArea = document.createElement('textarea');
      textArea.value = text;
      
      // Make the textarea invisible but still accessible
      textArea.style.position = 'fixed';
      textArea.style.top = '0';
      textArea.style.left = '0';
      textArea.style.width = '2em';
      textArea.style.height = '2em';
      textArea.style.padding = '0';
      textArea.style.border = 'none';
      textArea.style.outline = 'none';
      textArea.style.boxShadow = 'none';
      textArea.style.background = 'transparent';
      
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      
      try {
        const successful = document.execCommand('copy');
        if (successful) {
          toast.success('コピーしました');
        } else {
          throw new Error('execCommand failed');
        }
      } catch (execError) {
        console.error('execCommand copy failed:', execError);
        
        // Final fallback - prompt user to manually copy
        if (window.prompt) {
          window.prompt('以下のテキストをコピーしてください:', text);
        } else {
          reportError('コピーに失敗しました。手動でテキストを選択してコピーしてください。');
        }
      } finally {
        document.body.removeChild(textArea);
      }
      
    } catch (err) {
      console.error('Copy operation failed:', err);
      reportError('コピーに失敗しました');
    }
  };

  // Check if current user can perform input actions
  const canInput = userRole === null || userRole === 'input';

  // Determine if input is disabled based on role
  const inputDisabled = isInputDisabled || (userRole !== null && !canInput);

  return (
    <div className={`text-input-form ${userRole === 'viewer' ? 'flex-1 min-h-0 flex flex-col gap-4' : 'space-y-4'}`}>
      {/* Permission Notice */}
      {!collapsed && userRole && (
        <div className="p-2 rounded-lg text-xs flex-shrink-0">
          {userRole === 'input' && (
            <div className="bg-blue-50 text-blue-700 p-2 rounded">
              ✏️ あなたはテキスト入力担当です。スピーチフローにテキストを追加できます。
            </div>
          )}
          {userRole === 'feedback' && (
            <div className="bg-green-50 text-green-700 p-2 rounded">
              💭 あなたは感想・質問担当です。セッション内容から感想と質問を生成できます。
            </div>
          )}
          {userRole === 'viewer' && (
            <div className="bg-gray-50 text-gray-600 p-2 rounded">
              👁️ 他のユーザーのセッションを閲覧しています。感想・質問は生成できます。
            </div>
          )}
        </div>
      )}

      {/* Form Header with Buttons */}
      {userRole !== 'viewer' && (
        <div className="flex items-center justify-start">
          <div className="flex flex-wrap items-center gap-2 pr-10">
            <Button
              onClick={() => onSubmit(value, informationLevel)}
              disabled={!value.trim() || isProcessing || inputDisabled || liveReadOnly}
              size="sm"
              title={inputDisabled && userRole !== 'input' ? 'テキスト入力担当者のみ使用できます' : ''}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  処理中...
                </>
              ) : (
                'スピーチフローに追加'
              )}
            </Button>
            <Select value={informationLevel} onValueChange={onInformationLevelChange}>
              <SelectTrigger className="w-[120px] h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="high">トピック量：多</SelectItem>
                <SelectItem value="medium">トピック量：中</SelectItem>
                <SelectItem value="low">トピック量：少</SelectItem>
              </SelectContent>
            </Select>
            <Select value={nodeQuantity} onValueChange={onNodeQuantityChange}>
              <SelectTrigger className="w-[120px] h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="high">ノード量：多</SelectItem>
                <SelectItem value="medium">ノード量：中</SelectItem>
                <SelectItem value="low">ノード量：少</SelectItem>
              </SelectContent>
            </Select>
            <Select value={textDensity} onValueChange={onTextDensityChange}>
              <SelectTrigger className="w-[120px] h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="high">テキスト量：多</SelectItem>
                <SelectItem value="medium">テキスト量：中</SelectItem>
                <SelectItem value="low">テキスト量：少</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={canRestore ? handleRestore : handleClear}
              disabled={(!canRestore && !value.trim()) || inputDisabled || liveReadOnly}
              className="text-xs h-8 px-3"
            >
              {canRestore ? '復元' : 'Clear'}
            </Button>
          </div>
        </div>
      )}


      <div className={collapsed || userRole === 'viewer' ? 'min-w-0' : 'grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2'}>
        {!collapsed && userRole !== 'viewer' && (
          <form onSubmit={handleSubmit} className="min-w-0 space-y-2">
            <div className="space-y-2">
              <Textarea
                id="rc_speech_text_inptut"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={liveReadOnly ? 'YouTube の文字起こしを待っています…' : inputDisabled ? 'テキスト入力権限がありません' : 'スピーチ内容を入力してください...'}
                readOnly={liveReadOnly}
                className="h-28 min-w-0 resize-none"
                disabled={inputDisabled}
              />
              {liveStatusRef && <div ref={liveStatusRef} className="max-h-16 overflow-y-auto empty:hidden" />}
            </div>
            <p className="text-xs text-gray-500">
              {liveReadOnly ? '文字起こしからノードを自動生成して Miro に送信します' : 'Ctrl+Enter または Cmd+Enter で送信できます'}
            </p>
          </form>
        )}
        <ErrorConsole collapsed={!!collapsed} />
      </div>

      {/* Input History */}
      {!collapsed && (
      <div className={`input-history ${userRole === 'viewer' ? 'flex-1 min-h-0 flex flex-col' : ''}`}>
          <button
            type="button"
            onClick={() => setIsHistoryOpen(prev => !prev)}
            className="flex items-center gap-1 text-sm text-gray-700 hover:text-gray-900 flex-shrink-0"
          >
            入力履歴（{inputHistory.length}件）
            {isHistoryOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {isHistoryOpen && (
            <div className={`space-y-2 mt-2 ${userRole === 'viewer' ? 'flex-1 overflow-y-auto' : 'max-h-40 overflow-y-auto'}`}>
              {inputHistory.map((item, index) => (
                <div
                  key={index}
                  className="input-history-item flex items-start gap-2 p-3 bg-gray-50 rounded-lg text-sm"
                >
                  <div className="flex-1 text-gray-700">
                    <div className="text-xs text-gray-500 mb-1">
                      {String(index + 1).padStart(2, '0')}:{String(Math.floor(Math.random() * 60)).padStart(2, '0')}
                    </div>
                    <div className="line-clamp-3">{item}</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => copyToClipboard(item)}
                    className="flex-shrink-0 p-1 h-8 w-8"
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}