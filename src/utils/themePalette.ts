import type { AppThemeId } from '../types';

export type FlagshipPaletteKey = 'dark-gold' | 'blue-dark' | 'light-blue' | 'green-fresh' | 'light-clean';

export interface ThemeVisualPalette {
  key: FlagshipPaletteKey;
  rootBg: string;
  classicCanvasBg: string;
  headerClassicBg: string;
  headerDefaultBg: string;
  brandProGradient: string;
  scanQrClassicBtn: string;
  scanQrCompactBtn: string;
  scanQrCompactIcon: string;
  activeRideBanner: string;
  activeRideIcon: string;
  heroCardBorder: string;
  serviceTileCard: string;
  serviceTileShine: string;
  serviceNextBtn: string;
  savedPlacesLink: string;
  recentCard: string;
  recentClockWrap: string;
  recentEtaText: string;
  viewAllBtn: string;
  dockContainer: string;
  dockAiBtn: string;
  dockAiIconColor: string;
  dockAiLabelClass: string;
  dockSearchBg: string;
  dockSearchIcon: string;
  dockSearchText: string;
  dockMenuBtn: string;
  proLiteCmdWrap: string;
  proLiteAiBtn: string;
  proLiteAiIconColor: string;
  proLiteWhereBtn: string;
  proLiteConfirmBtn: string;
  proLiteSearchIcon: string;
  proLiteScannerBadge: string;
  proLitePrBadge: string;
  proLitePrText: string;
  guideIconWrap: string;
  guideOpenChevron: string;
  guideSecondaryBtn: string;
  guidePrimaryBtn: string;
}

export function resolvePaletteKey(themeId: AppThemeId, isDark: boolean): FlagshipPaletteKey {
  if (themeId === 'royal-navy') return 'blue-dark';
  if (themeId === 'light-blue') return 'light-blue';
  if (themeId === 'green-fresh') return 'green-fresh';
  if (isDark) return 'dark-gold';
  return 'light-clean';
}

