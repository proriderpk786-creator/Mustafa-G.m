import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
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
  delivered_at?: string | null;
  read_at?: string | null;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turns:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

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
  const [callNoAnswer, setCallNoAnswer] = useState(false);
  const [showFullSop, setShowFullSop] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerBoost, setSpeakerBoost] = useState(true);
  const [pendingOffer, setPendingOffer] = useState<IncomingCallPayload | null>(incomingOffer);
  const autoStartedRef = useRef(false);
  const acceptedPendingRef = useRef(false);
  const callStateRef = useRef(callState);
  callStateRef.current = callState;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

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
  const pendingOutgoingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingOutgoingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const iceLoadedRef = useRef(false);
  const ringbackCtxRef = useRef<AudioContext | null>(null);
  const ringbackTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const readingInFlightRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(incomingOffer || awaitingCallerOffer ? 'call' : initialTab);
      setCallNoAnswer(false);
      if (incomingOffer) {
        setPendingOffer(incomingOffer);
        setCallState('incoming');
      } else if (awaitingCallerOffer) {
        setCallState('incoming');
      }
    } else {
      autoStartedRef.current = false;
      acceptedPendingRef.current = false;
      pendingOutgoingOfferRef.current = null;
      pendingOutgoingIceRef.current = [];
      setCallNoAnswer(false);
    }
  }, [isOpen, initialTab, incomingOffer, awaitingCallerOffer]);

  const stopRingbackTone = useCallback(() => {
    if (ringbackTimerRef.current) {
      window.clearInterval(ringbackTimerRef.current);
      ringbackTimerRef.current = null;
    }
    if (ringbackCtxRef.current) {
      try {
        void ringbackCtxRef.current.close();
      } catch {
        // ignore
      }
      ringbackCtxRef.current = null;
    }
  }, []);

  const unlockAudioAndPrimePlayback = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!ringbackCtxRef.current || ringbackCtxRef.current.state === 'closed') {
          ringbackCtxRef.current = new AudioCtx();
        }
        if (ringbackCtxRef.current.state === 'suspended') {
          void ringbackCtxRef.current.resume().catch(() => {});
        }
      }
    } catch {
      // ignore
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.setAttribute('playsinline', 'true');
      remoteAudioRef.current.volume = speakerBoost ? 1.0 : 0.7;
    }
  }, [speakerBoost]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'call' || callState !== 'calling') {
      stopRingbackTone();
      return;
    }

    const playPulse = () => {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!ringbackCtxRef.current || ringbackCtxRef.current.state === 'closed') {
          ringbackCtxRef.current = new AudioCtx();
        }
        const ctx = ringbackCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        if (ctx.state !== 'running') return;

        const now = ctx.currentTime;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(440, now);
        osc2.frequency.setValueAtTime(480, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.045, now + 0.04);
        gain.gain.setValueAtTime(0.045, now + 0.78);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.86);
        osc2.stop(now + 0.86);
      } catch {
        // ignore audio context restrictions
      }
    };

    playPulse();
    ringbackTimerRef.current = window.setInterval(playPulse, 2800);
    return () => {
      stopRingbackTone();
    };
  }, [activeTab, callState, isOpen, stopRingbackTone]);

  const fetchIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    if (iceLoadedRef.current) return iceServersRef.current;
    try {
      const ctrl = new AbortController();
      const timeout = window.setTimeout(() => ctrl.abort(), 1800);
      const res = await Promise.race([
        apiRequest<{ iceServers?: RTCIceServer[] }>('/api/rtc/ice-servers', { role }),
        new Promise<never>((_, reject) => {
          ctrl.signal.addEventListener('abort', () => reject(new Error('timeout')));
        }),
      ]);
      window.clearTimeout(timeout);
      if (Array.isArray(res?.iceServers) && res.iceServers.length > 0) {
        iceServersRef.current = res.iceServers;
        iceLoadedRef.current = true;
      }
    } catch {
      // keep default multi-STUN + OpenRelay TURN servers
    }
    return iceServersRef.current;
  }, [role]);

  useEffect(() => {
    if (isOpen && bookingId) {
      void fetchIceServers();
    }
  }, [bookingId, fetchIceServers, isOpen]);

  const cleanupCallMedia = useCallback(() => {
    stopRingbackTone();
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
    pendingOutgoingOfferRef.current = null;
    pendingOutgoingIceRef.current = [];
  }, [stopRingbackTone]);

  const markMessagesRead = useCallback(async () => {
    if (!bookingId || !isOpen || readingInFlightRef.current) return;
    readingInFlightRef.current = true;
    try {
      const res = await apiRequest<{ ok?: boolean; readIds?: string[]; readAt?: string }>(
        `/api/bookings/${encodeURIComponent(bookingId)}/messages/read`,
        { method: 'POST', role }
      );
      if (Array.isArray(res?.readIds) && res.readIds.length > 0 && res.readAt) {
        const readSet = new Set(res.readIds);
        const ts = res.readAt;
        setMessages((prev) =>
          prev.map((m) =>
            readSet.has(m.id)
              ? { ...m, delivered_at: m.delivered_at || ts, read_at: m.read_at || ts }
              : m
          )
        );
      }
    } catch {
      // ignore transient network errors
    } finally {
      readingInFlightRef.current = false;
    }
  }, [bookingId, isOpen, role]);

  const loadMessages = useCallback(
    async (silent = false) => {
      if (!bookingId || !isOpen) return;
      if (!silent) setLoadingMsgs(true);
      try {
        const res = await apiRequest<{ messages: RideMessageRow[] }>(
          `/api/bookings/${encodeURIComponent(bookingId)}/messages`,
          { role }
        );
        if (Array.isArray(res?.messages)) {
          setMessages(res.messages);
          const hasUnreadPeer = res.messages.some(
            (m) => m.sender_role !== role && m.sender_role !== 'system' && !m.read_at
          );
          if (hasUnreadPeer && activeTabRef.current === 'chat' && document.visibilityState !== 'hidden') {
            void markMessagesRead();
          }
        }
      } catch {
        // keep existing messages if backend offline
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    [bookingId, isOpen, markMessagesRead, role]
  );

  useEffect(() => {
    if (isOpen && bookingId) {
      void loadMessages(false);
    }
  }, [isOpen, bookingId, loadMessages]);

  useEffect(() => {
    if (!isOpen || !bookingId || activeTab !== 'chat') return;
    void markMessagesRead();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMessages(true);
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [activeTab, bookingId, isOpen, loadMessages, markMessagesRead]);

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

  const createPeerConnection = useCallback(async () => {
    cleanupCallMedia();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }

    localStreamRef.current = stream;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });

    const iceServers = await fetchIceServers();
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 4,
    });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (ev) => {
      if (remoteAudioRef.current) {
        const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.setAttribute('playsinline', 'true');
        remoteAudioRef.current.volume = speakerBoost ? 1.0 : 0.7;
        void remoteAudioRef.current.play().catch(() => {});
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const candJson = ev.candidate.toJSON();
        const ok = sendWsSignal(wsRef.current, 'call:ice', { candidate: candJson });
        if (!ok) {
          pendingOutgoingIceRef.current.push(candJson);
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        setCallState('connected');
      } else if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        setCallState('ended');
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCallState('connected');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        setCallState('ended');
      }
    };

    return pc;
  }, [cleanupCallMedia, fetchIceServers, muted, sendWsSignal, speakerBoost]);

  const wsRef = useRoleWebSocket(role, isOpen ? token : null, async (event, data) => {
    const msgBookingId = String(data?.bookingId || data?.booking_id || '');
    if (!data || msgBookingId !== bookingId) return;

    if (event === 'ride:message') {
      const incomingMsg = data as RideMessageRow;
      setMessages((prev) => (prev.some((m) => m.id === incomingMsg.id) ? prev : [...prev, incomingMsg]));
      setPeerTyping(false);
      if (
        isOpen &&
        activeTabRef.current === 'chat' &&
        document.visibilityState !== 'hidden' &&
        incomingMsg.sender_role !== role
      ) {
        void markMessagesRead();
      }
    } else if (event === 'ride:message_status') {
      const deliveredSet = new Set<string>(Array.isArray(data.deliveredIds) ? data.deliveredIds : []);
      const readSet = new Set<string>(Array.isArray(data.readIds) ? data.readIds : []);
      const deliveredAt = typeof data.deliveredAt === 'string' ? data.deliveredAt : undefined;
      const readAt = typeof data.readAt === 'string' ? data.readAt : undefined;
      if (deliveredSet.size > 0 || readSet.size > 0) {
        setMessages((prev) =>
          prev.map((m) => {
            const markDeliv = deliveredSet.has(m.id) || readSet.has(m.id);
            const markRead = readSet.has(m.id);
            if (!markDeliv && !markRead) return m;
            return {
              ...m,
              delivered_at: markDeliv ? m.delivered_at || deliveredAt || readAt || new Date().toISOString() : m.delivered_at,
              read_at: markRead ? m.read_at || readAt || new Date().toISOString() : m.read_at,
            };
          })
        );
      }
    } else if (event === 'ride:chat_typing') {
      setPeerTyping(true);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => setPeerTyping(false), 2500);
    } else if (event === 'call:offer' && data.sdp) {
      const nextOffer: IncomingCallPayload = { bookingId, sdp: data.sdp, fromRole: data.fromRole };
      if (acceptedPendingRef.current) {
        acceptedPendingRef.current = false;
        try {
          const pc = await createPeerConnection();
          await pc.setRemoteDescription(new RTCSessionDescription(nextOffer.sdp));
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
        }
      } else {
        setPendingOffer(nextOffer);
        setCallState('incoming');
        setActiveTab('call');
      }
    } else if (event === 'call:ready' && callStateRef.current === 'calling') {
      // Recipient woke up or answered from background; resend active offer immediately or generate a fresh one
      void (async () => {
        try {
          if (pcRef.current?.localDescription) {
            const sentExisting = sendWsSignal(wsRef.current, 'call:offer', {
              sdp: pcRef.current.localDescription,
            });
            if (sentExisting) pendingOutgoingOfferRef.current = null;
            return;
          }
          const pc = await createPeerConnection();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          const sent = sendWsSignal(wsRef.current, 'call:offer', { sdp: offer });
          if (!sent) pendingOutgoingOfferRef.current = offer;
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
      acceptedPendingRef.current = false;
      setCallState('ended');
      toast.info(
        event === 'call:reject'
          ? tr(lang, 'Call was declined.', 'کال مسترد کر دی گئی۔')
          : tr(lang, 'Secure call ended.', 'محفوظ کال ختم ہو گئی۔')
      );
      window.setTimeout(() => onClose(), 300);
    }
  });

  const startOutgoingCall = useCallback(async () => {
    try {
      unlockAudioAndPrimePlayback();
      setCallNoAnswer(false);
      setCallState('calling');
      // Immediately wake peer's phone via high-priority Web Push + WS ring even if their app is closed
      void apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/in-app-call`, {
        method: 'POST',
        role,
      }).catch(() => {});

      const pc = await createPeerConnection();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      pendingOutgoingOfferRef.current = offer;
      const sent = sendWsSignal(wsRef.current, 'call:offer', { sdp: offer });
      if (sent) {
        pendingOutgoingOfferRef.current = null;
      } else {
        toast.info(
          tr(
            lang,
            'Connecting secure voice line & ringing their phone — please hold.',
            'محفوظ وائس لائن جڑ رہی ہے اور گھنٹی بھیج دی گئی ہے — براہِ کرم انتظار کریں۔'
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
  }, [bookingId, cleanupCallMedia, createPeerConnection, lang, role, sendWsSignal, toast, unlockAudioAndPrimePlayback, wsRef]);

  useEffect(() => {
    if (isOpen && autoStartCall && !incomingOffer && !awaitingCallerOffer && !autoStartedRef.current && callState === 'idle') {
      autoStartedRef.current = true;
      void startOutgoingCall();
    }
  }, [autoStartCall, awaitingCallerOffer, callState, incomingOffer, isOpen, startOutgoingCall]);

  // Flush any queued WebRTC offer/ICE as soon as WebSocket finishes connecting + handle 32s no-answer timeout
  useEffect(() => {
    if (!isOpen || callState !== 'calling') return undefined;

    const flushTimer = window.setInterval(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        if (pendingOutgoingOfferRef.current) {
          const ok = sendWsSignal(ws, 'call:offer', { sdp: pendingOutgoingOfferRef.current });
          if (ok) pendingOutgoingOfferRef.current = null;
        }
        if (pendingOutgoingIceRef.current.length > 0) {
          const copy = [...pendingOutgoingIceRef.current];
          pendingOutgoingIceRef.current = [];
          for (const cand of copy) {
            if (!sendWsSignal(ws, 'call:ice', { candidate: cand })) {
              pendingOutgoingIceRef.current.push(cand);
            }
          }
        }
      }
    }, 350);

    const noAnswerTimer = window.setTimeout(() => {
      if (callStateRef.current === 'calling') {
        setCallNoAnswer(true);
        toast.info(
          tr(
            lang,
            'Call is taking longer to answer — you can Retry Call or send a Voice Note / Chat.',
            'کال کا جواب نہیں ملا — آپ دوبارہ کال ٹرائی کر سکتے ہیں یا چیٹ/وائس میسج بھیج سکتے ہیں۔'
          )
        );
      }
    }, 30000);

    return () => {
      window.clearInterval(flushTimer);
      window.clearTimeout(noAnswerTimer);
    };
  }, [callState, isOpen, lang, sendWsSignal, toast, wsRef]);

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
    unlockAudioAndPrimePlayback();
    if (!pendingOffer?.sdp) {
      acceptedPendingRef.current = true;
      setCallState('connected');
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
    acceptedPendingRef.current = false;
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

  const unreadPeerCount = messages.filter(
    (m) => m.sender_role !== role && m.sender_role !== 'system' && !m.read_at
  ).length;

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[9996] w-full h-[100dvh] bg-ds-obsidian flex flex-col overflow-hidden"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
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
            {activeTab !== 'chat' && unreadPeerCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-black leading-none">
                {unreadPeerCount}
              </span>
            )}
          </button>
        </div>

        {/* Call Tab View */}
        {activeTab === 'call' && (
          <div className="flex-1 px-6 pt-7 pb-[max(1.75rem,env(safe-area-inset-bottom))] flex flex-col justify-between bg-gradient-to-b from-ds-obsidian via-[#121318] to-ds-obsidian-soft overflow-y-auto">
            {/* Top profile & call status section (positioned higher for thumb comfort) */}
            <div className="flex flex-col items-center text-center pt-2">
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

              <div className="mt-5 space-y-1">
                <h3 className="font-display text-xl font-bold text-white">{peerName}</h3>
                <p className="text-xs text-zinc-400">{peerRoleLabel}</p>
                <p className="text-xs font-mono text-emerald-400 pt-2">
                  {callState === 'idle' && tr(lang, 'Ready for Masked Audio Call', 'محفوظ کال کے لیے تیار')}
                  {callState === 'calling' &&
                    (callNoAnswer
                      ? tr(lang, 'No Answer Yet — Ringing / Retry or Message', 'ابھی جواب نہیں ملا — دوبارہ ٹرائی کریں یا چیٹ کریں')
                      : tr(lang, 'Ringing via Encrypted Proxy...', 'انکرپٹڈ پراکسی کے ذریعے کال جا رہی ہے...'))}
                  {callState === 'incoming' && tr(lang, 'Incoming Masked Platform Call', 'پلیٹ فارم سے محفوظ کال آ رہی ہے')}
                  {callState === 'connected' && `${tr(lang, 'Connected', 'منسلک')} · ${formatDuration(callSeconds)}`}
                  {callState === 'ended' && tr(lang, 'Call Ended', 'کال ختم ہو گئی')}
                </p>
              </div>

              {/* Bilingual Compliance & Payment SOP Warning */}
              <div className="mt-4 w-full max-w-sm rounded-2xl border border-amber-400/35 bg-amber-500/12 px-3.5 py-2.5 text-left space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {role === 'passenger'
                        ? tr(lang, 'PRO RIDER Passenger Safety & Payment Rule', 'مسافر کے لیے حفاظتی و ادائیگی انتباہ')
                        : tr(lang, 'PRO RIDER Captain SOP & Commission', 'کیپٹن ہدایت و کمیشن پالیسی')}
                    </span>
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-amber-100/95">
                  {role === 'passenger'
                    ? tr(
                        lang,
                        'Do not travel directly with any driver until allowed by PRO RIDER AI. Always pay strictly via the official app payment schedule — PRO RIDER is not responsible for direct off-app payments or deals.',
                        'انتباہ: جب تک ایپلیکیشن آپ کو اجازت نہ دے آپ ڈرائیور کے ساتھ براہِ راست نہیں جا سکتے۔ پیمنٹ صرف ایپ کے سرکاری شیڈول کے مطابق کریں — براہِ راست لین دین کی ذمہ داری کمپنی پر نہیں ہوگی۔'
                      )
                    : tr(
                        lang,
                        'All deals must stay strictly inside PRO RIDER AI — direct dealing is prohibited. Monthly packages carry 10% commission (e.g. Rs. 20,000 = Rs. 2,000 wallet balance; Rs. 30,000 = Rs. 3,000). Instant rides are FREE (0%).',
                        'تمام ڈیلنگ صرف PRO RIDER AI ایپ کے ذریعے کریں؛ براہِ راست ڈیل ممنوع ہے۔ ماہانہ پیکج پر 10% کمیشن ہے (مثال: 20,000 رائیڈ = 2,000 بیلنس؛ 30,000 رائیڈ = 3,000 بیلنس) — فوری رائیڈز مفت (0%) ہیں۔'
                      )}
                </p>
              </div>

              {(callState === 'calling' && callNoAnswer) && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startOutgoingCall()}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold"
                  >
                    {tr(lang, 'Retry Ring', 'دوبارہ کال کریں')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      endOrDeclineCall();
                      setActiveTab('chat');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-ds-gold text-ds-text text-[11px] font-extrabold"
                  >
                    {tr(lang, 'Switch to Voice Note / Chat', 'وائس نوٹ / چیٹ پر جائیں')}
                  </button>
                </div>
              )}

              {directPhoneNumber && (
                <a
                  href={`tel:${directPhoneNumber}`}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 border border-ds-gold/50 text-ds-gold-bright text-xs font-extrabold transition-colors"
                >
                  <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, `Call Personal Number (${directPhoneNumber})`, `ذاتی نمبر پر کال کریں (${directPhoneNumber})`)}</span>
                </a>
              )}
            </div>

            {/* Bottom Privacy Shield text centered directly above balanced large buttons */}
            <div className="flex flex-col items-center gap-5 pt-4">
              <div className="text-ds-micro text-zinc-400 text-center max-w-xs leading-relaxed">
                {tr(
                  lang,
                  'Privacy Shield Active: Personal phone numbers stay completely hidden. Audio connects directly through PRO RIDER secure ride relay.',
                  'پرائیویسی شیلڈ فعال: ذاتی فون نمبر مکمل پوشیدہ رہتے ہیں۔ کال براہِ راست پرو رائیڈر کے محفوظ ریلے سے جڑتی ہے۔'
                )}
              </div>

              <div
                className={`flex items-center justify-center ${
                  callState === 'incoming' ? 'gap-4 sm:gap-6' : 'gap-6'
                }`}
              >
                <button
                  type="button"
                  onClick={toggleMute}
                  className={`w-16 h-16 rounded-full flex items-center justify-center border transition-all active:scale-95 ${
                    muted ? 'bg-red-500/20 border-red-500 text-red-400' : 'bg-zinc-800 border-zinc-700 text-white hover:bg-zinc-700'
                  }`}
                  title={tr(lang, 'Mute Microphone', 'مائیک بند کریں')}
                >
                  {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                </button>

                {callState === 'incoming' ? (
                  <>
                    <button
                      type="button"
                      onClick={answerIncomingCall}
                      className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-600/30 transition-transform active:scale-95"
                      title={tr(lang, 'Answer Call', 'کال اٹھائیں')}
                    >
                      <Phone className="w-6 h-6" />
                    </button>
                    <button
                      type="button"
                      onClick={endOrDeclineCall}
                      className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg shadow-red-600/30 transition-transform active:scale-95"
                      title={tr(lang, 'Decline', 'مسترد کریں')}
                    >
                      <PhoneOff className="w-6 h-6" />
                    </button>
                  </>
                ) : callState === 'calling' || callState === 'connected' ? (
                  <button
                    type="button"
                    onClick={endOrDeclineCall}
                    className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg shadow-red-600/30 transition-transform active:scale-95"
                    title={tr(lang, 'End Call', 'کال بند کریں')}
                  >
                    <PhoneOff className="w-6 h-6" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startOutgoingCall}
                    className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-600/30 transition-transform active:scale-95"
                    title={tr(lang, 'Start Masked Call', 'محفوظ کال شروع کریں')}
                  >
                    <Phone className="w-6 h-6" />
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
                  className={`w-16 h-16 rounded-full flex items-center justify-center border transition-all active:scale-95 ${
                    speakerBoost ? 'bg-ds-gold text-ds-text border-ds-gold-bright' : 'bg-zinc-800 border-zinc-700 text-white hover:bg-zinc-700'
                  }`}
                  title={tr(lang, 'Speaker Volume', 'اسپیکر والیوم')}
                >
                  <Volume2 className="w-6 h-6" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Chat Tab View */}
        {activeTab === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#09090D]">
            <div className="px-3 py-2 bg-amber-500/12 border-b border-amber-500/25 text-amber-200 text-ds-micro shrink-0 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {role === 'passenger'
                      ? tr(
                          lang,
                          'App-Only Payment & Travel Rule (Read Carefully)',
                          'انتباہ: صرف ایپ کے ذریعے سفر اور پیمنٹ کریں'
                        )
                      : tr(
                          lang,
                          'App-Only Deal SOP · Monthly 10% · Instant FREE (0%)',
                          'ایپ ڈیل پالیسی · ماہانہ 10% کمیشن · فوری رائیڈ مفت'
                        )}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowFullSop((v) => !v)}
                  className="px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-200 text-[10px] font-bold shrink-0"
                >
                  {showFullSop ? tr(lang, 'Hide', 'بند') : tr(lang, 'Details', 'تفصیل')}
                </button>
              </div>
              <p className="text-[11px] leading-snug text-amber-100/95">
                {role === 'passenger'
                  ? tr(
                      lang,
                      'Do not travel directly until PRO RIDER allows it. Pay only via the official app schedule — PRO RIDER is not responsible for direct deals.',
                      'جب تک ایپلیکیشن اجازت نہ دے براہِ راست سفر نہ کریں۔ پیمنٹ صرف ایپ شیڈول کے مطابق کریں — براہِ راست ڈیل کی ذمہ داری کمپنی پر نہیں ہوگی۔'
                    )
                  : tr(
                      lang,
                      'Do not strike direct off-app deals. Monthly 10% commission (Rs. 20k = 2k; Rs. 30k = 3k wallet). Instant rides FREE (0%).',
                      'مسافر سے براہِ راست ڈیل منع ہے۔ ماہانہ پیکج پر 10% کمیشن (20,000 = 2,000 بیلنس؛ 30,000 = 3,000 بیلنس)؛ فوری رائیڈز مفت (0%) ہیں۔'
                    )}
              </p>
              {showFullSop && (
                <p className="text-[10.5px] leading-snug text-zinc-200 border-t border-amber-400/20 pt-1">
                  {role === 'passenger'
                    ? 'مسافر انتباہ: براہِ راست ڈرائیور کو کیش/ایڈوانس یا ایپ سے ہٹ کر رائیڈ لینے کی صورت میں کمپنی ذمہ دار نہیں ہوگی۔ پیمنٹ اور سفر مکمل طور پر ایپ شیڈول کے پابند ہیں۔'
                    : 'Captain SOP: All rides, seats, and fares remain bound to PRO RIDER AI records. Keep at least 10% commission balance in your Pro Wallet for monthly packages (e.g., Rs. 2,000 for Rs. 20,000 package; Rs. 3,000 for Rs. 30,000 package).'}
                </p>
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
                        <div
                          className={`text-ds-3xs flex items-center justify-end gap-1 ${
                            isMine ? 'text-zinc-800' : 'text-zinc-400'
                          }`}
                        >
                          <span>
                            {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          {isMine && (
                            m.read_at ? (
                              <span
                                className="inline-flex items-center justify-center rounded-full bg-white/85 px-1 py-[1px] shadow-2xs"
                                title={tr(lang, 'Read', 'پڑھا گیا')}
                              >
                                <CheckCheck
                                  className="w-3.5 h-3.5 text-[#0284C7] stroke-[2.6] inline-block shrink-0"
                                  aria-label={tr(lang, 'Read', 'پڑھا گیا')}
                                />
                              </span>
                            ) : m.delivered_at ? (
                              <CheckCheck
                                className="w-3.5 h-3.5 text-zinc-700/85 stroke-[2.2] inline-block shrink-0"
                                aria-label={tr(lang, 'Delivered', 'پہنچ گیا')}
                              />
                            ) : (
                              <Check
                                className="w-3.5 h-3.5 text-zinc-700/75 stroke-[2.2] inline-block shrink-0"
                                aria-label={tr(lang, 'Sent', 'بھیج دیا گیا')}
                              />
                            )
                          )}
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
            <form onSubmit={handleSendText} className="p-3 bg-ds-obsidian border-t border-zinc-800 flex items-center gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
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
