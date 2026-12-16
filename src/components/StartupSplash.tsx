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
    }, 180);

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, 380);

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
        window.setTimeout(() => setVisible(false), 160);
      }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#F7F5EE] select-none overflow-hidden cursor-pointer transition-opacity duration-200 ease-out ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-label="PRO RIDER AI Loading"
    >
      <div className="relative flex flex-col items-center text-center px-6">
        <div className="relative flex items-center justify-center w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-[#0D0D10] shadow-lg border border-[#D4A017]/40 p-2">
          <img
            src="/assets/aistudio/Meta_AI_PR_original_under256_20261119_212845_a3de6f23.png"
            alt="PRO RIDER AI"
            fetchPriority="high"
            decoding="sync"
            className="w-full h-full object-contain"
          />
        </div>

        <div className="mt-4">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0D0D10]">
            PRO RIDER <span className="text-[#B78216]">AI</span>
          </h1>
          <p className="mt-1 text-xs font-semibold tracking-[0.18em] uppercase text-[#52525B]">
            {tr(lang, 'Travel with Trust', 'اعتماد کے ساتھ سفر کریں')}
          </p>
        </div>
      </div>
    </div>
  );
};
