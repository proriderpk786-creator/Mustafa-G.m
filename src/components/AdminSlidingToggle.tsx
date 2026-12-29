import React from 'react';

interface AdminSlidingToggleProps {
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  onLabel?: string;
  offLabel?: string;
  title?: string;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  hideText?: boolean;
  className?: string;
}

/**
 * Consistent sliding pill toggle switch for all Admin ON / OFF controls.
 * Forces `dir="ltr"` on the sliding track so:
 *   - OFF: white/gray track with knob cleanly on the LEFT
 *   - ON:  vivid blue track with knob slid cleanly to the RIGHT
 */
export const AdminSlidingToggle: React.FC<AdminSlidingToggleProps> = ({
  checked,
  onToggle,
  disabled = false,
  onLabel = 'ON',
  offLabel = 'OFF',
  title,
  ariaLabel,
  size = 'md',
  hideText = false,
  className = '',
}) => {
  const trackSize = size === 'sm' ? 'w-10 h-5' : 'w-12 h-6';
  const knobSize = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const knobTranslate = size === 'sm' ? 'translate-x-5' : 'translate-x-6';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || title || (checked ? onLabel : offLabel)}
      title={title}
      disabled={disabled}
      onClick={onToggle}
      className={`inline-flex items-center gap-2 rounded-full border transition-all shrink-0 cursor-pointer disabled:opacity-55 select-none ${
        size === 'sm' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
      } font-extrabold ${
        checked
          ? 'bg-blue-50 border-blue-400 text-blue-900 hover:bg-blue-100/80'
          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
      } ${className}`}
    >
      {!hideText && (
        <span className="whitespace-nowrap leading-none">
          {checked ? onLabel : offLabel}
        </span>
      )}
      <span
        dir="ltr"
        className={`relative inline-flex items-center ${trackSize} rounded-full p-0.5 transition-colors duration-200 border ${
          checked
            ? 'bg-blue-600 border-blue-700'
            : 'bg-zinc-200 border-zinc-300'
        }`}
      >
        <span
          className={`inline-block ${knobSize} rounded-full bg-white shadow-sm transform transition-transform duration-200 ${
            checked ? knobTranslate : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
};
