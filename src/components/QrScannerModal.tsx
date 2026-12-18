import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  CheckCircle2,
  Clock,
  ImagePlus,
  Moon,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr, trService } from '../i18n/translations';
import type { Booking, Language, MonthlyAttendanceDay } from '../types';
import { apiRequest, isNotFoundOrOfflineError } from '../utils/api';
import {
  buildDriverQrUrl,
  buildPassengerAttendanceQrValue,
  decodeShiftNote,
  getDefaultAttendanceShift,
  isMonthlyAttendanceEligibleBooking,
  parseProRiderQrValue,
  resolveActiveAttendanceDayNumber,
  type AttendanceShift,
} from '../utils/qrAttendance';

export type PassengerScanPurpose = 'instant' | 'monthly';

interface QrScannerModalProps {
  open: boolean;
  role: 'passenger' | 'partner';
  lang?: Language;
  bookings: Booking[];
  currentUserId?: string;
  partnerSelfId?: string;
  partnerSelfName?: string;
  partnerVehicleName?: string;
  partnerVehicleNumber?: string;
  initialView?: 'scan' | 'my_qr';
  initialPurpose?: PassengerScanPurpose;
  onClose: () => void;
  onInstantPartnerScanned?: (partnerId: string) => Promise<void> | void;
  onAttendanceRecorded?: () => Promise<void> | void;
}

interface ScanSuccessResult {
  kind: 'attendance';
  booking: Booking;
  dayNumber: number;
  shift: AttendanceShift;
  counterpartyName: string;
  viaOffline?: boolean;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  role,
  lang = 'en',
  bookings,
  currentUserId,
  partnerSelfId,
  partnerSelfName,
  partnerVehicleName,
  partnerVehicleNumber,
  initialView = 'scan',
  initialPurpose = 'instant',
  onClose,
  onInstantPartnerScanned,
  onAttendanceRecorded,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const { recordQrShiftAttendanceDay } = useFirebase();

  const effectiveDark = role === 'partner' ? false : isDark;

  const monthlyBookings = useMemo(
    () => (Array.isArray(bookings) ? bookings.filter(isMonthlyAttendanceEligibleBooking) : []),
    [bookings]
  );

  const [activeView, setActiveView] = useState<'scan' | 'my_qr'>(initialView);
  const [scanPurpose, setScanPurpose] = useState<PassengerScanPurpose>(() =>
    monthlyBookings.length > 0 && initialPurpose === 'instant' ? 'instant' : initialPurpose
  );
  const [shift, setShift] = useState<AttendanceShift>(() => getDefaultAttendanceShift());
  const [selectedMonthlyId, setSelectedMonthlyId] = useState<string>(
    () => monthlyBookings[0]?.id || ''
  );

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'denied' | 'error'>('idle');
  const [cameraMessage, setCameraMessage] = useState<string>('');
  const [manualCode, setManualCode] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string>('');
  const [successResult, setSuccessResult] = useState<ScanSuccessResult | null>(null);
  const [myQrDataUrl, setMyQrDataUrl] = useState<string>('');
  const [selectedDayStatus, setSelectedDayStatus] = useState<MonthlyAttendanceDay | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const processingScanRef = useRef<boolean>(false);

  // Sync default selected monthly booking whenever list changes
  useEffect(() => {
    if (monthlyBookings.length === 0) {
      setSelectedMonthlyId('');
      return;
    }
    if (!monthlyBookings.some((b) => b.id === selectedMonthlyId)) {
      setSelectedMonthlyId(monthlyBookings[0].id);
    }
  }, [monthlyBookings, selectedMonthlyId]);

