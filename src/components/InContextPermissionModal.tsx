import React from 'react';
import { Bell, Camera, MapPin, Mic, ShieldCheck, X } from 'lucide-react';
import type { Language } from '../types';
import type { AppPermissionKey } from '../utils/permissions';

export interface InContextPermissionPromptConfig {
  key: AppPermissionKey;
  titleEn: string;
  titleUr: string;
  bodyEn: string;
  bodyUr: string;
  confirmLabelEn?: string;
  confirmLabelUr?: string;
  cancelLabelEn?: string;
  cancelLabelUr?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

interface InContextPermissionModalProps {
  lang: Language;
  config: InContextPermissionPromptConfig | null;
  onClose: () => void;
}

export const InContextPermissionModal: React.FC<InContextPermissionModalProps> = ({
  lang,
  config,
  onClose,
}) => {
  if (!config) return null;

  const getIcon = () => {
    switch (config.key) {
      case 'location':
        return <MapPin className="w-6 h-6 text-[#D4A017]" />;
      case 'notifications':
        return <Bell className="w-6 h-6 text-[#D4A017]" />;
      case 'camera':
        return <Camera className="w-6 h-6 text-[#D4A017]" />;
      case 'microphone':
        return <Mic className="w-6 h-6 text-[#D4A017]" />;
      default:
        return <ShieldCheck className="w-6 h-6 text-[#D4A017]" />;
    }
  };

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[9998] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-zinc-200 shadow-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
            {getIcon()}
          </div>
          <button
            type="button"
            onClick={() => {
              config.onCancel();
              onClose();
            }}
            aria-label="Close prompt"
            className="p-1.5 rounded-xl hover:bg-zinc-100 text-zinc-400 hover:text-zinc-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <h3 className="font-display text-lg font-bold text-[#0D0D10] leading-snug">
            {lang === 'ur' ? config.titleUr : config.titleEn}
          </h3>
          <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
            {lang === 'ur' ? config.bodyUr : config.bodyEn}
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => {
              config.onConfirm();
              onClose();
            }}
            className="flex-1 py-3 px-4 rounded-xl bg-[#D4A017] hover:bg-[#E5B520] text-[#0D0D10] font-bold text-xs sm:text-sm shadow-sm transition-colors text-center"
          >
            {lang === 'ur'
              ? config.confirmLabelUr || 'اجازت دیں (Allow)'
              : config.confirmLabelEn || 'Allow Access'}
          </button>
          <button
            type="button"
            onClick={() => {
              config.onCancel();
              onClose();
            }}
            className="py-3 px-4 rounded-xl border border-zinc-200 hover:bg-zinc-100 text-zinc-700 font-semibold text-xs sm:text-sm transition-colors text-center"
          >
            {lang === 'ur'
              ? config.cancelLabelUr || 'بعد میں / متبادل'
              : config.cancelLabelEn || 'Not Now / Manual'}
          </button>
        </div>
      </div>
    </div>
  );
};
