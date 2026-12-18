import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import { apiRequest, isNotFoundOrOfflineError } from '../utils/api';

interface VoiceTranscribeButtonProps {
  lang?: Language;
  disabled?: boolean;
  compact?: boolean;
  autoStopOnSilence?: boolean;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
  title?: string;
}

const SILENCE_RMS_THRESHOLD = 0.015;
const SILENCE_HOLD_MS = 1050;
const MIN_RECORD_BEFORE_STOP_MS = 850;
const NO_SPEECH_TIMEOUT_MS = 4800;
const MAX_RECORDING_MS = 12000;

export const VoiceTranscribeButton: React.FC<VoiceTranscribeButtonProps> = ({
  lang = 'en',
  disabled = false,
  compact = true,
  autoStopOnSilence = true,
  onTranscript,
  onError,
  title = 'Speak to transcribe audio',
}) => {
  const { isDark } = useTheme();
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const stopSilenceMonitor = () => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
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
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore stop race
      }
    }
    setRecording(false);
  };

  const handleToggle = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (recording && recorderRef.current) {
      stopRecorderSafely();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError?.('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stopTracks();
        const blob = new Blob(chunksRef.current, { type: preferredMime });
        chunksRef.current = [];
        if (blob.size < 250) {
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
              mimeType: preferredMime.split(';')[0],
              lang,
            },
          });
          const clean = String(res.transcript || '').trim();
          if (clean) {
            onTranscript(clean);
          } else {
            onError?.('No speech detected. Try speaking closer to the mic.');
          }
        } catch (err: any) {
          onError?.(
            isNotFoundOrOfflineError(err)
              ? tr(
                  lang,
                  'Voice transcription endpoint (/api/ai/transcribe) is unavailable offline/404.',
                  'آواز ٹرانسکرائب سروس اس وقت دستیاب نہیں ہے (404/آف لائن)۔'
                )
              : err?.message || 'Audio transcription failed'
          );
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecording(true);

      if (autoStopOnSilence && typeof window !== 'undefined') {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        const startedAt = Date.now();
        let heardSpeech = false;
        let lastSpeechAt = startedAt;

        if (AudioCtx) {
          try {
            const ctx: AudioContext = new AudioCtx();
            audioCtxRef.current = ctx;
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
              if (rms >= SILENCE_RMS_THRESHOLD) {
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
            vadTimerRef.current = window.setTimeout(() => stopRecorderSafely(), 5000);
          }
        } else {
          vadTimerRef.current = window.setTimeout(() => stopRecorderSafely(), 5000);
        }
      }
    } catch {
      stopTracks();
      onError?.('Microphone permission denied. Allow mic access to transcribe speech.');
    }
  };

  return (
    <button
      type="button"
      disabled={disabled || transcribing}
      onClick={handleToggle}
      title={recording ? tr(lang, 'Listening… auto-captures on pause', 'سن رہا ہے… بولنے پر خود کیپچر ہو گا') : title}
      aria-label={recording ? 'Listening voice recording' : 'Voice audio transcription'}
      className={`inline-flex items-center justify-center rounded-lg transition-colors shrink-0 ${
        compact ? 'p-2' : 'px-3 py-2 gap-1.5 text-xs font-semibold'
      } ${
        recording
          ? 'bg-red-600 text-white animate-pulse'
          : transcribing
          ? 'bg-amber-100 text-ds-gold-deep'
          : isDark
          ? 'text-zinc-200 hover:text-ds-gold-bright hover:bg-zinc-800 border border-zinc-700'
          : 'text-zinc-700 hover:text-ds-text hover:bg-zinc-100 border border-zinc-200'
      } disabled:opacity-40`}
    >
      {transcribing ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : recording ? (
        <Square className="w-3.5 h-3.5 fill-current" />
      ) : (
        <Mic className="w-3.5 h-3.5" />
      )}
      {!compact && (
        <span>{transcribing ? 'Transcribing...' : recording ? 'Listening...' : 'Voice Input'}</span>
      )}
    </button>
  );
};