  // Reset modal transient states on open
  useEffect(() => {
    if (!open) return;
    setActiveView(initialView);
    setScanPurpose(initialPurpose);
    setShift(getDefaultAttendanceShift());
    setScanError('');
    setSuccessResult(null);
    setManualCode('');
    processingScanRef.current = false;
  }, [open, initialView, initialPurpose]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraState('idle');
  }, []);

  const selectedMonthlyBooking = useMemo(
    () => monthlyBookings.find((b) => b.id === selectedMonthlyId) || monthlyBookings[0] || null,
    [monthlyBookings, selectedMonthlyId]
  );

  // Fetch live schedule status for "My QR" view (today's Morning/Evening badges)
  useEffect(() => {
    if (!open || activeView !== 'my_qr' || !selectedMonthlyBooking) {
      setSelectedDayStatus(null);
      return;
    }
    let cancelled = false;
    apiRequest<{ summary?: { totalDays: number }; days?: MonthlyAttendanceDay[] }>(
      `/api/bookings/${selectedMonthlyBooking.id}/monthly-schedule`,
      { role }
    )
      .then((res) => {
        if (cancelled || !Array.isArray(res?.days)) return;
        const totalDays = res.summary?.totalDays || 22;
        const activeDay = resolveActiveAttendanceDayNumber(res.days, totalDays);
        const match = res.days.find((d) => Number(d.dayNumber) === activeDay) || null;
        setSelectedDayStatus(match);
      })
      .catch(() => {
        // Ignore offline errors; calendar already reads local attendance
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeView, selectedMonthlyBooking, role, successResult]);

  // Generate "My QR" image (Passenger Attendance QR or Partner Vehicle QR)
  useEffect(() => {
    if (!open || activeView !== 'my_qr') return;
    let active = true;
    const payload =
      role === 'partner'
        ? partnerSelfId
          ? buildDriverQrUrl(partnerSelfId)
          : ''
        : selectedMonthlyBooking
        ? buildPassengerAttendanceQrValue(selectedMonthlyBooking, currentUserId)
        : '';

    if (!payload) {
      setMyQrDataUrl('');
      return;
    }

    QRCode.toDataURL(payload, {
      width: 300,
      margin: 2,
      color: { dark: '#0D0D10', light: '#FFFFFF' },
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (active) setMyQrDataUrl(url);
      })
      .catch(() => {
        if (active) setMyQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [open, activeView, role, partnerSelfId, selectedMonthlyBooking, currentUserId]);

  const submitMonthlyQrAttendance = useCallback(
    async (targetBooking: Booking, targetShift: AttendanceShift) => {
      setBusy(true);
      setScanError('');
      try {
        const res = await apiRequest<{
          scannedDayNumber?: number;
          scannedShift?: AttendanceShift;
          settledNow?: { releasedNetPkr?: number };
        }>(`/api/bookings/${targetBooking.id}/monthly-schedule/qr-scan`, {
          method: 'POST',
          role,
          body: { shift: targetShift },
        });
        const dayNum = Number(res?.scannedDayNumber || 1);
        const resolvedShift = res?.scannedShift || targetShift;

        // Also mirror into Firestore + local attendance cache for instant cross-view sync
        void recordQrShiftAttendanceDay(targetBooking, role, resolvedShift, dayNum).catch(() => {});

        const counterparty =
          role === 'passenger'
            ? targetBooking.partner_name || tr(lang, 'Assigned Captain', 'مقررہ ڈرائیور')
            : targetBooking.passenger_name || tr(lang, 'Monthly Passenger', 'ماہانہ مسافر');

        setSuccessResult({
          kind: 'attendance',
          booking: targetBooking,
          dayNumber: dayNum,
          shift: resolvedShift,
          counterpartyName: counterparty,
        });

        const released = Number(res?.settledNow?.releasedNetPkr || 0);
        toast.success(
          released > 0
            ? tr(
                lang,
                `${resolvedShift === 'morning' ? 'Morning' : 'Evening'} attendance logged for Day ${dayNum}! Rs. ${released.toLocaleString()} settled.`,
                `دن ${dayNum} کی ${resolvedShift === 'morning' ? 'صبح' : 'شام'} کی حاضری لگ گئی! Rs. ${released.toLocaleString()} والیٹ میں منتقل۔`
              )
            : tr(
                lang,
                `${resolvedShift === 'morning' ? 'Morning' : 'Evening'} QR attendance logged for Day ${dayNum}!`,
                `دن ${dayNum} کی ${resolvedShift === 'morning' ? 'صبح' : 'شام'} کی کیو آر حاضری لگ گئی!`
              )
        );
        if (onAttendanceRecorded) {
          await onAttendanceRecorded();
        }
      } catch (err: any) {
        if (isNotFoundOrOfflineError(err)) {
          const fallback = await recordQrShiftAttendanceDay(targetBooking, role, targetShift);
          const counterparty =
            role === 'passenger'
              ? targetBooking.partner_name || tr(lang, 'Assigned Captain', 'مقررہ ڈرائیور')
              : targetBooking.passenger_name || tr(lang, 'Monthly Passenger', 'ماہانہ مسافر');
          setSuccessResult({
            kind: 'attendance',
            booking: targetBooking,
            dayNumber: fallback.dayNumber,
            shift: fallback.shift,
            counterpartyName: counterparty,
            viaOffline: true,
          });
          toast.success(
            tr(
              lang,
              `${fallback.shift === 'morning' ? 'Morning' : 'Evening'} attendance synced via cloud for Day ${fallback.dayNumber}!`,
              `دن ${fallback.dayNumber} کی ${fallback.shift === 'morning' ? 'صبح' : 'شام'} کی حاضری کلاؤڈ پر محفوظ ہو گئی!`
            )
          );
          if (onAttendanceRecorded) {
            await onAttendanceRecorded();
          }
        } else {
          setScanError(
            err?.message ||
              tr(lang, 'Could not record QR attendance. Please try again.', 'کیو آر حاضری محفوظ نہیں ہو سکی، دوبارہ کوشش کریں۔')
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [role, lang, toast, recordQrShiftAttendanceDay, onAttendanceRecorded]
  );

  const handleDecodedPayload = useCallback(
    async (rawValue: string) => {
      if (processingScanRef.current || busy) return;
      processingScanRef.current = true;
      setScanError('');

      try {
        const parsed = parseProRiderQrValue(rawValue);
        if (parsed.kind === 'unknown') {
          setScanError(
            tr(
              lang,
              'Unrecognized QR code. Please scan an official Pro Rider Driver or Monthly Attendance QR.',
              'یہ کیو آر کوڈ پرو رائیڈر کا نہیں ہے۔ براہِ کرم ڈرائیور یا ماہانہ حاضری کا کیو آر سکین کریں۔'
            )
          );
          return;
        }

        // Passenger scanning Instant Booking QR
        if (role === 'passenger' && scanPurpose === 'instant') {
          if (parsed.kind === 'partner_qr') {
            stopCamera();
            if (onInstantPartnerScanned) {
              setBusy(true);
              try {
                await onInstantPartnerScanned(parsed.partnerId);
                onClose();
              } finally {
                setBusy(false);
              }
            }
            return;
          }
          if (parsed.kind === 'monthly_attendance_qr') {
            // Auto-handle monthly QR if user scanned a monthly pass
            const match =
              monthlyBookings.find((b) => b.id === parsed.bookingId) ||
              (parsed.partnerId ? monthlyBookings.find((b) => b.partner_id === parsed.partnerId) : undefined);
            if (match) {
              stopCamera();
              await submitMonthlyQrAttendance(match, parsed.shift || shift);
              return;
            }
          }
          setScanError(
            tr(
              lang,
              'Please scan a verified Captain Vehicle QR sticker to start an Instant Ride.',
              'فوری رائیڈ بک کرنے کے لیے ڈرائیور کی گاڑی والا کیو آر کوڈ سکین کریں۔'
            )
          );
          return;
        }

        // Monthly Attendance Scan (Passenger or Partner)
        if (monthlyBookings.length === 0) {
          setScanError(
            role === 'passenger'
              ? tr(
                  lang,
                  'No active assigned monthly ride (Pick & Drop, Ride Sharing, or Fuel Sharing) found yet.',
                  'ابھی آپ کی کوئی فعال ماہانہ رائیڈ (پک اینڈ ڈراپ، رائیڈ شیئرنگ یا فیول شیئرنگ) مقرر نہیں ہے۔'
                )
              : tr(
                  lang,
                  'No active assigned monthly ride found in your schedule yet.',
                  'آپ کے شیڈول میں ابھی کوئی فعال ماہانہ رائیڈ تفویض نہیں ہے۔'
                )
          );
          return;
        }

        let targetBooking: Booking | undefined;
        if (parsed.kind === 'monthly_attendance_qr' || parsed.kind === 'booking_id') {
          targetBooking = monthlyBookings.find((b) => b.id === parsed.bookingId);
          if (!targetBooking && parsed.kind === 'monthly_attendance_qr' && parsed.passengerId && role === 'partner') {
            targetBooking = monthlyBookings.find((b) => b.passenger_id === parsed.passengerId);
          }
        } else if (parsed.kind === 'partner_qr') {
          if (role === 'passenger') {
            if (
              selectedMonthlyBooking &&
              (!selectedMonthlyBooking.partner_id || selectedMonthlyBooking.partner_id === parsed.partnerId)
            ) {
              targetBooking = selectedMonthlyBooking;
            } else {
              targetBooking = monthlyBookings.find((b) => b.partner_id === parsed.partnerId);
            }
          } else {
            // Partner scanning another code — check if it matches their own active ride or selected monthly booking
            if (partnerSelfId && parsed.partnerId === partnerSelfId) {
              targetBooking = selectedMonthlyBooking || monthlyBookings[0];
            }
          }
        }

        if (!targetBooking) {
          setScanError(
            role === 'passenger'
              ? tr(
                  lang,
                  'This QR belongs to a different captain. Please scan the QR of your assigned monthly driver.',
                  'یہ کیو آر کسی دوسرے ڈرائیور کا ہے۔ براہِ کرم اپنی ماہانہ رائیڈ کے مقررہ ڈرائیور کا کیو آر سکین کریں۔'
                )
              : tr(
                  lang,
                  'This QR does not match any of your assigned monthly passengers.',
                  'یہ کیو آر آپ کے مقررہ ماہانہ مسافر کی رائیڈ سے مطابقت نہیں رکھتا۔'
                )
          );
          return;
        }

        stopCamera();
        const resolvedShift =
          parsed.kind === 'monthly_attendance_qr' && parsed.shift ? parsed.shift : shift;
        await submitMonthlyQrAttendance(targetBooking, resolvedShift);
      } finally {
        window.setTimeout(() => {
          processingScanRef.current = false;
        }, 1200);
      }
    },
    [
      busy,
      lang,
      role,
      scanPurpose,
      monthlyBookings,
      selectedMonthlyBooking,
      partnerSelfId,
      shift,
      stopCamera,
      onInstantPartnerScanned,
      onClose,
      submitMonthlyQrAttendance,
    ]
  );

  // Start / Stop live camera feed when on Scan tab
  useEffect(() => {
    if (!open || activeView !== 'scan' || successResult) {
      stopCamera();
      return;
    }

    let cancelled = false;
    let lastDecodeMs = 0;

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('error');
        setCameraMessage(
          tr(
            lang,
            'Live camera is not available in this browser view. Upload a QR photo or enter the code below.',
            'اس براؤزر میں لائیو کیمرہ دستیاب نہیں۔ نیچے سے کیو آر تصویر منتخب کریں یا کوڈ درج کریں۔'
          )
        );
        return;
      }

      setCameraState('starting');
      setCameraMessage('');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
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
        setCameraState('active');

        const tick = (ts: number) => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (
            video &&
            canvas &&
            video.readyState >= video.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            ts - lastDecodeMs >= 160
          ) {
            lastDecodeMs = ts;
            const targetW = Math.min(640, video.videoWidth);
            const targetH = Math.round((video.videoHeight / video.videoWidth) * targetW);
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                void handleDecodedPayload(decoded.data);
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err: any) {
        if (cancelled) return;
        const name = String(err?.name || '');
        setCameraState(name === 'NotAllowedError' || name === 'PermissionDeniedError' ? 'denied' : 'error');
        setCameraMessage(
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? tr(
                lang,
                'Camera permission is blocked. Allow camera access or scan a QR photo from your gallery below.',
                'کیمرہ پرمیشن بند ہے۔ کیمرہ آن کریں یا نیچے گیلری سے کیو آر تصویر اپلوڈ کر کے سکین کریں۔'
              )
            : tr(
                lang,
                'Camera could not start on this device. Scan a QR photo or enter the QR code below.',
                'اس ڈیوائس پر کیمرہ شروع نہیں ہو سکا۔ نیچے کیو آر تصویر اپلوڈ کریں یا کوڈ درج کریں۔'
              )
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, activeView, successResult, lang, stopCamera, handleDecodedPayload]);

  const handleUploadQrPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError('');
    setBusy(true);
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Invalid image'));
        img.src = objectUrl;
      });
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(objectUrl);
      const imageData = ctx.getImageData(0, 0, w, h);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!decoded?.data) {
        setScanError(
          tr(
            lang,
            'No readable QR code found in this photo. Try a clearer, closer shot.',
            'اس تصویر میں کیو آر کوڈ نہیں ملا۔ براہِ کرم واضح تصویر منتخب کریں۔'
          )
        );
        return;
      }
      await handleDecodedPayload(decoded.data);
    } catch {
      setScanError(
        tr(lang, 'Unable to read QR from this image.', 'اس تصویر سے کیو آر کوڈ پڑھا نہیں جا سکا۔')
      );
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const shiftNoteDecoded = decodeShiftNote(selectedDayStatus?.note);
  const morningDriverDone = Boolean(selectedDayStatus?.morningDriverAt || shiftNoteDecoded.morningDriverAt);
  const morningPassengerDone = Boolean(
    selectedDayStatus?.morningPassengerAt || shiftNoteDecoded.morningPassengerAt
  );
  const eveningDriverDone = Boolean(selectedDayStatus?.eveningDriverAt || shiftNoteDecoded.eveningDriverAt);
  const eveningPassengerDone = Boolean(
    selectedDayStatus?.eveningPassengerAt || shiftNoteDecoded.eveningPassengerAt
  );

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="pr-no-recolor w-full sm:max-w-md rounded-t-[2rem] sm:rounded-[2rem] border border-white/18 bg-[#0B0D14]/72 backdrop-blur-2xl text-white overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.6)] max-h-[94vh] flex flex-col"
      >
        {/* Sleek Frosted Transparent Top Navigation Bar */}
        <div className="px-4 py-3 bg-white/[0.05] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-gradient-to-br from-[#F7D774] via-[#D4A017] to-[#9E720B] text-[#0D0D10] flex items-center justify-center shrink-0 shadow-[0_4px_16px_rgba(212,160,23,0.4)]">
              <ScanLine className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display font-extrabold text-[15px] tracking-tight text-white truncate">
                {role === 'passenger'
                  ? tr(lang, 'QR Scanner', 'کیو آر سکینر')
                  : tr(lang, 'Captain QR Scanner', 'ڈرائیور کیو آر سکینر')}
              </h3>
              <p className="text-[11px] font-medium text-[#F5D678]/90 truncate">
                {activeView === 'my_qr'
                  ? tr(lang, 'Digital QR Pass', 'ڈیجیٹل کیو آر پاس')
                  : role === 'passenger' && scanPurpose === 'instant'
                  ? tr(lang, 'Instant Ride Scanner', 'فوری رائیڈ سکینر')
                  : tr(lang, '22-Day Auto Attendance', 'خودکار ماہانہ حاضری')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setScanError('');
                setSuccessResult(null);
                setActiveView((v) => (v === 'scan' ? 'my_qr' : 'scan'));
              }}
              className="pr-no-3d px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/18 backdrop-blur-xl border border-[#F5D061]/40 text-[#F5D678] text-[11px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {activeView === 'scan' ? (
                <>
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'My QR', 'میرا QR')}</span>
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Scan', 'سکین')}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Close Scanner', 'بند کریں')}
              className="pr-no-3d w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/12 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Frosted Glass Body */}
        <div className="p-3.5 sm:p-4 space-y-3 overflow-y-auto flex-1">
          {activeView === 'scan' ? (
            <>
              {/* Sleek Translucent Segmented Mode Switcher (Instant vs Scheduled) */}
              {role === 'passenger' && (
                <div className="p-1 rounded-2xl bg-white/[0.07] border border-white/12 grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setScanPurpose('instant');
                      setSuccessResult(null);
                      setScanError('');
                    }}
                    className={`pr-no-3d min-h-[42px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      scanPurpose === 'instant'
                        ? 'bg-gradient-to-r from-[#F5D061] to-[#D4A017] text-[#0D0D10] shadow-[0_4px_14px_rgba(212,160,23,0.35)]'
                        : 'text-white/75 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tr(lang, 'Instant Ride', 'انسٹنٹ رائیڈ')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScanPurpose('monthly');
                      setSuccessResult(null);
                      setScanError('');
                    }}
                    className={`pr-no-3d min-h-[42px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      scanPurpose === 'monthly'
                        ? 'bg-emerald-500/90 text-white shadow-[0_4px_14px_rgba(16,185,129,0.35)]'
                        : 'text-white/75 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tr(lang, 'Scheduled', 'شیڈول حاضری')}</span>
                  </button>
                </div>
              )}

              {/* Compact Frosted Morning / Evening Shift Selector (Scheduled / Captain Mode) */}
              {(role === 'partner' || scanPurpose === 'monthly') && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShift('morning')}
                      className={`pr-no-3d min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        shift === 'morning'
                          ? 'bg-amber-400/95 text-[#0D0D10] border-amber-300 shadow-sm'
                          : 'bg-white/[0.06] border-white/12 text-white/80 hover:bg-white/10'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr(lang, 'Morning', 'صبح')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShift('evening')}
                      className={`pr-no-3d min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        shift === 'evening'
                          ? 'bg-indigo-500/90 text-white border-indigo-400 shadow-sm'
                          : 'bg-white/[0.06] border-white/12 text-white/80 hover:bg-white/10'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr(lang, 'Evening', 'شام')}</span>
                    </button>
                  </div>

                  {monthlyBookings.length > 1 ? (
                    <select
                      value={selectedMonthlyId}
                      onChange={(e) => setSelectedMonthlyId(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl border border-white/15 bg-black/45 backdrop-blur-xl px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {monthlyBookings.map((mb) => (
                        <option key={mb.id} value={mb.id} className="bg-[#0D0E14] text-white">
                          {mb.id} · {trService(lang, mb.service_type)} ·{' '}
                          {role === 'passenger'
                            ? mb.partner_name || tr(lang, 'Driver', 'ڈرائیور')
                            : mb.passenger_name || tr(lang, 'Passenger', 'مسافر')}
                        </option>
                      ))}
                    </select>
                  ) : selectedMonthlyBooking ? (
                    <div className="rounded-xl border border-white/12 bg-white/[0.06] backdrop-blur-xl px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-white/90">
                      <span className="font-bold truncate">
                        {role === 'passenger'
                          ? selectedMonthlyBooking.partner_name || tr(lang, 'Assigned Captain', 'مقررہ ڈرائیور')
                          : selectedMonthlyBooking.passenger_name || tr(lang, 'Monthly Passenger', 'ماہانہ مسافر')}{' '}
                        · <span className="font-mono text-[#F5D678]">{selectedMonthlyBooking.id}</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 font-extrabold shrink-0">
                        {tr(lang, 'Auto ✓', 'آٹو ✓')}
                      </span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-amber-300 font-semibold flex items-center gap-1.5 px-1">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {tr(
                          lang,
                          'No active assigned monthly ride yet.',
                          'ابھی کوئی فعال ماہانہ رائیڈ تفویض نہیں ہوئی۔'
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Success Result Banner OR Immersive Transparent Camera Viewfinder */}
              {successResult ? (
                <div className="rounded-3xl border border-emerald-400/45 bg-emerald-950/55 backdrop-blur-xl p-5 text-center space-y-3 text-emerald-50">
                  <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
                  <div className="space-y-1">
                    <h4 className="font-display text-lg font-extrabold">
                      {successResult.shift === 'morning'
                        ? tr(lang, `Morning Attendance Verified!`, `صبح کی حاضری لگ گئی!`)
                        : tr(lang, `Evening Attendance Verified!`, `شام کی حاضری لگ گئی!`)}
                    </h4>
                    <p className="text-xs font-mono font-bold text-emerald-200">
                      {tr(
                        lang,
                        `Day ${successResult.dayNumber} ✓ · ${trService(lang, successResult.booking.service_type)}`,
                        `دن ${successResult.dayNumber} ✓ · ${trService(lang, successResult.booking.service_type)}`
                      )}
                    </p>
                    <p className="text-xs font-semibold text-emerald-300/90">
                      {tr(
                        lang,
                        `Synced with ${successResult.counterpartyName} & Admin`,
                        `${successResult.counterpartyName} اور ایڈمن کے ساتھ حاضری محفوظ ہو گئی`
                      )}
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSuccessResult(null);
                        setScanError('');
                      }}
                      className="min-h-ds-touch px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-[#052016] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      {tr(lang, 'Scan Again', 'دوبارہ سکین')}
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-ds-touch px-4 py-2 rounded-full border border-white/20 bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                    >
                      {tr(lang, 'Done', 'مکمل')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Sleek Transparent Frame Live Viewfinder */}
                  <div className="relative rounded-[1.75rem] overflow-hidden bg-black/60 border border-white/18 aspect-[4/4.1] flex items-center justify-center shadow-[inset_0_0_32px_rgba(0,0,0,0.65)]">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className={`w-full h-full object-cover transition-opacity duration-300 ${
                        cameraState === 'active' ? 'opacity-100' : 'opacity-25'
                      }`}
                    />
                    <canvas ref={canvasRef} className="hidden" />

                    {/* Modern Transparent Glass Targeting Reticle */}
                    {cameraState === 'active' && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <div className="w-52 h-52 sm:w-56 sm:h-56 relative rounded-3xl shadow-[0_0_0_9999px_rgba(6,8,14,0.42)]">
                          <span className="absolute -top-0.5 -left-0.5 w-8 h-8 border-t-[3.5px] border-l-[3.5px] border-[#F5D061] rounded-tl-2xl drop-shadow-[0_0_8px_rgba(245,208,97,0.7)]" />
                          <span className="absolute -top-0.5 -right-0.5 w-8 h-8 border-t-[3.5px] border-r-[3.5px] border-[#F5D061] rounded-tr-2xl drop-shadow-[0_0_8px_rgba(245,208,97,0.7)]" />
                          <span className="absolute -bottom-0.5 -left-0.5 w-8 h-8 border-b-[3.5px] border-l-[3.5px] border-[#F5D061] rounded-bl-2xl drop-shadow-[0_0_8px_rgba(245,208,97,0.7)]" />
                          <span className="absolute -bottom-0.5 -right-0.5 w-8 h-8 border-b-[3.5px] border-r-[3.5px] border-[#F5D061] rounded-br-2xl drop-shadow-[0_0_8px_rgba(245,208,97,0.7)]" />
                          <div className="absolute inset-x-4 top-1/2 h-[2px] bg-gradient-to-r from-transparent via-[#F5D061] to-transparent shadow-[0_0_14px_#F5D061] animate-pulse" />
                        </div>
                        <span className="mt-4 px-3.5 py-1.5 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 text-[#F5D678] text-[11px] font-bold shadow-lg">
                          {role === 'passenger' && scanPurpose === 'instant'
                            ? tr(lang, 'Align Captain QR inside frame', 'گاڑی کا کیو آر فریم کے اندر رکھیں')
                            : tr(
                                lang,
                                `Align Driver QR · ${shift === 'morning' ? 'Morning' : 'Evening'}`,
                                `ڈرائیور کیو آر فریم میں رکھیں · ${shift === 'morning' ? 'صبح' : 'شام'}`
                              )}
                        </span>
                      </div>
                    )}

                    {cameraState !== 'active' && (
                      <div className="absolute inset-0 p-5 flex flex-col items-center justify-center text-center text-white space-y-2.5 bg-black/35 backdrop-blur-sm">
                        <span className="w-12 h-12 rounded-2xl bg-white/10 border border-[#F5D061]/35 flex items-center justify-center">
                          <Camera className="w-6 h-6 text-[#F5D061]" />
                        </span>
                        <p className="text-xs font-semibold max-w-xs leading-relaxed text-white/85">
                          {cameraState === 'starting'
                            ? tr(lang, 'Starting camera...', 'کیمرہ شروع ہو رہا ہے...')
                            : cameraMessage || tr(lang, 'Preparing QR camera...', 'کیو آر کیمرہ تیار ہو رہا ہے...')}
                        </p>
                      </div>
                    )}
                  </div>

                  {scanError && (
                    <div className="rounded-xl border border-rose-400/40 bg-rose-500/18 backdrop-blur-xl px-3 py-2 text-xs font-semibold text-rose-200">
                      {scanError}
                    </div>
                  )}

                  {/* Translucent Frosted Bottom Action Row: Gallery Photo + Manual Code */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (manualCode.trim()) {
                        void handleDecodedPayload(manualCode.trim());
                      }
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadQrPhoto}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => fileInputRef.current?.click()}
                      title={tr(lang, 'Scan from Gallery Photo', 'گیلری سے QR سکین')}
                      className="pr-no-3d min-h-[42px] px-3 rounded-2xl border border-white/15 bg-white/10 hover:bg-white/18 backdrop-blur-xl text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4 text-[#F5D061]" />
                      <span className="hidden sm:inline">{tr(lang, 'Gallery', 'گیلری')}</span>
                    </button>
                    <input
                      type="text"
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder={tr(lang, 'Or paste QR / Booking ID...', 'یا کوڈ / بکنگ آئی ڈی لکھیں...')}
                      className="flex-1 min-w-0 min-h-[42px] rounded-2xl border border-white/15 bg-white/[0.08] backdrop-blur-xl px-3.5 py-2 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-[#F5D061]/60"
                    />
                    <button
                      type="submit"
                      disabled={busy || !manualCode.trim()}
                      className="pr-no-3d min-h-[42px] px-4 rounded-2xl bg-gradient-to-r from-[#F5D061] to-[#D4A017] text-[#0D0D10] text-xs font-black disabled:opacity-40 shrink-0 shadow-[0_4px_14px_rgba(212,160,23,0.35)] cursor-pointer"
                    >
                      {busy ? '...' : tr(lang, 'Go', 'درج')}
                    </button>
                  </form>
                </div>
              )}
            </>
          ) : (
            /* TAB 2: GLASSMORPHIC DIGITAL QR PASS */
            <div className="space-y-3.5">
              {role === 'passenger' ? (
                monthlyBookings.length === 0 ? (
                  <div className="rounded-3xl border border-white/15 bg-white/[0.07] backdrop-blur-xl p-6 text-center space-y-2 text-white/90">
                    <Sparkles className="w-8 h-8 text-[#F5D061] mx-auto" />
                    <h4 className="font-display font-bold text-sm text-white">
                      {tr(lang, 'No Active Monthly Package Assigned', 'کوئی فعال ماہانہ پیکیج موجود نہیں')}
                    </h4>
                    <p className="text-xs text-white/70 leading-relaxed">
                      {tr(
                        lang,
                        'Once your Pick & Drop, Ride Sharing, or Fuel Sharing monthly package is assigned a driver, your daily Morning & Evening Attendance QR pass appears here.',
                        'جب آپ کے پک اینڈ ڈراپ، رائیڈ شیئرنگ یا فیول شیئرنگ ماہانہ پیکیج پر ڈرائیور مقرر ہو جائے گا، تو آپ کا روزانہ صبح و شام حاضری کیو آر پاس یہاں ظاہر ہو گا۔'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {monthlyBookings.length > 1 && (
                      <select
                        value={selectedMonthlyId}
                        onChange={(e) => setSelectedMonthlyId(e.target.value)}
                        className="w-full min-h-ds-touch rounded-2xl border border-white/15 bg-black/45 backdrop-blur-xl px-3 py-2 text-xs font-semibold text-white"
                      >
                        {monthlyBookings.map((mb) => (
                          <option key={mb.id} value={mb.id} className="bg-[#0D0E14] text-white">
                            {mb.id} · {trService(lang, mb.service_type)} · {mb.partner_name || 'Captain'}
                          </option>
                        ))}
                      </select>
                    )}

                    {selectedMonthlyBooking && (
                      <div className="rounded-3xl border border-[#F5D061]/40 bg-white/[0.08] backdrop-blur-2xl text-white p-4 sm:p-5 text-center space-y-3 shadow-xl">
                        <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#F5D678]">
                          {tr(lang, 'PASSENGER MONTHLY ATTENDANCE PASS', 'مسافر ماہانہ حاضری کیو آر پاس')}
                        </div>
                        <div className="text-xs font-bold text-white/90">
                          {trService(lang, selectedMonthlyBooking.service_type)} ·{' '}
                          <span className="font-mono text-[#F5D678]">{selectedMonthlyBooking.id}</span>
                        </div>
                        <div className="inline-block p-3 rounded-2xl border-2 border-[#F5D061]/70 bg-white shadow-[0_8px_30px_rgba(212,160,23,0.28)]">
                          {myQrDataUrl ? (
                            <img src={myQrDataUrl} alt="Monthly Attendance QR" className="w-48 h-48 mx-auto" />
                          ) : (
                            <div className="w-48 h-48 flex items-center justify-center text-xs text-zinc-400">
                              {tr(lang, 'Generating QR...', 'کیو آر بن رہا ہے...')}
                            </div>
                          )}
                        </div>
                        <p className="text-[11px] text-white/75 leading-relaxed">
                          {tr(
                            lang,
                            'Show this QR code to your captain every Morning & Evening so both your attendances sync automatically.',
                            'یہ کیو آر کوڈ روزانہ صبح اور شام اپنے ڈرائیور کو دکھائیں تاکہ آپ دونوں کی حاضری ساتھ ساتھ لگتی رہے۔'
                          )}
                        </p>

                        <div className="grid grid-cols-2 gap-2 pt-1 text-start">
                          <div className="rounded-2xl border border-amber-300/25 bg-amber-400/12 backdrop-blur-xl p-2.5">
                            <div className="flex items-center gap-1 text-[11px] font-extrabold text-amber-200">
                              <Sun className="w-3.5 h-3.5 text-amber-300" />
                              <span>{tr(lang, 'Morning', 'صبح کی حاضری')}</span>
                            </div>
                            <div className="text-[11px] mt-1 font-semibold text-white/80">
                              {tr(lang, 'Driver:', 'ڈرائیور:')} {morningDriverDone ? '✓' : '—'} ·{' '}
                              {tr(lang, 'You:', 'آپ:')} {morningPassengerDone ? '✓' : '—'}
                            </div>
                          </div>
                          <div className="rounded-2xl border border-indigo-300/25 bg-indigo-400/15 backdrop-blur-xl p-2.5">
                            <div className="flex items-center gap-1 text-[11px] font-extrabold text-indigo-200">
                              <Moon className="w-3.5 h-3.5 text-indigo-300" />
                              <span>{tr(lang, 'Evening', 'شام کی حاضری')}</span>
                            </div>
                            <div className="text-[11px] mt-1 font-semibold text-white/80">
                              {tr(lang, 'Driver:', 'ڈرائیور:')} {eveningDriverDone ? '✓' : '—'} ·{' '}
                              {tr(lang, 'You:', 'آپ:')} {eveningPassengerDone ? '✓' : '—'}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              ) : (
                /* Partner "My Vehicle & Duty QR" Glass Pass */
                <div className="rounded-3xl border border-[#F5D061]/40 bg-white/[0.08] backdrop-blur-2xl text-white p-4 sm:p-5 text-center space-y-3 shadow-xl">
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#F5D678] flex items-center justify-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>{tr(lang, 'OFFICIAL CAPTAIN QR PASS', 'ڈرائیور آفیشل کیو آر پاس')}</span>
                  </div>
                  <div className="text-sm font-display font-extrabold text-white">
                    {partnerSelfName || tr(lang, 'Pro Partner', 'پرو پارٹنر')}
                  </div>
                  {(partnerVehicleName || partnerVehicleNumber) && (
                    <div className="text-xs font-mono font-bold text-[#F5D678]">
                      {partnerVehicleName} {partnerVehicleNumber ? `· ${partnerVehicleNumber}` : ''}
                    </div>
                  )}
                  <div className="inline-block p-3 rounded-2xl border-2 border-[#F5D061]/70 bg-white shadow-[0_8px_30px_rgba(212,160,23,0.28)]">
                    {myQrDataUrl ? (
                      <img src={myQrDataUrl} alt="Captain Vehicle QR" className="w-48 h-48 mx-auto" />
                    ) : (
                      <div className="w-48 h-48 flex items-center justify-center text-xs text-zinc-400">
                        {tr(lang, 'QR available after account load', 'اکاؤنٹ لوڈ ہونے پر کیو آر ظاہر ہو گا')}
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-white/75 leading-relaxed">
                    {tr(
                      lang,
                      'Passengers can scan this QR to book an Instant Ride OR mark daily Morning & Evening Monthly Attendance with you.',
                      'مسافر اس کیو آر کو سکین کر کے فوری رائیڈ بک کر سکتے ہیں یا روزانہ صبح و شام کی ماہانہ حاضری لگا سکتے ہیں۔'
                    )}
                  </p>
                  {selectedMonthlyBooking && (
                    <div className="grid grid-cols-2 gap-2 pt-1 text-start">
                      <div className="rounded-2xl border border-amber-300/25 bg-amber-400/12 backdrop-blur-xl p-2.5">
                        <div className="flex items-center gap-1 text-[11px] font-extrabold text-amber-200">
                          <Sun className="w-3.5 h-3.5 text-amber-300" />
                          <span>{tr(lang, 'Morning', 'صبح')}</span>
                        </div>
                        <div className="text-[11px] mt-1 font-semibold text-white/80">
                          {tr(lang, 'You:', 'آپ:')} {morningDriverDone ? '✓' : '—'} ·{' '}
                          {tr(lang, 'Rider:', 'مسافر:')} {morningPassengerDone ? '✓' : '—'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-indigo-300/25 bg-indigo-400/15 backdrop-blur-xl p-2.5">
                        <div className="flex items-center gap-1 text-[11px] font-extrabold text-indigo-200">
                          <Moon className="w-3.5 h-3.5 text-indigo-300" />
                          <span>{tr(lang, 'Evening', 'شام')}</span>
                        </div>
                        <div className="text-[11px] mt-1 font-semibold text-white/80">
                          {tr(lang, 'You:', 'آپ:')} {eveningDriverDone ? '✓' : '—'} ·{' '}
                          {tr(lang, 'Rider:', 'مسافر:')} {eveningPassengerDone ? '✓' : '—'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
