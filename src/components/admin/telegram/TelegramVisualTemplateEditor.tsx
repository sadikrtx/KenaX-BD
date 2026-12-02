import React, { useEffect, useMemo, useState } from 'react';
import {
  Bold,
  Italic,
  Minus,
  Smile,
  Plus,
  Trash2,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import type { Order } from '../../../types/index.ts';
import {
  getVariableLabelBn,
  parseTelegramHtmlToLineBlocks,
  renderTelegramTemplateForOrder,
  serializeLineBlocksToTelegramHtml,
  TELEGRAM_MASTER_VARIABLES,
  type TelegramVisualLineBlock,
  type TelegramVisualRun,
} from '../../../lib/telegramAutomationHelpers.ts';

interface TelegramVisualTemplateEditorProps {
  templateTitleBn: string;
  valueHtml: string;
  defaultHtml: string;
  orders: Order[];
  largeOrderThreshold?: number;
  onChangeHtml: (nextHtml: string) => void;
}

const QUICK_EMOJIS = [
  '🛍️', '📦', '🚚', '✅', '⚠️', '🚨', '💎', '⭐',
  '📊', '☀️', '💬', '↩️', '🎉', '🏷️', '🔔', '📞',
];

export const TelegramVisualPreviewCard: React.FC<{
  runs: TelegramVisualRun[];
  isSyntheticSample: boolean;
  missingVariables: string[];
  arithmeticSummary?: {
    subtotal: number;
    delivery: number;
    discount: number;
    total: number;
    advance: number;
    due: number;
    reconciles: boolean;
  };
}> = ({ runs, isSyntheticSample, missingVariables, arithmeticSummary }) => {
  return (
    <div className="rounded-2xl border border-[#EAE0C8] bg-[#FFF9EC] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-[#0F766E]">টেলিগ্রাম প্রিভিউ</span>
        <span
          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
            isSyntheticSample
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-teal-50 border-teal-200 text-[#0F766E]'
          }`}
        >
          {isSyntheticSample ? 'নমুনা (কোনো অর্ডার নির্বাচিত নয়)' : 'আসল অর্ডার ডেটা'}
        </span>
      </div>

      {/* Telegram-style message bubble — rendered purely via React nodes (ZERO dangerouslySetInnerHTML!) */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3.5 text-[13px] leading-relaxed text-slate-800 break-words whitespace-pre-wrap shadow-2xs">
        {runs.map((run, idx) => {
          if (run.type === 'newline') {
            return <br key={idx} />;
          }
          if (run.type === 'divider') {
            return <hr key={idx} className="my-2 border-slate-200" />;
          }
          if (run.type === 'variable') {
            return (
              <span
                key={idx}
                className={`inline-block px-1.5 py-0.5 mx-0.5 rounded bg-amber-100 text-amber-900 text-xs ${
                  run.bold ? 'font-bold' : 'font-semibold'
                } ${run.italic ? 'italic' : ''}`}
              >
                {run.labelBn}
              </span>
            );
          }
          return (
            <span
              key={idx}
              className={`${run.bold ? 'font-bold text-slate-900' : ''} ${run.italic ? 'italic text-slate-600' : ''}`}
            >
              {run.text}
            </span>
          );
        })}
      </div>

      {missingVariables.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <span>
            অপূর্ণ ভেরিয়েবল:{' '}
            {missingVariables.map((v) => getVariableLabelBn(v)).join(', ')}
          </span>
        </div>
      )}

      {arithmeticSummary && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 pt-1 border-t border-[#EAE0C8]/80">
          <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            হিসাব যাচাই: ৳{arithmeticSummary.subtotal} + ৳{arithmeticSummary.delivery} − ৳{arithmeticSummary.discount} = ৳{arithmeticSummary.total} (বাকি ৳{arithmeticSummary.due})
          </span>
        </div>
      )}
    </div>
  );
};

export const TelegramVisualTemplateEditor: React.FC<TelegramVisualTemplateEditorProps> = ({
  templateTitleBn,
  valueHtml,
  defaultHtml,
  orders,
  largeOrderThreshold = 5000,
  onChangeHtml,
}) => {
  const [blocks, setBlocks] = useState<TelegramVisualLineBlock[]>(() =>
    parseTelegramHtmlToLineBlocks(valueHtml)
  );
  const [activeBlockIdx, setActiveBlockIdx] = useState<number>(0);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showVarCatalog, setShowVarCatalog] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string>(() => orders[0]?.id || '');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    if (orders.length > 0 && (!selectedOrderId || !orders.some((o) => o.id === selectedOrderId))) {
      setSelectedOrderId(orders[0].id);
    }
  }, [orders, selectedOrderId]);

  // Sync blocks when switching to a different template
  useEffect(() => {
    const serialized = serializeLineBlocksToTelegramHtml(blocks);
    if (serialized !== valueHtml) {
      const parsed = parseTelegramHtmlToLineBlocks(valueHtml);
      setBlocks(parsed);
      setActiveBlockIdx(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueHtml]);

  const commitBlocks = (nextBlocks: TelegramVisualLineBlock[]) => {
    setBlocks(nextBlocks);
    onChangeHtml(serializeLineBlocksToTelegramHtml(nextBlocks));
  };

  const activeBlock = blocks[activeBlockIdx] || blocks[0];

  const updateBlock = (idx: number, updater: (b: TelegramVisualLineBlock) => TelegramVisualLineBlock) => {
    const next = blocks.map((b, i) => (i === idx ? updater(b) : b));
    commitBlocks(next);
  };

  const handleToggleBold = () => {
    if (!activeBlock || activeBlock.kind !== 'line') return;
    updateBlock(activeBlockIdx, (b) => ({ ...b, bold: !b.bold }));
  };

  const handleToggleItalic = () => {
    if (!activeBlock || activeBlock.kind !== 'line') return;
    updateBlock(activeBlockIdx, (b) => ({ ...b, italic: !b.italic }));
  };

  const handleInsertDivider = () => {
    const next = [...blocks];
    next.splice(activeBlockIdx + 1, 0, {
      id: `blk_${Date.now()}_div`,
      kind: 'divider',
      segments: [],
    });
    commitBlocks(next);
    setActiveBlockIdx(activeBlockIdx + 1);
  };

  const handleAddLine = () => {
    const next = [...blocks];
    next.splice(activeBlockIdx + 1, 0, {
      id: `blk_${Date.now()}_ln`,
      kind: 'line',
      bold: false,
      italic: false,
      segments: [{ kind: 'text', text: '' }],
    });
    commitBlocks(next);
    setActiveBlockIdx(activeBlockIdx + 1);
  };

  const handleRemoveBlock = (idx: number) => {
    if (blocks.length <= 1) return;
    const next = blocks.filter((_, i) => i !== idx);
    commitBlocks(next);
    setActiveBlockIdx(Math.max(0, idx - 1));
  };

  const handleInsertEmoji = (emoji: string) => {
    const targetIdx = activeBlock?.kind === 'line' ? activeBlockIdx : Math.max(0, blocks.findIndex((b) => b.kind === 'line'));
    if (targetIdx < 0) return;
    updateBlock(targetIdx, (b) => {
      const segs = [...b.segments];
      const last = segs[segs.length - 1];
      if (last && last.kind === 'text') {
        segs[segs.length - 1] = { kind: 'text', text: `${last.text}${emoji}` };
      } else {
        segs.push({ kind: 'text', text: emoji });
      }
      return { ...b, segments: segs };
    });
    setShowEmojiPicker(false);
  };

  const handleInsertVariable = (token: string) => {
    const targetIdx = activeBlock?.kind === 'line' ? activeBlockIdx : Math.max(0, blocks.findIndex((b) => b.kind === 'line'));
    if (targetIdx < 0) return;
    updateBlock(targetIdx, (b) => ({
      ...b,
      segments: [...b.segments, { kind: 'var', token }, { kind: 'text', text: ' ' }],
    }));
  };

  const handleSegmentTextChange = (blockIdx: number, segIdx: number, text: string) => {
    // Strip any typed angle brackets or mustache braces so raw code never enters UI
    const cleaned = text.replace(/<\/?[a-zA-Z][^>]*>/g, '').replace(/\{\{|\}\}/g, '');
    updateBlock(blockIdx, (b) => ({
      ...b,
      segments: b.segments.map((s, si) => (si === segIdx && s.kind === 'text' ? { ...s, text: cleaned } : s)),
    }));
  };

  const handleRemoveVariableSegment = (blockIdx: number, segIdx: number) => {
    updateBlock(blockIdx, (b) => {
      const filtered = b.segments.filter((_, si) => si !== segIdx);
      return {
        ...b,
        segments: filtered.length > 0 ? filtered : [{ kind: 'text', text: '' }],
      };
    });
  };

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || orders[0] || null,
    [orders, selectedOrderId]
  );

  const preview = useMemo(
    () =>
      renderTelegramTemplateForOrder(valueHtml, selectedOrder, {
        largeOrderThreshold,
      }),
    [valueHtml, selectedOrder, largeOrderThreshold]
  );

  return (
    <div className="space-y-4">
      {/* Header + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="text-sm font-bold text-slate-900">{templateTitleBn}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleBold}
            className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
              activeBlock?.bold
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
            <span>মোটা</span>
          </button>

          <button
            type="button"
            onClick={handleToggleItalic}
            className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
              activeBlock?.italic
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
            <span>বাঁকা</span>
          </button>

          <button
            type="button"
            onClick={handleInsertDivider}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
            <span>লাইন</span>
          </button>

          <button
            type="button"
            onClick={() => setShowEmojiPicker((v) => !v)}
            className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
              showEmojiPicker
                ? 'bg-[#FFF9EC] border-[#F2A007] text-slate-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Smile className="w-3.5 h-3.5 text-[#F2A007]" />
            <span>ইমোজি</span>
          </button>

          <button
            type="button"
            onClick={handleAddLine}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>নতুন লাইন</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ডিফল্টে ফিরুন</span>
          </button>
        </div>
      </div>

      {/* Tap Emoji Picker */}
      {showEmojiPicker && (
        <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 flex flex-wrap gap-1.5">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleInsertEmoji(emoji)}
              className="w-9 h-9 rounded-lg bg-white border border-[#EAE0C8] hover:border-[#0F766E] text-base flex items-center justify-center cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Split Layout: Visual Line Editor (left) + Real-Order Preview (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Visual Block Editor — ZERO raw HTML or {{ }} */}
        <div className="space-y-2.5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 space-y-2 max-h-[360px] overflow-y-auto">
            {blocks.map((block, bIdx) => {
              const isSelected = bIdx === activeBlockIdx;
              if (block.kind === 'divider') {
                return (
                  <div
                    key={block.id}
                    onClick={() => setActiveBlockIdx(bIdx)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border cursor-pointer ${
                      isSelected ? 'border-[#0F766E] bg-white' : 'border-transparent hover:bg-white/70'
                    }`}
                  >
                    <hr className="flex-1 border-slate-300" />
                    <span className="text-[10px] font-bold text-slate-400">বিভাজক লাইন</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveBlock(bIdx);
                      }}
                      aria-label="লাইন মুছুন"
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={block.id}
                  onClick={() => setActiveBlockIdx(bIdx)}
                  className={`flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl border bg-white transition-colors ${
                    isSelected ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20' : 'border-slate-200'
                  }`}
                >
                  {block.segments.map((seg, sIdx) => {
                    if (seg.kind === 'var') {
                      return (
                        <span
                          key={sIdx}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0F766E]/10 border border-[#0F766E]/25 text-[#0F766E] text-xs ${
                            block.bold ? 'font-bold' : 'font-semibold'
                          } ${block.italic ? 'italic' : ''}`}
                        >
                          <span>{getVariableLabelBn(seg.token)}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveVariableSegment(bIdx, sIdx);
                            }}
                            aria-label="চিপ সরান"
                            className="hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    }
                    return (
                      <input
                        key={sIdx}
                        type="text"
                        value={seg.text}
                        onFocus={() => setActiveBlockIdx(bIdx)}
                        onChange={(e) => handleSegmentTextChange(bIdx, sIdx, e.target.value)}
                        placeholder={block.segments.length === 1 ? 'এখানে বাংলা বা ইংরেজি লিখুন...' : ''}
                        className={`flex-1 min-w-[90px] bg-transparent text-sm text-slate-900 focus:outline-none ${
                          block.bold ? 'font-bold' : 'font-normal'
                        } ${block.italic ? 'italic' : ''}`}
                      />
                    );
                  })}

                  {blocks.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveBlock(bIdx);
                      }}
                      aria-label="লাইন মুছুন"
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Friendly Bangla Variable Chips + Master Variable Source List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800">তথ্য যোগ করুন (ট্যাপ করুন)</span>
              <button
                type="button"
                onClick={() => setShowVarCatalog((v) => !v)}
                className="text-[11px] font-bold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
                <span>{showVarCatalog ? 'উৎস তালিকা লুকান' : 'সব তথ্যের উৎস দেখুন'}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {TELEGRAM_MASTER_VARIABLES.slice(0, showVarCatalog ? TELEGRAM_MASTER_VARIABLES.length : 14).map((v) => (
                <button
                  key={v.token}
                  type="button"
                  title={`উৎস: ${v.sourceBn}`}
                  onClick={() => handleInsertVariable(v.token)}
                  className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] hover:bg-[#0F766E] hover:text-white border border-[#EAE0C8] text-xs font-semibold text-slate-800 transition-colors cursor-pointer"
                >
                  + {v.labelBn}
                </button>
              ))}
            </div>

            {showVarCatalog && (
              <div className="mt-2 pt-2 border-t border-slate-100 max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                {TELEGRAM_MASTER_VARIABLES.map((v) => (
                  <div key={v.token} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-50">
                    <span className="font-bold text-slate-800">{v.labelBn}</span>
                    <span className="text-slate-500 truncate">{v.sourceBn}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Real Order Picker + Live Visual Preview */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label className="text-xs font-bold text-slate-700 shrink-0">প্রিভিউ অর্ডার:</label>
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E]"
            >
              <option value="">নমুনা অর্ডার (আসল অর্ডার ছাড়া)</option>
              {orders.slice(0, 25).map((o) => (
                <option key={o.id} value={o.id}>
                  #{o.id} — {o.customerName} (৳{o.total})
                </option>
              ))}
            </select>
          </div>

          <TelegramVisualPreviewCard
            runs={preview.visualRuns}
            isSyntheticSample={preview.isSyntheticSample}
            missingVariables={preview.missingVariables}
            arithmeticSummary={preview.arithmeticSummary}
          />
        </div>
      </div>

      {/* Confirmation Modal for Reset to Default (NEVER window.confirm) */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">ডিফল্ট টেমপ্লেটে ফিরবেন?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  "{templateTitleBn}" টেমপ্লেটে আপনার করা পরিবর্তন মুছে গিয়ে মূল ডিফল্ট মেসেজটি বসে যাবে।
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeHtml(defaultHtml);
                  setConfirmResetOpen(false);
                }}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                হ্যাঁ, ডিফল্টে ফিরুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
