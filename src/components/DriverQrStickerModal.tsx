import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Download, Printer, QrCode, ShieldCheck, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { CaptainTierInfo, Language } from '../types';
import { getFleetCategoryShortLabel } from '../utils/fleetCategory';
import { CaptainTierProgressBar } from './CaptainTierProgressBar';

export interface DriverQrStickerTarget {
  id: string;
  fullName: string;
  cnicNumber?: string;
  city?: string;
  vehicleCategoryId?: string;
  vehicleName?: string;
  vehicleNumber?: string;
  avatarUrl?: string;
  verificationStatus?: string;
  completedTrips?: number;
  avgRating?: number | null;
  ratingCount?: number;
  captainTier?: CaptainTierInfo | null;
}

interface DriverQrStickerModalProps {
  driver: DriverQrStickerTarget | null;
  lang?: Language;
  onClose: () => void;
}

export const DriverQrStickerModal: React.FC<DriverQrStickerModalProps> = ({
  driver,
  lang = 'en',
  onClose,
}) => {
  const { isDark } = useTheme();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');

  const qrTargetUrl = driver
    ? `${window.location.origin}/?portal=passenger&qr=1&partnerId=${encodeURIComponent(driver.id)}`
    : '';

  useEffect(() => {
    if (!driver || !qrTargetUrl) return;
    let active = true;
    setQrError('');
    QRCode.toDataURL(qrTargetUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0D0D10',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        if (active) setQrError(err?.message || 'Could not generate QR image');
      });
    return () => {
      active = false;
    };
  }, [driver, qrTargetUrl]);

  if (!driver) return null;

  const categoryLabel = getFleetCategoryShortLabel(driver.vehicleCategoryId, driver.vehicleName, lang);

  const handleDownloadSticker = async () => {
    if (!qrDataUrl) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 1020;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // White card background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header band
      ctx.fillStyle = '#0D0D10';
      ctx.fillRect(0, 0, canvas.width, 160);
      ctx.fillStyle = '#F4C430';
      ctx.fillRect(0, 152, canvas.width, 8);

      ctx.fillStyle = '#F4C430';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PRO RIDER AI · VERIFIED CAPTAIN PASS', canvas.width / 2, 72);

      ctx.fillStyle = '#E4E4E7';
      ctx.font = '600 22px sans-serif';
      ctx.fillText('SCAN QR TO VIEW BIO-DATA & BOOK THIS VEHICLE', canvas.width / 2, 118);

      // QR Code centered
      const qrImg = new Image();
      qrImg.src = qrDataUrl;
      await new Promise<void>((resolve) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => resolve();
      });
      ctx.strokeStyle = '#D4A017';
      ctx.lineWidth = 4;
      ctx.strokeRect(180, 195, 400, 400);
      ctx.drawImage(qrImg, 200, 215, 360, 360);

      // Driver Details Box
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(50, 630, 660, 310);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.strokeRect(50, 630, 660, 310);

      ctx.fillStyle = '#0D0D10';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(driver.fullName || 'Verified Captain', canvas.width / 2, 690);

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(`CNIC: ${driver.cnicNumber || 'Verified on File'}`, canvas.width / 2, 742);

      ctx.fillStyle = '#0D0D10';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(
        `${driver.vehicleName || categoryLabel} • ${driver.vehicleNumber || 'Plate Pending'}`,
        canvas.width / 2,
        800
      );

      ctx.fillStyle = '#9A6E08';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(
        `Category: ${categoryLabel}   •   City: ${driver.city || 'Pakistan'}`,
        canvas.width / 2,
        852
      );

      ctx.fillStyle = '#16A34A';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(`ID: ${driver.id}  |  VERIFIED PRO PARTNER`, canvas.width / 2, 905);

      const finalUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = finalUrl;
      link.download = `ProRider-QR-${driver.id}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      const link = document.createElement('a');
      link.href = qrDataUrl;
      link.download = `ProRider-QR-${driver.id}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`pr-print-sheet w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border ${
          isDark ? 'bg-ds-obsidian-soft border-ds-gold/50 text-zinc-100' : 'bg-white border-zinc-200 text-ds-text'
        }`}
      >
        {/* Top bar */}
        <div className="pr-no-print px-5 py-3.5 bg-ds-obsidian text-white border-b-2 border-ds-gold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-ds-gold-bright" />
            <h3 className="font-display font-bold text-sm">
              {tr(lang, 'Vehicle Boarding QR Sticker', 'گاڑی کا کیو آر بورڈنگ اسٹیکر')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            aria-label={tr(lang, 'Close', 'بند کریں')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Boarding Card */}
        <div className="p-5 space-y-4">
          <div className="rounded-3xl border-2 border-ds-gold bg-white text-ds-text overflow-hidden shadow-lg">
            <div className="bg-ds-obsidian text-white px-4 py-3 text-center border-b-2 border-ds-gold-bright">
              <div className="text-ds-micro font-extrabold uppercase tracking-widest text-ds-gold-bright">
                PRO RIDER AI · OFFICIAL VEHICLE QR
              </div>
              <div className="text-ds-micro text-zinc-300 mt-0.5">
                {tr(lang, 'Scan to verify captain bio-data & book immediately', 'سکین کریں، ڈرائیور کی تصدیق دیکھیں اور فوری بک کریں')}
              </div>
            </div>

            <div className="p-4 flex flex-col items-center text-center space-y-3">
              {/* Driver Avatar + Verified Badge */}
              <div className="flex items-center gap-3 w-full text-start bg-zinc-50 rounded-2xl p-2.5 border border-zinc-200">
                {driver.avatarUrl ? (
                  <img
                    src={driver.avatarUrl}
                    alt={driver.fullName}
                    className="w-12 h-12 rounded-2xl object-cover border border-ds-gold shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-ds-obsidian text-ds-gold-bright font-display font-extrabold flex items-center justify-center shrink-0">
                    {(driver.fullName || 'DR').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-extrabold text-sm truncate text-ds-text">
                      {driver.fullName}
                    </span>
                    {driver.verificationStatus === 'approved' && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </div>
                  <div className="text-ds-micro font-mono text-zinc-600 truncate">
                    {tr(lang, 'CNIC:', 'شناختی کارڈ:')} {driver.cnicNumber || tr(lang, 'Verified on File', 'تصدیق شدہ')}
                  </div>
                </div>
              </div>

              {/* Rating Line right below photo */}
              <CaptainTierProgressBar
                completedTrips={driver.completedTrips}
                avgRating={driver.avgRating}
                ratingCount={driver.ratingCount}
                precomputed={driver.captainTier}
                lang={lang}
                compact
                className="w-full"
              />

              {/* Scannable QR Code */}
              <div className="p-3 rounded-2xl bg-white border-2 border-zinc-200 shadow-inner">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt={`QR Code for ${driver.fullName}`} className="w-48 h-48 mx-auto" />
                ) : qrError ? (
                  <div className="w-48 h-48 flex items-center justify-center text-xs text-red-600">{qrError}</div>
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-xs text-zinc-400">
                    {tr(lang, 'Generating QR...', 'کیو آر تیار ہو رہا ہے...')}
                  </div>
                )}
              </div>

              {/* Vehicle & Plate Info */}
              <div className="w-full rounded-2xl bg-zinc-50 border border-zinc-200 p-3 space-y-1">
                <div className="text-sm font-display font-extrabold text-ds-text">
                  {driver.vehicleName || categoryLabel}
                </div>
                <div className="flex items-center justify-center gap-2 text-xs font-mono font-bold text-amber-800">
                  <span className="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300">
                    {driver.vehicleNumber || tr(lang, 'Plate Pending', 'نمبر پلیٹ')}
                  </span>
                  <span className="text-zinc-500">·</span>
                  <span>{categoryLabel}</span>
                </div>
                <div className="text-ds-2xs font-mono text-zinc-500 flex items-center justify-center gap-1 pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>
                    {driver.id} · {driver.city || 'Pakistan'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="pr-no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSticker}
              disabled={!qrDataUrl}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-ds-gold-bright hover:bg-[#e5b522] text-ds-text text-xs font-extrabold disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              {tr(lang, 'Download Sticker', 'اسٹیکر ڈاؤن لوڈ')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold ${
                isDark
                  ? 'border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                  : 'border-zinc-300 bg-zinc-100 text-ds-text hover:bg-zinc-200'
              }`}
            >
              <Printer className="w-4 h-4" />
              {tr(lang, 'Print', 'پرنٹ')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
