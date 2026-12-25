import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { tr } from '../i18n/translations';
import { apiRequest } from '../utils/api';
import { compressAndReadUploadFile } from '../utils/imageUpload';
import type { Language, PartnerDocument } from '../types';

export interface DocumentOcrResult {
  fullName?: string;
  fatherName?: string;
  cnicNumber?: string;
  cnicIssueDate?: string;
  cnicExpiry?: string;
  licenceNumber?: string;
  licenceExpiry?: string;
  vehicleName?: string;
  vehicleNumber?: string;
  vehicleType?: string;
  modelYear?: number | null;
  engineCc?: number | null;
  assignedCategoryId?: string;
  assignedCategoryLabel?: string;
  seatingCapacity?: number;
  modelYearEligible?: boolean;
  minRequiredYear?: number;
  modelYearError?: string;
  ownerName?: string;
  taxPaidStatus?: string;
  taxDueDate?: string;
  imageQuality?: 'sharp' | 'blurry' | 'unreadable' | string;
  qualityMessage?: string;
  confidence?: number;
}

const OCR_SUPPORTED_TYPES: PartnerDocument['doc_type'][] = [
  'cnic_front',
  'cnic_back',
  'driving_licence',
  'driving_licence_back',
  'vehicle_registration',
  'vehicle_registration_back',
];

