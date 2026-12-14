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
    headBg: string;
    headBorder: string;
    innerDot: string;
    stemBg: string;
    anchorRing: string;
    labelClass: string;
  }
> = {
  pickup: {
    headBg: 'bg-emerald-600',
    headBorder: 'border-white',
    innerDot: 'bg-white text-emerald-700',
    stemBg: 'bg-emerald-700',
    anchorRing: 'bg-emerald-600 border-white',
    labelClass: 'bg-ds-obsidian text-white border-emerald-500/70',
  },
  dropoff: {
    headBg: 'bg-rose-600',
    headBorder: 'border-white',
    innerDot: 'bg-white text-rose-700',
    stemBg: 'bg-rose-700',
    anchorRing: 'bg-rose-600 border-white',
    labelClass: 'bg-ds-obsidian text-white border-rose-500/70',
  },
  waypoint: {
    headBg: 'bg-ds-obsidian',
    headBorder: 'border-ds-gold-bright',
    innerDot: 'bg-ds-gold-bright text-ds-ink',
    stemBg: 'bg-ds-obsidian',
    anchorRing: 'bg-ds-obsidian border-ds-gold-bright',
    labelClass: 'bg-ds-obsidian text-ds-gold-bright border-ds-gold/70',
  },
  gold: {
    headBg: 'bg-ds-obsidian',
    headBorder: 'border-ds-gold-bright',
    innerDot: 'bg-ds-gold-bright text-ds-ink',
    stemBg: 'bg-ds-obsidian',
    anchorRing: 'bg-ds-gold border-ds-obsidian',
    labelClass: 'bg-ds-obsidian text-ds-gold-bright border-ds-gold/70',
  },
};

/**
 * Compact, stylish, strictly stationary map center pin.
 * Anchors its pinpoint tip directly at the exact geometric center (50%, 50%)
 * of the map viewport and never lifts, bounces, or scales during pan/drag.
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
      {/* Anchor wrapper pinned precisely at viewport center: tip touches (0,0) */}
      <div className="relative w-0 h-0">
        {/* Exact ground crosshair dot right on the coordinate */}
        <span
          className={`pr-no-recolor absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full border shadow-sm ${styles.anchorRing}`}
        />

        {/* Stationary pin body rising upward from the exact coordinate tip */}
        <div className="absolute left-0 bottom-0 -translate-x-1/2 flex flex-col items-center">
          {label && (
            <span
              className={`pr-no-recolor mb-1 px-2 py-0.5 rounded-ds-sm border text-ds-2xs font-bold tracking-tight whitespace-nowrap shadow-md ${styles.labelClass}`}
            >
              {label}
            </span>
          )}

          {/* Compact circular pin head */}
          <div
            className={`pr-no-recolor w-7 h-7 rounded-full border-2 flex items-center justify-center shadow-lg ${styles.headBg} ${styles.headBorder}`}
          >
            {glyph !== undefined && glyph !== '' ? (
              <span className="font-mono text-ds-2xs font-black leading-none text-white">
                {glyph}
              </span>
            ) : (
              <span className={`w-2.5 h-2.5 rounded-full ${styles.innerDot}`} />
            )}
          </div>

          {/* Slim precision needle connecting head to the exact anchor dot */}
          <div className={`pr-no-recolor w-0.5 h-2.5 rounded-b-full -mt-px ${styles.stemBg}`} />
        </div>
      </div>
    </div>
  );
};
