import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

export const StartupSplash: React.FC<{ lang?: Language }> = ({ lang = 'en' }) => {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('pr_splash_seen') !== '1';
    } catch {
      return true;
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
    }, 520);

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, 820);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="pr-startup-splash"
          initial={{ opacity: 1 }}
          animate={{ opacity: fadingOut ? 0 : 1, scale: fadingOut ? 1.03 : 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => {
            setFadingOut(true);
            window.setTimeout(() => setVisible(false), 260);
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#000000] select-none overflow-hidden cursor-pointer"
          aria-label="PRO RIDER AI Loading"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.86, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex flex-col items-center text-center px-6"
          >
            {/* Official Circular Winged Crest Icon */}
            <div className="relative flex items-center justify-center w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-[#000000]">
              <img
                src="/assets/aistudio/pmg_3_88102afb.png"
                alt="PRO RIDER AI"
                fetchPriority="high"
                decoding="sync"
                className="relative z-10 w-36 h-36 sm:w-40 sm:h-40 object-contain"
              />
            </div>

            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.45 }}
              className="mt-5"
            >
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                PRO RIDER <span className="text-ds-gold-bright">AI</span>
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm font-semibold tracking-[0.18em] uppercase text-ds-gold">
                {tr(lang, 'Travel with Trust', 'اعتماد کے ساتھ سفر کریں')}
              </p>
            </motion.div>

            {/* Sleek 1.5s gold loading bar */}
            <div className="mt-7 w-40 h-1 rounded-full bg-zinc-900 overflow-hidden border border-ds-gold/25">
              <motion.div
                initial={{ width: '0%' }}
                animate={{ width: '100%' }}
                transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-gradient-to-r from-ds-gold-deep via-ds-gold-bright to-[#FFF2B2]"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
