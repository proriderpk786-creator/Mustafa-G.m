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
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import hologramAssistantImg from '../assets/images/hologram_ai_assistant_1798024364817.jpg';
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
  userName?: string | null;
  currentCoords?: { lat: number; lng: number } | null;
  showFloatingOnMobile?: boolean;
  onExecuteLiveTool?: LiveToolExecutor;
  liveDispatchAlert?: { id: string; text: string } | null;
  liveContextSummary?: string;
}

const GENERIC_USER_NAMES = new Set([
  'guest rider',
  'guest',
  'user',
  'passenger',
  'partner',
  'pro partner',
  'driver',
  'captain',
  'rider',
  'مہمان مسافر',
  'مہمان',
  'مسافر',
  'ڈرائیور',
  'کیپٹن',
]);

function resolveFriendlyUserName(raw?: string | null): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (GENERIC_USER_NAMES.has(cleaned.toLowerCase())) return '';
  // Keep greeting warm & natural (first name or short two-word name)
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 24);
  if (parts[0].length <= 3 && parts[1]) {
    return `${parts[0]} ${parts[1]}`.slice(0, 28);
  }
  return parts[0].slice(0, 24);
}

function pickPreferredFemaleVoice(isUrdu: boolean): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const femaleHint =
    /(female|aoede|leda|uzma|saima|ayesha|zoya|priya|swara|heera|kalpana|neerja|ananya|lekha|veena|shreya|nisha|kajal|kavya|samantha|victoria|karen|tessa|moira|zira|aria|jenny|sonia|libby|emma|ava|olivia|google.*(female|uk english female|hindi|us english))/i;
  const maleExclude =
    /(\bmale\b|asad|salman|rishi|david|mark|george|daniel|alex|fred|thomas|arthur|oliver|ravi|prabhat|hemant|madhur|guy|ryan|william|eric|andrew|brian|christopher)/i;
  const isLikelyFemale = (v: SpeechSynthesisVoice) =>
    femaleHint.test(v.name) && !maleExclude.test(v.name);
  const notLikelyMale = (v: SpeechSynthesisVoice) => !maleExclude.test(v.name);
  if (isUrdu) {
    const urVoices = voices.filter((v) => /^ur/i.test(v.lang));
    const urFemale = urVoices.find(isLikelyFemale);
    if (urFemale) return urFemale;
    const urNeutral = urVoices.find(notLikelyMale);
    if (urNeutral) return urNeutral;
    const hiFemale = voices.find((v) => /^hi/i.test(v.lang) && isLikelyFemale(v));
    if (hiFemale) return hiFemale;
    const hiNeutral = voices.find((v) => /^hi/i.test(v.lang) && notLikelyMale(v));
    if (hiNeutral) return hiNeutral;
    if (urVoices[0]) return urVoices[0];
    const hiAny = voices.find((v) => /^hi/i.test(v.lang));
    if (hiAny) return hiAny;
  }
  const enFemale = voices.find((v) => /^en/i.test(v.lang) && isLikelyFemale(v));
  if (enFemale) return enFemale;
  const enNeutral = voices.find((v) => /^en-(GB|US|IN|PK)/i.test(v.lang) && notLikelyMale(v));
  if (enNeutral) return enNeutral;
  return voices.find((v) => /^en-(GB|US|IN|PK)/i.test(v.lang)) || voices[0] || null;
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
  userName,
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
  const [avatarImgFailed, setAvatarImgFailed] = useState(false);
  const [greetingSpeaking, setGreetingSpeaking] = useState(false);
  const [greetingMuted, setGreetingMuted] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('pr_ai_greeting_muted') === '1';
    } catch {
      return false;
    }
  });
  const prevOpenRef = useRef<boolean>(false);
  const skipAutoGreetingRef = useRef<boolean>(false);

  // Live Voice API State (declared early so greeting effects & handlers can read safely)
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const voiceStateRef = useRef<'idle' | 'connecting' | 'live' | 'error'>('idle');
  voiceStateRef.current = voiceState;
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceCaptions, setVoiceCaptions] = useState<
    Array<{ id: string; speaker: 'You' | 'PRO RIDER AI' | 'Action'; text: string }>
  >([]);

  const displayNameForGreeting =
    resolveFriendlyUserName(userName) || resolveFriendlyUserName(firebaseUser?.displayName);

  const greetingAudioRef = useRef<HTMLAudioElement | null>(null);
  const greetingSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const greetingAbortRef = useRef<AbortController | null>(null);
  const greetingCacheRef = useRef<Map<string, Uint8Array>>(new Map());

  const getWelcomeText = (l: Language) => {
    const name = displayNameForGreeting;
    if (persona === 'admin') {
      return tr(
        l,
        'Assalam-o-Alaikum GM Sahib! Welcome to PRO RIDER AI Admin Control Center. How can I help you manage live operations today?',
        'السلام علیکم جی ایم صاحب! پرو رائیڈر اے آئی ایڈمن کنٹرول سینٹر میں خوش آمدید۔ آج میں آپ کی کیا مدد کر سکتی ہوں؟'
      );
    }
    if (persona === 'partner') {
      if (name) {
        return tr(
          l,
          `Assalam-o-Alaikum ${name} Sahib! Welcome to PRO RIDER AI. I can help you with Instant Rides, Pick & Drop, My Schedule, Earnings, or routes.`,
          `السلام علیکم ${name} صاحب! پرو رائیڈر اے آئی میں خوش آمدید۔ میں آپ کی فوری رائیڈز، پک اینڈ ڈراپ، شیڈول، آمدنی یا روٹ بنانے میں مدد کر سکتی ہوں۔`
        );
      }
      return tr(
        l,
        'Assalam-o-Alaikum Captain! Welcome to PRO RIDER AI. I can help you with Instant Rides, Pick & Drop, My Schedule, Earnings, or routes.',
        'السلام علیکم کیپٹن! پرو رائیڈر اے آئی میں خوش آمدید۔ میں آپ کی فوری رائیڈز، پک اینڈ ڈراپ، شیڈول، آمدنی یا روٹ بنانے میں مدد کر سکتی ہوں۔'
      );
    }
    if (persona === 'passenger') {
      if (name) {
        return tr(
          l,
          `Assalam-o-Alaikum ${name}! Welcome to PRO RIDER AI. Where would you like to travel today?`,
          `السلام علیکم ${name}! پرو رائیڈر اے آئی میں خوش آمدید۔ آج آپ کہاں جانا چاہیں گے؟`
        );
      }
      return tr(
        l,
        'Assalam-o-Alaikum! Welcome to PRO RIDER AI. Where would you like to travel today?',
        'السلام علیکم! پرو رائیڈر اے آئی میں خوش آمدید۔ آج آپ کہاں جانا چاہیں گے؟'
      );
    }
    return tr(
      l,
      'Assalam-o-Alaikum! Welcome to PRO RIDER AI. How can I help you with fares, booking, or joining as a captain today?',
      'السلام علیکم! پرو رائیڈر اے آئی میں خوش آمدید۔ آج میں آپ کی کیا مدد کر سکتی ہوں؟'
    );
  };

  const stopGreetingSpeech = () => {
    try {
      greetingAbortRef.current?.abort();
      greetingAbortRef.current = null;
    } catch {
      // ignore abort errors
    }
    try {
      if (greetingSourceRef.current) {
        greetingSourceRef.current.onended = null;
        greetingSourceRef.current.stop();
        greetingSourceRef.current.disconnect();
        greetingSourceRef.current = null;
      }
    } catch {
      // ignore web audio stop errors
    }
    try {
      if (greetingAudioRef.current) {
        greetingAudioRef.current.pause();
        greetingAudioRef.current.currentTime = 0;
        greetingAudioRef.current = null;
      }
    } catch {
      // ignore audio stop errors
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore speech synthesis errors
    }
    setGreetingSpeaking(false);
  };

  const speakGreetingFallback = (phrase: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setGreetingSpeaking(false);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const isUrdu = /[\u0600-\u06FF]/.test(phrase);
      const utter = new SpeechSynthesisUtterance(phrase);
      utter.lang = isUrdu ? 'ur-PK' : 'en-GB';
      const preferredVoice = pickPreferredFemaleVoice(isUrdu);
      if (preferredVoice) {
        utter.voice = preferredVoice;
        if (preferredVoice.lang) utter.lang = preferredVoice.lang;
      }
      utter.pitch = 1.0;
      utter.rate = isUrdu ? 1.04 : 1.05;
      utter.onstart = () => setGreetingSpeaking(true);
      utter.onend = () => setGreetingSpeaking(false);
      utter.onerror = () => setGreetingSpeaking(false);
      setGreetingSpeaking(true);
      window.speechSynthesis.speak(utter);
    } catch {
      setGreetingSpeaking(false);
    }
  };

  const speakGreeting = (textToSpeak?: string) => {
    const phrase = (textToSpeak || getWelcomeText(lang)).trim();
    if (!phrase || typeof window === 'undefined') return;
    stopGreetingSpeech();

    const playWavBytes = async (wavBytes: Uint8Array, mimeType: string) => {
      try {
        const ctx = ensurePlaybackContext(false);
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        const copyBuf = wavBytes.slice().buffer;
        const decoded = await ctx.decodeAudioData(copyBuf);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(playAnalyserRef.current || ctx.destination);
        greetingSourceRef.current = src;
        src.onended = () => {
          if (greetingSourceRef.current === src) greetingSourceRef.current = null;
          setGreetingSpeaking(false);
        };
        setGreetingSpeaking(true);
        src.start(0);
        return;
      } catch {
        // Fallback to HTMLAudioElement if decodeAudioData fails
      }
      try {
        const blob = new Blob([wavBytes.slice()], { type: mimeType || 'audio/wav' });
        const objectUrl = URL.createObjectURL(blob);
        const audio = new Audio(objectUrl);
        greetingAudioRef.current = audio;
        audio.onplay = () => setGreetingSpeaking(true);
        audio.onended = () => {
          URL.revokeObjectURL(objectUrl);
          if (greetingAudioRef.current === audio) greetingAudioRef.current = null;
          setGreetingSpeaking(false);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          if (greetingAudioRef.current === audio) greetingAudioRef.current = null;
          speakGreetingFallback(phrase);
        };
        setGreetingSpeaking(true);
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            URL.revokeObjectURL(objectUrl);
            if (greetingAudioRef.current === audio) greetingAudioRef.current = null;
            setGreetingSpeaking(false);
          });
        }
      } catch {
        speakGreetingFallback(phrase);
      }
    };

    const cacheKey = `${lang}|${persona}|${phrase}`;
    const cachedBytes = greetingCacheRef.current.get(cacheKey);
    if (cachedBytes) {
      void playWavBytes(cachedBytes, 'audio/wav');
      return;
    }

    const controller = new AbortController();
    greetingAbortRef.current = controller;
    setGreetingSpeaking(true);

    void fetch('/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: phrase, lang, persona }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('TTS unavailable');
        return (await res.json()) as { audioBase64?: string; mimeType?: string };
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data?.audioBase64) {
          speakGreetingFallback(phrase);
          return;
        }
        const bytes = base64ToUint8Array(data.audioBase64);
        greetingCacheRef.current.set(cacheKey, bytes);
        if (greetingCacheRef.current.size > 12) {
          const oldestKey = greetingCacheRef.current.keys().next().value;
          if (oldestKey) greetingCacheRef.current.delete(oldestKey);
        }
        void playWavBytes(bytes, data.mimeType || 'audio/wav');
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        speakGreetingFallback(phrase);
      });
  };

  const toggleGreetingMute = () => {
    setGreetingMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('pr_ai_greeting_muted', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (next) {
        stopGreetingSpeech();
      } else {
        speakGreeting();
      }
      return next;
    });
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
  }, [lang, persona, displayNameForGreeting]);

  // Preload browser speech voices on Android/Chrome where getVoices() is initially empty
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const warmVoices = () => {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    };
    warmVoices();
    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', warmVoices);
      return () => synth.removeEventListener('voiceschanged', warmVoices);
    }
    return undefined;
  }, []);

  // Speak personalized holographic greeting when popup opens (and cancel cleanly on close)
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (open && !wasOpen) {
      if (skipAutoGreetingRef.current) {
        skipAutoGreetingRef.current = false;
        return undefined;
      }
      if (!greetingMuted && voiceStateRef.current === 'idle') {
        const timer = window.setTimeout(() => {
          speakGreeting(getWelcomeText(lang));
        }, 180);
        return () => window.clearTimeout(timer);
      }
    } else if (!open && wasOpen) {
      stopGreetingSpeech();
    }
    return undefined;
  }, [open, greetingMuted, lang, displayNameForGreeting]);

  useEffect(() => {
    return () => {
      stopGreetingSpeech();
    };
  }, []);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const liveWsRef = useRef<WebSocket | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const playAnalyserRef = useRef<AnalyserNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const voiceConnectTimerRef = useRef<number | null>(null);
  const orbFaceRef = useRef<HTMLDivElement | null>(null);
  const orbWave1Ref = useRef<HTMLSpanElement | null>(null);
  const orbWave2Ref = useRef<HTMLSpanElement | null>(null);
  const orbMouthGlowRef = useRef<HTMLSpanElement | null>(null);
  const voiceRafRef = useRef<number | null>(null);
  const awaitingOpeningTurnDoneRef = useRef<boolean>(false);
  const openingGreetingGuardUntilRef = useRef<number>(0);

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
      try {
        ensurePlaybackContext(true);
      } catch {
        // ignore audio unlock error
      }
      const desiredTab = (ev as CustomEvent<{ tab?: CopilotTab }>)?.detail?.tab;
      if (desiredTab === 'voice' || desiredTab === 'chat') {
        setActiveTab(desiredTab);
      }
      setOpen(true);
    };
    const onToggleVoice = () => {
      if (!isAiEnabledForPersona) return;
      void startLiveVoiceRef.current();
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

  const ensurePlaybackContext = (unlock = false): AudioContext => {
    if (!playCtxRef.current || playCtxRef.current.state === 'closed') {
      const AudioCtxCtor = window.AudioContext || (window as any).webkitAudioContext;
      try {
        playCtxRef.current = new AudioCtxCtor({ sampleRate: 24000 });
      } catch {
        playCtxRef.current = new AudioCtxCtor();
      }
      playAnalyserRef.current = null;
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    }
    const ctx = playCtxRef.current;
    if (!playAnalyserRef.current) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      analyser.connect(ctx.destination);
      playAnalyserRef.current = analyser;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (unlock) {
      try {
        const silentBuf = ctx.createBuffer(1, 1, 24000);
        const silentSrc = ctx.createBufferSource();
        silentSrc.buffer = silentBuf;
        silentSrc.connect(ctx.destination);
        silentSrc.start(0);
      } catch {
        // ignore unlock failure
      }
    }
    return ctx;
  };

  const enqueuePcm24kAudio = (base64Pcm: string) => {
    const ctx = ensurePlaybackContext(false);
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
    src.connect(playAnalyserRef.current || ctx.destination);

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
    awaitingOpeningTurnDoneRef.current = false;
    openingGreetingGuardUntilRef.current = 0;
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
    if (voiceState !== 'live') {
      if (voiceRafRef.current !== null) {
        window.cancelAnimationFrame(voiceRafRef.current);
        voiceRafRef.current = null;
      }
      if (orbFaceRef.current) orbFaceRef.current.style.transform = '';
      if (orbWave1Ref.current) {
        orbWave1Ref.current.style.transform = '';
        orbWave1Ref.current.style.opacity = '';
      }
      if (orbWave2Ref.current) {
        orbWave2Ref.current.style.transform = '';
        orbWave2Ref.current.style.opacity = '';
      }
      if (orbMouthGlowRef.current) orbMouthGlowRef.current.style.opacity = '0';
      return undefined;
    }

    const bins = new Uint8Array(64);
    let smoothLevel = 0;
    const tick = () => {
      const analyser = playAnalyserRef.current;
      let raw = 0;
      if (analyser && activeSourcesRef.current.length > 0) {
        analyser.getByteTimeDomainData(bins);
        let sumSq = 0;
        for (let i = 0; i < bins.length; i++) {
          const norm = (bins[i] - 128) / 128;
          sumSq += norm * norm;
        }
        raw = Math.min(1, Math.sqrt(sumSq / bins.length) * 3.8);
      }
      smoothLevel = smoothLevel * 0.68 + raw * 0.32;

      if (orbFaceRef.current) {
        const s = 1 + smoothLevel * 0.075;
        orbFaceRef.current.style.transform = `scale(${s.toFixed(3)})`;
      }
      if (orbWave1Ref.current) {
        const s1 = 1 + smoothLevel * 0.42;
        const o1 = Math.min(0.95, 0.25 + smoothLevel * 0.85);
        orbWave1Ref.current.style.transform = `scale(${s1.toFixed(3)})`;
        orbWave1Ref.current.style.opacity = o1.toFixed(2);
      }
      if (orbWave2Ref.current) {
        const s2 = 1.08 + smoothLevel * 0.72;
        const o2 = Math.min(0.7, 0.1 + smoothLevel * 0.68);
        orbWave2Ref.current.style.transform = `scale(${s2.toFixed(3)})`;
        orbWave2Ref.current.style.opacity = o2.toFixed(2);
      }
      if (orbMouthGlowRef.current) {
        orbMouthGlowRef.current.style.opacity = Math.min(0.92, smoothLevel * 1.15).toFixed(2);
      }
      voiceRafRef.current = window.requestAnimationFrame(tick);
    };
    voiceRafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (voiceRafRef.current !== null) {
        window.cancelAnimationFrame(voiceRafRef.current);
        voiceRafRef.current = null;
      }
    };
  }, [voiceState]);

  useEffect(() => {
    return () => {
      stopGreetingSpeech();
      greetingCacheRef.current.clear();
      stopLiveVoice();
      playAnalyserRef.current = null;
      if (playCtxRef.current && playCtxRef.current.state !== 'closed') {
        void playCtxRef.current.close();
      }
    };
  }, []);

  const startLiveVoice = async () => {
    stopGreetingSpeech();
    if (voiceState === 'live' || voiceState === 'connecting') {
      stopLiveVoice();
      return;
    }
    // Unlock AudioContext synchronously inside user gesture BEFORE any await so mobile speakers never stay muted
    try {
      const unlockedCtx = ensurePlaybackContext(true);
      nextStartTimeRef.current = unlockedCtx.currentTime;
    } catch {
      // ignore if AudioContext unavailable
    }
    setVoiceError(null);
    setVoiceState('connecting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is unavailable in this browser.');
      }
      awaitingOpeningTurnDoneRef.current = false;
      openingGreetingGuardUntilRef.current = 0;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      micStreamRef.current = stream;

      const playCtx = ensurePlaybackContext(false);
      nextStartTimeRef.current = playCtx.currentTime;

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
              const greetName = displayNameForGreeting;
              const greetInstruction =
                lang === 'ur'
                  ? persona === 'partner'
                    ? greetName
                      ? `ابھی فوراً صرف ایک بار یہ تعارفی سلام بولیں: "السلام علیکم ${greetName} صاحب! خوش آمدید۔ سواری لینے، روٹ بنانے اور پروفائل میں آپ کی کیا مدد کر سکتی ہوں؟" اور اس کے بعد خاموشی سے ڈرائیور کی بات سنیں۔ ہمیشہ مؤنث لہجے میں (کرتی ہوں، کر رہی ہوں، کروں گی) بولیں۔ جب تک ڈرائیور خود سلام نہ کرے، ہرگز "وعلیکم السلام" نہ کہیں۔`
                      : 'ابھی فوراً صرف ایک بار یہ تعارفی سلام بولیں: "السلام علیکم کیپٹن! پرو رائیڈر میں خوش آمدید، میں آپ کی کیا مدد کر سکتی ہوں؟" اور اس کے بعد خاموشی سے ڈرائیور کی بات سنیں۔ ہمیشہ مؤنث لہجے میں (کرتی ہوں، کر رہی ہوں، کروں گی) بولیں۔ جب تک ڈرائیور خود سلام نہ کرے، ہرگز "وعلیکم السلام" نہ کہیں۔'
                    : greetName
                    ? `ابھی فوراً صرف ایک بار یہ تعارفی سلام بولیں: "السلام علیکم ${greetName}! خوش آمدید۔ میں آج آپ کے لیے کہاں سے کہاں کی سواری بُک کر سکتی ہوں؟" اور اس کے بعد خاموشی سے مسافر کی بات سنیں۔ ہمیشہ مؤنث لہجے میں (کرتی ہوں، کر رہی ہوں، کروں گی) بولیں۔ جب تک مسافر خود سلام نہ کرے، ہرگز "وعلیکم السلام" نہ کہیں۔`
                    : 'ابھی فوراً صرف ایک بار یہ تعارفی سلام بولیں: "السلام علیکم! پرو رائیڈر میں خوش آمدید، بتائیں میں آج آپ کی کیا مدد کر سکتی ہوں؟" اور اس کے بعد خاموشی سے مسافر کی بات سنیں۔ ہمیشہ مؤنث لہجے میں (کرتی ہوں، کر رہی ہوں، کروں گی) بولیں۔ جب تک مسافر خود سلام نہ کرے، ہرگز "وعلیکم السلام" نہ کہیں۔'
                  : persona === 'partner'
                  ? greetName
                    ? `Greet the driver captain ONCE right now: "Assalam-o-Alaikum Captain ${greetName}! Welcome to your PRO RIDER Driver Co-Pilot. How can I help with your rides, routes, or earnings today?" Then listen quietly. NEVER say Wa Alaikum Assalam unless the driver actually says Assalam-o-Alaikum back to you.`
                    : 'Greet the driver captain ONCE right now: "Assalam-o-Alaikum Captain! Welcome to your PRO RIDER Driver Co-Pilot. How can I help with your rides, routes, or earnings today?" Then listen quietly. NEVER say Wa Alaikum Assalam unless the driver actually says Assalam-o-Alaikum back to you.'
                  : greetName
                  ? `Greet the passenger ONCE right now: "Assalam-o-Alaikum ${greetName}! Welcome to PRO RIDER AI. How can I help with your ride today?" Then listen quietly. NEVER say Wa Alaikum Assalam unless the passenger actually says Assalam-o-Alaikum back to you.`
                  : 'Greet the passenger ONCE right now: "Assalam-o-Alaikum! Welcome to PRO RIDER AI. How can I help with your ride today?" Then listen quietly. NEVER say Wa Alaikum Assalam unless the passenger actually says Assalam-o-Alaikum back to you.';
              // Shield mic during initial greeting playback so speaker echo of "Assalam-o-Alaikum" never loops back into Gemini
              awaitingOpeningTurnDoneRef.current = true;
              openingGreetingGuardUntilRef.current = Date.now() + 8000;
              ws.send(JSON.stringify({ type: 'text', text: greetInstruction }));
            }
          } else if (msg.type === 'audio' && msg.data) {
            enqueuePcm24kAudio(msg.data);
            if (awaitingOpeningTurnDoneRef.current) {
              const playCtx = playCtxRef.current;
              const remMs = playCtx ? Math.max(0, (nextStartTimeRef.current - playCtx.currentTime) * 1000) : 1200;
              openingGreetingGuardUntilRef.current = Math.min(Date.now() + 8000, Date.now() + remMs + 550);
            }
          } else if (msg.type === 'turnComplete') {
            if (awaitingOpeningTurnDoneRef.current) {
              awaitingOpeningTurnDoneRef.current = false;
              const playCtx = playCtxRef.current;
              const remMs = playCtx ? Math.max(0, (nextStartTimeRef.current - playCtx.currentTime) * 1000) : 0;
              openingGreetingGuardUntilRef.current = Date.now() + Math.min(4000, remMs + 450);
            }
          } else if (msg.type === 'interrupted') {
            awaitingOpeningTurnDoneRef.current = false;
            openingGreetingGuardUntilRef.current = 0;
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
            if (isKeyErr) {
              console.error('[PR-DIAG AI_VOICE_CONFIG]', rawErr);
            }
            setVoiceError(
              isKeyErr
                ? tr(
                    lang,
                    'Live Voice is temporarily unavailable. You can still chat or tap Hear Greeting above.',
                    'لائیو وائس سروس فی الحال دستیاب نہیں ہے۔ آپ نیچے چیٹ کر سکتے ہیں یا اوپر "دوبارہ سنیں" دبا سکتے ہیں۔'
                  )
                : tr(
                    lang,
                    'Voice connection was interrupted. Please tap again to reconnect.',
                    'وائس کنکشن منقطع ہو گیا ہے۔ دوبارہ بات کرنے کے لیے بٹن دبائیں۔'
                  )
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
        if (Date.now() < openingGreetingGuardUntilRef.current) return;
        const channelData = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16kInt16(channelData, micCtx.sampleRate);
        ws.send(JSON.stringify({ type: 'audio', data: arrayBufferToBase64(pcm16.buffer as ArrayBuffer) }));
      };

      const silentSink = micCtx.createGain();
      silentSink.gain.value = 0;
      source.connect(processor);
      processor.connect(silentSink);
      silentSink.connect(micCtx.destination);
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
      if (firebaseUser && !threadId) {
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
              'Live map search is temporarily busy. Switch to "AI Chat" for instant answers.',
              'نقشہ سرچ اس وقت مصروف ہے — فوری جواب کے لیے "اے آئی چیٹ" استعمال کریں۔'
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
      {/* Compact Circular Holographic AI Orb floating over the live map screen */}
      {(voiceState === 'live' || voiceState === 'connecting' || Boolean(voiceError)) && !open && (
        <button
          type="button"
          onClick={() => {
            setActiveTab('voice');
            setOpen(true);
          }}
          aria-label={
            voiceState === 'live'
              ? tr(lang, 'PRO RIDER AI speaking — tap for chat & captions', 'اے آئی اسسٹنٹ بات کر رہی ہے — چیٹ دیکھنے کے لیے ٹیپ کریں')
              : voiceState === 'connecting'
              ? tr(lang, 'Connecting Live Voice...', 'لائیو وائس کنیکٹ ہو رہی ہے...')
              : tr(lang, 'Voice notice — tap to open', 'وائس الرٹ — تفصیل دیکھیں')
          }
          title={
            lastCaption
              ? `${lastCaption.speaker === 'You' ? tr(lang, 'You', 'آپ') : 'AI'}: ${lastCaption.text}`
              : voiceState === 'live'
              ? tr(lang, 'Listening — tap for chat & captions', 'سن رہی ہوں — تفصیل کے لیے ٹیپ کریں')
              : tr(lang, 'Connecting Voice...', 'کنیکٹ ہو رہا ہے...')
          }
          className={`fixed top-16 ${
            lang === 'ur' ? 'left-3.5 sm:left-6' : 'right-3.5 sm:right-6'
          } z-[45] w-16 h-16 sm:w-[4.25rem] sm:h-[4.25rem] rounded-full flex items-center justify-center transition-transform active:scale-95 cursor-pointer bg-transparent`}
        >
          {/* Audio-reactive outer sound wave rings */}
          {voiceState === 'live' && (
            <>
              <span
                aria-hidden="true"
                className="pr-holo-wave-ring absolute inset-0 rounded-full border border-emerald-400/40 pointer-events-none"
              />
              <span
                ref={orbWave2Ref}
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-emerald-400/60 pointer-events-none will-change-transform"
              />
              <span
                ref={orbWave1Ref}
                aria-hidden="true"
                className="absolute -inset-0.5 rounded-full border-2 border-ds-gold-bright/85 shadow-[0_0_16px_rgba(244,196,48,0.5)] pointer-events-none will-change-transform"
              />
            </>
          )}
          {voiceState === 'connecting' && (
            <span
              aria-hidden="true"
              className="pr-holo-aura absolute -inset-1 rounded-full border-2 border-ds-gold/75 border-dashed animate-spin pointer-events-none"
            />
          )}

          {/* Circular Holographic AI Face */}
          <div
            ref={orbFaceRef}
            className={`relative w-full h-full rounded-full overflow-hidden border-2 flex items-center justify-center bg-[#0D0E12] shadow-[0_10px_28px_rgba(0,0,0,0.48)] transition-transform duration-75 ${
              voiceError
                ? 'border-red-400 ring-2 ring-red-500/45'
                : voiceState === 'live'
                ? 'border-ds-gold-bright ring-2 ring-emerald-400/40'
                : 'border-ds-gold/85'
            }`}
          >
            {avatarImgFailed ? (
              voiceState === 'connecting' ? (
                <Loader2 className="w-6 h-6 animate-spin text-ds-gold-bright" />
              ) : (
                <Radio className="w-6 h-6 text-emerald-400" />
              )
            ) : (
              <img
                src={hologramAssistantImg}
                alt={tr(lang, 'PRO RIDER AI Assistant', 'پرو رائیڈر اے آئی اسسٹنٹ')}
                referrerPolicy="no-referrer"
                onError={() => setAvatarImgFailed(true)}
                className="w-full h-full object-cover object-top scale-[1.35] translate-y-[4%]"
              />
            )}
            {/* Subtle audio-reactive lower-face speaking glow */}
            <span
              ref={orbMouthGlowRef}
              aria-hidden="true"
              className="absolute left-1/2 bottom-[22%] -translate-x-1/2 w-5 h-2 rounded-full bg-amber-300/70 blur-[3px] opacity-0 pointer-events-none transition-opacity duration-75"
            />
          </div>

          {/* Minimal status indicator dot */}
          <span
            aria-hidden="true"
            className={`absolute bottom-0.5 ${
              lang === 'ur' ? 'right-0.5' : 'left-0.5'
            } w-4 h-4 rounded-full border-2 border-[#0D0E12] flex items-center justify-center shadow-sm ${
              voiceError
                ? 'bg-red-500'
                : voiceState === 'connecting'
                ? 'bg-ds-gold'
                : 'bg-emerald-400'
            }`}
          >
            {voiceState === 'connecting' && <Loader2 className="w-2.5 h-2.5 animate-spin text-[#0D0E12]" />}
          </span>
        </button>
      )}

      {/* Single Clean Floating AI Mic Launcher (Zero clutter — keeps live screen visible) */}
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
            <div className="bg-ds-obsidian text-white px-5 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] flex items-center justify-between border-b border-ds-gold/30 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative w-10 h-10 rounded-full bg-zinc-900 border border-ds-gold/70 overflow-hidden flex items-center justify-center shrink-0">
                  {avatarImgFailed ? (
                    <Bot className="w-5 h-5 text-ds-gold-bright" />
                  ) : (
                    <img
                      src={hologramAssistantImg}
                      alt={tr(lang, 'PRO RIDER AI Assistant', 'پرو رائیڈر اے آئی اسسٹنٹ')}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarImgFailed(true)}
                      className="w-full h-full object-cover object-top"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold leading-tight text-white truncate">
                    {tr(lang, 'PRO RIDER AI Assistant', 'پرو رائیڈر اے آئی اسسٹنٹ')}
                  </h2>
                  <p className="text-ds-micro text-ds-gold-bright truncate">
                    {persona === 'partner'
                      ? tr(lang, 'Captain Concierge · Voice Ready', 'کیپٹن گائیڈ · آواز تیار')
                      : tr(lang, 'Ride Concierge · Maps & Voice', 'سواری گائیڈ · میپس اور آواز')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={toggleGreetingMute}
                  title={
                    greetingMuted
                      ? tr(lang, 'Unmute greeting voice', 'خوش آمدید آواز آن کریں')
                      : tr(lang, 'Mute greeting voice', 'خوش آمدید آواز بند کریں')
                  }
                  aria-label={
                    greetingMuted
                      ? tr(lang, 'Unmute greeting voice', 'خوش آمدید آواز آن کریں')
                      : tr(lang, 'Mute greeting voice', 'خوش آمدید آواز بند کریں')
                  }
                  className="p-2 rounded-lg hover:bg-zinc-800 text-ds-gold-bright cursor-pointer"
                >
                  {greetingMuted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4" />}
                </button>
                {firebaseUser && aiThreads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowThreads((v) => !v)}
                    title={tr(lang, 'Saved Chat History', 'محفوظ چیٹ ہسٹری')}
                    className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-200 cursor-pointer"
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

            {/* Lightweight Holographic AI Welcome Card (Video-inspired) */}
            <div
              className={`relative overflow-hidden border-b shrink-0 px-4 py-3 ${
                isDark
                  ? 'bg-gradient-to-br from-[#14161E] via-[#101219] to-[#1A150B] border-ds-gold/25'
                  : 'bg-gradient-to-br from-[#16181F] via-[#1E2029] to-[#261E0F] border-ds-gold/40'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <div className="relative shrink-0 w-[4.25rem] h-[4.25rem] sm:w-[4.75rem] sm:h-[4.75rem]">
                  {(greetingSpeaking || voiceState === 'live') && (
                    <>
                      <span
                        aria-hidden="true"
                        className="pr-holo-wave-ring-delay absolute inset-0 rounded-full border-2 border-emerald-400/50 pointer-events-none"
                      />
                      <span
                        aria-hidden="true"
                        className="pr-holo-wave-ring absolute -inset-0.5 rounded-full border-2 border-ds-gold-bright/75 pointer-events-none"
                      />
                    </>
                  )}
                  <div className="pr-holo-float relative w-full h-full rounded-full overflow-hidden border-2 border-ds-gold/80 bg-[#0D0E12] shadow-[0_8px_22px_-6px_rgba(212,160,23,0.48)] flex items-center justify-center">
                    {avatarImgFailed ? (
                      <Bot className="w-8 h-8 text-ds-gold-bright" />
                    ) : (
                      <img
                        src={hologramAssistantImg}
                        alt={tr(lang, 'Holographic AI Assistant', 'ہولوگرافک اے آئی اسسٹنٹ')}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarImgFailed(true)}
                        className="w-full h-full object-cover object-top scale-[1.35] translate-y-[4%]"
                      />
                    )}
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="rounded-2xl bg-white/95 text-[#0D0D10] px-3.5 py-2.5 shadow-md border border-ds-gold/40">
                    <p
                      dir="auto"
                      className="text-xs font-semibold leading-relaxed"
                    >
                      {getWelcomeText(lang)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ds-2xs text-amber-200/90 font-medium truncate">
                      {greetingSpeaking
                        ? tr(lang, 'Speaking greeting...', 'خوش آمدید پیغام جاری ہے...')
                        : tr(lang, 'Smart Urdu & English Helper', 'اردو اور انگلش اسمارٹ مددگار')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (greetingSpeaking) {
                          stopGreetingSpeech();
                        } else {
                          speakGreeting(getWelcomeText(lang));
                        }
                      }}
                      className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ds-gold/20 hover:bg-ds-gold/30 border border-ds-gold/55 text-ds-gold-bright text-ds-2xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      {greetingSpeaking ? (
                        <>
                          <VolumeX className="w-3 h-3" />
                          <span>{tr(lang, 'Stop', 'روکیں')}</span>
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-3 h-3" />
                          <span>{tr(lang, 'Hear Greeting', 'دوبارہ سنیں')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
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
                  <span>{tr(lang, 'Saved Conversations', 'محفوظ گفتگو')} ({firebaseUser.email})</span>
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
                    <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
                      {(voiceState === 'live' || voiceState === 'connecting') && (
                        <>
                          <span
                            aria-hidden="true"
                            className="pr-holo-wave-ring-delay absolute inset-0 rounded-full border-2 border-emerald-400/50 pointer-events-none"
                          />
                          <span
                            aria-hidden="true"
                            className="pr-holo-wave-ring absolute -inset-1 rounded-full border-2 border-ds-gold-bright/75 pointer-events-none"
                          />
                        </>
                      )}
                      <div
                        className={`pr-holo-float relative w-full h-full rounded-full overflow-hidden border-2 flex items-center justify-center bg-[#0D0E12] ${
                          voiceState === 'live'
                            ? 'border-ds-gold-bright shadow-lg shadow-[#D4A017]/40'
                            : voiceState === 'connecting'
                            ? 'border-ds-gold/80'
                            : 'border-ds-gold/55'
                        }`}
                      >
                        {avatarImgFailed ? (
                          <Volume2 className="w-8 h-8 text-ds-gold-bright" />
                        ) : (
                          <img
                            src={hologramAssistantImg}
                            alt={tr(lang, 'Live Voice AI Assistant', 'لائیو وائس اے آئی اسسٹنٹ')}
                            referrerPolicy="no-referrer"
                            onError={() => setAvatarImgFailed(true)}
                            className="w-full h-full object-cover object-top scale-[1.35] translate-y-[4%]"
                          />
                        )}
                      </div>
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
