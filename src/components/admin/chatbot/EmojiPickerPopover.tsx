import React from 'react';

const QUICK_EMOJIS = ['😊', '🙏', '👍', '❤️', '✅', '🚚', '📦', '🛍️', '💬', '✨', '📞', '🤝'];

interface EmojiPickerPopoverProps {
  onSelect: (emoji: string) => void;
}

export const EmojiPickerPopover: React.FC<EmojiPickerPopoverProps> = ({ onSelect }) => {
  return (
    <div className="absolute left-0 bottom-11 z-40 p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg grid grid-cols-6 gap-1 w-52">
      {QUICK_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onSelect(emoji)}
          className="w-7 h-7 rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-slate-800 flex items-center justify-center text-base cursor-pointer"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
};

export default EmojiPickerPopover;