export function getThemeVisualPalette(themeId: AppThemeId, isDark: boolean): ThemeVisualPalette {
  const key = resolvePaletteKey(themeId, isDark);

  switch (key) {
    case 'blue-dark':
      return {
        key,
        rootBg: 'bg-[#040B1B] text-[#F8FAFC]',
        classicCanvasBg:
          'bg-[radial-gradient(ellipse_at_top,_rgba(37,99,235,0.28)_0%,_#040B1B_52%,_#030816_100%)]',
        headerClassicBg:
          'bg-[#040B1B]/88 border-[#38BDF8]/22 text-white shadow-[0_6px_24px_-8px_rgba(37,99,235,0.45)]',
        headerDefaultBg: 'bg-[#040B1B]/85 border-[#38BDF8]/20 text-white',
        brandProGradient:
          'bg-gradient-to-b from-[#7DD3FC] via-[#38BDF8] to-[#2563EB] bg-clip-text text-transparent',
        scanQrClassicBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-2 h-10 px-4 rounded-full bg-gradient-to-b from-[#3B82F6] via-[#2563EB] to-[#1D4ED8] border border-[#93C5FD]/75 text-white text-[13.5px] font-extrabold whitespace-nowrap shrink-0 shadow-[0_7px_20px_-4px_rgba(37,99,235,0.68),inset_0_1px_1px_rgba(255,255,255,0.42)] hover:brightness-110 cursor-pointer',
        scanQrCompactBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-extrabold whitespace-nowrap shrink-0 backdrop-blur-md bg-[#0A1B42]/92 border-[#38BDF8]/55 text-[#BAE6FD] hover:border-[#38BDF8] shadow-sm',
        scanQrCompactIcon: 'w-4 h-4 text-[#38BDF8] shrink-0',
        activeRideBanner:
          'pr-no-3d pr-no-recolor pr-pop-btn w-full rounded-3xl bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0F2B6B] text-white border border-[#60A5FA]/70 px-4 py-3.5 flex items-center justify-between gap-3 shadow-[0_12px_28px_-10px_rgba(37,99,235,0.65)] hover:brightness-110 cursor-pointer',
        activeRideIcon: 'text-[#BAE6FD]',
        heroCardBorder:
          'border-[#38BDF8]/70 bg-white shadow-[0_8px_22px_-8px_rgba(37,99,235,0.55)]',
        serviceTileCard:
          'bg-white border border-[#60A5FA]/70 shadow-[0_8px_20px_-10px_rgba(37,99,235,0.45),inset_0_1px_0_#FFFFFF]',
        serviceTileShine: 'via-[#60A5FA]/80',
        serviceNextBtn:
          'bg-[#0D2352]/90 border border-[#38BDF8]/35 text-[#7DD3FC] hover:bg-[#14306D]',
        savedPlacesLink: 'text-[#38BDF8]',
        recentCard:
          'bg-[#091836]/95 border border-[#38BDF8]/26 shadow-[0_10px_24px_-8px_rgba(2,7,18,0.75)] hover:border-[#38BDF8]/65',
        recentClockWrap: 'bg-[#0F2A5E] text-[#38BDF8] border border-[#38BDF8]/30',
        recentEtaText: 'text-[#7DD3FC]',
        viewAllBtn: 'text-[#38BDF8] hover:bg-[#38BDF8]/10',
        dockContainer:
          'bg-[#071532]/92 border-[#38BDF8]/55 text-white shadow-[0_14px_34px_rgba(37,99,235,0.42),inset_0_1px_0_rgba(147,197,253,0.22)]',
        dockAiBtn:
          'bg-gradient-to-br from-[#0F2862] via-[#0B1F4D] to-[#061230] border-[1.5px] border-[#38BDF8]/90 ring-2 ring-[#38BDF8]/30 shadow-[0_6px_18px_rgba(37,99,235,0.45)] hover:brightness-110',
        dockAiIconColor: '#7DD3FC',
        dockAiLabelClass: 'text-[#E0F2FE]',
        dockSearchBg: 'bg-[#0C204A]/90 border border-[#38BDF8]/25',
        dockSearchIcon: 'text-[#38BDF8]',
        dockSearchText: 'text-white',
        dockMenuBtn:
          'bg-gradient-to-b from-[#3B82F6] via-[#2563EB] to-[#1D4ED8] border border-[#93C5FD]/75 text-white shadow-[0_6px_16px_rgba(37,99,235,0.5)] hover:brightness-110',
        proLiteCmdWrap:
          'border-[#38BDF8]/65 bg-[#081633] shadow-[0_10px_26px_-8px_rgba(37,99,235,0.48)]',
        proLiteAiBtn:
          'bg-gradient-to-br from-[#0F2862] via-[#0B1F4D] to-[#061230] text-[#E0F2FE] border-[1.5px] border-[#38BDF8]/85 shadow-md hover:brightness-110',
        proLiteAiIconColor: '#7DD3FC',
        proLiteWhereBtn:
          'bg-gradient-to-r from-[#0E2454] via-[#122D66] to-[#173678] text-[#F0F9FF] border border-[#38BDF8]/50 hover:brightness-110',
        proLiteConfirmBtn:
          'bg-gradient-to-r from-[#3B82F6] via-[#2563EB] to-[#1D4ED8] text-white shadow-[0_8px_20px_-6px_rgba(37,99,235,0.6)]',
        proLiteSearchIcon: 'text-[#38BDF8]',
        proLiteScannerBadge:
          'bg-gradient-to-br from-[#2563EB] via-[#1D4ED8] to-[#0F2862] border-2 border-[#7DD3FC] text-white shadow-[0_8px_20px_rgba(37,99,235,0.5)]',
        proLitePrBadge:
          'bg-gradient-to-br from-[#0F2862] via-[#091836] to-[#040B1B] border-2 border-[#38BDF8]',
        proLitePrText:
          'bg-gradient-to-b from-[#BAE6FD] via-[#38BDF8] to-[#2563EB] bg-clip-text text-transparent',
        guideIconWrap: 'bg-[#2563EB]/20 border-[#38BDF8]/35 text-[#7DD3FC]',
        guideOpenChevron: 'text-[#38BDF8]',
        guideSecondaryBtn: 'border-[#38BDF8]/35 hover:border-[#38BDF8]/65',
        guidePrimaryBtn:
          'bg-gradient-to-br from-[#2563EB]/30 via-[#2563EB]/15 to-transparent border-[#38BDF8]/45 hover:border-[#38BDF8]/75 text-[#BAE6FD]',
      };

    case 'light-blue':
      return {
        key,
        rootBg: 'bg-[#F5F9FF] text-[#0F172A]',
        classicCanvasBg: 'bg-[#F5F9FF]',
        headerClassicBg:
          'bg-white/95 border-[#DBEAFE] text-[#0F172A] shadow-[0_4px_18px_-8px_rgba(29,92,229,0.14)]',
        headerDefaultBg: 'bg-white/92 border-[#DBEAFE] text-[#0F172A]',
        brandProGradient:
          'bg-gradient-to-b from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] bg-clip-text text-transparent',
        scanQrClassicBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-2 h-10 px-4 rounded-full bg-gradient-to-b from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] border border-[#93C5FD]/80 text-white text-[13.5px] font-extrabold whitespace-nowrap shrink-0 shadow-[0_7px_18px_-4px_rgba(29,92,229,0.48),inset_0_1px_1px_rgba(255,255,255,0.38)] hover:brightness-105 cursor-pointer',
        scanQrCompactBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-extrabold whitespace-nowrap shrink-0 backdrop-blur-md bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8] shadow-xs hover:border-[#2563EB]',
        scanQrCompactIcon: 'w-4 h-4 text-[#1D5CE5] shrink-0',
        activeRideBanner:
          'pr-no-3d pr-no-recolor pr-pop-btn w-full rounded-3xl bg-gradient-to-r from-[#1D5CE5] via-[#1D4ED8] to-[#1E40AF] text-white border border-[#93C5FD]/60 px-4 py-3.5 flex items-center justify-between gap-3 shadow-[0_12px_26px_-10px_rgba(29,92,229,0.52)] hover:brightness-105 cursor-pointer',
        activeRideIcon: 'text-white',
        heroCardBorder:
          'border-[#BFDBFE] bg-white shadow-[0_6px_18px_-8px_rgba(29,92,229,0.18)]',
        serviceTileCard:
          'bg-white border border-[#DBEAFE] shadow-[0_8px_18px_-10px_rgba(29,92,229,0.20),0_2px_6px_-3px_rgba(15,23,42,0.06)]',
        serviceTileShine: 'via-[#60A5FA]/55',
        serviceNextBtn:
          'bg-[#EFF6FF] border border-[#DBEAFE] text-[#1D5CE5] hover:bg-[#DBEAFE]/70',
        savedPlacesLink: 'text-[#1D5CE5]',
        recentCard:
          'bg-white border border-[#DBEAFE] shadow-[0_6px_18px_-8px_rgba(29,92,229,0.12)] hover:border-[#60A5FA]',
        recentClockWrap: 'bg-[#EFF6FF] text-[#1D5CE5]',
        recentEtaText: 'text-[#1D5CE5]',
        viewAllBtn: 'text-[#1D5CE5] hover:bg-[#EFF6FF]',
        dockContainer:
          'bg-white/95 border-[#93C5FD] text-[#0F172A] shadow-[0_14px_34px_rgba(29,92,229,0.18),inset_0_1px_0_#FFFFFF]',
        dockAiBtn:
          'bg-gradient-to-b from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] border-[1.5px] border-[#93C5FD]/80 ring-2 ring-[#3B82F6]/20 shadow-[0_6px_16px_rgba(29,92,229,0.36)] hover:brightness-105',
        dockAiIconColor: '#FFFFFF',
        dockAiLabelClass: 'text-white',
        dockSearchBg: 'bg-[#F8FBFF] border border-[#DBEAFE]',
        dockSearchIcon: 'text-[#1D5CE5]',
        dockSearchText: 'text-[#0F172A]',
        dockMenuBtn:
          'bg-gradient-to-b from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] border border-[#93C5FD]/75 text-white shadow-[0_6px_14px_rgba(29,92,229,0.36)] hover:brightness-105',
        proLiteCmdWrap:
          'border-[#93C5FD] bg-white shadow-[0_10px_26px_-8px_rgba(29,92,229,0.22)]',
        proLiteAiBtn:
          'bg-gradient-to-b from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] text-white border-[1.5px] border-[#93C5FD]/80 shadow-md hover:brightness-105',
        proLiteAiIconColor: '#FFFFFF',
        proLiteWhereBtn:
          'bg-gradient-to-r from-[#EFF6FF] via-[#E0EEFF] to-[#DBEAFE] text-[#0F172A] border border-[#93C5FD]/75 shadow-xs hover:brightness-98',
        proLiteConfirmBtn:
          'bg-gradient-to-r from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] text-white shadow-[0_8px_20px_-6px_rgba(29,92,229,0.52)]',
        proLiteSearchIcon: 'text-[#1D5CE5]',
        proLiteScannerBadge:
          'bg-gradient-to-br from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] border-2 border-[#93C5FD] text-white shadow-[0_8px_20px_rgba(29,92,229,0.38)]',
        proLitePrBadge:
          'bg-gradient-to-br from-[#2563EB] via-[#1D5CE5] to-[#1E40AF] border-2 border-[#BFDBFE]',
        proLitePrText: 'text-white',
        guideIconWrap: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D5CE5]',
        guideOpenChevron: 'text-[#1D5CE5]',
        guideSecondaryBtn: 'border-[#BFDBFE] hover:border-[#60A5FA]',
        guidePrimaryBtn:
          'bg-[#EFF6FF] border-[#93C5FD] hover:border-[#3B82F6] text-[#1D4ED8]',
      };

    case 'green-fresh':
      return {
        key,
        rootBg: 'bg-[#F6FBF7] text-[#0F1F15]',
        classicCanvasBg: 'bg-[#F6FBF7]',
        headerClassicBg:
          'bg-white/95 border-[#D1FAE5] text-[#0F1F15] shadow-[0_4px_18px_-8px_rgba(22,163,74,0.14)]',
        headerDefaultBg: 'bg-white/92 border-[#D1FAE5] text-[#0F1F15]',
        brandProGradient:
          'bg-gradient-to-b from-[#22C55E] via-[#16A34A] to-[#15803D] bg-clip-text text-transparent',
        scanQrClassicBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-2 h-10 px-4 rounded-full bg-gradient-to-b from-[#22C55E] via-[#16A34A] to-[#15803D] border border-[#86EFAC]/80 text-white text-[13.5px] font-extrabold whitespace-nowrap shrink-0 shadow-[0_7px_18px_-4px_rgba(22,163,74,0.46),inset_0_1px_1px_rgba(255,255,255,0.38)] hover:brightness-105 cursor-pointer',
        scanQrCompactBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-extrabold whitespace-nowrap shrink-0 backdrop-blur-md bg-[#ECFDF3] border-[#86EFAC] text-[#15803D] shadow-xs hover:border-[#16A34A]',
        scanQrCompactIcon: 'w-4 h-4 text-[#16A34A] shrink-0',
        activeRideBanner:
          'pr-no-3d pr-no-recolor pr-pop-btn w-full rounded-3xl bg-gradient-to-r from-[#DCFCE7] via-[#CCF7DA] to-[#BBF7D0] text-[#0F2918] border border-[#4ADE80]/80 px-4 py-3.5 flex items-center justify-between gap-3 shadow-[0_10px_24px_-10px_rgba(22,163,74,0.28)] hover:brightness-98 cursor-pointer',
        activeRideIcon: 'text-[#15803D]',
        heroCardBorder:
          'border-[#BBF7D0] bg-white shadow-[0_6px_18px_-8px_rgba(22,163,74,0.16)]',
        serviceTileCard:
          'bg-white border border-[#BBF7D0] shadow-[0_8px_18px_-10px_rgba(22,163,74,0.18),0_2px_6px_-3px_rgba(15,31,21,0.06)]',
        serviceTileShine: 'via-[#4ADE80]/55',
        serviceNextBtn:
          'bg-[#ECFDF3] border border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7]',
        savedPlacesLink: 'text-[#15803D]',
        recentCard:
          'bg-white border border-[#D1FAE5] shadow-[0_6px_18px_-8px_rgba(22,163,74,0.12)] hover:border-[#4ADE80]',
        recentClockWrap: 'bg-[#DCFCE7] text-[#15803D]',
        recentEtaText: 'text-[#15803D]',
        viewAllBtn: 'text-[#15803D] hover:bg-[#ECFDF3]',
        dockContainer:
          'bg-white/95 border-[#86EFAC] text-[#0F1F15] shadow-[0_14px_34px_rgba(22,163,74,0.18),inset_0_1px_0_#FFFFFF]',
        dockAiBtn:
          'bg-gradient-to-b from-[#22C55E] via-[#16A34A] to-[#15803D] border-[1.5px] border-[#86EFAC]/80 ring-2 ring-[#22C55E]/20 shadow-[0_6px_16px_rgba(22,163,74,0.34)] hover:brightness-105',
        dockAiIconColor: '#FFFFFF',
        dockAiLabelClass: 'text-white',
        dockSearchBg: 'bg-[#F4FBF6] border border-[#BBF7D0]',
        dockSearchIcon: 'text-[#15803D]',
        dockSearchText: 'text-[#0F1F15]',
        dockMenuBtn:
          'bg-gradient-to-b from-[#22C55E] via-[#16A34A] to-[#15803D] border border-[#86EFAC]/75 text-white shadow-[0_6px_14px_rgba(22,163,74,0.34)] hover:brightness-105',
        proLiteCmdWrap:
          'border-[#86EFAC] bg-white shadow-[0_10px_26px_-8px_rgba(22,163,74,0.22)]',
        proLiteAiBtn:
          'bg-gradient-to-b from-[#22C55E] via-[#16A34A] to-[#15803D] text-white border-[1.5px] border-[#86EFAC]/80 shadow-md hover:brightness-105',
        proLiteAiIconColor: '#FFFFFF',
        proLiteWhereBtn:
          'bg-gradient-to-r from-[#ECFDF3] via-[#DCFCE7] to-[#CCF7DA] text-[#0F1F15] border border-[#86EFAC]/80 shadow-xs hover:brightness-98',
        proLiteConfirmBtn:
          'bg-gradient-to-r from-[#22C55E] via-[#16A34A] to-[#15803D] text-white shadow-[0_8px_20px_-6px_rgba(22,163,74,0.50)]',
        proLiteSearchIcon: 'text-[#15803D]',
        proLiteScannerBadge:
          'bg-gradient-to-br from-[#22C55E] via-[#16A34A] to-[#15803D] border-2 border-[#86EFAC] text-white shadow-[0_8px_20px_rgba(22,163,74,0.36)]',
        proLitePrBadge:
          'bg-gradient-to-br from-[#22C55E] via-[#16A34A] to-[#15803D] border-2 border-[#BBF7D0]',
        proLitePrText: 'text-white',
        guideIconWrap: 'bg-[#ECFDF3] border-[#BBF7D0] text-[#15803D]',
        guideOpenChevron: 'text-[#15803D]',
        guideSecondaryBtn: 'border-[#BBF7D0] hover:border-[#4ADE80]',
        guidePrimaryBtn:
          'bg-[#ECFDF3] border-[#86EFAC] hover:border-[#22C55E] text-[#15803D]',
      };

    case 'dark-gold':
      return {
        key,
        rootBg: 'bg-ds-obsidian-deep text-ds-canvas-soft',
        classicCanvasBg: 'bg-[var(--ds-bg)]',
        headerClassicBg: 'bg-[#07080B]/88 border-white/[0.08] text-white',
        headerDefaultBg: 'bg-[#090A0E]/75 border-white/[0.08] text-white',
        brandProGradient:
          'bg-gradient-to-b from-[#F7D774] via-[#E5BC46] to-[#C8941D] bg-clip-text text-transparent',
        scanQrClassicBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-2 h-10 px-4 rounded-full bg-gradient-to-b from-[#F5D061] via-[#E5B83B] to-[#C8941D] border border-[#FDE68A]/85 text-[#0D0D10] text-[13.5px] font-extrabold whitespace-nowrap shrink-0 shadow-[0_7px_18px_-4px_rgba(229,184,59,0.55),inset_0_1px_1px_rgba(255,255,255,0.45)] hover:brightness-105 cursor-pointer',
        scanQrCompactBtn:
          'pr-no-3d pr-pop-btn inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-extrabold whitespace-nowrap shrink-0 backdrop-blur-md bg-ds-obsidian-soft/90 border-ds-gold/45 text-ds-gold-bright hover:border-ds-gold shadow-sm',
        scanQrCompactIcon: 'w-4 h-4 text-ds-gold shrink-0',
        activeRideBanner:
          'pr-no-3d pr-no-recolor pr-pop-btn w-full rounded-3xl bg-[#111318] text-[#F5D061] border border-[#E5BC46]/75 px-4 py-3.5 flex items-center justify-between gap-3 shadow-[0_12px_28px_-10px_rgba(244,196,48,0.28)] hover:brightness-110 cursor-pointer',
        activeRideIcon: 'text-[#F5D061]',
        heroCardBorder:
          'border-[#E5BC46]/80 bg-white shadow-[0_6px_18px_-6px_rgba(0,0,0,0.45)]',
        serviceTileCard:
          'bg-white border border-[#E5BC46]/70 shadow-[0_8px_20px_-10px_rgba(229,188,70,0.32),inset_0_1px_0_#FFFFFF]',
        serviceTileShine: 'via-[#E6BF4A]/85',
        serviceNextBtn:
          'bg-[#181B22] border border-white/10 text-[#F5D061] hover:bg-white/10',
        savedPlacesLink: 'text-[#F5D061]',
        recentCard:
          'bg-[#141722] border border-white/[0.08] shadow-[0_10px_24px_-8px_rgba(0,0,0,0.6)] hover:border-[#E5BC46]/55',
        recentClockWrap: 'bg-[#2A2312] text-[#F5D061]',
        recentEtaText: 'text-[#F5D061]',
        viewAllBtn: 'text-[#F5D061] hover:bg-white/5',
        dockContainer:
          'bg-[#11141F]/95 border-[#E5B83E]/50 text-white shadow-[0_14px_34px_rgba(0,0,0,0.65)]',
        dockAiBtn:
          'bg-gradient-to-br from-[#0E1B3D] via-[#10182E] to-[#090D18] border-[1.5px] border-[#F5D061]/90 ring-2 ring-[#F5D061]/20 shadow-[0_6px_18px_rgba(0,0,0,0.5)] hover:brightness-110',
        dockAiIconColor: '#F7DC84',
        dockAiLabelClass: 'text-[#F7DC84]',
        dockSearchBg: 'bg-white/[0.08]',
        dockSearchIcon: 'text-[#F7DC84]',
        dockSearchText: 'text-white',
        dockMenuBtn:
          'bg-gradient-to-b from-[#FBE082] to-[#D9A726] border border-[#FFF4C8]/85 text-[#0D0D10] shadow-sm hover:brightness-110',
        proLiteCmdWrap:
          'border-[#E5BC46]/70 bg-[#0F121B] shadow-[0_10px_26px_-8px_rgba(212,160,23,0.34)]',
        proLiteAiBtn:
          'bg-gradient-to-br from-[#0E1B3D] via-[#10182E] to-[#090D18] text-[#F7DC84] border-[1.5px] border-[#F5D061]/85 shadow-md hover:brightness-110',
        proLiteAiIconColor: '#F7DC84',
        proLiteWhereBtn:
          'bg-gradient-to-r from-[#1B1F2E] via-[#1E2335] to-[#242838] text-[#FFF8E1] border border-[#E5B83E]/50 shadow-xs hover:brightness-105',
        proLiteConfirmBtn:
          'bg-gradient-to-r from-[#F1C53F] via-[#DDA91E] to-[#C28D0E] text-[#0D0D10] shadow-[0_8px_20px_-6px_rgba(212,160,23,0.58)]',
        proLiteSearchIcon: 'text-[#F5D061]',
        proLiteScannerBadge:
          'bg-gradient-to-br from-[#1C202C] via-[#10131B] to-[#080A0F] border-2 border-[#E5B83E] text-[#F5D061] shadow-[0_8px_20px_rgba(212,160,23,0.38)]',
        proLitePrBadge:
          'bg-gradient-to-br from-[#1A1E29] via-[#0F1219] to-[#080A0F] border-2 border-[#E2B94B]',
        proLitePrText:
          'bg-gradient-to-b from-[#FCE28B] via-[#E5B83E] to-[#B8860B] bg-clip-text text-transparent',
        guideIconWrap: 'bg-[#E5B72B]/14 border-[#E5B72B]/32 text-[#F5D061]',
        guideOpenChevron: 'text-[#F5D061]',
        guideSecondaryBtn: 'border-[#D4A017]/32 hover:border-[#E5B72B]/60',
        guidePrimaryBtn:
          'bg-gradient-to-br from-[#E5B72B]/20 via-[#E5B72B]/10 to-transparent border-[#E5B72B]/40 hover:border-[#E5B72B]/65 text-[#F5D061]',
      };

    case 'light-clean':
    default:
      return {
        key: 'light-clean',
        rootBg: 'bg-[#F8F9FB] text-ds-text',
        classicCanvasBg: 'bg-[#F8F9FB]',
        headerClassicBg:
          'bg-white/95 border-black/[0.07] text-[#111318] shadow-[0_4px_18px_-8px_rgba(15,23,42,0.08)]',
        headerDefaultBg: 'bg-white/92 border-black/[0.06] text-ds-text',
        brandProGradient:
          'bg-gradient-to-b from-[#DFB645] via-[#C5951D] to-[#986F0A] bg-clip-text text-transparent',
        scanQrClassicBtn:
          'pr-no-3d pr-no-recolor pr-pop-btn inline-flex items-center gap-2 h-10 px-4 rounded-full bg-gradient-to-b from-[#E5C158] via-[#CFA027] to-[#B08314] border border-[#F6DF8F]/85 text-white text-[13.5px] font-extrabold whitespace-nowrap shrink-0 shadow-[0_7px_18px_-4px_rgba(196,148,28,0.45),inset_0_1px_1px_rgba(255,255,255,0.45)] hover:brightness-105 cursor-pointer',
        scanQrCompactBtn:
          'pr-no-3d pr-pop-btn inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-extrabold whitespace-nowrap shrink-0 backdrop-blur-md bg-white/90 border-ds-gold/45 text-ds-text shadow-xs hover:border-ds-gold',
        scanQrCompactIcon: 'w-4 h-4 text-ds-gold shrink-0',
        activeRideBanner:
          'pr-no-3d pr-no-recolor pr-pop-btn w-full rounded-3xl bg-[#12151C] text-[#F5D061] border border-[#E5B72B]/50 px-4 py-3.5 flex items-center justify-between gap-3 shadow-[0_12px_30px_-10px_rgba(13,13,16,0.28)] hover:brightness-105 cursor-pointer',
        activeRideIcon: 'text-[#F5D061]',
        heroCardBorder:
          'border-[#E5D5A7] bg-white shadow-[0_6px_16px_-6px_rgba(13,13,16,0.10)]',
        serviceTileCard:
          'bg-white border border-black/[0.07] shadow-[0_8px_18px_-10px_rgba(15,23,42,0.12),0_2px_6px_-3px_rgba(15,23,42,0.06)]',
        serviceTileShine: 'via-[#E6BF4A]/45',
        serviceNextBtn:
          'bg-[#FAF2DE]/70 border border-[#E8D8AE]/70 text-[#9A6E08] hover:bg-[#FAF2DE]',
        savedPlacesLink: 'text-[#B38616]',
        recentCard:
          'bg-white border border-black/[0.06] shadow-[0_6px_18px_-8px_rgba(17,19,24,0.08)] hover:border-[#D4AF37]/55',
        recentClockWrap: 'bg-[#FAF2DE] text-[#B88918]',
        recentEtaText: 'text-[#B88918]',
        viewAllBtn: 'text-[#9A6E08] hover:bg-[#FAF2DE]/60',
        dockContainer:
          'bg-white/95 border-[#D4A017]/50 text-[#0E1118] shadow-[0_14px_34px_rgba(15,23,42,0.14),inset_0_1px_0_#FFFFFF]',
        dockAiBtn:
          'bg-gradient-to-br from-[#0E1B3D] via-[#10182E] to-[#090D18] border-[1.5px] border-[#F5D061]/90 ring-2 ring-[#D4A017]/20 shadow-[0_6px_18px_rgba(14,27,61,0.28)] hover:brightness-110',
        dockAiIconColor: '#F7DC84',
        dockAiLabelClass: 'text-[#F7DC84]',
        dockSearchBg: 'bg-zinc-100/90',
        dockSearchIcon: 'text-[#8A6100]',
        dockSearchText: 'text-[#0E1118]',
        dockMenuBtn:
          'bg-[#121622] border border-[#E5B83B]/75 text-[#F7DC84] shadow-sm hover:brightness-110',
        proLiteCmdWrap:
          'border-[#D4A017]/75 bg-white shadow-[0_10px_26px_-8px_rgba(212,160,23,0.28)]',
        proLiteAiBtn:
          'bg-gradient-to-br from-[#0E1B3D] via-[#10182E] to-[#090D18] text-[#F7DC84] border-[1.5px] border-[#F5D061]/85 shadow-md hover:brightness-110',
        proLiteAiIconColor: '#F7DC84',
        proLiteWhereBtn:
          'bg-gradient-to-r from-[#FFF7DF] via-[#FBEAB5] to-[#F3D476] text-[#0D0D10] border border-[#D4A017]/55 shadow-xs hover:brightness-105',
        proLiteConfirmBtn:
          'bg-gradient-to-r from-[#F1C53F] via-[#DDA91E] to-[#C28D0E] text-[#0D0D10] shadow-[0_8px_20px_-6px_rgba(212,160,23,0.58)]',
        proLiteSearchIcon: 'text-[#9A6E08]',
        proLiteScannerBadge:
          'bg-gradient-to-br from-[#1C202C] via-[#10131B] to-[#080A0F] border-2 border-[#E5B83E] text-[#F5D061] shadow-[0_8px_20px_rgba(212,160,23,0.38)]',
        proLitePrBadge:
          'bg-gradient-to-br from-[#1A1E29] via-[#0F1219] to-[#080A0F] border-2 border-[#E2B94B]',
        proLitePrText:
          'bg-gradient-to-b from-[#FCE28B] via-[#E5B83E] to-[#B8860B] bg-clip-text text-transparent',
        guideIconWrap: 'bg-[#E5B72B]/14 border-[#E5B72B]/32 text-[#9A6E08]',
        guideOpenChevron: 'text-[#9A6E08]',
        guideSecondaryBtn: 'border-[#D4A017]/32 hover:border-[#E5B72B]/60',
        guidePrimaryBtn:
          'bg-gradient-to-br from-[#E5B72B]/20 via-[#E5B72B]/10 to-transparent border-[#E5B72B]/40 hover:border-[#E5B72B]/65 text-[#875F04]',
      };
  }
}
