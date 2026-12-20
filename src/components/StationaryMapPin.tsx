import React from 'react';

export type StationaryMapPinVariant = 'pickup' | 'dropoff' | 'waypoint' | 'gold';

interface StationaryMapPinProps {
  variant?: StationaryMapPinVariant;
  /** Optional concise 1-2 character glyph inside the compact head (e.g. "1", "A", "B") */
  glyph?: string | number;
  /** Optional compact floating tag shown above the pin without shifting the anchor point */
  label?: string;
}

const VARIANT_STYLES: Record<
  StationaryMapPinVariant,
  {
    headClass: string;
    headBorder: string;
    bulbGlow: string;
    glyphText: string;
    stemBg: string;
    anchorRing: string;
    rippleColor: string;
    labelClass: string;
  }
> = {
  pickup: {
    headClass: 'pr-pin-head-pickup',
    headBorder: 'border-white',
    bulbGlow: 'bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]',
    glyphText: 'text-white drop-shadow-[0_1px_2px_rgba(4,120,87,0.9)]',
    stemBg: 'bg-gradient-to-b from-emerald-500 via-emerald-700 to-zinc-900',
    anchorRing: 'bg-emerald-500 border-white',
    rippleColor: 'border-emerald-400/80 bg-emerald-400/20',
    labelClass: 'bg-ds-obsidian/95 text-white border-emerald-400/70',
  },
  dropoff: {
    headClass: 'pr-pin-head-dropoff',
    headBorder: 'border-white',
    bulbGlow: 'bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]',
    glyphText: 'text-white drop-shadow-[0_1px_2px_rgba(190,18,60,0.9)]',
    stemBg: 'bg-gradient-to-b from-rose-500 via-rose-700 to-zinc-900',
    anchorRing: 'bg-rose-500 border-white',
    rippleColor: 'border-rose-400/80 bg-rose-400/20',
    labelClass: 'bg-ds-obsidian/95 text-white border-rose-400/70',
  },
  waypoint: {
    headClass: 'pr-pin-head-gold',
    headBorder: 'border-white',
    bulbGlow: 'bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]',
    glyphText: 'text-[#0D0D10]',
    stemBg: 'bg-gradient-to-b from-amber-500 via-amber-700 to-zinc-900',
    anchorRing: 'bg-amber-400 border-ds-obsidian',
    rippleColor: 'border-amber-400/80 bg-amber-400/20',
    labelClass: 'bg-ds-obsidian/95 text-ds-gold-bright border-ds-gold/70',
  },
  gold: {
    headClass: 'pr-pin-head-gold',
    headBorder: 'border-white',
    bulbGlow: 'bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]',
    glyphText: 'text-[#0D0D10]',
    stemBg: 'bg-gradient-to-b from-amber-500 via-amber-700 to-zinc-900',
    anchorRing: 'bg-ds-gold-bright border-ds-obsidian',
    rippleColor: 'border-amber-400/80 bg-amber-400/20',
    labelClass: 'bg-ds-obsidian/95 text-ds-gold-bright border-ds-gold/70',
  },
};

/**
 * Slim, luminous, strictly stationary map center pin.
 * Compact glowing beacon head + longer precision needle touching exact (50%, 50%) tip.
 */
export const StationaryMapPin: React.FC<StationaryMapPinProps> = ({
  variant = 'gold',
  glyph,
  label,
}) => {
  const styles = VARIANT_STYLES[variant] || VARIANT_STYLES.gold;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
    >
      {/* Anchor wrapper pinned precisely at viewport center: needle tip touches (0,0) */}
      <div className="relative w-0 h-0">
        {/* Soft luminous ground radar ring */}
        <span
          className={`pr-no-recolor pr-pin-ground-ripple absolute left-0 top-0 w-4 h-4 rounded-full border ${styles.rippleColor}`}
        />

        {/* Exact ground crosshair dot right on the coordinate */}
        <span
          className={`pr-no-recolor absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full border-[1.5px] shadow-sm ${styles.anchorRing}`}
        />

        {/* Stationary slim pin rising upward from the exact coordinate tip */}
        <div className="absolute left-0 bottom-0 -translate-x-1/2 flex flex-col items-center">
          {label && (
            <span
              className={`pr-no-recolor mb-1 px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-tight whitespace-nowrap shadow-md ${styles.labelClass}`}
            >
              {label}
            </span>
          )}

          {/* Compact slim glowing beacon head */}
          <div
            className={`pr-no-recolor relative w-[22px] h-[22px] rounded-full border-[1.75px] flex items-center justify-center ${styles.headClass} ${styles.headBorder}`}
          >
            {glyph !== undefined && glyph !== '' ? (
              <>
                <span className="pr-pin-bulb-core absolute inset-1 rounded-full bg-white/30" />
                <span className={`relative font-mono text-[9.5px] font-black leading-none ${styles.glyphText}`}>
                  {glyph}
                </span>
              </>
            ) : (
              <span className={`pr-pin-bulb-core w-2 h-2 rounded-full ${styles.bulbGlow}`} />
            )}
          </div>

          {/* Longer slender precision needle connecting head down to ground tip */}
          <div className={`pr-no-recolor w-[2px] h-[18px] rounded-b-full -mt-px shadow-sm ${styles.stemBg}`} />
        </div>
      </div>
    </div>
  );
};
