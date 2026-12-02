import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { normalizeHexColor } from '../../utils/brandColorEngine';

export interface BrandColorInputProps {
  label: string;
  value?: string;
  defaultValue: string;
  onChange: (nextHex: string) => void;
  onReset?: () => void;
  testId?: string;
  compact?: boolean;
}

export const BrandColorInput: React.FC<BrandColorInputProps> = ({
  label,
  value,
  defaultValue,
  onChange,
  onReset,
  testId,
  compact = false,
}) => {
  const safeDefault = normalizeHexColor(defaultValue, '#0F766E');
  const resolvedHex = normalizeHexColor(value, safeDefault);
  const [hexDraft, setHexDraft] = useState(resolvedHex);

  useEffect(() => {
    setHexDraft(resolvedHex);
  }, [resolvedHex]);

  const isChanged = Boolean(value && normalizeHexColor(value, safeDefault) !== safeDefault);

  const commitHex = (raw: string) => {
    const normalized = normalizeHexColor(raw, '');
    if (normalized) {
      setHexDraft(normalized);
      onChange(normalized);
    } else {
      setHexDraft(resolvedHex);
    }
  };

  return (
    <div className="space-y-1 min-w-0">
      <div className="flex items-center justify-between gap-1.5">
        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
          {label}
        </label>
        {isChanged && (
          <button
            type="button"
            onClick={() => {
              if (onReset) onReset();
              else onChange(safeDefault);
            }}
            title="ডিফল্ট রং"
            className="text-[10px] font-bold text-slate-400 hover:text-[#0F766E] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>রিসেট</span>
          </button>
        )}
      </div>
      <div
        className={`flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 ${
          compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
        }`}
      >
        <input
          type="color"
          aria-label={label}
          data-testid={testId ? `${testId}-swatch` : undefined}
          value={resolvedHex}
          onChange={(e) => {
            const next = normalizeHexColor(e.target.value, safeDefault);
            setHexDraft(next);
            onChange(next);
          }}
          className="w-7 h-7 rounded-lg border border-slate-200 cursor-pointer bg-transparent shrink-0 p-0"
        />
        <input
          type="text"
          value={hexDraft}
          data-testid={testId ? `${testId}-hex` : undefined}
          onChange={(e) => {
            const raw = e.target.value;
            setHexDraft(raw);
            const normalized = normalizeHexColor(raw, '');
            if (normalized && raw.trim().replace(/^#/, '').length === 6) {
              onChange(normalized);
            }
          }}
          onBlur={() => commitHex(hexDraft)}
          placeholder={safeDefault}
          maxLength={7}
          className="w-full min-w-0 bg-transparent text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:outline-none uppercase"
        />
      </div>
    </div>
  );
};
