import React from 'react';

interface GoldCityscapeBackdropProps {
  mode?: 'splash' | 'signin';
  isDark?: boolean;
  palette?: 'auto' | 'royal-blue';
}

const BirdSilhouette: React.FC<{ className?: string }> = ({ className = 'w-5 h-3' }) => (
  <svg viewBox="0 0 36 16" fill="none" className={className} aria-hidden="true">
    <path
      d="M1 10.5C6.2 4.5 12.2 4.8 17.8 9.2C22.4 4.2 28.8 3.8 35 8.8C29.4 6.5 23.6 7.5 18 12.4C12.2 7.8 6.8 7.5 1 10.5Z"
      fill="currentColor"
    />
  </svg>
);

const LuxurySedanVector: React.FC<{
  direction?: 'ltr' | 'rtl';
  headlightColor?: string;
  bodyColor?: string;
  trimColor?: string;
  taillightColor?: string;
}> = ({
  direction = 'ltr',
  headlightColor = '#FFE484',
  bodyColor = '#161923',
  trimColor = '#E6BC4A',
  taillightColor = '#F43F5E',
}) => (
  <svg
    viewBox="0 0 180 42"
    fill="none"
    className={`w-[116px] sm:w-[144px] h-auto ${direction === 'rtl' ? 'scale-x-[-1]' : ''}`}
    aria-hidden="true"
  >
    {/* Headlight beam cone */}
    <path
      d="M148 25 L180 18 L180 35 L148 30 Z"
      fill={headlightColor}
      opacity="0.28"
    />
    {/* Taillight glow trail */}
    <ellipse cx="14" cy="24" rx="12" ry="3.5" fill={taillightColor} opacity="0.28" />
    {/* Underglow shadow */}
    <ellipse cx="84" cy="37" rx="64" ry="3" fill="#000000" opacity="0.45" />
    {/* Aerodynamic executive sedan body */}
    <path
      d="M22 29 C20 29 18 27 19 24 L23 19 C32 14 48 9 67 9 L98 9 C112 9 124 14 134 18 L149 21 C153 22 155 25 154 29 L146 31 L22 31 Z"
      fill={bodyColor}
      stroke={trimColor}
      strokeWidth="0.9"
      strokeOpacity="0.65"
    />
    {/* Cabin glass strip */}
    <path
      d="M52 17 L68 11.2 L97 11.2 C108 11.2 117 14.2 124 17 Z"
      fill={trimColor}
      opacity="0.28"
    />
    {/* Gold beltline trim */}
    <path d="M27 21.5 L141 21.5" stroke={trimColor} strokeWidth="0.8" strokeOpacity="0.7" />
    {/* Headlight */}
    <path d="M144 23 L152 24.5 L145 26 Z" fill={headlightColor} />
    {/* Taillight */}
    <rect x="20" y="21.5" width="5.5" height="2.4" rx="1" fill={taillightColor} />
    {/* Front & rear alloy wheels */}
    <circle cx="44" cy="31" r="6.2" fill="#090A0E" stroke={trimColor} strokeWidth="1" strokeOpacity="0.85" />
    <circle cx="44" cy="31" r="2.2" fill={trimColor} opacity="0.7" />
    <circle cx="126" cy="31" r="6.2" fill="#090A0E" stroke={trimColor} strokeWidth="1" strokeOpacity="0.85" />
    <circle cx="126" cy="31" r="2.2" fill={trimColor} opacity="0.7" />
  </svg>
);

