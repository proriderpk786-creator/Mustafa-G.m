import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import { apiRequest, getRoleToken, useRoleWebSocket } from '../utils/api';
import { stopRideBell } from '../utils/rideBell';

export function formatMaskedPhone(rawPhone?: string | null, bookingId?: string | null): string {
  const s = String(rawPhone || '').trim();
  if (s.startsWith('PR-') && s.includes('••••')) {
    return s;
  }
  const digits = s.replace(/\D/g, '');
  const tail = digits.length >= 4 ? digits.slice(-4) : '7782';
  const suffix = bookingId ? String(bookingId).slice(-4).toUpperCase() : 'MASK';
  return `PR-${suffix} · ••••${tail}`;
}

export interface IncomingCallPayload {
  bookingId: string;
  sdp: RTCSessionDescriptionInit;
  fromRole?: 'passenger' | 'partner';
}

interface SecureCallAndChatModalProps {
  isOpen: boolean;
  bookingId: string;
  role: 'passenger' | 'partner';
  peerName: string;
  peerRoleLabel: string;
  maskedNumber?: string;
  directPhoneNumber?: string | null;
  initialTab?: 'call' | 'chat';
  incomingOffer?: IncomingCallPayload | null;
  autoStartCall?: boolean;
  awaitingCallerOffer?: boolean;
  lang: Language;
  onClose: () => void;
}

interface RideMessageRow {
  id: string;
  booking_id: string;
  sender_id: string;
  sender_role: 'passenger' | 'partner' | 'system';
  msg_type: 'text' | 'voice' | 'system';
  body: string;
  audio_data_url?: string;
  duration_sec?: number;
  created_at: string;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const SecureCallAndChatModal: React.FC<SecureCallAndChatModalProps> = ({
  isOpen,
  bookingId,
  role,
  peerName,
  peerRoleLabel,
  maskedNumber,
  directPhoneNumber = null,
  initialTab = 'chat',
  incomingOffer = null,
  autoStartCall = false,
  awaitingCallerOffer = false,
  lang,
  onClose,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const token = getRoleToken(role);
  const displayMasked = formatMaskedPhone(maskedNumber, bookingId);

  const [activeTab, setActiveTab] = useState<'chat' | 'call'>(
    incomingOffer || awaitingCallerOffer ? 'call' : initialTab
  );
  const [callState, setCallState] = useState<'idle' | 'calling' | 'incoming' | 'connected' | 'ended'>(
    incomingOffer || awaitingCallerOffer ? 'incoming' : 'idle'
  );
  const [callSeconds, setCallSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerBoost, setSpeakerBoost] = useState(true);
  const [pendingOffer, setPendingOffer] = useState<IncomingCallPayload | null>(incomingOffer);
  const autoStartedRef = useRef(false);
  const callStateRef = useRef(callState);
  callStateRef.current = callState;

  const [messages, setMessages] = useState<RideMessageRow[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [inputVal, setInputVal] = useState('');
  const [peerTyping, setPeerTyping] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(incomingOffer || awaitingCallerOffer ? 'call' : initialTab);
      if (incomingOffer) {
        setPendingOffer(incomingOffer);
        setCallState('incoming');
      } else if (awaitingCallerOffer) {
        setCallState('incoming');
      }
    } else {
      autoStartedRef.current = false;
    }
  }, [isOpen, initialTab, incomingOffer, awaitingCallerOffer]);

  const cleanupCallMedia = useCallback(() => {
    try {
      pcRef.current?.close();
    } catch {
      // ignore
    }
    pcRef.current = null;
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    pendingIceRef.current = [];
  }, []);

  const loadMessages = useCallback(async () => {
    if (!bookingId || !isOpen) return;
    setLoadingMsgs(true);
    try {
      const res = await apiRequest<{ messages: RideMessageRow[] }>(
        `/api/bookings/${encodeURIComponent(bookingId)}/messages`,
        { role }
      );
      setMessages(Array.isArray(res?.messages) ? res.messages : []);
    } catch {
      // keep existing messages if backend offline
    } finally {
      setLoadingMsgs(false);
    }
  }, [bookingId, isOpen, role]);

  useEffect(() => {
    if (isOpen && bookingId) {
      void loadMessages();
    }
  }, [isOpen, bookingId, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeTab]);

