import React, { useEffect, useRef, useState } from 'react';

export interface DealerIconActionButtonProps {
  label: string;
  icon: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void;
  href?: string;
  target?: string;
  rel?: string;
  variant?: 'primary' | 'default' | 'subtle' | 'danger';
  size?: 'sm' | 'md';
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
  tooltipAlign?: 'center' | 'right' | 'left';
}

export const CartPlusIcon: React.FC<{ className?: string }> = ({ className = 'w-[18px] h-[18px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <circle cx="8" cy="20" r="1.25" />
    <circle cx="17" cy="20" r="1.25" />
    <path d="M2.5 3.5h2.5l2.2 10.6a1.8 1.8 0 0 0 1.76 1.4h7.9a1.8 1.8 0 0 0 1.74-1.35L20 8.5" />
    <path d="M16 4v6" />
    <path d="M13 7h6" />
  </svg>
);

export const DealerIconActionButton: React.FC<DealerIconActionButtonProps> = ({
  label,
  icon,
  onClick,
  href,
  target,
  rel,
  variant = 'default',
  size = 'md',
  disabled = false,
  type = 'button',
  className = '',
  tooltipAlign = 'center',
}) => {
  const [longPressTooltip, setLongPressTooltip] = useState(false);
  const timerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const handleTouchStart = () => {
    if (disabled) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setLongPressTooltip(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        setLongPressTooltip(false);
      }, 1800);
    }, 380);
  };

  const handleTouchEndOrCancel = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 rounded-lg'
      : 'w-9 h-9 sm:w-10 sm:h-10 rounded-xl';

  const variantClass =
    variant === 'primary'
      ? 'bg-[#0F766E] hover:bg-[#0D655E] text-white border border-[#0F766E] shadow-xs'
      : variant === 'danger'
        ? 'bg-white hover:bg-red-50 text-slate-600 hover:text-red-600 border border-slate-200 hover:border-red-200'
        : variant === 'subtle'
          ? 'bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-[#0F766E] border border-slate-200/80'
          : 'bg-white hover:bg-slate-50 text-slate-700 hover:text-[#0F766E] border border-slate-200 hover:border-[#0F766E]/35 shadow-2xs';

  const alignClass =
    tooltipAlign === 'right'
      ? 'right-0'
      : tooltipAlign === 'left'
        ? 'left-0'
        : 'left-1/2 -translate-x-1/2';

  const sharedClasses = `relative inline-flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/30 disabled:opacity-45 disabled:pointer-events-none cursor-pointer ${sizeClass} ${variantClass} ${className}`;

  const tooltipEl = (
    <span
      role="tooltip"
      className={`pointer-events-none absolute -top-9 ${alignClass} z-40 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-md transition-all duration-150 ${
        longPressTooltip
          ? 'opacity-100 translate-y-0'
          : 'opacity-0 translate-y-1 group-hover/iconbtn:opacity-100 group-hover/iconbtn:translate-y-0 group-focus-visible/iconbtn:opacity-100 group-focus-visible/iconbtn:translate-y-0'
      }`}
    >
      {label}
    </span>
  );

  if (href) {
    return (
      <span className="relative inline-flex group/iconbtn">
        <a
          href={href}
          target={target}
          rel={rel}
          title={label}
          aria-label={label}
          onClick={onClick}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEndOrCancel}
          onTouchCancel={handleTouchEndOrCancel}
          className={sharedClasses}
        >
          {icon}
        </a>
        {tooltipEl}
      </span>
    );
  }

  return (
    <span className="relative inline-flex group/iconbtn">
      <button
        type={type}
        title={label}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEndOrCancel}
        onTouchCancel={handleTouchEndOrCancel}
        className={sharedClasses}
      >
        {icon}
      </button>
      {tooltipEl}
    </span>
  );
};