export const GoldCityscapeBackdrop: React.FC<GoldCityscapeBackdropProps> = ({
  mode = 'splash',
  isDark = true,
  palette = 'auto',
}) => {
  const isSplash = mode === 'splash';
  const isRoyalBlue = palette === 'royal-blue';
  const darkPalette = isSplash || isDark || isRoyalBlue;

  return (
    <div
      aria-hidden="true"
      className="pr-no-recolor pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Sky Atmospheric Gradient */}
      <div
        className="absolute inset-0"
        style={{
          background: isRoyalBlue
            ? 'linear-gradient(180deg, #05183A 0%, #0B2D65 36%, #184C92 68%, #28568E 82%, #081B3E 100%)'
            : isSplash
            ? 'radial-gradient(110% 70% at 50% 34%, rgba(232,184,58,0.16) 0%, rgba(16,18,26,0.92) 48%, #050609 100%)'
            : darkPalette
            ? 'linear-gradient(180deg, #07080D 0%, #0E1018 46%, #18140B 82%, #090A0E 100%)'
            : 'linear-gradient(180deg, #FDFCF9 0%, #F7F2E7 48%, #EFE5CF 84%, #F7F4EC 100%)',
        }}
      />

      {/* Ambient Golden Horizon Halo */}
      <div
        className="pr-horizon-breath absolute left-1/2 -translate-x-1/2 bottom-[14%] w-[130%] max-w-[780px] h-56 sm:h-72 rounded-full blur-3xl"
        style={{
          background: isRoyalBlue
            ? 'radial-gradient(ellipse at center, rgba(247,196,68,0.34) 0%, rgba(244,196,48,0.12) 52%, transparent 78%)'
            : isSplash
            ? 'radial-gradient(ellipse at center, rgba(244,196,48,0.24) 0%, rgba(212,160,23,0.08) 52%, transparent 78%)'
            : darkPalette
            ? 'radial-gradient(ellipse at center, rgba(244,196,48,0.16) 0%, rgba(212,160,23,0.04) 55%, transparent 78%)'
            : 'radial-gradient(ellipse at center, rgba(226,174,40,0.24) 0%, rgba(212,160,23,0.08) 54%, transparent 78%)',
        }}
      />

      {/* Subtle Upper Horizon Stars (Splash & Dark Sign-In) */}
      {darkPalette && (
        <div className="absolute inset-x-0 top-0 h-[44%] opacity-60">
          <span className="absolute left-[14%] top-[18%] w-1 h-1 rounded-full bg-[#FFE99D]/80" />
          <span className="absolute left-[28%] top-[11%] w-[3px] h-[3px] rounded-full bg-white/60" />
          <span className="absolute left-[46%] top-[22%] w-[2px] h-[2px] rounded-full bg-[#F4C430]/75" />
          <span className="absolute left-[68%] top-[13%] w-1 h-1 rounded-full bg-[#FFE99D]/70" />
          <span className="absolute left-[84%] top-[24%] w-[3px] h-[3px] rounded-full bg-white/55" />
          <span className="absolute left-[91%] top-[15%] w-[2px] h-[2px] rounded-full bg-[#F4C430]/70" />
        </div>
      )}

      {/* Subtle Gliding Birds Across the Skyline Sky */}
      <div
        className={`absolute inset-x-0 top-[9%] sm:top-[11%] h-28 overflow-hidden ${
          isRoyalBlue
            ? 'text-[#F8DC88]/65'
            : isSplash
            ? 'text-[#F5D372]/75'
            : darkPalette
            ? 'text-[#E9C15A]/45'
            : 'text-[#8C6A1B]/30'
        }`}
      >
        <div className="pr-bird-glide-ltr absolute top-3 left-0" style={{ animationDelay: '-2s' }}>
          <div className="flex items-center gap-3">
            <BirdSilhouette className="w-5 h-2.5" />
            <BirdSilhouette className="w-3.5 h-2 translate-y-2 opacity-80" />
          </div>
        </div>
        <div className="pr-bird-glide-ltr absolute top-11 left-0" style={{ animationDelay: '-9.5s', animationDuration: '19s' }}>
          <BirdSilhouette className="w-4 h-2 opacity-75" />
        </div>
        <div className="pr-bird-glide-rtl absolute top-6 left-0" style={{ animationDelay: '-5s' }}>
          <div className="flex items-center gap-2.5">
            <BirdSilhouette className="w-4 h-2" />
            <BirdSilhouette className="w-3 h-1.5 -translate-y-1.5 opacity-70" />
          </div>
        </div>
      </div>

      {/* Architectural City Skyline + Expressway Stage */}
      <div
        className={`absolute inset-x-0 bottom-0 ${
          isSplash ? 'h-[42%] sm:h-[45%] opacity-100' : isRoyalBlue ? 'h-[38%] opacity-78' : darkPalette ? 'h-[36%] opacity-55' : 'h-[34%] opacity-42'
        }`}
      >
        {/* Distant Skyline Silhouette */}
        <svg
          viewBox="0 0 1200 320"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-[62px] sm:bottom-[72px] w-full h-[180px] sm:h-[235px]"
        >
          <defs>
            <linearGradient id="pr-sky-far" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isRoyalBlue ? '#153A74' : darkPalette ? '#1E2331' : '#DFD3BA'} stopOpacity="0.95" />
              <stop offset="100%" stopColor={isRoyalBlue ? '#091F46' : darkPalette ? '#0C0E14' : '#CBB993'} stopOpacity="0.98" />
            </linearGradient>
            <linearGradient id="pr-sky-near" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isRoyalBlue ? '#102D5E' : darkPalette ? '#151822' : '#C8B48A'} />
              <stop offset="100%" stopColor={isRoyalBlue ? '#061635' : darkPalette ? '#07080C' : '#B59B67'} />
            </linearGradient>
            <linearGradient id="pr-gold-rim" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F4C430" stopOpacity="0" />
              <stop offset="50%" stopColor="#F7DC88" stopOpacity={darkPalette ? '0.72' : '0.45'} />
              <stop offset="100%" stopColor="#F4C430" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Far architectural towers + subtle mosque silhouette */}
          <path
            d="M0 320 L0 190 L48 190 L48 135 L95 135 L95 170 L140 170 L140 96 L168 78 L196 96 L196 165 L245 165 L245 112 L305 112 L305 182 L352 182 L352 84 L388 84 L388 42 L392 42 L392 84 L424 84 L424 152 L485 152 L485 124 L528 96 L572 124 L572 162 L620 162 L620 105 L674 105 L674 148 L725 148 L725 74 L768 74 L768 38 L772 38 L772 74 L812 74 L812 158 L868 158 L868 118 L924 118 L924 176 L985 176 L985 95 L1035 95 L1035 152 L1095 152 L1095 126 L1148 126 L1148 175 L1200 175 L1200 320 Z"
            fill="url(#pr-sky-far)"
          />

          {/* Near architectural towers */}
          <path
            d="M0 320 L0 218 L70 218 L70 158 L128 158 L128 205 L212 205 L212 140 L276 140 L276 212 L338 212 L338 126 L402 126 L402 195 L468 195 L468 164 L544 164 L544 208 L636 208 L636 128 L704 128 L704 196 L782 196 L782 145 L848 145 L848 208 L932 208 L932 136 L1002 136 L1002 198 L1082 198 L1082 162 L1155 162 L1155 215 L1200 215 L1200 320 Z"
            fill="url(#pr-sky-near)"
          />

          {/* Subtle golden tower window grids */}
          <g fill={darkPalette ? '#F5CE62' : '#FFF4CC'} opacity={darkPalette ? '0.45' : '0.55'}>
            <rect x="82" y="172" width="6" height="8" rx="1" />
            <rect x="96" y="172" width="6" height="8" rx="1" />
            <rect x="82" y="188" width="6" height="8" rx="1" />
            <rect x="226" y="156" width="6" height="9" rx="1" />
            <rect x="240" y="156" width="6" height="9" rx="1" />
            <rect x="254" y="156" width="6" height="9" rx="1" />
            <rect x="226" y="174" width="6" height="9" rx="1" />
            <rect x="254" y="174" width="6" height="9" rx="1" />
            <rect x="354" y="142" width="7" height="10" rx="1" />
            <rect x="370" y="142" width="7" height="10" rx="1" />
            <rect x="354" y="160" width="7" height="10" rx="1" />
            <rect x="370" y="160" width="7" height="10" rx="1" />
            <rect x="652" y="144" width="7" height="10" rx="1" />
            <rect x="668" y="144" width="7" height="10" rx="1" />
            <rect x="684" y="144" width="7" height="10" rx="1" />
            <rect x="652" y="164" width="7" height="10" rx="1" />
            <rect x="684" y="164" width="7" height="10" rx="1" />
            <rect x="798" y="162" width="6" height="9" rx="1" />
            <rect x="814" y="162" width="6" height="9" rx="1" />
            <rect x="948" y="152" width="7" height="10" rx="1" />
            <rect x="964" y="152" width="7" height="10" rx="1" />
            <rect x="980" y="152" width="7" height="10" rx="1" />
          </g>

          {/* Subtle golden horizon rim */}
          <rect x="0" y="317" width="1200" height="2" fill="url(#pr-gold-rim)" />
        </svg>

        {/* Illuminated City Expressway Deck + Moving Executive Cars */}
        <div
          className="absolute inset-x-0 bottom-0 h-[66px] sm:h-[76px] border-t"
          style={{
            borderColor: isRoyalBlue ? 'rgba(244,196,48,0.40)' : darkPalette ? 'rgba(244,196,48,0.28)' : 'rgba(184,134,11,0.25)',
            background: isRoyalBlue
              ? 'linear-gradient(180deg, #09204A 0%, #05122C 100%)'
              : darkPalette
              ? 'linear-gradient(180deg, #0D1017 0%, #07080B 100%)'
              : 'linear-gradient(180deg, #DCCB9F 0%, #CEB986 100%)',
          }}
        >
          {/* Dashed center highway lane divider */}
          <div
            className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1.5px] opacity-45"
            style={{
              backgroundImage: darkPalette
                ? 'repeating-linear-gradient(90deg, #F5CE62 0 18px, transparent 18px 42px)'
                : 'repeating-linear-gradient(90deg, #FFFFFF 0 18px, transparent 18px 42px)',
            }}
          />

          {/* Far Lane Moving Executive Vehicle (Right-to-Left) */}
          <div
            className="pr-car-cruise-rtl absolute -top-[18px] sm:-top-[20px] left-0 right-0 flex items-center"
            style={{ animationDelay: '-2.6s' }}
          >
            <div className="scale-[0.76] sm:scale-[0.84] origin-bottom opacity-85">
              <LuxurySedanVector
                direction="rtl"
                bodyColor={darkPalette ? '#1A1E2A' : '#3C3528'}
                trimColor="#E8BE48"
                headlightColor="#FFF1B0"
              />
            </div>
          </div>

          {/* Near Lane Moving Executive Flagship Sedan (Left-to-Right) */}
          <div
            className="pr-car-cruise-ltr absolute top-[6px] sm:top-[8px] left-0 right-0 flex items-center"
            style={{ animationDelay: '-1.2s' }}
          >
            <div className="scale-[0.95] sm:scale-[1.06] origin-bottom">
              <LuxurySedanVector
                direction="ltr"
                bodyColor={darkPalette ? '#11141C' : '#1E1B16'}
                trimColor="#F6D574"
                headlightColor="#FFE78E"
              />
            </div>
          </div>

          {/* Second Staggered Cruiser (Left-to-Right slower) */}
          <div
            className="pr-car-cruise-ltr-slow absolute top-[4px] sm:top-[6px] left-0 right-0 flex items-center"
            style={{ animationDelay: '-6.8s' }}
          >
            <div className="scale-[0.86] sm:scale-[0.94] origin-bottom opacity-90">
              <LuxurySedanVector
                direction="ltr"
                bodyColor={darkPalette ? '#171A24' : '#2C261D'}
                trimColor="#D4A017"
                headlightColor="#FFEBA6"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
