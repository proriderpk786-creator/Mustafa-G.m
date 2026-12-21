import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import { apiRequest, isNotFoundOrOfflineError } from '../utils/api';
import { isNativeAndroidApp, requestAppPermission } from '../utils/permissions';

interface VoiceTranscribeButtonProps {
  lang?: Language;
  disabled?: boolean;
  compact?: boolean;
  autoStopOnSilence?: boolean;
  onTranscript: (text: string) => void;
  onInterimTranscript?: (text: string) => void;
  onListeningChange?: (listening: boolean) => void;
  onError?: (message: string) => void;
  title?: string;
  variant?: 'default' | 'on-emerald' | 'on-dark' | 'on-light' | 'on-blue' | 'on-glass';
}

// High-sensitivity thresholds so even soft mobile speech is picked up cleanly
const SILENCE_RMS_THRESHOLD = 0.0045;
const SILENCE_HOLD_MS = 1350;
const MIN_RECORD_BEFORE_STOP_MS = 900;
const NO_SPEECH_TIMEOUT_MS = 6800;
const MAX_RECORDING_MS = 14000;

export const VoiceTranscribeButton: React.FC<VoiceTranscribeButtonProps> = ({
  lang = 'en',
  disabled = false,
  compact = true,
  autoStopOnSilence = true,
  onTranscript,
  onInterimTranscript,
  onListeningChange,
  onError,
  title = 'Speak to transcribe audio',
  variant = 'default',
}) => {
  const { isDark } = useTheme();
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<any>(null);
  const speechCapturedRef = useRef<boolean>(false);
  const lastInterimRef = useRef<string>('');
  const interimCommitTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const emitListening = (active: boolean) => {
    setRecording(active);
    onListeningChange?.(active);
  };

  const clearInterimTimer = () => {
    if (interimCommitTimerRef.current !== null) {
      window.clearTimeout(interimCommitTimerRef.current);
      interimCommitTimerRef.current = null;
    }
  };

  const stopSpeechRec = () => {
    clearInterimTimer();
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onresult = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
  };

  const stopSilenceMonitor = () => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      window.clearTimeout(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore close failure
      }
      audioCtxRef.current = null;
    }
  };

  const stopTracks = () => {
    stopSilenceMonitor();
    streamRef.current?.getTracks().forEach((trTrack) => trTrack.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopSpeechRec();
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore unmount cleanup error
      }
      stopTracks();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopRecorderSafely = () => {
    stopSilenceMonitor();
    stopSpeechRec();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore stop race
      }
    }
    emitListening(false);
  };

  const deliverTranscript = (raw: string) => {
    const clean = String(raw || '').trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
    if (!clean || speechCapturedRef.current) return false;
    speechCapturedRef.current = true;
    clearInterimTimer();
    onTranscript(clean);
    return true;
  };

  const handleToggle = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (recording) {
      const pendingInterim = lastInterimRef.current.trim();
      stopRecorderSafely();
      if (pendingInterim && !speechCapturedRef.current) {
        deliverTranscript(pendingInterim);
      }
      return;
    }

    speechCapturedRef.current = false;
    lastInterimRef.current = '';
    clearInterimTimer();

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    const hasMediaRecorder =
      Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';

    if (!SpeechRec && !hasMediaRecorder) {
      onError?.(
        tr(
          lang,
          'Microphone voice search is unavailable in this browser.',
          'اس براؤزر میں مائیک وائس سرچ دستیاب نہیں ہے۔'
        )
      );
      return;
    }

    const startMediaRecorderBackup = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        return stream;
      } catch {
        return null;
      }
    };

    if (isNativeAndroidApp()) {
      const micState = await requestAppPermission('microphone');
      if (micState === 'denied') {
        onError?.(
          tr(
            lang,
            'Microphone permission denied. Please allow mic access in App Permissions.',
            'مائیک کی اجازت بند ہے — براہِ کرم ایپ پرمیشنز میں مائیک آن کریں۔'
          )
        );
        return;
      }
    }

    // 1. Primary on Android & Chrome: EXCLUSIVE Web Speech API (never let getUserMedia steal hardware mic focus!)
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = lang === 'ur' ? 'ur-PK' : 'en-PK';
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 5;
        speechRecRef.current = rec;

        rec.onresult = (ev: any) => {
          let finalText = '';
          let interimText = '';
          for (let i = ev.resultIndex || 0; i < (ev.results?.length || 0); i += 1) {
            const res = ev.results[i];
            const piece = String(res?.[0]?.transcript || '').trim();
            if (!piece) continue;
            if (res.isFinal) {
              finalText = finalText ? `${finalText} ${piece}` : piece;
            } else {
              interimText = interimText ? `${interimText} ${piece}` : piece;
            }
          }
          if (interimText) {
            lastInterimRef.current = interimText;
            onInterimTranscript?.(interimText);
            // Fast silence-commit: if user pauses 1.05s after speaking a place name, commit immediately!
            clearInterimTimer();
            if (autoStopOnSilence) {
              interimCommitTimerRef.current = window.setTimeout(() => {
                if (!speechCapturedRef.current && lastInterimRef.current.trim()) {
                  deliverTranscript(lastInterimRef.current);
                  stopRecorderSafely();
                }
              }, 1050);
            }
          }
          if (finalText) {
            lastInterimRef.current = finalText;
            onInterimTranscript?.(finalText);
            if (deliverTranscript(finalText)) {
              stopRecorderSafely();
            }
          }
        };

        rec.onerror = (ev: any) => {
          const errCode = String(ev?.error || '');
          speechRecRef.current = null;
          clearInterimTimer();
          if (lastInterimRef.current.trim()) {
            deliverTranscript(lastInterimRef.current);
            emitListening(false);
            return;
          }
          if (errCode === 'not-allowed' || errCode === 'permission-denied') {
            emitListening(false);
            onError?.(
              tr(
                lang,
                'Microphone permission denied. Please allow mic access.',
                'مائیک کی اجازت بند ہے — براہِ کرم مائیک آن کریں۔'
              )
            );
            return;
          }
          emitListening(false);
          onError?.(
            tr(
              lang,
              'Could not hear clearly — tap mic and speak place name clearly.',
              'آواز واضح نہیں سنی گئی — مائیک دبا کر جگہ کا نام واضح بولیں۔'
            )
          );
        };

        rec.onend = () => {
          speechRecRef.current = null;
          clearInterimTimer();
          if (!speechCapturedRef.current && lastInterimRef.current.trim()) {
            deliverTranscript(lastInterimRef.current);
          }
          emitListening(false);
        };

        rec.start();
        emitListening(true);
        return;
      } catch {
        speechRecRef.current = null;
        // Fall through to MediaRecorder backup if SpeechRecognition fails to start
      }
    }

    // 2. Fallback for browsers without Web Speech API: MediaRecorder + /api/ai/transcribe
    try {
      const stream = await startMediaRecorderBackup();
      if (!stream) {
        throw new Error('mic_denied');
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stopTracks();
        stopSpeechRec();
        const activeMime = preferredMime || recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: activeMime });
        chunksRef.current = [];

        // If Web Speech API already succeeded, skip redundant server upload
        if (speechCapturedRef.current) {
          return;
        }

        // If Web Speech captured strong interim text right as silence triggered, use it if audio is tiny
        if (blob.size < 250) {
          if (lastInterimRef.current.trim()) {
            deliverTranscript(lastInterimRef.current);
          } else {
            onError?.(
              tr(
                lang,
                'No speech heard — tap mic and speak place name clearly.',
                'آواز سنائی نہیں دی — مائیک دبا کر جگہ کا نام واضح بولیں۔'
              )
            );
          }
          return;
        }

        setTranscribing(true);
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to encode audio'));
            reader.readAsDataURL(blob);
          });
          const res = await apiRequest<{ transcript: string }>('/api/ai/transcribe', {
            method: 'POST',
            body: {
              audioBase64: dataUrl,
              mimeType: activeMime.split(';')[0],
              lang,
            },
          });
          const clean = String(res.transcript || '').trim();
          if (clean) {
            deliverTranscript(clean);
          } else if (lastInterimRef.current.trim()) {
            deliverTranscript(lastInterimRef.current);
          } else {
            onError?.(
              tr(
                lang,
                'No speech detected — try speaking a little closer to the mic.',
                'آواز واضح نہیں آئی — مائیک کے ذرا قریب بول کر کوشش کریں۔'
              )
            );
          }
        } catch (err: any) {
          if (lastInterimRef.current.trim()) {
            deliverTranscript(lastInterimRef.current);
          } else {
            onError?.(
              isNotFoundOrOfflineError(err)
                ? tr(
                    lang,
                    'Voice service is temporarily offline.',
                    'وائس سروس اس وقت آف لائن ہے۔'
                  )
                : err?.message ||
                    tr(lang, 'Could not transcribe audio. Try again.', 'آواز سمجھ نہیں آئی، دوبارہ کوشش کریں۔')
            );
          }
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start(250);
      emitListening(true);

      if (autoStopOnSilence && typeof window !== 'undefined') {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        const startedAt = Date.now();
        let heardSpeech = false;
        let lastSpeechAt = startedAt;

        if (AudioCtx) {
          try {
            const ctx: AudioContext = new AudioCtx();
            audioCtxRef.current = ctx;
            if (ctx.state === 'suspended') {
              void ctx.resume().catch(() => {});
            }
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 1024;
            source.connect(analyser);
            const buffer = new Float32Array(analyser.fftSize);

            vadTimerRef.current = window.setInterval(() => {
              if (!recorderRef.current || recorderRef.current.state === 'inactive') {
                stopSilenceMonitor();
                return;
              }
              const now = Date.now();
              analyser.getFloatTimeDomainData(buffer);
              let sumSq = 0;
              for (let i = 0; i < buffer.length; i += 1) {
                sumSq += buffer[i] * buffer[i];
              }
              const rms = Math.sqrt(sumSq / buffer.length);
              if (rms >= SILENCE_RMS_THRESHOLD || lastInterimRef.current.length > 0) {
                heardSpeech = true;
                lastSpeechAt = now;
              }

              const elapsed = now - startedAt;
              const silenceMs = now - lastSpeechAt;
              if (
                (heardSpeech && elapsed >= MIN_RECORD_BEFORE_STOP_MS && silenceMs >= SILENCE_HOLD_MS) ||
                (!heardSpeech && elapsed >= NO_SPEECH_TIMEOUT_MS) ||
                elapsed >= MAX_RECORDING_MS
              ) {
                stopRecorderSafely();
              }
            }, 90);
          } catch {
            vadTimerRef.current = window.setTimeout(() => stopRecorderSafely(), 5500);
          }
        } else {
          vadTimerRef.current = window.setTimeout(() => stopRecorderSafely(), 5500);
        }
      }
    } catch {
      stopTracks();
      if (speechRecRef.current) {
        // Keep Web Speech running if getUserMedia failed while SpeechRecognition is active
        emitListening(true);
        return;
      }
      emitListening(false);
      onError?.(
        tr(
          lang,
          'Microphone permission denied. Please allow mic access.',
          'مائیک کی اجازت نہیں ملی — براہِ کرم مائیک آن کریں۔'
        )
      );
    }
  };

  return (
    <button
      type="button"
      disabled={disabled || transcribing}
      onClick={handleToggle}
      title={
        recording
          ? tr(lang, 'Listening… speak place name', 'سن رہا ہے… جگہ کا نام بولیں')
          : title
      }
      aria-label={recording ? 'Listening voice recording' : 'Voice audio transcription'}
      className={`pr-no-3d inline-flex items-center justify-center rounded-xl transition-all shrink-0 cursor-pointer ${
        compact ? 'min-w-[36px] min-h-[36px] p-2' : 'px-3 py-2 gap-1.5 text-xs font-semibold'
      } ${
        recording
          ? 'bg-red-600 text-white ring-2 ring-red-400/60 shadow-[0_0_14px_rgba(239,68,68,0.55)] animate-pulse'
          : transcribing
          ? 'bg-amber-200 text-[#111318]'
          : variant === 'on-emerald' || variant === 'on-blue'
          ? 'bg-white/20 hover:bg-white/30 text-white border border-white/40'
          : variant === 'on-glass'
          ? 'bg-white/55 hover:bg-white/75 text-[#0E1118] border border-black/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
          : variant === 'on-dark'
          ? 'bg-[#1D202B]/80 hover:bg-[#272B38] text-[#F7DC84] border border-[#E5B83E]/50'
          : variant === 'on-light'
          ? 'bg-[#111318] hover:bg-[#1E222D] text-[#F7DC84] border border-[#D4A017]/55'
          : isDark
          ? 'text-zinc-200 hover:text-ds-gold-bright hover:bg-zinc-800 border border-zinc-700'
          : 'text-zinc-700 hover:text-ds-text hover:bg-zinc-100 border border-zinc-200'
      } disabled:opacity-40`}
    >
      {transcribing ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : recording ? (
        <Square className="w-3.5 h-3.5 fill-current" />
      ) : (
        <Mic className="w-4 h-4 stroke-[2.2]" />
      )}
      {!compact && (
        <span>
          {transcribing
            ? tr(lang, 'Hearing...', 'سمجھ رہا ہے...')
            : recording
            ? tr(lang, 'Listening...', 'سن رہا ہے...')
            : tr(lang, 'Voice', 'مائیک')}
        </span>
      )}
    </button>
  );
};
