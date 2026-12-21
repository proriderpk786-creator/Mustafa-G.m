import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Compass,
  ExternalLink,
  Globe,
  History,
  Loader2,
  MapPin,
  MessageSquare,
  Mic,
  PhoneOff,
  Radio,
  Send,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useFirebase, type GroundedPlace, type GroundedSource } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import { apiRequest, isNotFoundOrOfflineError } from '../utils/api';
import { useInAppBackHandler } from '../utils/inAppHistory';
import type { LiveToolCallPayload, LiveToolExecutor } from '../utils/voiceAgentActions';
import { VoiceTranscribeButton } from './VoiceTranscribeButton';

type CopilotPersona = 'passenger' | 'partner' | 'general' | 'admin';
type CopilotTab = 'chat' | 'voice';
type GroundingTool = 'chat' | 'maps' | 'search';
type ReasoningDepth = 'fast' | 'general' | 'deep';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  mode: 'fast' | 'general' | 'deep' | 'maps' | 'search' | 'voice';
  places?: GroundedPlace[];
  sources?: GroundedSource[];
  executedActions?: string[];
  hasPreparedRide?: boolean;
}

interface ProRiderAiCopilotProps {
  persona: CopilotPersona;
  lang: Language;
  currentCoords?: { lat: number; lng: number } | null;
  showFloatingOnMobile?: boolean;
  onExecuteLiveTool?: LiveToolExecutor;
  liveDispatchAlert?: { id: string; text: string } | null;
  liveContextSummary?: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function downsampleTo16kInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetRate;
  const newLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(newLen);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

const CLIENT_DEVA_RE = /[\u0900-\u097F]/;
const CLIENT_DEVA_MAP: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h',
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', '।': '. ', '॥': '. ',
};

const CLIENT_HINDI_URDU_REPLACEMENTS: Array<[RegExp, string]> = [
  [/جانکاریاں/g, 'معلومات'],
  [/جانکاری/g, 'معلومات'],
  [/سہایتا/g, 'مدد'],
  [/کرپیا|کروپیہ/g, 'براہِ کرم'],
  [/سمسیائیں/g, 'مسائل'],
  [/سمسیا/g, 'مسئلہ'],
  [/انوسار/g, 'مطابق'],
  [/سمپرک/g, 'رابطہ'],
  [/سویدھائیں|سویدھاؤں/g, 'سہولیات'],
  [/سویدھا/g, 'سہولت'],
  [/(?:گھوڑی|گھوری|گوری|غوری)\s*(?:ٹاؤن|ٹاون|ٹاؤ?ن)/g, 'غوری ٹاؤن'],
  [/\bgh[ao]u?ri\s*town\b/gi, 'Ghauri Town'],
  [/برما\s*(?:ٹاؤن|ٹاون|ٹاؤ?ن)/g, 'برما ٹاؤن'],
];

