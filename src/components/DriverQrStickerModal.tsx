import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, CheckCircle2, Copy, Download, Printer, QrCode, ShieldCheck, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { CaptainTierInfo, Language } from '../types';
import { getFleetCategoryShortLabel } from '../utils/fleetCategory';
import { CaptainTierProgressBar } from './CaptainTierProgressBar';

export interface DriverQrStickerTarget {
  id: string;
  fullName: string;
  fatherName?: string;
  phone?: string;
  referencePhone?: string;
  email?: string;
  cnicNumber?: string;
  cnicExpiry?: string;
  licenceNumber?: string;
  licenceExpiry?: string;
  city?: string;
  operatingArea?: string;
  vehicleCategoryId?: string;
  vehicleName?: string;
  vehicleNumber?: string;
  seatingCapacity?: number;
  fuelType?: string;
  ownerName?: string;
  services?: string[];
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

const SERVICE_NAMES: Record<string, string> = {
  pick_and_drop: 'Pick & Drop',
  ride_sharing: 'Ride Sharing',
  fuel_sharing: 'Fuel Sharing',
  instant: 'Instant Ride',
  parcel: 'Courier / Parcel',
};

export const DriverQrStickerModal: React.FC<DriverQrStickerModalProps> = ({
  driver,
  lang = 'en',
  onClose,
}) => {
  const { isDark } = useTheme();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');
  const [copiedDetails, setCopiedDetails] = useState<boolean>(false);

  const qrTargetUrl = useMemo(() => {
    if (!driver) return '';
    const params = new URLSearchParams();
    params.set('portal', 'passenger');
    params.set('qr', '1');
    params.set('partnerId', driver.id);
    if (driver.fullName) params.set('name', driver.fullName.slice(0, 40));
    if (driver.phone) params.set('phone', driver.phone.slice(0, 20));
    if (driver.cnicNumber) params.set('cnic', driver.cnicNumber.slice(0, 24));
    if (driver.licenceNumber) params.set('lic', driver.licenceNumber.slice(0, 24));
    if (driver.vehicleNumber) params.set('plate', driver.vehicleNumber.slice(0, 20));
    if (driver.vehicleName) params.set('veh', driver.vehicleName.slice(0, 32));
    if (driver.city) params.set('city', driver.city.slice(0, 24));
    return `${window.location.origin}/?${params.toString()}`;
  }, [driver]);

  useEffect(() => {
    if (!driver || !qrTargetUrl) return;
    let active = true;
    setQrError('');
    QRCode.toDataURL(qrTargetUrl, {
      width: 340,
      margin: 2,
      color: {
        dark: '#0D0D10',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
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
  const servicesLabel =
    driver.services && driver.services.length > 0
      ? driver.services.map((s) => SERVICE_NAMES[s] || s).join(', ')
      : 'Pick & Drop';

  const handleCopyDetails = () => {
    const lines = [
      `PRO RIDER AI — VERIFIED CAPTAIN PASS`,
      `Name: ${driver.fullName || 'N/A'}${driver.fatherName ? ` (S/O ${driver.fatherName})` : ''}`,
      `Mobile: ${driver.phone || 'On File'}${driver.referencePhone ? ` | Ref: ${driver.referencePhone}` : ''}`,
      `CNIC: ${driver.cnicNumber || 'Verified on File'}${driver.cnicExpiry ? ` (Exp: ${driver.cnicExpiry})` : ''}`,
      `Licence: ${driver.licenceNumber || 'On File'}${driver.licenceExpiry ? ` (Exp: ${driver.licenceExpiry})` : ''}`,
      `Vehicle: ${driver.vehicleName || categoryLabel} (${driver.vehicleNumber || 'Plate Pending'})`,
      `Specs: ${categoryLabel} · ${driver.seatingCapacity || 4} Seats · ${driver.fuelType || 'Petrol'}`,
      driver.ownerName ? `Owner: ${driver.ownerName}` : null,
      `Area: ${driver.operatingArea ? `${driver.operatingArea}, ` : ''}${driver.city || 'Pakistan'}`,
      `Services: ${servicesLabel}`,
      `Driver ID: ${driver.id}`,
      `QR Link: ${qrTargetUrl}`,
    ].filter(Boolean);
    try {
      void navigator.clipboard.writeText(lines.join('\n'));
      setCopiedDetails(true);
      window.setTimeout(() => setCopiedDetails(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleDownloadSticker = async () => {
    if (!qrDataUrl) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 1180;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Clean white pass background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header band
      ctx.fillStyle = '#0D0D10';
      ctx.fillRect(0, 0, canvas.width, 152);
      ctx.fillStyle = '#F4C430';
      ctx.fillRect(0, 144, canvas.width, 8);

      ctx.fillStyle = '#F4C430';
      ctx.font = 'bold 33px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PRO RIDER AI · ADMIN ISSUED CAPTAIN PASS', canvas.width / 2, 68);

      ctx.fillStyle = '#E4E4E7';
      ctx.font = '600 21px sans-serif';
      ctx.fillText('SCAN QR TO VERIFY FULL BIO-DATA & BOOK VEHICLE', canvas.width / 2, 112);

      // QR Code centered
      const qrImg = new Image();
      qrImg.src = qrDataUrl;
      await new Promise<void>((resolve) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => resolve();
      });
      ctx.strokeStyle = '#D4A017';
      ctx.lineWidth = 4;
      ctx.strokeRect(190, 178, 380, 380);
      ctx.drawImage(qrImg, 206, 194, 348, 348);

      // Complete Driver Details Box
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(44, 582, 672, 554);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.strokeRect(44, 582, 672, 554);

      ctx.fillStyle = '#0D0D10';
      ctx.font = 'bold 33px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(driver.fullName || 'Pro Captain', canvas.width / 2, 636);

      if (driver.fatherName) {
        ctx.fillStyle = '#475569';
        ctx.font = '600 21px sans-serif';
        ctx.fillText(`S/O: ${driver.fatherName}`, canvas.width / 2, 670);
      }

      const detailStartY = driver.fatherName ? 718 : 696;
      const rows: Array<[string, string]> = [
        ['Mobile', `${driver.phone || 'On File'}${driver.referencePhone ? ` · Ref: ${driver.referencePhone}` : ''}`],
        ['CNIC', `${driver.cnicNumber || 'On File'}${driver.cnicExpiry ? ` (Exp: ${driver.cnicExpiry})` : ''}`],
        ['Licence', `${driver.licenceNumber || 'On File'}${driver.licenceExpiry ? ` (Exp: ${driver.licenceExpiry})` : ''}`],
        ['Vehicle', `${driver.vehicleName || categoryLabel} · ${driver.vehicleNumber || 'Plate Pending'}`],
        ['Specs', `${categoryLabel} · ${driver.seatingCapacity || 4} Seats · ${driver.fuelType || 'Petrol'}`],
        ...(driver.ownerName ? [['Owner', driver.ownerName] as [string, string]] : []),
        ['City / Area', `${driver.operatingArea ? `${driver.operatingArea}, ` : ''}${driver.city || 'Pakistan'}`],
        ['Services', servicesLabel],
      ];

      ctx.textAlign = 'left';
      rows.forEach(([label, val], idx) => {
        const y = detailStartY + idx * 44;
        ctx.fillStyle = '#64748B';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText(`${label}:`, 74, y);
        ctx.fillStyle = '#0F172A';
        ctx.font = '600 20px sans-serif';
        ctx.fillText(String(val).slice(0, 44), 212, y);
      });

      ctx.textAlign = 'center';
      ctx.fillStyle = driver.verificationStatus === 'approved' ? '#15803D' : '#B45309';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(
        `ID: ${driver.id}  |  ${driver.verificationStatus === 'approved' ? 'ADMIN VERIFIED CAPTAIN' : 'UNVERIFIED / PENDING ADMIN'}`,
        canvas.width / 2,
        1104
      );

      const finalUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = finalUrl;
      link.download = `ProRider-Admin-QR-${driver.id}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      const link = document.createElement('a');
      link.href = qrDataUrl;
      link.download = `ProRider-Admin-QR-${driver.id}.png`;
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
        className={`pr-print-sheet w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border max-h-[94dvh] flex flex-col ${
          isDark ? 'bg-ds-obsidian-soft border-ds-gold/50 text-zinc-100' : 'bg-white border-zinc-200 text-ds-text'
        }`}
      >
        {/* Top bar */}
        <div className="pr-no-print px-5 py-3.5 bg-ds-obsidian text-white border-b-2 border-ds-gold flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-5 h-5 text-ds-gold-bright shrink-0" />
            <h3 className="font-display font-bold text-sm truncate">
              {tr(lang, 'Admin Driver QR Pass', 'ایڈمن کیو آر ڈرائیور کارڈ')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 shrink-0 cursor-pointer"
            aria-label={tr(lang, 'Close', 'بند کریں')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Boarding & Bio-Data Card */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
          <div className="rounded-3xl border-2 border-ds-gold bg-white text-ds-text overflow-hidden shadow-lg">
            <div className="bg-ds-obsidian text-white px-4 py-2.5 text-center border-b-2 border-ds-gold-bright">
              <div className="text-ds-micro font-extrabold uppercase tracking-widest text-ds-gold-bright">
                PRO RIDER AI · OFFICIAL ADMIN QR PASS
              </div>
              <div className="text-[11px] text-zinc-300 mt-0.5">
                {driver.verificationStatus === 'approved'
                  ? tr(lang, 'Admin-verified driver bio-data & instant booking pass', 'ایڈمن سے تصدیق شدہ ڈرائیور کی مکمل تفصیلات')
                  : tr(lang, 'Driver bio-data pass (Pending Admin verification)', 'ڈرائیور کارڈ (ایڈمن تصدیق باقی ہے)')}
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
                  {driver.fatherName && (
                    <div className="text-[11px] text-zinc-600 truncate">
                      {tr(lang, 'S/O:', 'ولدیت:')} {driver.fatherName}
                    </div>
                  )}
                  <div className="text-[11px] font-mono text-zinc-600 truncate">
                    {driver.phone || tr(lang, 'Mobile On File', 'موبائل موجود')}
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
              <div className="p-2.5 rounded-2xl bg-white border-2 border-zinc-200 shadow-inner">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt={`QR Code for ${driver.fullName}`} className="w-44 h-44 mx-auto" />
                ) : qrError ? (
                  <div className="w-44 h-44 flex items-center justify-center text-xs text-red-600">{qrError}</div>
                ) : (
                  <div className="w-44 h-44 flex items-center justify-center text-xs text-zinc-400">
                    {tr(lang, 'Generating QR...', 'کیو آر تیار ہو رہا ہے...')}
                  </div>
                )}
              </div>

              {/* Complete Verified Driver & Vehicle Bio Details */}
              <div className="w-full rounded-2xl bg-zinc-50 border border-zinc-200 p-3 text-start space-y-1.5 text-[11.5px]">
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-zinc-200/80">
                  <span className="font-display font-extrabold text-xs text-ds-text truncate">
                    {driver.vehicleName || categoryLabel}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 font-mono font-extrabold text-amber-900 text-[11px] shrink-0">
                    {driver.vehicleNumber || tr(lang, 'Plate Pending', 'نمبر پلیٹ')}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1 text-zinc-700">
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'CNIC:', 'شناختی کارڈ:')}</span>
                    <span className="font-mono font-bold text-end truncate">
                      {driver.cnicNumber || tr(lang, 'On File', 'موجود')}
                      {driver.cnicExpiry ? ` · ${driver.cnicExpiry}` : ''}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'Licence:', 'لائسنس:')}</span>
                    <span className="font-mono font-bold text-end truncate">
                      {driver.licenceNumber || tr(lang, 'On File', 'موجود')}
                      {driver.licenceExpiry ? ` · ${driver.licenceExpiry}` : ''}
                    </span>
                  </div>
                  {driver.referencePhone && (
                    <div className="flex justify-between gap-2">
                      <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'Ref Contact:', 'ریفرنس:')}</span>
                      <span className="font-mono font-bold text-end truncate">{driver.referencePhone}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'Vehicle Specs:', 'گاڑی کی تفصیل:')}</span>
                    <span className="font-semibold text-end truncate">
                      {categoryLabel} · {driver.seatingCapacity || 4} {tr(lang, 'Seats', 'سیٹیں')} · {driver.fuelType || 'Petrol'}
                    </span>
                  </div>
                  {driver.ownerName && (
                    <div className="flex justify-between gap-2">
                      <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'Owner:', 'مالک:')}</span>
                      <span className="font-semibold text-end truncate">{driver.ownerName}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'Area & City:', 'شہر اور علاقہ:')}</span>
                    <span className="font-semibold text-end truncate">
                      {driver.operatingArea ? `${driver.operatingArea}, ` : ''}{driver.city || 'Pakistan'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 font-semibold shrink-0">{tr(lang, 'Services:', 'سروسز:')}</span>
                    <span className="font-semibold text-end truncate">{servicesLabel}</span>
                  </div>
                </div>

                <div className="text-[10.5px] font-mono text-emerald-700 font-bold flex items-center justify-center gap-1 pt-1 border-t border-zinc-200/80">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{driver.id}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Admin Actions */}
          <div className="pr-no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSticker}
              disabled={!qrDataUrl}
              className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-ds-gold-bright hover:bg-[#e5b522] text-ds-text text-xs font-extrabold disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{tr(lang, 'Download Pass', 'کارڈ ڈاؤن لوڈ')}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyDetails}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                isDark
                  ? 'border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                  : 'border-zinc-300 bg-zinc-100 text-ds-text hover:bg-zinc-200'
              }`}
            >
              {copiedDetails ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copiedDetails ? tr(lang, 'Copied', 'کاپی ہو گیا') : tr(lang, 'Copy Bio', 'تفصیل کاپی')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                isDark
                  ? 'border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                  : 'border-zinc-300 bg-zinc-100 text-ds-text hover:bg-zinc-200'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>{tr(lang, 'Print', 'پرنٹ')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