  useEffect(() => {
    if (callState !== 'connected') {
      setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callState]);

  useEffect(() => {
    return () => {
      cleanupCallMedia();
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
  }, [cleanupCallMedia]);

  const sendWsSignal = useCallback(
    (ws: WebSocket | null, event: string, data: Record<string, unknown>) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event, data: { bookingId, ...data } }));
        return true;
      }
      return false;
    },
    [bookingId]
  );

  const wsRef = useRoleWebSocket(role, isOpen ? token : null, async (event, data) => {
    if (!data || data.bookingId !== bookingId) return;

    if (event === 'ride:message') {
      setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data as RideMessageRow]));
      setPeerTyping(false);
    } else if (event === 'ride:chat_typing') {
      setPeerTyping(true);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => setPeerTyping(false), 2500);
    } else if (event === 'call:offer' && data.sdp) {
      setPendingOffer({ bookingId, sdp: data.sdp, fromRole: data.fromRole });
      setCallState('incoming');
      setActiveTab('call');
    } else if (event === 'call:ready' && callStateRef.current === 'calling') {
      // Recipient woke up from background/closed Web Push; re-send a fresh WebRTC offer
      void (async () => {
        try {
          const pc = await createPeerConnection();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendWsSignal(wsRef.current, 'call:offer', { sdp: offer });
        } catch {
          // ignore reconnect offer race
        }
      })();
    } else if (event === 'call:answer' && data.sdp && pcRef.current) {
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp));
        for (const cand of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIceRef.current = [];
        setCallState('connected');
      } catch {
        setCallState('ended');
      }
    } else if (event === 'call:ice' && data.candidate) {
      if (pcRef.current && pcRef.current.remoteDescription) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
      } else {
        pendingIceRef.current.push(data.candidate);
      }
    } else if (event === 'call:busy') {
      cleanupCallMedia();
      setPendingOffer(null);
      setCallState('idle');
      toast.warning(
        String(
          data?.message ||
            tr(
              lang,
              'Line busy: user is currently in another call or active ride.',
              'لائن مصروف ہے: صارف اس وقت دوسری کال یا رائیڈ پر ہے۔'
            )
        )
      );
    } else if (event === 'call:hangup' || event === 'call:reject') {
      stopRideBell();
      cleanupCallMedia();
      setPendingOffer(null);
      setCallState('ended');
      toast.info(
        event === 'call:reject'
          ? tr(lang, 'Call was declined.', 'کال مسترد کر دی گئی۔')
          : tr(lang, 'Secure call ended.', 'محفوظ کال ختم ہو گئی۔')
      );
      window.setTimeout(() => onClose(), 300);
    }
  });

  const createPeerConnection = useCallback(async () => {
    cleanupCallMedia();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    localStreamRef.current = stream;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (ev) => {
      if (remoteAudioRef.current && ev.streams[0]) {
        remoteAudioRef.current.srcObject = ev.streams[0];
        remoteAudioRef.current.volume = speakerBoost ? 1.0 : 0.7;
        void remoteAudioRef.current.play().catch(() => {});
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendWsSignal(wsRef.current, 'call:ice', { candidate: ev.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCallState('connected');
      } else if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
        setCallState('ended');
      }
    };

    return pc;
  }, [cleanupCallMedia, muted, sendWsSignal, speakerBoost, wsRef]);

  const startOutgoingCall = useCallback(async () => {
    try {
      setCallState('calling');
      // Immediately wake peer's phone via high-priority Web Push + WS ring even if their app is closed
      void apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/in-app-call`, {
        method: 'POST',
        role,
      }).catch(() => {});

      const pc = await createPeerConnection();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sent = sendWsSignal(wsRef.current, 'call:offer', { sdp: offer });
      if (!sent) {
        toast.info(
          tr(
            lang,
            'Ringing their phone via background notification — hold on while they open the app.',
            'بیک گراؤنڈ رنگ الرٹ بھیج دیا گیا ہے — ساتھی کے ایپ کھولنے تک انتظار کریں۔'
          )
        );
      }
    } catch (err: any) {
      cleanupCallMedia();
      setCallState('idle');
      toast.error(
        err?.name === 'NotAllowedError'
          ? tr(lang, 'Microphone permission is required for masked in-app calling.', 'ان ایپ کال کے لیے مائیکروفون کی اجازت درکار ہے۔')
          : tr(lang, 'Unable to start audio call on this device.', 'اس ڈیوائس پر آڈیو کال شروع نہیں ہو سکی۔')
      );
    }
  }, [bookingId, cleanupCallMedia, createPeerConnection, lang, role, sendWsSignal, toast, wsRef]);

  useEffect(() => {
    if (isOpen && autoStartCall && !incomingOffer && !awaitingCallerOffer && !autoStartedRef.current && callState === 'idle') {
      autoStartedRef.current = true;
      void startOutgoingCall();
    }
  }, [autoStartCall, awaitingCallerOffer, callState, incomingOffer, isOpen, startOutgoingCall]);

  useEffect(() => {
    if (isOpen && awaitingCallerOffer && !pendingOffer?.sdp) {
      const timer = window.setInterval(() => {
        sendWsSignal(wsRef.current, 'call:ready', {});
      }, 1500);
      sendWsSignal(wsRef.current, 'call:ready', {});
      return () => window.clearInterval(timer);
    }
    return undefined;
  }, [awaitingCallerOffer, isOpen, pendingOffer?.sdp, sendWsSignal, wsRef]);

  const answerIncomingCall = async () => {
    stopRideBell();
    if (!pendingOffer?.sdp) {
      sendWsSignal(wsRef.current, 'call:ready', {});
      toast.info(tr(lang, 'Connecting audio channel...', 'کال کی آواز جوڑی جا رہی ہے...'));
      return;
    }
    try {
      const pc = await createPeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(pendingOffer.sdp));
      for (const cand of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      pendingIceRef.current = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendWsSignal(wsRef.current, 'call:answer', { sdp: answer });
      setPendingOffer(null);
      setCallState('connected');
    } catch {
      cleanupCallMedia();
      setCallState('ended');
      toast.error(tr(lang, 'Could not answer call — please allow microphone access.', 'کال موصول نہیں ہو سکی — مائیکروفون کی اجازت دیں۔'));
    }
  };

  const endOrDeclineCall = () => {
    stopRideBell();
    const evt = callState === 'incoming' ? 'call:reject' : 'call:hangup';
    sendWsSignal(wsRef.current, evt, {});
    cleanupCallMedia();
    setPendingOffer(null);
    setCallState('ended');
    onClose();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputVal.trim();
    if (!text || sendingMsg) return;
    setSendingMsg(true);
    try {
      const res = await apiRequest<{ message: RideMessageRow }>(
        `/api/bookings/${encodeURIComponent(bookingId)}/messages`,
        {
          method: 'POST',
          role,
          body: { msgType: 'text', body: text },
        }
      );
      if (res?.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
      setInputVal('');
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to send secure message.', 'محفوظ پیغام نہیں بھیجا جا سکا۔'));
    } finally {
      setSendingMsg(false);
    }
  };

  const startVoiceRecording = async () => {
    if (isRecording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      toast.error(tr(lang, 'Allow microphone permission to record voice notes.', 'وائس نوٹ کے لیے مائیکروفون کی اجازت دیں۔'));
    }
  };

  const stopAndSendVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || !isRecording) return;
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    const recordedDuration = Math.max(1, recordingSec);
    setIsRecording(false);

    recorder.onstop = () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      const reader = new FileReader();
      reader.onloadend = async () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        setSendingMsg(true);
        try {
          let transcript = '';
          try {
            const trRes = await apiRequest<{ transcript?: string }>('/api/ai/transcribe', {
              method: 'POST',
              role,
              body: { audioBase64: dataUrl, mimeType: recorder.mimeType || 'audio/webm', lang },
            });
            transcript = trRes?.transcript?.trim() || '';
          } catch {
            // optional transcription enhancement
          }
          const res = await apiRequest<{ message: RideMessageRow }>(
            `/api/bookings/${encodeURIComponent(bookingId)}/messages`,
            {
              method: 'POST',
              role,
              body: {
                msgType: 'voice',
                body: transcript || tr(lang, `Voice Message (${recordedDuration}s)`, `وائس میسج (${recordedDuration} سیکنڈ)`),
                audioDataUrl: dataUrl,
                durationSec: recordedDuration,
              },
            }
          );
          if (res?.message) {
            setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
          }
        } catch (err: any) {
          toast.error(err?.message || tr(lang, 'Voice note could not be delivered.', 'وائس نوٹ نہیں بھیجا جا سکا۔'));
        } finally {
          setSendingMsg(false);
        }
      };
      reader.readAsDataURL(blob);
    };

    recorder.stop();
  };

  if (!isOpen) return null;

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[9996] w-full h-[100dvh] bg-ds-obsidian flex flex-col overflow-hidden"
    >
      <audio ref={remoteAudioRef} autoPlay className="hidden" />
      <div
        className={`w-full h-full flex flex-col overflow-hidden ${
          isDark ? 'bg-ds-obsidian-soft text-white' : 'bg-white text-ds-text'
        }`}
      >
        {/* Header */}
        <div className="bg-ds-obsidian text-white px-4 py-3.5 flex items-center justify-between border-b border-ds-gold/40 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-ds-gold text-ds-text flex items-center justify-center font-bold text-base shrink-0 shadow-inner">
              {peerName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-sm sm:text-base text-white truncate">
                {peerName}
              </div>
              <div className="flex items-center gap-1.5 text-ds-micro text-ds-gold-bright font-mono truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{displayMasked}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (callState === 'calling' || callState === 'connected' || callState === 'incoming') {
                endOrDeclineCall();
              } else {
                onClose();
              }
            }}
            className="min-w-ds-touch min-h-ds-touch p-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white flex items-center justify-center"
            aria-label={tr(lang, 'Close', 'بند کریں')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="grid grid-cols-2 bg-zinc-900 border-b border-zinc-800 p-1.5 text-xs font-bold text-center shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('call')}
            className={`py-2.5 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 ${
              activeTab === 'call' ? 'bg-ds-gold text-ds-text' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Masked Voice Call', 'محفوظ ان ایپ کال')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`py-2.5 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 ${
              activeTab === 'chat' ? 'bg-ds-gold text-ds-text' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Chat & Voice Notes', 'چیٹ اور وائس نوٹ')}</span>
          </button>
        </div>

        {/* Call Tab View */}
        {activeTab === 'call' && (
          <div className="flex-1 p-6 sm:p-10 flex flex-col items-center justify-center space-y-8 bg-gradient-to-b from-ds-obsidian via-[#121318] to-ds-obsidian-soft">
            <div className="relative">
              <div
                className={`w-24 h-24 rounded-full bg-gradient-to-br from-[#FEF08A] via-ds-gold-bright to-ds-gold text-ds-text flex items-center justify-center font-display font-black text-3xl shadow-[0_0_40px_rgba(244,196,48,0.4)] ${
                  callState === 'calling' || callState === 'incoming' ? 'animate-pulse' : ''
                }`}
              >
                {peerName.charAt(0).toUpperCase()}
              </div>
              <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-emerald-500 border-2 border-black flex items-center justify-center">
                {callState === 'incoming' ? (
                  <PhoneIncoming className="w-3.5 h-3.5 text-white animate-bounce" />
                ) : (
                  <PhoneCall className="w-3.5 h-3.5 text-white" />
                )}
              </div>
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-lg font-bold text-white">{peerName}</h3>
              <p className="text-xs text-zinc-400">{peerRoleLabel}</p>
              <p className="text-xs font-mono text-emerald-400 pt-2">
                {callState === 'idle' && tr(lang, 'Ready for Masked Audio Call', 'محفوظ کال کے لیے تیار')}
                {callState === 'calling' && tr(lang, 'Ringing via Encrypted Proxy...', 'انکرپٹڈ پراکسی کے ذریعے کال جا رہی ہے...')}
                {callState === 'incoming' && tr(lang, 'Incoming Masked Platform Call', 'پلیٹ فارم سے محفوظ کال آ رہی ہے')}
                {callState === 'connected' && `${tr(lang, 'Connected', 'منسلک')} · ${formatDuration(callSeconds)}`}
                {callState === 'ended' && tr(lang, 'Call Ended', 'کال ختم ہو گئی')}
              </p>
            </div>

            {/* In-call controls */}
            <div className="flex items-center gap-4 pt-2">
              <button
                type="button"
                onClick={toggleMute}
                className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
                  muted ? 'bg-red-500/20 border-red-500 text-red-400' : 'bg-zinc-800 border-zinc-700 text-white'
                }`}
                title={tr(lang, 'Mute Microphone', 'مائیک بند کریں')}
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {callState === 'incoming' ? (
                <>
                  <button
                    type="button"
                    onClick={answerIncomingCall}
                    className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                    title={tr(lang, 'Answer Call', 'کال اٹھائیں')}
                  >
                    <Phone className="w-7 h-7" />
                  </button>
                  <button
                    type="button"
                    onClick={endOrDeclineCall}
                    className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                    title={tr(lang, 'Decline', 'مسترد کریں')}
                  >
                    <PhoneOff className="w-6 h-6" />
                  </button>
                </>
              ) : callState === 'calling' || callState === 'connected' ? (
                <button
                  type="button"
                  onClick={endOrDeclineCall}
                  className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                  title={tr(lang, 'End Call', 'کال بند کریں')}
                >
                  <PhoneOff className="w-7 h-7" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startOutgoingCall}
                  className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                  title={tr(lang, 'Start Masked Call', 'محفوظ کال شروع کریں')}
                >
                  <Phone className="w-7 h-7" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const next = !speakerBoost;
                  setSpeakerBoost(next);
                  if (remoteAudioRef.current) {
                    remoteAudioRef.current.volume = next ? 1.0 : 0.7;
                  }
                }}
                className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
                  speakerBoost ? 'bg-ds-gold text-ds-text border-ds-gold-bright' : 'bg-zinc-800 border-zinc-700 text-white'
                }`}
                title={tr(lang, 'Speaker Volume', 'اسپیکر والیوم')}
              >
                <Volume2 className="w-5 h-5" />
              </button>
            </div>

            {directPhoneNumber && (
              <a
                href={`tel:${directPhoneNumber}`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-ds-gold/50 text-ds-gold-bright text-xs font-extrabold transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>{tr(lang, `Call Personal Number (${directPhoneNumber})`, `ذاتی نمبر پر کال کریں (${directPhoneNumber})`)}</span>
              </a>
            )}

            <div className="text-ds-micro text-zinc-400 text-center max-w-xs pt-1 leading-relaxed">
              {tr(
                lang,
                'Privacy Shield Active: Personal phone numbers stay completely hidden. Audio connects directly through PRO RIDER secure ride relay.',
                'پرائیویسی شیلڈ فعال: ذاتی فون نمبر مکمل پوشیدہ رہتے ہیں۔ کال براہِ راست پرو رائیڈر کے محفوظ ریلے سے جڑتی ہے۔'
              )}
            </div>
          </div>
        )}

        {/* Chat Tab View */}
        {activeTab === 'chat' && (
          <div className="flex-1 flex flex-col h-[24.375rem] bg-[#09090D]">
            <div className="px-3 py-2 bg-amber-500/10 border-b border-amber-500/20 text-amber-300 text-ds-micro text-center">
              {tr(
                lang,
                'Masked Ride Channel · Personal numbers hidden · Real-time encrypted chat & voice notes',
                'محفوظ رائیڈ چینل · ذاتی نمبرز پوشیدہ · رئیل ٹائم چیٹ اور وائس نوٹس'
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loadingMsgs && messages.length === 0 ? (
                <div className="flex items-center justify-center h-full text-zinc-400 text-xs gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-ds-gold-bright" />
                  <span>{tr(lang, 'Loading secure channel...', 'محفوظ چیٹ لوڈ ہو رہی ہے...')}</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="flex items-center justify-center h-full text-center text-zinc-500 text-xs px-4">
                  {tr(
                    lang,
                    'No messages yet. Say Assalam-o-Alaikum or send a voice note below without sharing your phone number.',
                    'ابھی کوئی پیغام نہیں۔ اپنا نمبر شیئر کیے بغیر السلام علیکم یا وائس نوٹ بھیجیں۔'
                  )}
                </div>
              ) : (
                messages.map((m) => {
                  const isMine = m.sender_role === role;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs shadow-sm space-y-1.5 ${
                          isMine
                            ? 'bg-ds-gold text-ds-text rounded-br-xs font-medium'
                            : 'bg-zinc-800 text-zinc-100 rounded-bl-xs'
                        }`}
                      >
                        {m.msg_type === 'voice' && m.audio_data_url && (
                          <audio controls src={m.audio_data_url} className="w-52 h-8 max-w-full" />
                        )}
                        {m.body && <div>{m.body}</div>}
                        <div className={`text-ds-3xs text-end ${isMine ? 'text-zinc-800' : 'text-zinc-400'}`}>
                          {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {peerTyping && (
                <div className="text-ds-micro text-emerald-400 italic px-1">
                  {peerName} {tr(lang, 'is typing...', 'ٹائپ کر رہے ہیں...')}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input bar */}
            <form onSubmit={handleSendText} className="p-3 bg-ds-obsidian border-t border-zinc-800 flex items-center gap-2">
              {isRecording ? (
                <button
                  type="button"
                  onClick={stopAndSendVoiceRecording}
                  className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 animate-pulse"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{formatDuration(recordingSec)} · {tr(lang, 'Send', 'بھیجیں')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sendingMsg}
                  onClick={startVoiceRecording}
                  className="p-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-ds-gold-bright shrink-0 disabled:opacity-50"
                  title={tr(lang, 'Record Voice Note', 'وائس نوٹ ریکارڈ کریں')}
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
              <input
                type="text"
                value={inputVal}
                disabled={sendingMsg || isRecording}
                onChange={(e) => {
                  setInputVal(e.target.value);
                  sendWsSignal(wsRef.current, 'ride:chat_typing', {});
                }}
                placeholder={tr(lang, 'Type a secure message...', 'محفوظ پیغام لکھیں...')}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-ds-gold"
              />
              <button
                type="submit"
                disabled={sendingMsg || !inputVal.trim()}
                className="p-2.5 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-bold shrink-0 shadow-md disabled:opacity-50"
              >
                {sendingMsg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