function sanitizeNoDevanagariClient(text: string): string {
  if (!text) return text;
  let result = text;
  if (CLIENT_DEVA_RE.test(result)) {
    let out = '';
    for (let i = 0; i < result.length; i++) {
      const ch = result[i];
      const code = ch.charCodeAt(0);
      if (code < 0x0900 || code > 0x097f) {
        out += ch;
        continue;
      }
      if (ch === '्' || ch === '़') continue;
      out += CLIENT_DEVA_MAP[ch] || '';
    }
    result = out.replace(/[\u0900-\u097F]/g, '').replace(/\s{2,}/g, ' ');
  }
  for (const [pattern, replacement] of CLIENT_HINDI_URDU_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export const ProRiderAiCopilot: React.FC<ProRiderAiCopilotProps> = ({
  persona,
  lang,
  currentCoords,
  showFloatingOnMobile = false,
  onExecuteLiveTool,
  liveDispatchAlert = null,
  liveContextSummary = '',
}) => {
  const { firebaseUser, aiThreads, createAiThread, saveAiMessage, fetchThreadMessages } = useFirebase();
  const { isDark, uiControls } = useTheme();
  const isAiEnabledForPersona =
    persona === 'admin'
      ? true
      : uiControls.aiAssistantEnabled &&
        (persona === 'passenger'
          ? uiControls.aiPassengerEnabled
          : persona === 'partner'
          ? uiControls.aiPartnerEnabled
          : true);
  const onExecuteLiveToolRef = useRef<LiveToolExecutor | undefined>(onExecuteLiveTool);
  onExecuteLiveToolRef.current = onExecuteLiveTool;
  const liveContextSummaryRef = useRef<string>(liveContextSummary);
  liveContextSummaryRef.current = liveContextSummary;
  const lastSentContextRef = useRef<string>('');
  const lastReadToolCacheRef = useRef<{ name: string; ts: number; data: Record<string, unknown> } | null>(null);
  const sentDispatchAlertIdsRef = useRef<Set<string>>(new Set());

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<CopilotTab>('chat');
  const [toolMode, setToolMode] = useState<GroundingTool>('chat');
  const [depth, setDepth] = useState<ReasoningDepth>('general');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [showThreads, setShowThreads] = useState(false);

  const getWelcomeText = (l: Language) => {
    if (persona === 'admin') {
      return tr(
        l,
        'Assalam-o-Alaikum GM Sahib! Welcome to PRO RIDER AI Admin Control Center. How can I help you manage dispatches, partners, and live operations today?',
        'السلام علیکم جی ایم صاحب! پرو رائیڈر اے آئی ایڈمن کنٹرول سینٹر میں خوش آمدید۔ آج ہم آپ کی کیا مدد کر سکتے ہیں؟'
      );
    }
    if (persona === 'partner') {
      return tr(
        l,
        'Assalam-o-Alaikum Pro Partner! Welcome to PRO RIDER AI. How can we help you today with your rides and earnings?',
        'السلام علیکم پرو پارٹنر! پرو رائیڈر اے آئی میں خوش آمدید۔ آج ہم آپ کی رائیڈز اور کمائی میں کیا مدد کر سکتے ہیں؟'
      );
    }
    if (persona === 'passenger') {
      return tr(
        l,
        'Assalam-o-Alaikum! Welcome to PRO RIDER AI. How can we help you book your ride today?',
        'السلام علیکم! پرو رائیڈر اے آئی میں خوش آمدید۔ آج ہم آپ کی سواری بُک کرنے میں کیا مدد کر سکتے ہیں؟'
      );
    }
    return tr(
      l,
      'Welcome to PRO RIDER AI! How can we help you today? Ask me about tariffs, booking, or partner registration.',
      'پرو رائیڈر اے آئی میں خوش آمدید! آج ہم آپ کی کیا مدد کر سکتے ہیں؟'
    );
  };

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      sender: 'assistant',
      text: getWelcomeText(lang),
      mode: 'general',
    },
  ]);

  useEffect(() => {
    setMessages((prev) =>
      prev.map((m) => (m.id === 'welcome-msg' ? { ...m, text: getWelcomeText(lang) } : m))
    );
  }, [lang, persona]);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Live Voice API State
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceCaptions, setVoiceCaptions] = useState<
    Array<{ id: string; speaker: 'You' | 'PRO RIDER AI' | 'Action'; text: string }>
  >([]);
  const liveWsRef = useRef<WebSocket | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const voiceConnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('prorider-live-voice-state', { detail: { state: voiceState } }));
  }, [voiceState]);

  useEffect(() => {
    if (
      voiceState !== 'live' ||
      !liveDispatchAlert?.id ||
      !liveDispatchAlert?.text ||
      sentDispatchAlertIdsRef.current.has(liveDispatchAlert.id)
    ) {
      return;
    }
    const ws = liveWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    sentDispatchAlertIdsRef.current.add(liveDispatchAlert.id);
    ws.send(JSON.stringify({ type: 'dispatchAlert', text: liveDispatchAlert.text }));
  }, [voiceState, liveDispatchAlert?.id, liveDispatchAlert?.text]);

  useEffect(() => {
    const summary = (liveContextSummary || '').trim();
    if (voiceState !== 'live' || !summary || summary === lastSentContextRef.current) return;
    const ws = liveWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    lastSentContextRef.current = summary;
    ws.send(JSON.stringify({ type: 'contextUpdate', systemInstruction: summary }));
  }, [voiceState, liveContextSummary]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open, activeTab]);

  useEffect(() => {
    if (!isAiEnabledForPersona) {
      stopLiveVoice();
      setOpen(false);
    }
  }, [isAiEnabledForPersona]);

  useInAppBackHandler(open, () => {
    setOpen(false);
  });

  const startLiveVoiceRef = useRef<() => Promise<void> | void>(() => {});

  useEffect(() => {
    const onOpen = (ev: Event) => {
      if (!isAiEnabledForPersona) return;
      const desiredTab = (ev as CustomEvent<{ tab?: CopilotTab }>)?.detail?.tab;
      if (desiredTab === 'voice' || desiredTab === 'chat') {
        setActiveTab(desiredTab);
      }
      setOpen(true);
    };
    const onToggleVoice = () => {
      if (isAiEnabledForPersona) void startLiveVoiceRef.current();
    };
    window.addEventListener('open-prorider-ai-copilot', onOpen as EventListener);
    window.addEventListener('toggle-prorider-live-voice', onToggleVoice);
    return () => {
      window.removeEventListener('open-prorider-ai-copilot', onOpen as EventListener);
      window.removeEventListener('toggle-prorider-live-voice', onToggleVoice);
    };
  }, [isAiEnabledForPersona]);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current = [];
    if (playCtxRef.current) {
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  };

  const enqueuePcm24kAudio = (base64Pcm: string) => {
    if (!playCtxRef.current) {
      playCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    }
    const ctx = playCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const bytes = base64ToUint8Array(base64Pcm);
    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }
    const audioBuf = ctx.createBuffer(1, float32.length, 24000);
    audioBuf.copyToChannel(float32, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + audioBuf.duration;
    activeSourcesRef.current.push(src);
    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
    };
  };

  const clearVoiceConnectTimer = () => {
    if (voiceConnectTimerRef.current !== null) {
      window.clearTimeout(voiceConnectTimerRef.current);
      voiceConnectTimerRef.current = null;
    }
  };

  const stopLiveVoice = () => {
    clearVoiceConnectTimer();
    stopPlaybackQueue();
    processorRef.current?.disconnect();
    processorRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (micCtxRef.current && micCtxRef.current.state !== 'closed') {
      void micCtxRef.current.close();
    }
    micCtxRef.current = null;
    if (liveWsRef.current) {
      try {
        liveWsRef.current.close();
      } catch {
        // ignore
      }
      liveWsRef.current = null;
    }
    setVoiceState('idle');
  };

  useEffect(() => {
    return () => {
      stopLiveVoice();
      if (playCtxRef.current && playCtxRef.current.state !== 'closed') {
        void playCtxRef.current.close();
      }
    };
  }, []);

  const startLiveVoice = async () => {
    if (voiceState === 'live' || voiceState === 'connecting') {
      stopLiveVoice();
      return;
    }
    setVoiceError(null);
    setVoiceState('connecting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is unavailable in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      if (!playCtxRef.current || playCtxRef.current.state === 'closed') {
        playCtxRef.current = new AudioContext({ sampleRate: 24000 });
      }
      nextStartTimeRef.current = playCtxRef.current.currentTime;

      const customBase =
        (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) || '';
      let wsHost = window.location.host;
      let proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      if (customBase) {
        try {
          const parsedUrl = new URL(customBase);
          wsHost = parsedUrl.host;
          proto = parsedUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        } catch {
          // fallback to current host
        }
      }
      const ws = new WebSocket(`${proto}//${wsHost}/live?persona=${persona}&lang=${lang}`);
      liveWsRef.current = ws;

      clearVoiceConnectTimer();
      voiceConnectTimerRef.current = window.setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          setVoiceError(
            tr(
              lang,
              'Live Voice connection timed out. Please tap again to reconnect.',
              'لائیو وائس کنیکٹ ہونے میں وقت لگ رہا ہے — براہِ کرم دوبارہ ٹیپ کریں۔'
            )
          );
          stopLiveVoice();
        }
      }, 10000);

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            status?: string;
            calls?: LiveToolCallPayload[];
          };
          if (msg.type === 'ready') {
            clearVoiceConnectTimer();
            setVoiceState('live');
            const initialSummary = (liveContextSummaryRef.current || '').trim();
            if (initialSummary) {
              lastSentContextRef.current = initialSummary;
              ws.send(JSON.stringify({ type: 'contextUpdate', systemInstruction: initialSummary }));
            }
            const hasPendingDispatchAlert = Boolean(
              liveDispatchAlert?.id &&
                liveDispatchAlert?.text &&
                !sentDispatchAlertIdsRef.current.has(liveDispatchAlert.id)
            );
            if (hasPendingDispatchAlert && liveDispatchAlert?.id && liveDispatchAlert?.text) {
              sentDispatchAlertIdsRef.current.add(liveDispatchAlert.id);
              ws.send(JSON.stringify({ type: 'dispatchAlert', text: liveDispatchAlert.text }));
            } else {
              const greetInstruction =
                lang === 'ur'
                  ? persona === 'partner'
                    ? 'ابھی فوراً ایک مختصر اور خوش اخلاق سلام کے ساتھ آغاز کریں: "السلام علیکم! پرو رائیڈر میں خوش آمدید، میں آپ کی کیا مدد کر سکتا ہوں؟" پھر فوراً سنیں۔'
                    : 'ابھی فوراً ایک مختصر اور خوش اخلاق سلام کے ساتھ آغاز کریں: "السلام علیکم! پرو رائیڈر میں خوش آمدید، بتائیں میں آپ کی کیا مدد کر سکتا ہوں؟" پھر فوراً سنیں۔'
                  : 'Greet the user immediately right now in a warm, natural voice before they speak: "Welcome to PRO RIDER! How can I help you today?" (or in Urdu if preferred), and then listen for their reply.';
              ws.send(JSON.stringify({ type: 'text', text: greetInstruction }));
            }
          } else if (msg.type === 'audio' && msg.data) {
            enqueuePcm24kAudio(msg.data);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'toolCall' && Array.isArray(msg.calls)) {
            void (async () => {
              for (const call of msg.calls || []) {
                const fnName = String(call?.name || '').trim();
                if (!fnName) continue;
                const isReadTool = fnName === 'get_passenger_context' || fnName === 'get_driver_context';
                let response: Record<string, unknown> = { ok: false, error: 'Action handler unavailable' };

                if (
                  isReadTool &&
                  lastReadToolCacheRef.current?.name === fnName &&
                  Date.now() - lastReadToolCacheRef.current.ts < 4000
                ) {
                  response = {
                    ...lastReadToolCacheRef.current.data,
                    _deduped: true,
                    instruction: 'Context already loaded. Answer the user directly now without calling this read tool again.',
                  };
                } else {
                  setVoiceCaptions((prev) => [
                    ...prev.slice(-14),
                    {
                      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      speaker: 'Action',
                      text: fnName.replace(/_/g, ' '),
                    },
                  ]);
                  try {
                    if (onExecuteLiveToolRef.current) {
                      response = await Promise.race([
                        onExecuteLiveToolRef.current(fnName, call.args || {}),
                        new Promise<Record<string, unknown>>((resolve) =>
                          window.setTimeout(
                            () =>
                              resolve({
                                ok: false,
                                timedOut: true,
                                modelGuidance:
                                  'Location/action took too long. Calmly ask the passenger once for their pickup sector and destination landmark.',
                              }),
                            10000
                          )
                        ),
                      ]);
                      if (isReadTool) {
                        lastReadToolCacheRef.current = { name: fnName, ts: Date.now(), data: response };
                      }
                      const shouldRevealUi = [
                        'prepare_passenger_ride',
                        'confirm_create_booking',
                        'click_ui_action',
                        'navigate_passenger_screen',
                        'set_driver_online_status',
                        'navigate_partner_screen',
                        'accept_ride_request',
                        'update_trip_stage',
                        'schedule_driver_route',
                        'manage_driver_route',
                        'open_ride_details',
                      ].includes(fnName);
                      if (shouldRevealUi && response?.ok) {
                        setOpen(false);
                      }
                    }
                  } catch (toolErr: any) {
                    response = { ok: false, error: toolErr?.message || 'Tool execution error' };
                  }
                }
                if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
                  liveWsRef.current.send(
                    JSON.stringify({
                      type: 'toolResponse',
                      id: call.id,
                      name: fnName,
                      response,
                    })
                  );
                }
              }
            })();
          } else if (msg.type === 'inputTranscript' && msg.text) {
            const cleanText = sanitizeNoDevanagariClient(msg.text);
            if (!cleanText) return;
            setVoiceCaptions((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === 'You') {
                return [...prev.slice(0, -1), { ...last, text: `${last.text}${cleanText}` }];
              }
              return [...prev.slice(-14), { id: `u_${Date.now()}`, speaker: 'You', text: cleanText }];
            });
          } else if (msg.type === 'outputTranscript' && msg.text) {
            const cleanText = sanitizeNoDevanagariClient(msg.text);
            if (!cleanText) return;
            setVoiceCaptions((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === 'PRO RIDER AI') {
                return [...prev.slice(0, -1), { ...last, text: `${last.text}${cleanText}` }];
              }
              return [...prev.slice(-14), { id: `a_${Date.now()}`, speaker: 'PRO RIDER AI', text: cleanText }];
            });
          } else if (msg.type === 'error') {
            clearVoiceConnectTimer();
            const rawErr = String(msg.message || '');
            const isKeyErr = /api_key|api key|403|permission|unauthenticated|missing/i.test(rawErr);
            setVoiceError(
              isKeyErr
                ? tr(
                    lang,
                    'AI Voice requires a valid server GEMINI_API_KEY. Please verify your Railway environment variables.',
                    'لائیو وائس کے لیے سرور پر درست GEMINI_API_KEY ضروری ہے۔ براہِ کرم Railway سیٹنگ چیک کریں۔'
                  )
                : rawErr || 'Voice stream interrupted.'
            );
            setVoiceState('error');
          } else if (msg.type === 'closed') {
            stopLiveVoice();
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        setVoiceError(
          tr(
            lang,
            'Live Voice server is unavailable in this environment. Please use AI Chat or Voice Input.',
            'اس وقت لائیو وائس سرور دستیاب نہیں ہے۔ براہِ کرم اے آئی چیٹ یا مائیک ٹائپنگ استعمال کریں۔'
          )
        );
        stopLiveVoice();
      };

      ws.onclose = () => {
        clearVoiceConnectTimer();
        stopPlaybackQueue();
        processorRef.current?.disconnect();
        processorRef.current = null;
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        if (micCtxRef.current && micCtxRef.current.state !== 'closed') {
          void micCtxRef.current.close();
        }
        micCtxRef.current = null;
        liveWsRef.current = null;
        setVoiceState((prev) => (prev === 'error' ? 'error' : 'idle'));
      };

      const micCtx = new AudioContext();
      micCtxRef.current = micCtx;
      const source = micCtx.createMediaStreamSource(stream);
      const processor = micCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const channelData = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16kInt16(channelData, micCtx.sampleRate);
        ws.send(JSON.stringify({ type: 'audio', data: arrayBufferToBase64(pcm16.buffer as ArrayBuffer) }));
      };

      source.connect(processor);
      processor.connect(micCtx.destination);
    } catch (err: any) {
      setVoiceError(err?.message || 'Could not start microphone stream.');
      stopLiveVoice();
    }
  };
  startLiveVoiceRef.current = startLiveVoice;

  const handleLoadThread = async (threadId: string) => {
    setActiveThreadId(threadId);
    setShowThreads(false);
    try {
      const cloudMsgs = await fetchThreadMessages(threadId);
      if (cloudMsgs.length > 0) {
        setMessages(
          cloudMsgs.map((m) => ({
            id: m.id,
            sender: m.sender,
            text: m.text,
            mode: m.mode,
            places: m.places,
            sources: m.sources,
          }))
        );
      }
    } catch (err: any) {
      setChatError(err?.message || 'Unable to load cloud conversation');
    }
  };

  const handleSendChat = async (
    e?: React.FormEvent,
    overridePrompt?: string,
    overrideTool?: GroundingTool
  ) => {
    e?.preventDefault();
    const prompt = (overridePrompt ?? input).trim();
    if (!prompt || sending) return;

    const effectiveTool = overrideTool ?? toolMode;
    setChatError(null);
    if (!overridePrompt) setInput('');

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      sender: 'user',
      text: prompt,
      mode: effectiveTool === 'chat' ? depth : effectiveTool,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setSending(true);

    try {
      let threadId = activeThreadId;
      if (firebaseUser?.emailVerified && !threadId) {
        threadId = await createAiThread(persona === 'admin' ? 'general' : persona, depth, prompt);
        if (threadId) setActiveThreadId(threadId);
      }
      if (threadId) {
        void saveAiMessage(threadId, {
          sender: 'user',
          text: prompt,
          mode: userMsg.mode,
        }).catch(() => {});
      }

      let replyText = '';
      let replyPlaces: GroundedPlace[] | undefined;
      let replySources: GroundedSource[] | undefined;
      const executedActions: string[] = [];
      let hasPreparedRide = false;
      let shouldClosePanel = false;
      const replyMode: ChatMessage['mode'] = effectiveTool === 'chat' ? depth : effectiveTool;

      if (effectiveTool === 'maps') {
        let resolvedCoords = currentCoords;
        if (!resolvedCoords) {
          try {
            const rawGps =
              sessionStorage.getItem('pr_last_gps_coords') || localStorage.getItem('pr_last_gps_coords');
            if (rawGps) {
              const parsedGps = JSON.parse(rawGps) as { lat?: number; lng?: number };
              if (Number.isFinite(parsedGps?.lat) && Number.isFinite(parsedGps?.lng)) {
                resolvedCoords = { lat: Number(parsedGps.lat), lng: Number(parsedGps.lng) };
              }
            }
          } catch {
            // ignore
          }
        }
        const res = await apiRequest<{ text: string; places: GroundedPlace[] }>('/api/ai/maps-grounding', {
          method: 'POST',
          body: {
            query: prompt,
            lat: resolvedCoords?.lat,
            lng: resolvedCoords?.lng,
            lang,
          },
        });
        replyText = res.text || 'Here are verified Google Maps locations matching your query:';
        replyPlaces = res.places;
      } else if (effectiveTool === 'search') {
        const res = await apiRequest<{ text: string; sources: GroundedSource[] }>('/api/ai/search-grounding', {
          method: 'POST',
          body: { query: prompt, lang },
        });
        replyText = res.text || 'Here is what Google Search found:';
        replySources = res.sources;
      } else {
        const chatHistoryPayload = nextHistory
          .filter((m) => m.id !== 'welcome-msg')
          .slice(-10)
          .map((m) => ({
            role: m.sender === 'user' ? ('user' as const) : ('model' as const),
            text: m.text,
          }));

        let chatRes = await apiRequest<{
          text: string;
          toolCalls?: LiveToolCallPayload[];
          previousModelContent?: any;
        }>('/api/ai/chat', {
          method: 'POST',
          timeoutMs: 22000,
          body: {
            message: prompt,
            depth,
            persona: persona === 'admin' ? 'general' : persona,
            lang,
            clientContext: liveContextSummaryRef.current || undefined,
            history: chatHistoryPayload,
          },
        });

        let loopRound = 0;
        const seenReadTools = new Set<string>();
        let lastToolResponses: Array<{ id?: string; name: string; response: Record<string, unknown> }> = [];
        while (
          Array.isArray(chatRes.toolCalls) &&
          chatRes.toolCalls.length > 0 &&
          onExecuteLiveToolRef.current &&
          loopRound < 3
        ) {
          loopRound += 1;
          const toolResponses: Array<{ id?: string; name: string; response: Record<string, unknown> }> = [];
          for (const call of chatRes.toolCalls) {
            const fnName = String(call?.name || '').trim();
            if (!fnName) continue;
            const isReadTool = fnName === 'get_driver_context' || fnName === 'get_passenger_context';
            let toolResult: Record<string, unknown> = { ok: false, error: 'Tool unavailable' };
            if (isReadTool && seenReadTools.has(fnName) && lastReadToolCacheRef.current?.name === fnName) {
              toolResult = {
                ...lastReadToolCacheRef.current.data,
                instruction: 'Already retrieved context. Respond to the user now in text without repeating this tool.',
              };
            } else {
              try {
                toolResult = await Promise.race([
                  onExecuteLiveToolRef.current(fnName, call.args || {}),
                  new Promise<Record<string, unknown>>((resolve) =>
                    window.setTimeout(
                      () =>
                        resolve({
                          ok: false,
                          timedOut: true,
                          error: 'Location lookup took too long. Ask passenger for pickup/dropoff sector.',
                        }),
                      10000
                    )
                  ),
                ]);
                if (isReadTool) {
                  seenReadTools.add(fnName);
                  lastReadToolCacheRef.current = { name: fnName, ts: Date.now(), data: toolResult };
                }
              } catch (toolErr: any) {
                toolResult = { ok: false, error: toolErr?.message || 'Unable to update screen right now.' };
              }
            }
            executedActions.push(fnName.replace(/_/g, ' '));
            if (fnName === 'prepare_passenger_ride' && toolResult?.ok) {
              hasPreparedRide = true;
              if (toolResult.autoSubmitted || call.args?.autoSubmit) {
                shouldClosePanel = true;
              }
            }
            if (
              [
                'confirm_create_booking',
                'navigate_passenger_screen',
                'click_ui_action',
                'set_driver_online_status',
                'navigate_partner_screen',
                'accept_ride_request',
                'update_trip_stage',
                'schedule_driver_route',
                'manage_driver_route',
                'open_ride_details',
              ].includes(fnName) &&
              toolResult?.ok
            ) {
              shouldClosePanel = true;
            }
            toolResponses.push({
              id: call.id,
              name: fnName,
              response: toolResult,
            });
          }
          lastToolResponses = toolResponses;

          if (chatRes.previousModelContent && toolResponses.length > 0) {
            try {
              chatRes = await apiRequest<{
                text: string;
                toolCalls?: LiveToolCallPayload[];
                previousModelContent?: any;
              }>('/api/ai/chat', {
                method: 'POST',
                timeoutMs: 22000,
                body: {
                  message: prompt,
                  depth,
                  persona: persona === 'admin' ? 'general' : persona,
                  lang,
                  clientContext: liveContextSummaryRef.current || undefined,
                  history: chatHistoryPayload,
                  toolTurnContinuation: {
                    originalUserMessage: prompt,
                    previousModelContent: chatRes.previousModelContent,
                    toolResponses,
                    disableTools: loopRound >= 2,
                  },
                },
              });
            } catch {
              break;
            }
          } else {
            break;
          }
        }

        const firstOk = lastToolResponses.find((r) => r.response?.ok)?.response;
        const firstNeedsInput = lastToolResponses.find((r) => r.response?.needsPickup || r.response?.needsDropoff)?.response;
        const fallbackSummary = firstOk?.requiresAuthToConfirm
          ? tr(
              lang,
              `Your route from ${firstOk.pickupAddress || 'pickup'} to ${firstOk.dropoffAddress || 'destination'} (Rs. ${firstOk.farePkr || ''}) is ready on screen. Please sign in on the popup to dispatch it!`,
              `آپ کا روٹ (${firstOk.pickupAddress || 'پِک اپ'} تا ${firstOk.dropoffAddress || 'منزل'} — کرایہ ${firstOk.farePkr || ''} روپے) اسکرین پر تیار ہے! بُکنگ بھیجنے کے لیے سامنے موجود سائن اِن بٹن سے لاگ اِن کریں۔`
            )
          : firstOk?.bookingId
          ? tr(lang, `Done! Booking ${firstOk.bookingId} has been dispatched.`, `مکمل! آپ کی رائیڈ بُکنگ (${firstOk.bookingId}) بھیج دی گئی ہے۔`)
          : firstOk?.pickupAddress && firstOk?.dropoffAddress
          ? tr(
              lang,
              `Route ready from ${firstOk.pickupAddress} to ${firstOk.dropoffAddress} (Est. Rs. ${firstOk.farePkr || ''}). Confirm on screen or say "Yes, book it".`,
              `آپ کی سواری کا روٹ (${firstOk.pickupAddress} تا ${firstOk.dropoffAddress}، تخمینی کرایہ ${firstOk.farePkr || ''} روپے) اسکرین پر تیار ہے! کنفرم کرنے کے لیے "ہاں بک کر دیں" کہیں یا بٹن دبائیں۔`
            )
          : firstNeedsInput?.needsPickup
          ? tr(
              lang,
              'Your live GPS is currently unavailable. Please tell me your pickup sector or landmark (e.g., F-10 Markaz or Blue Area).',
              'اس وقت لائیو جی پی ایس دستیاب نہیں ہے۔ براہِ کرم اپنا پِک اپ سیکٹر یا مشہور جگہ بتا دیں (مثلاً ایف-10 مرکز یا بلیو ایریا)۔'
            )
          : executedActions.length > 0
          ? tr(lang, 'Screen updated for you.', 'آپ کی اسکرین اپ ڈیٹ کر دی گئی ہے۔')
          : '';

        replyText = chatRes.text?.trim() || fallbackSummary;
      }

      replyText = sanitizeNoDevanagariClient(replyText);

      const aiMsg: ChatMessage = {
        id: `ai_${Date.now()}`,
        sender: 'assistant',
        text: replyText,
        mode: replyMode,
        places: replyPlaces,
        sources: replySources,
        ...(executedActions.length > 0 ? { executedActions } : {}),
        ...(hasPreparedRide ? { hasPreparedRide: true } : {}),
      };
      setMessages((prev) => [...prev, aiMsg]);

      if (shouldClosePanel) {
        window.setTimeout(() => setOpen(false), 750);
      }

      if (threadId) {
        void saveAiMessage(threadId, {
          sender: 'assistant',
          text: replyText,
          mode: replyMode,
          places: replyPlaces,
          sources: replySources,
        }).catch(() => {});
      }
    } catch (err: any) {
      const rawMsg = String(err?.message || '').toLowerCase();
      const isQuota = (err?.status === 429) || rawMsg.includes('quota') || rawMsg.includes('429');
      const isHighDemand =
        err?.status === 502 ||
        err?.status === 503 ||
        err?.status === 504 ||
        rawMsg.includes('high demand') ||
        rawMsg.includes('unavailable') ||
        rawMsg.includes('timed out');
      setChatError(
        isNotFoundOrOfflineError(err)
          ? tr(
              lang,
              'Unable to reach AI service right now. Please check your internet connection and try again.',
              'اس وقت انٹرنیٹ یا سرور سے رابطہ نہیں ہو سکا، براہِ کرم کنکشن چیک کر کے دوبارہ کوشش کریں۔'
            )
          : isQuota && effectiveTool !== 'chat'
          ? tr(
              lang,
              'Google Maps/Search quota is currently full. Switch to "AI Chat" for instant answers.',
              'میپس/سرچ کی حد پوری ہو چکی ہے — فوری جواب کے لیے "اے آئی چیٹ" استعمال کریں۔'
            )
          : isHighDemand
          ? tr(
              lang,
              'AI text servers are temporarily busy. Tap Live Voice for instant booking or try again in a few seconds.',
              'اس وقت اے آئی چیٹ سرور پر عارضی رش ہے — فوری بُکنگ کے لیے "لائیو وائس" استعمال کریں یا چند سیکنڈ بعد دوبارہ کوشش کریں۔'
            )
          : tr(lang, 'Could not get a response right now. Please try once more.', 'اس وقت جواب موصول نہیں ہو سکا، براہِ کرم دوبارہ بھیجیں۔')
      );
    } finally {
      setSending(false);
    }
  };

  const lastCaption = voiceCaptions.length > 0 ? voiceCaptions[voiceCaptions.length - 1] : null;

  if (!isAiEnabledForPersona) {
    return null;
  }

  return (
    <>
      {/* Minimalist Floating Circular Live Voice Orb (only shown when Live Voice is active/connecting & sheet minimized) */}
      {(voiceState === 'live' || voiceState === 'connecting' || Boolean(voiceError)) && !open && (
        <button
          type="button"
          onClick={() => {
            setActiveTab('voice');
            setOpen(true);
          }}
          aria-label={
            voiceState === 'live'
              ? tr(lang, 'PRO RIDER Live Voice active — tap to view', 'لائیو وائس فعال ہے — تفصیل دیکھیں')
              : voiceState === 'connecting'
              ? tr(lang, 'Connecting Live Voice...', 'لائیو وائس کنیکٹ ہو رہی ہے...')
              : tr(lang, 'Voice notice — tap to open', 'وائس الرٹ — تفصیل دیکھیں')
          }
          title={
            lastCaption
              ? `${lastCaption.speaker === 'You' ? tr(lang, 'You', 'آپ') : 'AI'}: ${lastCaption.text}`
              : voiceState === 'live'
              ? tr(lang, 'Listening — tap to view or talk', 'سن رہا ہوں — تفصیل کے لیے ٹیپ کریں')
              : tr(lang, 'Connecting Voice...', 'کنیکٹ ہو رہا ہے...')
          }
          className={`fixed top-16 ${
            lang === 'ur' ? 'left-3.5 sm:left-6' : 'right-3.5 sm:right-6'
          } z-[45] w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center shadow-[0_10px_28px_rgba(0,0,0,0.45)] transition-transform active:scale-95 cursor-pointer ${
            voiceError
              ? 'bg-red-600 border-2 border-white text-white'
              : 'bg-ds-obsidian border-2 border-ds-gold-bright text-ds-gold-bright'
          }`}
        >
          {voiceState === 'live' && (
            <span
              aria-hidden="true"
              className="absolute -inset-1.5 rounded-full border-2 border-emerald-400/70 animate-ping pointer-events-none"
            />
          )}
          {voiceState === 'connecting' ? (
            <Loader2 className="w-6 h-6 animate-spin text-ds-gold-bright" />
          ) : voiceError ? (
            <Mic className="w-6 h-6 text-white" />
          ) : (
            <Radio className="w-6 h-6 text-emerald-400 animate-pulse" />
          )}
        </button>
      )}

      {/* Single Clean Floating AI Mic Launcher (Zero clutter — 1 tap starts/stops Live Voice directly) */}
      {!open && (
        <button
          type="button"
          onClick={() => void startLiveVoice()}
          aria-label={
            voiceState === 'live' || voiceState === 'connecting'
              ? tr(lang, 'Stop Live Voice', 'لائیو وائس بند کریں')
              : tr(lang, 'AI Voice Assistant', 'اے آئی وائس اسسٹنٹ')
          }
          title={
            voiceState === 'live' || voiceState === 'connecting'
              ? tr(lang, 'Tap to Stop Voice', 'بند کرنے کے لیے ٹیپ کریں')
              : tr(lang, 'Tap to Speak with AI', 'اے آئی سے بات کرنے کے لیے ٹیپ کریں')
          }
          className={`fixed bottom-20 sm:bottom-6 ${lang === 'ur' ? 'left-3.5 sm:left-6' : 'right-3.5 sm:right-6'} z-40 ${
            showFloatingOnMobile ? 'inline-flex' : 'hidden md:inline-flex'
          } items-center gap-2 min-h-ds-touch-md px-3.5 rounded-full border-2 shadow-[0_10px_28px_rgba(0,0,0,0.42)] transition-all active:scale-95 cursor-pointer ${
            voiceState === 'live'
              ? 'bg-red-600 text-white border-white animate-pulse'
              : voiceState === 'connecting'
              ? 'bg-ds-gold text-ds-text border-white'
              : 'bg-ds-obsidian text-ds-gold-bright border-ds-gold hover:scale-105'
          }`}
        >
          {voiceState === 'connecting' ? (
            <Loader2 className="w-4.5 h-4.5 animate-spin shrink-0" />
          ) : voiceState === 'live' ? (
            <PhoneOff className="w-4.5 h-4.5 shrink-0" />
          ) : (
            <Mic className="w-4.5 h-4.5 text-ds-gold-bright shrink-0" />
          )}
          <span className="text-xs font-extrabold tracking-wide whitespace-nowrap">
            {voiceState === 'live'
              ? tr(lang, 'Stop Voice', 'بند کریں')
              : voiceState === 'connecting'
              ? tr(lang, 'Connecting...', 'کنیکٹ...')
              : tr(lang, 'AI Voice', 'اے آئی وائس')}
          </span>
        </button>
      )}

      {/* Slide-over Copilot Panel */}
      {open && (
        <div
          data-pr-modal="true"
          dir={lang === 'ur' ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
        >
          <div
            className={`pr-preserve-light w-full max-w-md h-full flex flex-col shadow-2xl border-l ${
              isDark
                ? 'bg-[#0F1015] border-ds-gold/35 text-white'
                : 'bg-white border-zinc-200 text-ds-text'
            }`}
          >
            {/* Header */}
            <div className="bg-ds-obsidian text-white px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] flex items-center justify-between border-b border-ds-gold/30 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-ds-gold text-ds-text flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold leading-tight text-white">
                    {tr(lang, 'PRO RIDER AI Copilot', 'پرو رائیڈر اے آئی کوپائلٹ')}
                  </h2>
                  <p className="text-ds-micro text-ds-gold-bright font-mono">
                    {persona === 'partner'
                      ? tr(lang, 'Pro Partner Assistant', 'پرو پارٹنر اسسٹنٹ')
                      : tr(lang, 'Maps · Search · Live Voice', 'میپس · سرچ · لائیو وائس')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {firebaseUser && aiThreads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowThreads((v) => !v)}
                    title={tr(lang, 'Cloud Chat History', 'محفوظ چیٹ ہسٹری')}
                    className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-200"
                  >
                    <History className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  data-pr-close="true"
                  onClick={() => setOpen(false)}
                  aria-label={tr(lang, 'Close or Minimize Copilot', 'اسسٹنٹ بند یا چھوٹا کریں')}
                  className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Primary Mode Tabs */}
            <div
              className={`px-4 py-2.5 border-b flex items-center gap-2 shrink-0 ${
                isDark ? 'bg-[#14161E] border-zinc-800' : 'bg-zinc-50 border-zinc-200'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`pr-no-recolor flex-1 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors border ${
                  activeTab === 'chat'
                    ? isDark
                      ? 'bg-ds-gold text-ds-text border-ds-gold-bright'
                      : 'bg-ds-obsidian text-white border-ds-obsidian'
                    : isDark
                    ? 'bg-ds-obsidian-elevated text-zinc-200 border-zinc-700 hover:border-zinc-500'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                {tr(lang, 'AI Chat & Grounding', 'اے آئی چیٹ اور میپس')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('voice')}
                className={`pr-no-recolor flex-1 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors border ${
                  activeTab === 'voice'
                    ? 'bg-ds-gold text-ds-text border-ds-gold-bright'
                    : isDark
                    ? 'bg-ds-obsidian-elevated text-zinc-200 border-zinc-700 hover:border-zinc-500'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                {tr(lang, 'Live Voice Call', 'لائیو وائس کال')}
              </button>
            </div>

            {showThreads && firebaseUser && (
              <div
                className={`px-4 py-3 border-b max-h-48 overflow-y-auto space-y-1.5 ${
                  isDark
                    ? 'bg-[#1B180E] border-ds-gold/35 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex items-center justify-between text-ds-micro font-bold">
                  <span>{tr(lang, 'Saved Cloud Conversations', 'محفوظ کلاؤڈ گفتگو')} ({firebaseUser.email})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveThreadId(null);
                      setShowThreads(false);
                    }}
                    className="underline font-extrabold"
                  >
                    {tr(lang, 'New Chat', 'نئی چیٹ')}
                  </button>
                </div>
                {aiThreads.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleLoadThread(t.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border text-xs ${
                      isDark
                        ? 'bg-ds-obsidian-soft border-zinc-700 hover:border-ds-gold text-white'
                        : 'bg-white border-amber-200 hover:border-ds-gold text-ds-text'
                    }`}
                  >
                    <p className="font-bold truncate">{t.title}</p>
                    {t.lastMessagePreview && (
                      <p className={`text-ds-micro truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {t.lastMessagePreview}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}

            {activeTab === 'chat' ? (
              <>
                {/* Grounding & Depth Selectors */}
                <div
                  className={`px-4 py-2.5 border-b space-y-2 shrink-0 ${
                    isDark ? 'bg-[#111218] border-zinc-800' : 'bg-white border-zinc-100'
                  }`}
                >
                  <div className="grid grid-cols-3 gap-1.5 text-ds-micro font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        setToolMode('chat');
                        setChatError(null);
                      }}
                      className={`pr-no-recolor py-1.5 rounded-lg inline-flex items-center justify-center gap-1 border transition-colors ${
                        toolMode === 'chat'
                          ? isDark
                            ? 'bg-ds-gold text-ds-text border-ds-gold-bright'
                            : 'bg-ds-obsidian text-white border-ds-obsidian'
                          : isDark
                          ? 'bg-ds-obsidian-elevated text-zinc-200 border-zinc-700 hover:border-zinc-500'
                          : 'bg-white text-zinc-700 border-zinc-200'
                      }`}
                    >
                      <Bot className="w-3 h-3" />
                      {tr(lang, 'AI Concierge', 'اے آئی مدد')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setToolMode('maps');
                        setChatError(null);
                      }}
                      className={`pr-no-recolor py-1.5 rounded-lg inline-flex items-center justify-center gap-1 border transition-colors ${
                        toolMode === 'maps'
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : isDark
                          ? 'bg-ds-obsidian-elevated text-zinc-200 border-zinc-700 hover:border-emerald-500'
                          : 'bg-white text-zinc-700 border-zinc-200'
                      }`}
                    >
                      <Compass className="w-3 h-3" />
                      {tr(lang, 'Maps Data', 'میپس ڈیٹا')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setToolMode('search');
                        setChatError(null);
                      }}
                      className={`pr-no-recolor py-1.5 rounded-lg inline-flex items-center justify-center gap-1 border transition-colors ${
                        toolMode === 'search'
                          ? 'bg-blue-600 text-white border-blue-500'
                          : isDark
                          ? 'bg-ds-obsidian-elevated text-zinc-200 border-zinc-700 hover:border-blue-500'
                          : 'bg-white text-zinc-700 border-zinc-200'
                      }`}
                    >
                      <Globe className="w-3 h-3" />
                      {tr(lang, 'Web Search', 'ویب سرچ')}
                    </button>
                  </div>

                  {toolMode === 'chat' && (
                    <div className="flex items-center justify-between text-ds-micro">
                      <span className={`font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {tr(lang, 'Reasoning Mode:', 'جوابی انداز:')}
                      </span>
                      <div
                        className={`inline-flex rounded-lg p-0.5 gap-0.5 border ${
                          isDark ? 'bg-[#1A1C24] border-zinc-800' : 'bg-zinc-100 border-zinc-200'
                        }`}
                      >
                        {(['fast', 'general', 'deep'] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDepth(d)}
                            className={`pr-no-recolor px-2.5 py-1 rounded-md capitalize font-bold transition-colors ${
                              depth === d
                                ? isDark
                                  ? 'bg-ds-gold text-ds-text'
                                  : 'bg-white text-ds-text shadow-xs'
                                : isDark
                                ? 'text-zinc-300 hover:text-white'
                                : 'text-zinc-600 hover:text-ds-text'
                            }`}
                          >
                            {d === 'fast'
                              ? tr(lang, 'Fast', 'تیز')
                              : d === 'general'
                              ? tr(lang, 'Balanced', 'متوازن')
                              : tr(lang, 'Deep', 'گہرا')}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Scrollable Messages */}
                <div
                  ref={scrollRef}
                  className={`flex-1 overflow-y-auto p-4 space-y-3 ${
                    isDark ? 'bg-ds-obsidian-deep' : 'bg-ds-canvas-soft'
                  }`}
                >
                  {messages.map((m) => (
                    <div key={m.id} className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}>
                      {m.executedActions && m.executedActions.length > 0 && (
                        <div className="mb-1 flex flex-wrap gap-1">
                          {m.executedActions.map((act, aIdx) => (
                            <span
                              key={`${m.id}-act-${aIdx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-ds-gold/20 border border-ds-gold/50 text-ds-gold text-ds-2xs font-bold"
                            >
                              ⚡ {act}
                            </span>
                          ))}
                        </div>
                      )}
                      <div
                        dir="auto"
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                          m.sender === 'user'
                            ? isDark
                              ? 'bg-ds-gold text-ds-text font-semibold shadow-sm'
                              : 'bg-ds-obsidian text-white font-medium'
                            : isDark
                            ? 'bg-[#161822] border border-ds-gold/30 text-zinc-100 shadow-xs'
                            : 'bg-white border border-zinc-200 text-ds-text shadow-xs'
                        }`}
                      >
                        {m.text}
                        {m.hasPreparedRide && persona === 'passenger' && (
                          <div className="mt-2.5 pt-2 border-t border-zinc-500/20 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void handleSendChat(
                                  undefined,
                                  tr(lang, 'Confirm and book this ride now', 'ہاں ابھی رائیڈ بُک اور کنفرم کر دیں'),
                                  'chat'
                                );
                              }}
                              className="px-3 py-1.5 rounded-lg bg-ds-gold text-ds-text font-extrabold text-ds-micro hover:brightness-105 cursor-pointer"
                            >
                              {tr(lang, 'Confirm & Book Now', 'ابھی کنفرم اور بُک کریں')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setOpen(false)}
                              className={`px-3 py-1.5 rounded-lg border text-ds-micro font-bold cursor-pointer ${
                                isDark ? 'border-zinc-700 text-zinc-200 hover:bg-zinc-800' : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50'
                              }`}
                            >
                              {tr(lang, 'View on Screen', 'اسکرین پر دیکھیں')}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Google Maps Grounding Cards */}
                      {m.places && m.places.length > 0 && (
                        <div className="mt-2 w-[88%] space-y-1.5">
                          <p
                            className={`text-ds-2xs font-bold uppercase tracking-wider ${
                              isDark ? 'text-emerald-400' : 'text-emerald-800'
                            }`}
                          >
                            {tr(lang, 'Google Maps Verified Places', 'گوگل میپس تصدیق شدہ مقامات')}
                          </p>
                          {m.places.map((pl, idx) => (
                            <a
                              key={`${m.id}-pl-${idx}`}
                              href={pl.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`block rounded-xl border p-2.5 text-xs transition-colors ${
                                isDark
                                  ? 'bg-[#121B17] border-emerald-700/60 hover:border-emerald-400 text-white'
                                  : 'bg-white border-emerald-200 hover:border-emerald-500 text-ds-text'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 font-bold">
                                <span className="inline-flex items-center gap-1.5">
                                  <MapPin className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`} />
                                  {pl.title}
                                </span>
                                <ExternalLink className={`w-3 h-3 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} />
                              </div>
                              {pl.reviewSnippets && pl.reviewSnippets.length > 0 && (
                                <p className={`mt-1 text-ds-micro line-clamp-2 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                                  “{pl.reviewSnippets[0]}”
                                </p>
                              )}
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Google Search Grounding Citations */}
                      {m.sources && m.sources.length > 0 && (
                        <div className="mt-2 w-[88%] space-y-1">
                          <p
                            className={`text-ds-2xs font-bold uppercase tracking-wider ${
                              isDark ? 'text-sky-400' : 'text-blue-800'
                            }`}
                          >
                            {tr(lang, 'Google Search Sources', 'گوگل سرچ ذرائع')}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {m.sources.map((src, idx) => (
                              <a
                                key={`${m.id}-src-${idx}`}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-ds-micro font-medium max-w-full transition-colors ${
                                  isDark
                                    ? 'bg-[#131A26] border-blue-700/60 hover:border-sky-400 text-sky-300'
                                    : 'bg-white border-blue-200 hover:border-blue-500 text-blue-900'
                                }`}
                              >
                                <span className="truncate max-w-[11.875rem]">{src.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {sending && (
                    <div className={`flex items-center gap-2 text-xs font-medium px-2 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" />
                      {tr(lang, 'Thinking...', 'جواب تیار کیا جا رہا ہے...')}
                    </div>
                  )}
                </div>

                {/* Quick Touch Question Prompts (Crisp in Both Light & Dark Mode) */}
                <div
                  className={`px-3.5 py-2.5 border-t flex gap-1.5 overflow-x-auto shrink-0 ${
                    isDark ? 'bg-[#12141B] border-zinc-800' : 'bg-white border-zinc-200'
                  }`}
                >
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setToolMode('chat');
                      void handleSendChat(
                        undefined,
                        tr(
                          lang,
                          'Compare Pick & Drop, Ride Sharing, and Fuel Sharing savings in Pakistan.',
                          'پِک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ میں کرایہ اور بچت کا موازنہ بتائیں۔'
                        ),
                        'chat'
                      );
                    }}
                    className={`pr-no-recolor px-3 py-1.5 rounded-lg text-ds-micro font-bold whitespace-nowrap border disabled:opacity-50 transition-colors ${
                      isDark
                        ? 'bg-[#1D180C] text-ds-gold-bright border-ds-gold/60 hover:bg-ds-gold/20'
                        : 'bg-ds-obsidian text-ds-gold-bright border-ds-obsidian hover:bg-zinc-900'
                    }`}
                  >
                    {tr(lang, 'Compare Services', 'سروسز کا موازنہ')}
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setToolMode('chat');
                      void handleSendChat(
                        undefined,
                        persona === 'partner'
                          ? tr(
                              lang,
                              'How do I complete Pro Partner driver documents, privacy settings, and accept rides?',
                              'پرو پارٹنر ڈرائیور اپنے ڈاکومنٹس، پرائیویسی سیٹنگ اور نئی رائیڈ قبول کرنے کا طریقہ بتائیں؟'
                            )
                          : tr(
                              lang,
                              'How do I book a Pick & Drop ride or Monthly Package on PRO RIDER AI?',
                              'پرو رائیڈر اے آئی پر پِک اینڈ ڈراپ رائیڈ یا ماہانہ پیکج کیسے بک کریں؟'
                            ),
                        'chat'
                      );
                    }}
                    className={`pr-no-recolor px-3 py-1.5 rounded-lg text-ds-micro font-bold whitespace-nowrap border disabled:opacity-50 transition-colors ${
                      isDark
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/70 hover:bg-emerald-900/70'
                        : 'bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-100'
                    }`}
                  >
                    {persona === 'partner'
                      ? tr(lang, 'Driver Docs & Rides', 'ڈرائیور ڈاکومنٹس اور رائیڈ')
                      : tr(lang, 'How to Book Ride', 'رائیڈ بکنگ کا طریقہ')}
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setToolMode('chat');
                      void handleSendChat(
                        undefined,
                        tr(
                          lang,
                          'What are the vehicle options, fares, and official support contact details?',
                          'کون کون سی گاڑیاں دستیاب ہیں، کرایہ کیسے طے ہوتا ہے اور آفیشل سپورٹ نمبر کیا ہے؟'
                        ),
                        'chat'
                      );
                    }}
                    className={`pr-no-recolor px-3 py-1.5 rounded-lg text-ds-micro font-bold whitespace-nowrap border disabled:opacity-50 transition-colors ${
                      isDark
                        ? 'bg-amber-950/80 text-amber-200 border-amber-700/70 hover:bg-amber-900/70'
                        : 'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100'
                    }`}
                  >
                    {tr(lang, 'Vehicles & Support', 'گاڑیاں اور سپورٹ')}
                  </button>
                </div>

                {chatError && (
                  <div
                    className={`px-4 py-2 text-ds-micro font-semibold border-t flex items-center justify-between gap-2 ${
                      isDark
                        ? 'bg-red-950/80 text-red-200 border-red-800'
                        : 'bg-red-50 text-red-800 border-red-200'
                    }`}
                  >
                    <span className="min-w-0">{chatError}</span>
                    {toolMode !== 'chat' && (
                      <button
                        type="button"
                        onClick={() => {
                          setToolMode('chat');
                          setChatError(null);
                        }}
                        className="pr-no-recolor px-2 py-1 rounded bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-ds-2xs font-bold whitespace-nowrap shrink-0"
                      >
                        {tr(lang, 'Use AI Chat', 'اے آئی چیٹ استعمال کریں')}
                      </button>
                    )}
                  </div>
                )}

                {/* Chat Composer + Audio Transcribe Mic */}
                <form
                  onSubmit={(e) => handleSendChat(e)}
                  className={`p-3 border-t flex items-center gap-2 shrink-0 ${
                    isDark ? 'bg-[#12141B] border-zinc-800' : 'bg-white border-zinc-200'
                  }`}
                >
                  <VoiceTranscribeButton
                    lang={lang}
                    disabled={sending}
                    title={tr(lang, 'Speak message (Audio Transcribe)', 'بول کر پیغام لکھیں')}
                    onTranscript={(text) => {
                      setChatError(null);
                      setInput((prev) => (prev ? `${prev} ${text}` : text));
                    }}
                    onError={(msg) => setChatError(msg)}
                  />
                  <input
                    dir="auto"
                    value={input}
                    onChange={(e) => {
                      if (chatError) setChatError(null);
                      setInput(e.target.value);
                    }}
                    placeholder={
                      toolMode === 'maps'
                        ? tr(lang, 'Search places with Google Maps...', 'گوگل میپس پر مقام تلاش کریں...')
                        : toolMode === 'search'
                        ? tr(lang, 'Ask live traffic/fuel via Google Search...', 'گوگل سرچ سے ٹریفک یا پیٹرول ریٹ پوچھیں...')
                        : tr(lang, 'Ask PRO RIDER AI anything...', 'پرو رائیڈر اے آئی سے کچھ بھی پوچھیں...')
                    }
                    className={`flex-1 px-3 py-2 rounded-xl border text-xs font-medium focus:outline-none focus:border-ds-gold ${
                      isDark
                        ? 'bg-ds-obsidian-elevated border-zinc-700 text-white placeholder:text-zinc-400'
                        : 'bg-white border-zinc-300 text-ds-text placeholder:text-zinc-500'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label={tr(lang, 'Send message', 'پیغام بھیجیں')}
                    className="pr-no-recolor p-2.5 rounded-xl bg-ds-gold text-ds-text hover:bg-ds-gold-soft disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            ) : (
              /* LIVE VOICE CONVERSATION TAB (Gemini Live API) */
              <div
                className={`flex-1 flex flex-col justify-between p-5 transition-colors ${
                  isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-canvas-soft text-ds-text'
                }`}
              >
                <div className="space-y-4">
                  <div
                    className={`rounded-2xl border p-6 text-center space-y-3 ${
                      isDark ? 'bg-ds-obsidian-soft border-zinc-800' : 'bg-white border-zinc-200 shadow-xs'
                    }`}
                  >
                    <div
                      className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center transition-all ${
                        voiceState === 'live'
                          ? 'bg-ds-gold text-ds-text shadow-lg shadow-[#D4A017]/30 animate-pulse'
                          : voiceState === 'connecting'
                          ? isDark
                            ? 'bg-amber-900/60 text-ds-gold'
                            : 'bg-amber-100 text-ds-gold-dark'
                          : isDark
                          ? 'bg-zinc-900 text-zinc-300 border border-zinc-700'
                          : 'bg-zinc-100 text-zinc-700 border border-zinc-200'
                      }`}
                    >
                      <Volume2 className="w-8 h-8" />
                    </div>
                    <div>
                      <h3 className={`font-display text-lg font-bold ${isDark ? 'text-white' : 'text-ds-text'}`}>
                        {voiceState === 'live'
                          ? tr(lang, 'Live Voice Connected', 'لائیو وائس کال منسلک ہے')
                          : voiceState === 'connecting'
                          ? tr(lang, 'Connecting Live Voice...', 'لائیو وائس کنیکٹ ہو رہی ہے...')
                          : tr(lang, 'Hands-Free Travel Voice Assistant', 'ہینڈز فری وائس ٹریول اسسٹنٹ')}
                      </h3>
                      <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {tr(
                          lang,
                          'Speak naturally in English or Urdu. Interrupt anytime — audio streams in real time.',
                          'انگریزی یا اردو میں قدرتی انداز میں بات کریں۔ کسی بھی وقت روک کر اگلا سوال پوچھ سکتے ہیں۔'
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={startLiveVoice}
                      className={`pr-no-recolor w-full py-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors ${
                        voiceState === 'live' || voiceState === 'connecting'
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : isDark
                          ? 'bg-ds-gold text-ds-text hover:bg-ds-gold-soft'
                          : 'bg-ds-obsidian text-white hover:bg-zinc-800'
                      }`}
                    >
                      {voiceState === 'live' || voiceState === 'connecting' ? (
                        <>
                          <PhoneOff className="w-4 h-4" /> {tr(lang, 'End Voice Conversation', 'وائس کال بند کریں')}
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4" /> {tr(lang, 'Start Live Voice Conversation', 'لائیو وائس کال شروع کریں')}
                        </>
                      )}
                    </button>
                  </div>

                  {voiceError && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                        isDark
                          ? 'bg-red-950/70 border-red-800 text-red-200'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      {voiceError}
                    </div>
                  )}

                  <div
                    className={`rounded-2xl border p-4 h-64 overflow-y-auto space-y-2.5 ${
                      isDark ? 'bg-ds-obsidian-soft border-zinc-800' : 'bg-white border-zinc-200 shadow-xs'
                    }`}
                  >
                    <p
                      className={`text-ds-2xs font-bold uppercase tracking-widest ${
                        isDark ? 'text-zinc-400' : 'text-zinc-500'
                      }`}
                    >
                      {tr(lang, 'Live Speech Captions', 'لائیو گفتگو کی تحریر')}
                    </p>
                    {voiceCaptions.length === 0 ? (
                      <p className={`text-xs italic ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {tr(
                          lang,
                          'Tap Start Live Voice Conversation and speak into your microphone.',
                          'لائیو وائس کال شروع کریں پر کلک کر کے مائیکروفون میں بولیں۔'
                        )}
                      </p>
                    ) : (
                      voiceCaptions.map((cap) =>
                        cap.speaker === 'Action' ? (
                          <div key={cap.id} className="py-0.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-ds-2xs font-bold uppercase tracking-wider border ${
                                isDark
                                  ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              }`}
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              {cap.text}
                            </span>
                          </div>
                        ) : (
                          <div key={cap.id} className="text-xs leading-relaxed">
                            <span
                              className={
                                cap.speaker === 'You'
                                  ? isDark
                                    ? 'text-zinc-400 font-bold'
                                    : 'text-zinc-600 font-bold'
                                  : 'text-ds-gold font-bold'
                              }
                            >
                              {cap.speaker === 'You' ? tr(lang, 'You', 'آپ') : tr(lang, 'PRO RIDER AI', 'پرو رائیڈر اے آئی')}:{' '}
                            </span>
                            <span className={isDark ? 'text-zinc-100' : 'text-ds-text'}>{cap.text}</span>
                          </div>
                        )
                      )
                    )}
                  </div>
                </div>

                {voiceState === 'live' && (
                  persona === 'passenger' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          liveWsRef.current?.send(
                            JSON.stringify({
                              type: 'text',
                              text: 'I want to book my daily ride.',
                            })
                          );
                        }}
                        className={`pr-no-recolor py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                          isDark
                            ? 'bg-zinc-900 border-ds-gold/50 text-ds-gold-bright hover:bg-zinc-800'
                            : 'bg-white border-ds-gold/60 text-ds-text hover:bg-amber-50'
                        }`}
                      >
                        {tr(lang, 'Book Daily Ride', 'روزانہ کی رائیڈ بُک کریں')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          liveWsRef.current?.send(
                            JSON.stringify({
                              type: 'text',
                              text: 'Check my current ride status or help me book a Monthly Package.',
                            })
                          );
                        }}
                        className={`pr-no-recolor py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                          isDark
                            ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white'
                            : 'bg-white border-zinc-300 text-ds-text hover:bg-zinc-100'
                        }`}
                      >
                        {tr(lang, 'Ride Status / Package', 'رائیڈ اسٹیٹس / پیکیج')}
                      </button>
                    </div>
                  ) : persona === 'partner' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          liveWsRef.current?.send(
                            JSON.stringify({
                              type: 'text',
                              text: 'Read my incoming or available ride requests aloud and ask if I want to accept or skip.',
                            })
                          );
                        }}
                        className={`pr-no-recolor py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                          isDark
                            ? 'bg-zinc-900 border-ds-gold/50 text-ds-gold-bright hover:bg-zinc-800'
                            : 'bg-white border-ds-gold/60 text-ds-text hover:bg-amber-50'
                        }`}
                      >
                        {tr(lang, 'Read Open Rides', 'نئی رائیڈز سنیں')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          liveWsRef.current?.send(
                            JSON.stringify({
                              type: 'text',
                              text: 'Check my active trip status and what stage is next.',
                            })
                          );
                        }}
                        className={`pr-no-recolor py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                          isDark
                            ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white'
                            : 'bg-white border-zinc-300 text-ds-text hover:bg-zinc-100'
                        }`}
                      >
                        {tr(lang, 'Active Trip Status', 'موجودہ رائیڈ اسٹیٹس')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        liveWsRef.current?.send(
                          JSON.stringify({
                            type: 'text',
                            text: 'Briefly explain how Pick & Drop, Ride Sharing, and Fuel Sharing save money in Pakistan.',
                          })
                        );
                      }}
                      className={`pr-no-recolor w-full py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        isDark
                          ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white'
                          : 'bg-white border-zinc-300 text-ds-text hover:bg-zinc-100'
                      }`}
                    >
                      {tr(lang, 'Ask Quick Spoken Tip', 'فوری صوتی مشورہ سنیں')}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