export const DocumentCameraScannerModal: React.FC<{
  open: boolean;
  docType: PartnerDocument['doc_type'];
  docLabel: string;
  lang?: Language;
  onClose: () => void;
  onComplete: (payload: {
    fileName: string;
    fileDataUrl: string;
    ocrData: DocumentOcrResult | null;
  }) => Promise<void> | void;
}> = ({ open, docType, docLabel, lang = 'en', onClose, onComplete }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(() =>
    docType === 'profile_photo' ? 'user' : 'environment'
  );
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedDataUrl, setCapturedDataUrl] = useState('');
  const [capturedFileName, setCapturedFileName] = useState('');
  const [scanningOcr, setScanningOcr] = useState(false);
  const [ocrData, setOcrData] = useState<DocumentOcrResult | null>(null);
  const [ocrError, setOcrError] = useState('');
  const [saving, setSaving] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedDataUrl('');
      setCapturedFileName('');
      setOcrData(null);
      setOcrError('');
      setCameraError('');
      return;
    }

    if (capturedDataUrl) {
      stopStream();
      return;
    }

    let cancelled = false;
    setCameraError('');

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          tr(
            lang,
            'Live camera preview is unavailable here. Use Gallery / File Picker below.',
            'اس ڈیوائس پر لائیو کیمرہ دستیاب نہیں، نیچے گیلری یا فائل بٹن استعمال کریں۔'
          )
        );
        return;
      }
      try {
        stopStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          setCameraError(
            tr(
              lang,
              'Camera access was blocked or not found. You can upload a photo from your gallery below.',
              'کیمرے کی اجازت نہیں ملی یا کیمرہ دستیاب نہیں۔ آپ نیچے گیلری سے تصویر منتخب کر سکتے ہیں۔'
            )
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, capturedDataUrl, lang]);

  const runOcrScan = async (dataUrl: string) => {
    if (!OCR_SUPPORTED_TYPES.includes(docType)) {
      setOcrData(null);
      return;
    }
    setScanningOcr(true);
    setOcrError('');
    try {
      const res = await apiRequest<DocumentOcrResult>('/api/gemini/ocr', {
        method: 'POST',
        role: 'partner',
        body: { imageDataUrl: dataUrl, docType },
      });
      setOcrData(res || null);
    } catch {
      setOcrError(
        tr(
          lang,
          'Could not auto-read text offline, but your photo is crystal clear and ready to save.',
          'آف لائن ہونے کی وجہ سے آٹو ریڈ نہیں ہو سکا، لیکن آپ کی تصویر محفوظ کرنے کے لیے تیار ہے۔'
        )
      );
      setOcrData(null);
    } finally {
      setScanningOcr(false);
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const fileName = `${docType}_${Date.now()}.jpg`;
    setCapturedDataUrl(dataUrl);
    setCapturedFileName(fileName);
    stopStream();
    void runOcrScan(dataUrl);
  };

  const handlePickGalleryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file, 1200, 0.85);
      setCapturedDataUrl(dataUrl);
      setCapturedFileName(fileName);
      stopStream();
      void runOcrScan(dataUrl);
    } catch {
      setCameraError(tr(lang, 'Could not process the selected file.', 'منتخب کردہ تصویر پڑھی نہیں جا سکی۔'));
    }
  };

  const handleConfirmSave = async () => {
    if (!capturedDataUrl) return;
    setSaving(true);
    try {
      await onComplete({
        fileName: capturedFileName || `${docType}_${Date.now()}.jpg`,
        fileDataUrl: capturedDataUrl,
        ocrData,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const extractedEntries = ocrData
    ? [
        { label: tr(lang, 'Name', 'نام'), value: ocrData.fullName },
        { label: tr(lang, 'Father Name', 'والد کا نام'), value: ocrData.fatherName },
        { label: tr(lang, 'CNIC', 'شناختی کارڈ'), value: ocrData.cnicNumber },
        { label: tr(lang, 'CNIC Issue', 'تاریخِ اجرا'), value: ocrData.cnicIssueDate },
        { label: tr(lang, 'CNIC Expiry', 'تاریخِ تنسیخ'), value: ocrData.cnicExpiry },
        { label: tr(lang, 'Licence #', 'لائسنس نمبر'), value: ocrData.licenceNumber },
        { label: tr(lang, 'Licence Expiry', 'لائسنس میعاد'), value: ocrData.licenceExpiry },
        { label: tr(lang, 'Vehicle Model', 'گاڑی کا ماڈل'), value: ocrData.vehicleName },
        { label: tr(lang, 'Plate #', 'نمبر پلیٹ'), value: ocrData.vehicleNumber },
        { label: tr(lang, 'Owner', 'مالک کا نام'), value: ocrData.ownerName },
        { label: tr(lang, 'Token Tax', 'ٹوکن ٹیکس'), value: ocrData.taxPaidStatus },
      ].filter((item) => item.value && String(item.value).trim().length > 0)
    : [];

  return (
    <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="pr-no-recolor w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border-2 border-ds-gold/60 bg-ds-obsidian text-white shadow-2xl overflow-hidden max-h-[94dvh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#15151C] border-b border-ds-gold/30 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-ds-gold/20 border border-ds-gold/50 flex items-center justify-center text-ds-gold-bright shrink-0">
              <ScanLine className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold truncate text-white">
                {tr(lang, 'Smart Document Scanner', 'سمارٹ دستاویز کیمرہ اسکینر')}
              </h3>
              <p className="text-ds-micro font-semibold text-ds-gold-bright truncate">{docLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-200 flex items-center justify-center shrink-0"
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handlePickGalleryFile}
        />

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Live Camera OR Captured Preview */}
          {!capturedDataUrl ? (
            <div className="space-y-3">
              <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-black border-2 border-ds-gold/40 flex items-center justify-center">
                {cameraError ? (
                  <div className="p-6 text-center space-y-3">
                    <Camera className="w-10 h-10 text-ds-gold mx-auto opacity-80" />
                    <p className="text-xs text-zinc-300 leading-relaxed">{cameraError}</p>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />
                    {/* Document Framing Guide Overlay */}
                    <div className="pointer-events-none absolute inset-4 rounded-2xl border-2 border-dashed border-ds-gold-bright/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.32)] flex items-end justify-center pb-2.5">
                      <span className="px-2.5 py-1 rounded-full bg-black/75 text-ds-gold-bright text-ds-2xs font-bold">
                        {tr(lang, 'Align card / document inside frame', 'شناختی کارڈ یا دستاویز کو فریم کے اندر رکھیں')}
                      </span>
                    </div>
                  </>
                )}

                {!cameraReady && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 text-xs text-zinc-300">
                    <Loader2 className="w-6 h-6 animate-spin text-ds-gold-bright" />
                    <span>{tr(lang, 'Starting camera...', 'کیمرہ شروع ہو رہا ہے...')}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-ds-gold-bright" />
                  <span>{tr(lang, 'Flip', 'پلٹیں')}</span>
                </button>
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleCaptureFrame}
                  className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text text-xs font-black flex items-center justify-center gap-1.5 shadow-lg disabled:opacity-45"
                >
                  <Camera className="w-4 h-4" />
                  <span>{tr(lang, 'Capture', 'تصویر لیں')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-ds-gold-bright" />
                  <span>{tr(lang, 'Gallery', 'گیلری')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="relative w-full h-52 rounded-2xl overflow-hidden border-2 border-ds-gold/50 bg-black flex items-center justify-center">
                <img
                  src={capturedDataUrl}
                  alt={docLabel}
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCapturedDataUrl('');
                    setOcrData(null);
                    setOcrError('');
                  }}
                  className="absolute bottom-2.5 right-2.5 px-3 py-1.5 rounded-xl bg-black/80 border border-white/20 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-black"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-ds-gold-bright" />
                  <span>{tr(lang, 'Retake', 'دوبارہ لیں')}</span>
                </button>
              </div>

              {/* OCR Status / Extracted Details */}
              {scanningOcr && (
                <div className="rounded-2xl border border-ds-gold/40 bg-ds-obsidian-elevated p-3.5 flex items-center gap-3 text-xs">
                  <Loader2 className="w-5 h-5 animate-spin text-ds-gold-bright shrink-0" />
                  <div>
                    <div className="font-bold text-ds-gold-bright">
                      {tr(lang, 'Reading Document Details with Smart OCR...', 'اسمارٹ او سی آر دستاویز پڑھ رہا ہے...')}
                    </div>
                    <div className="text-ds-micro text-zinc-400">
                      {tr(lang, 'Auto-extracting ID, dates, and registration details.', 'نام، نمبر اور تاریخیں خودکار نکالی جا رہی ہیں۔')}
                    </div>
                  </div>
                </div>
              )}

              {!scanningOcr && extractedEntries.length > 0 && (
                <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold text-emerald-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-ds-gold-bright" />
                      {tr(lang, 'Extracted Form Data (Will Auto-Fill)', 'خودکار پڑھی گئی معلومات')}
                    </span>
                    {ocrData?.imageQuality && (
                      <span className="text-ds-2xs font-mono uppercase px-2 py-0.5 rounded bg-black/40 text-emerald-200">
                        {ocrData.imageQuality}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-ds-micro">
                    {extractedEntries.map((item) => (
                      <div key={item.label} className="rounded-xl bg-black/40 border border-white/10 px-2.5 py-1.5">
                        <span className="text-ds-2xs text-zinc-400 block">{item.label}</span>
                        <span className="font-bold text-white break-words">{item.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!scanningOcr && ocrError && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-ds-micro text-amber-200">
                  {ocrError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="py-3 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-ds-gold-bright" />
                  <span>{tr(lang, 'Choose Another', 'دوسری تصویر')}</span>
                </button>
                <button
                  type="button"
                  disabled={saving || scanningOcr}
                  onClick={handleConfirmSave}
                  className="py-3 px-4 rounded-xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text text-xs font-black flex items-center justify-center gap-1.5 shadow-lg disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {extractedEntries.length > 0
                      ? tr(lang, 'Save & Auto-Fill', 'محفوظ اور آٹو پُر کریں')
                      : tr(lang, 'Save Photo', 'تصویر محفوظ کریں')}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
