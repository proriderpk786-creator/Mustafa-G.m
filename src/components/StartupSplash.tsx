import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

export const StartupSplash: React.FC<{ lang?: Language }> = ({ lang = 'en' }) => {
  const [visible, setVisible] = useState<boolean>(() => {
    // Native Android/iOS already renders the OS splash screen — skip duplicate web splash for instant launch
    if (Capacitor.isNativePlatform()) {
      return false;
    }
    try {
      return sessionStorage.getItem('pr_splash_seen') !== '1';
    } catch {
      return false;
    }
  });
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    if (!visible) return;
    try {
      sessionStorage.setItem('pr_splash_seen', '1');
    } catch {
      // ignore
    }
    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, 820);

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, 1080);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      onClick={() => {
        setFadingOut(true);
        window.setTimeout(() => setVisible(false), 180);
      }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#000000] select-none overflow-hidden cursor-pointer transition-all duration-300 ease-out ${
        fadingOut ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      aria-label="PRO RIDER AI Loading"
    >
      {/* Obsidian top studio dome & champagne gold glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(62% 45% at 50% 42%, rgba(244,196,48,0.18) 0%, rgba(23,26,35,0.45) 45%, #000000 100%)',
        }}
      />

      <div className="relative flex flex-col items-center text-center px-6 pr-fade-scale">
        {/* Metallic Gold-Rimmed Obsidian Emblem */}
        <div className="relative p-[1.5px] rounded-[28px] bg-gradient-to-b from-[#F9E396] via-[#D4A017] to-[#5E450A] shadow-[0_20px_60px_rgba(212,160,23,0.32)]">
          <div className="relative flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28 rounded-[26.5px] bg-[#06070A] p-2.5 overflow-hidden pr-shimmer">
            <img
              src="/assets/aistudio/Meta_AI_PR_original_under256_20261119_212845_a3de6f23.png"
              alt="PRO RIDER AI"
              fetchPriority="high"
              decoding="sync"
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        <div className="mt-6">
          <h1 className="font-display text-[26px] sm:text-3xl font-extrabold tracking-[0.04em] text-white">
            <span className="bg-gradient-to-r from-[#F9E396] via-[#F4C430] to-[#C8941D] bg-clip-text text-transparent">
              PRO
            </span>{' '}
            RIDER <span className="text-[#F4C430]">AI</span>
          </h1>
          <div className="mt-2.5 mx-auto h-[1px] w-16 bg-gradient-to-r from-transparent via-[#E5B83B]/70 to-transparent" />
          <p className="mt-2.5 text-[11px] font-semibold tracking-[0.26em] uppercase text-[#C9B990]">
            {tr(lang, 'Travel with Trust', 'اعتماد کے ساتھ سفر کریں')}
          </p>
        </div>
      </div>

      {/* Subtle bottom loading gold hairline */}
      <div className="pointer-events-none absolute bottom-10 w-24 h-[2px] rounded-full bg-white/10 overflow-hidden">
        <div className="h-full w-full bg-gradient-to-r from-transparent via-[#F4C430] to-transparent animate-pulse" />
      </div>
    </div>
  );
};
