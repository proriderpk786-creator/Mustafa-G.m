import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Bot,
  Database,
  FolderOpen,
  Mic,
  MicOff,
  Power,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import type { Language } from '../../types';
import { apiRequest } from '../../utils/api';

export type AdminAiNavTargetTab =
  | 'dashboard'
  | 'home_layouts'
  | 'bookings'
  | 'finance'
  | 'partners'
  | 'passengers'
  | 'fleet'
  | 'zones'
  | 'tickets'
  | 'security'
  | 'ai_assistant';

export interface AdminAiToggles {
  masterEnabled: boolean;
  collectRides: boolean;
  collectFinance: boolean;
  collectPartners: boolean;
  collectPassengers: boolean;
  collectFleetZones: boolean;
  collectSupportSafety: boolean;
  verbalMemoryEnabled: boolean;
  autoSpeakResponses: boolean;
}

export interface AdminAiRecord {
  id: string;
  kind: 'snapshot' | 'memory' | 'briefing';
  category: string;
  title: string;
  summary: string;
  spokenSummary: string;
  payloadJson: string;
  storageLocation: string;
  targetTab: AdminAiNavTargetTab | string;
  createdBy: string;
  createdAt: string;
}

interface StorageLocationEntry {
  category: string;
  tab: AdminAiNavTargetTab;
  labelEn: string;
  labelUr: string;
  whereEn: string;
  whereUr: string;
}

interface ChatEntry {
  id: string;
  role: 'admin' | 'assistant';
  text: string;
  spokenSummary?: string;
  storageLocation?: string;
  targetTab?: AdminAiNavTargetTab;
  savedTitle?: string;
  createdAt: string;
}

interface AdminAiAssistantTabProps {
  lang: Language;
  onNavigateTab: (tab: AdminAiNavTargetTab) => void;
  runAdminApi: <T>(action: () => Promise<T>) => Promise<T>;
}

const DEFAULT_TOGGLES: AdminAiToggles = {
  masterEnabled: true,
  collectRides: true,
  collectFinance: true,
  collectPartners: true,
  collectPassengers: true,
  collectFleetZones: true,
  collectSupportSafety: true,
  verbalMemoryEnabled: true,
  autoSpeakResponses: true,
};

const DEFAULT_LOCATIONS: StorageLocationEntry[] = [
  {
    category: 'Rides & Bookings',
    tab: 'bookings',
    labelEn: 'Rides & Routes',
    labelUr: 'رائیڈز اور روٹس',
    whereEn: 'Admin Sidebar → Rides & Routes',
    whereUr: 'ایڈمن سائیڈ بار → رائیڈز اور روٹس',
  },
  {
    category: 'Revenue, Wallets & Top-Ups',
    tab: 'finance',
    labelEn: 'Wallet & Settlements',
    labelUr: 'والیٹ اور ادائیگیاں',
    whereEn: 'Admin Sidebar → Wallet & Settlements',
    whereUr: 'ایڈمن سائیڈ بار → والیٹ اور ادائیگیاں',
  },
  {
    category: 'Pro Partners & Docs',
    tab: 'partners',
    labelEn: 'Pro Partners & Docs',
    labelUr: 'پرو پارٹنرز اور دستاویزات',
    whereEn: 'Admin Sidebar → Pro Partners & Docs',
    whereUr: 'ایڈمن سائیڈ بار → پرو پارٹنرز اور دستاویزات',
  },
  {
    category: 'Passengers & Accounts',
    tab: 'passengers',
    labelEn: 'Passengers & Accounts',
    labelUr: 'مسافر اور اکاؤنٹس',
    whereEn: 'Admin Sidebar → Passengers & Accounts',
    whereUr: 'ایڈمن سائیڈ بار → مسافر اور اکاؤنٹس',
  },
  {
    category: 'Fleet & Zones',
    tab: 'fleet',
    labelEn: 'Fleet & Vehicle Photos',
    labelUr: 'گاڑیاں اور فوٹوز',
    whereEn: 'Admin Sidebar → Fleet & Vehicle Photos / Heat Map',
    whereUr: 'ایڈمن سائیڈ بار → گاڑیاں اور فوٹوز / ہیٹ میپ',
  },
  {
    category: 'Support & Safety',
    tab: 'tickets',
    labelEn: 'Support Tickets',
    labelUr: 'سپورٹ ٹکٹس',
    whereEn: 'Admin Sidebar → Support Tickets',
    whereUr: 'ایڈمن سائیڈ بار → سپورٹ ٹکٹس',
  },
  {
    category: '3 Home Layouts (ON/OFF)',
    tab: 'home_layouts',
    labelEn: 'Home Layouts (ON/OFF)',
    labelUr: 'ہوم لے آؤٹس (آن/آف)',
    whereEn: 'Admin Sidebar → Home Layouts (ON/OFF)',
    whereUr: 'ایڈمن سائیڈ بار → ہوم لے آؤٹس (آن/آف)',
  },
];

export const AdminAiAssistantTab: React.FC<AdminAiAssistantTabProps> = ({
  lang,
  onNavigateTab,
  runAdminApi,
}) => {
  const toast = useToast();
  const {
    saveAdminAiTogglesToFirestore,
    fetchAdminAiTogglesFromFirestore,
    saveAdminAiRecordToFirestore,
    fetchAdminAiRecordsFromFirestore,
    deleteAdminAiRecordFromFirestore,
  } = useFirebase();

  const [toggles, setToggles] = useState<AdminAiToggles>(DEFAULT_TOGGLES);
  const [records, setRecords] = useState<AdminAiRecord[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocationEntry[]>(DEFAULT_LOCATIONS);
  const [loading, setLoading] = useState(true);
  const [collecting, setCollecting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [savingToggleKey, setSavingToggleKey] = useState<string | null>(null);

  const [promptText, setPromptText] = useState('');
  const [forceSaveMemory, setForceSaveMemory] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatEntry[]>([]);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const [archiveFilter, setArchiveFilter] = useState<'all' | 'snapshot' | 'memory'>('all');
  const [archiveSearch, setArchiveSearch] = useState('');
  const [expandedRecordId, setExpandedRecordId] = useState<string | null>(null);

  const [newMemoryTitle, setNewMemoryTitle] = useState('');
  const [newMemoryBody, setNewMemoryBody] = useState('');
  const [savingDirectMemory, setSavingDirectMemory] = useState(false);

  const speakText = useCallback(
    (text: string, id: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        toast.info(
          tr(lang, 'Voice playback is not supported on this browser.', 'اس براؤزر پر آڈیو پلے بیک دستیاب نہیں ہے۔')
        );
        return;
      }
      window.speechSynthesis.cancel();
      if (speakingId === id) {
        setSpeakingId(null);
        return;
      }
      const isUrdu = /[\u0600-\u06FF]/.test(text);
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = isUrdu ? 'ur-PK' : 'en-GB';
      const voices = window.speechSynthesis.getVoices() || [];
      const femaleHint =
        /(female|aoede|leda|uzma|saima|ayesha|zoya|priya|swara|heera|kalpana|neerja|ananya|lekha|veena|shreya|nisha|kajal|kavya|samantha|victoria|karen|tessa|moira|zira|aria|jenny|sonia|libby|emma|ava|olivia|google.*(female|uk english female|hindi|us english))/i;
      const maleExclude =
        /(\bmale\b|asad|salman|rishi|david|mark|george|daniel|alex|fred|thomas|arthur|oliver|ravi|prabhat|hemant|madhur|guy|ryan|william|eric|andrew|brian|christopher)/i;
      const isLikelyFemale = (v: SpeechSynthesisVoice) =>
        femaleHint.test(v.name) && !maleExclude.test(v.name);
      const notLikelyMale = (v: SpeechSynthesisVoice) => !maleExclude.test(v.name);
      let preferred: SpeechSynthesisVoice | null = null;
      if (isUrdu) {
        const urVoices = voices.filter((v) => /^ur/i.test(v.lang));
        preferred =
          urVoices.find(isLikelyFemale) ||
          urVoices.find(notLikelyMale) ||
          voices.find((v) => /^hi/i.test(v.lang) && isLikelyFemale(v)) ||
          voices.find((v) => /^hi/i.test(v.lang) && notLikelyMale(v)) ||
          urVoices[0] ||
          voices.find((v) => /^hi/i.test(v.lang)) ||
          null;
      }
      if (!preferred) {
        preferred =
          voices.find((v) => /^en/i.test(v.lang) && isLikelyFemale(v)) ||
          voices.find((v) => /^en-(GB|US|IN|PK)/i.test(v.lang) && notLikelyMale(v)) ||
          voices.find((v) => /^en-(GB|US|IN|PK)/i.test(v.lang)) ||
          voices[0] ||
          null;
      }
      if (preferred) {
        utter.voice = preferred;
        if (preferred.lang) utter.lang = preferred.lang;
      }
      utter.pitch = 1.18;
      utter.rate = isUrdu ? 0.94 : 0.97;
      utter.onend = () => setSpeakingId(null);
      utter.onerror = () => setSpeakingId(null);
      setSpeakingId(id);
      window.speechSynthesis.speak(utter);
    },
    [lang, speakingId, toast]
  );

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const [serverRes, cloudToggles, cloudRecords] = await Promise.all([
        runAdminApi(() =>
          apiRequest<{
            toggles: AdminAiToggles;
            records: AdminAiRecord[];
            storageLocations?: StorageLocationEntry[];
          }>('/api/admin/ai-assistant/state', { role: 'admin' })
        ).catch(() => null),
        fetchAdminAiTogglesFromFirestore().catch(() => null),
        fetchAdminAiRecordsFromFirestore().catch(() => []),
      ]);

      if (serverRes?.toggles) {
        setToggles(serverRes.toggles);
      } else if (cloudToggles) {
        setToggles({ ...DEFAULT_TOGGLES, ...cloudToggles });
      }

      if (Array.isArray(serverRes?.storageLocations) && serverRes.storageLocations.length > 0) {
        setStorageLocations(serverRes.storageLocations);
      }

      const mergedMap = new Map<string, AdminAiRecord>();
      for (const rec of serverRes?.records || []) {
        if (rec?.id) mergedMap.set(rec.id, rec);
      }
      for (const rec of cloudRecords || []) {
        if (rec?.id && !mergedMap.has(rec.id)) {
          mergedMap.set(rec.id, rec as AdminAiRecord);
        }
      }
      const combined = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      setRecords(combined);
    } finally {
      setLoading(false);
    }
  }, [fetchAdminAiRecordsFromFirestore, fetchAdminAiTogglesFromFirestore, runAdminApi]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const updateToggles = async (patch: Partial<AdminAiToggles>, keyLabel: string) => {
    const next: AdminAiToggles = { ...toggles, ...patch };
    setToggles(next);
    setSavingToggleKey(keyLabel);
    try {
      await runAdminApi(() =>
        apiRequest('/api/admin/ai-assistant/toggles', {
          method: 'PUT',
          role: 'admin',
          body: next,
        })
      );
      await saveAdminAiTogglesToFirestore(next).catch(() => false);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to update switch.', 'سوئچ محفوظ نہیں ہو سکا۔'));
    } finally {
      setSavingToggleKey(null);
    }
  };

  const handleCollectEnabledData = async () => {
    if (!toggles.masterEnabled) {
      toast.warning(
        tr(lang, 'Turn Master Data Collection ON first.', 'پہلے ماسٹر ڈیٹا کلیکشن سوئچ آن کریں۔')
      );
      return;
    }
    setCollecting(true);
    try {
      const res = await runAdminApi(() =>
        apiRequest<{
          ok: boolean;
          record: AdminAiRecord;
          answer: string;
          spokenSummary: string;
          storageLocation: string;
          targetTab: AdminAiNavTargetTab;
        }>('/api/admin/ai-assistant/collect', {
          method: 'POST',
          role: 'admin',
          body: { lang },
        })
      );
      if (res.record) {
        setRecords((prev) => [res.record, ...prev.filter((r) => r.id !== res.record.id)]);
        await saveAdminAiRecordToFirestore(res.record).catch(() => false);
      }
      const replyId = `collect-${Date.now()}`;
      setChatHistory((prev) => [
        {
          id: replyId,
          role: 'assistant',
          text: res.answer,
          spokenSummary: res.spokenSummary,
          storageLocation: res.storageLocation,
          targetTab: res.targetTab || 'ai_assistant',
          savedTitle: res.record?.title,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      if (toggles.autoSpeakResponses && res.spokenSummary) {
        speakText(res.spokenSummary, replyId);
      }
      toast.success(
        tr(
          lang,
          `Data collected & saved to ${res.storageLocation}`,
          `ڈیٹا جمع کر کے "${res.storageLocation}" میں محفوظ کر دیا گیا`
        )
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Data collection failed.', 'ڈیٹا جمع کرنے میں خرابی آئی۔'));
    } finally {
      setCollecting(false);
    }
  };

  const handleAskAssistant = async (overridePrompt?: string) => {
    const clean = (overridePrompt ?? promptText).trim();
    if (!clean) return;
    setAsking(true);
    const adminMsgId = `adm-${Date.now()}`;
    setChatHistory((prev) => [
      {
        id: adminMsgId,
        role: 'admin',
        text: clean,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    if (!overridePrompt) setPromptText('');

    try {
      const res = await runAdminApi(() =>
        apiRequest<{
          ok: boolean;
          answer: string;
          spokenSummary: string;
          recommendedTab: AdminAiNavTargetTab;
          storageLocationLabel: string;
          savedRecord?: AdminAiRecord | null;
        }>('/api/admin/ai-assistant/ask', {
          method: 'POST',
          role: 'admin',
          body: { prompt: clean, lang, saveAsMemory: forceSaveMemory },
        })
      );

      if (res.savedRecord) {
        setRecords((prev) => [res.savedRecord!, ...prev.filter((r) => r.id !== res.savedRecord!.id)]);
        await saveAdminAiRecordToFirestore(res.savedRecord).catch(() => false);
      }

      const aiMsgId = `ai-${Date.now()}`;
      setChatHistory((prev) => [
        {
          id: aiMsgId,
          role: 'assistant',
          text: res.answer,
          spokenSummary: res.spokenSummary,
          storageLocation: res.storageLocationLabel,
          targetTab: res.recommendedTab,
          savedTitle: res.savedRecord?.title,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);

      if (forceSaveMemory) setForceSaveMemory(false);

      if (toggles.autoSpeakResponses && res.spokenSummary) {
        speakText(res.spokenSummary, aiMsgId);
      }
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Assistant could not respond.', 'اسسٹنٹ جواب نہیں دے سکا۔'));
    } finally {
      setAsking(false);
    }
  };

  const handleToggleVoiceMic = () => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.warning(
        tr(
          lang,
          'Voice microphone recognition requires Chrome/Edge speech support.',
          'وائس مائیک سپورٹ کے لیے کروم یا ایج براؤزر استعمال کریں یا نیچے لکھ کر ہدایت دیں۔'
        )
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      let latestTranscript = '';

      rec.onresult = (ev: any) => {
        const transcript = Array.from(ev.results || [])
          .map((r: any) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        latestTranscript = transcript;
        setPromptText(transcript);
      };

      rec.onerror = () => {
        setListening(false);
      };

      rec.onend = () => {
        setListening(false);
        if (latestTranscript.trim()) {
          void handleAskAssistant(latestTranscript.trim());
        }
      };

      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleSaveDirectMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryTitle.trim() || !newMemoryBody.trim()) {
      toast.warning(
        tr(lang, 'Enter both title and instruction to remember.', 'عنوان اور یاد رکھنے والی ہدایت دونوں لکھیں۔')
      );
      return;
    }
    setSavingDirectMemory(true);
    try {
      const res = await runAdminApi(() =>
        apiRequest<{ ok: boolean; record: AdminAiRecord }>('/api/admin/ai-assistant/memory', {
          method: 'POST',
          role: 'admin',
          body: {
            title: newMemoryTitle.trim(),
            summary: newMemoryBody.trim(),
            category: 'owner_instruction',
            targetTab: 'ai_assistant',
          },
        })
      );
      if (res.record) {
        setRecords((prev) => [res.record, ...prev]);
        await saveAdminAiRecordToFirestore(res.record).catch(() => false);
      }
      setNewMemoryTitle('');
      setNewMemoryBody('');
      toast.success(
        tr(
          lang,
          'Memory saved permanently to Admin AI Vault!',
          'یادداشت مستقل طور پر ایڈمن AI والٹ میں محفوظ ہو گئی!'
        )
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to save memory.', 'یادداشت محفوظ نہیں ہو سکی۔'));
    } finally {
      setSavingDirectMemory(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await runAdminApi(() =>
        apiRequest(`/api/admin/ai-assistant/records/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          role: 'admin',
        })
      );
    } catch {
      // Allow deleting Firestore-only fallback records too
    }
    await deleteAdminAiRecordFromFirestore(id).catch(() => false);
    setRecords((prev) => prev.filter((r) => r.id !== id));
    toast.success(tr(lang, 'Saved record removed.', 'محفوظ ریکارڈ حذف کر دیا گیا۔'));
  };

  const categorySwitchDefs: Array<{
    key: keyof AdminAiToggles;
    titleEn: string;
    titleUr: string;
    descEn: string;
    descUr: string;
    targetTab?: AdminAiNavTargetTab;
  }> = [
    {
      key: 'collectRides',
      titleEn: 'Rides & Daily Routes',
      titleUr: 'رائیڈز اور روزانہ روٹس',
      descEn: 'Bookings, live status, schedules & active driver routes',
      descUr: 'موجودہ بکنگز، اسٹیٹس، ماہانہ شیڈول اور ڈرائیور روٹس',
      targetTab: 'bookings',
    },
    {
      key: 'collectFinance',
      titleEn: 'Revenue, Wallets & Top-Ups',
      titleUr: 'آمدنی، والیٹس اور ٹاپ اپس',
      descEn: 'GMV, commissions, pending top-ups & settlements',
      descUr: 'کل کمائی، کمیشن، پینڈنگ ٹاپ اپس اور ادائیگیاں',
      targetTab: 'finance',
    },
    {
      key: 'collectPartners',
      titleEn: 'Pro Partners & Docs',
      titleUr: 'پرو پارٹنرز اور دستاویزات',
      descEn: 'Approved captains, pending docs & online supply',
      descUr: 'تصدیق شدہ ڈرائیورز، دستاویزات اور آن لائن کیپٹنز',
      targetTab: 'partners',
    },
    {
      key: 'collectPassengers',
      titleEn: 'Passengers & Accounts',
      titleUr: 'مسافر اور اکاؤنٹس',
      descEn: 'Registered riders count and recent sign-ups',
      descUr: 'رجسٹرڈ مسافروں کی تعداد اور نئے اکاؤنٹس',
      targetTab: 'passengers',
    },
    {
      key: 'collectFleetZones',
      titleEn: 'Fleet, Zones & Home Modes',
      titleUr: 'گاڑیاں، زونز اور ہوم موڈز',
      descEn: 'Vehicle categories, rates, active zones & enabled home layouts',
      descUr: 'گاڑیوں کے ریٹس، زونز اور آن ہوم لے آؤٹس',
      targetTab: 'fleet',
    },
    {
      key: 'collectSupportSafety',
      titleEn: 'Support & Safety Alerts',
      titleUr: 'سپورٹ ٹکٹس اور سیفٹی الرٹس',
      descEn: 'Open support complaints and SOS/safety flags',
      descUr: 'کھلے سپورٹ ٹکٹس اور حفاظتی الرٹس',
      targetTab: 'tickets',
    },
    {
      key: 'verbalMemoryEnabled',
      titleEn: 'Verbal & Persistent Memory',
      titleUr: 'زبانی اور مستقل یادداشت',
      descEn: 'Remember owner rules, notes & voice instructions permanently',
      descUr: 'ایڈمن کی زبانی و تحریری ہدایات ہمیشہ یاد رکھے',
    },
    {
      key: 'autoSpeakResponses',
      titleEn: 'Verbal Voice Playback',
      titleUr: 'زبانی آڈیو جواب (بول کر بتائے)',
      descEn: 'Speak AI briefings and saved confirmations aloud automatically',
      descUr: 'رپورٹ اور جواب خودکار طریقے سے بول کر سنائے',
    },
  ];

  const activeDataCount = useMemo(() => {
    if (!toggles.masterEnabled) return 0;
    return [
      toggles.collectRides,
      toggles.collectFinance,
      toggles.collectPartners,
      toggles.collectPassengers,
      toggles.collectFleetZones,
      toggles.collectSupportSafety,
    ].filter(Boolean).length;
  }, [toggles]);

  const filteredRecords = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return records.filter((rec) => {
      if (archiveFilter !== 'all' && rec.kind !== archiveFilter) return false;
      if (!q) return true;
      return (
        rec.title.toLowerCase().includes(q) ||
        rec.summary.toLowerCase().includes(q) ||
        rec.category.toLowerCase().includes(q) ||
        rec.storageLocation.toLowerCase().includes(q)
      );
    });
  }, [records, archiveFilter, archiveSearch]);

  return (
    <div className="space-y-6">
      {/* Top Executive Header + Master Switch + Collect Action */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-800 flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-ds-gold-deep" />
              <span>{tr(lang, 'Admin AI & Persistent Memory Vault', 'ایڈمن اے آئی اسسٹنٹ اور مستقل ڈیٹا والٹ')}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-ds-text">
              {tr(lang, 'Admin AI Copilot, Data Switches & Archive Guide', 'ایڈمن اے آئی اسسٹنٹ — ڈیٹا آن/آف سوئچز اور یادداشت سسٹم')}
            </h1>
            <p className="text-xs text-zinc-600 max-w-3xl leading-relaxed">
              {tr(
                lang,
                'Turn individual ON/OFF switches below to decide which platform data the AI collects. Ask or speak commands in Urdu or English, save permanent instructions verbally or in writing, and open any archived record or live section in one click.',
                'نیچے دیے گئے آن/آف بٹنوں سے خود طے کریں کہ AI کون سا ڈیٹا جمع کرے اور کون سا بند رہے۔ اردو یا انگلش میں بول کر یا لکھ کر ہدایات دیں—AI زبانی و تحریری دونوں شکلوں میں یاد رکھے گا اور بتائے گا کہ سارا ڈیٹا کہاں محفوظ ہے۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={toggles.masterEnabled}
              disabled={savingToggleKey !== null}
              onClick={() => updateToggles({ masterEnabled: !toggles.masterEnabled }, 'master')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-extrabold whitespace-nowrap cursor-pointer ${
                toggles.masterEnabled
                  ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                  : 'bg-zinc-200 border-zinc-300 text-zinc-700 hover:bg-zinc-300'
              }`}
            >
              <Power className="w-4 h-4" />
              <span>
                {toggles.masterEnabled
                  ? tr(lang, 'Master Collection: ON', 'ماسٹر کلیکشن: آن')
                  : tr(lang, 'Master Collection: OFF', 'ماسٹر کلیکشن: آف')}
              </span>
            </button>

            <button
              type="button"
              disabled={collecting || !toggles.masterEnabled}
              onClick={handleCollectEnabledData}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ds-gold hover:bg-ds-gold-bright text-[#0D0D10] text-xs font-extrabold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${collecting ? 'animate-spin' : ''}`} />
              <span>
                {collecting
                  ? tr(lang, 'Collecting Data...', 'ڈیٹا جمع ہو رہا ہے...')
                  : tr(lang, 'Collect Enabled Data Now', 'آن کیٹیگریز کا ڈیٹا جمع کریں')}
              </span>
            </button>
          </div>
        </div>

        {/* Crisp KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-100">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Active Data Sources', 'آن ڈیٹا ذرائع')}
            </div>
            <div className="text-lg font-extrabold text-ds-text tabular-nums mt-0.5">
              {activeDataCount} / 6
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Saved Snapshots', 'محفوظ رپورٹس')}
            </div>
            <div className="text-lg font-extrabold text-ds-text tabular-nums mt-0.5">
              {records.filter((r) => r.kind === 'snapshot').length}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Verbal & Text Memories', 'زبانی و تحریری یادداشتیں')}
            </div>
            <div className="text-lg font-extrabold text-ds-text tabular-nums mt-0.5">
              {records.filter((r) => r.kind === 'memory').length}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Verbal Voice Engine', 'زبانی آواز سسٹم')}
            </div>
            <div className="text-xs font-extrabold text-ds-text mt-1.5">
              {toggles.autoSpeakResponses
                ? tr(lang, 'Auto-Speak ON', 'خودکار آواز آن ہے')
                : tr(lang, 'Text Only (Voice Muted)', 'صرف تحریر (آواز بند)')}
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Switches (Left) + Voice & Text Copilot (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Granular ON/OFF Data Collection Switches */}
        <div className="xl:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-ds-text">
                {tr(lang, 'Data Collection Switches (ON / OFF)', 'ڈیٹا کلیکشن سوئچز (آن / آف)')}
              </h2>
              <p className="text-[11.5px] text-zinc-500 mt-0.5">
                {tr(
                  lang,
                  'Turn OFF any category to block AI from collecting it.',
                  'جو کیٹیگری آف کریں گے AI اس کا ڈیٹا جمع نہیں کرے گا۔'
                )}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  updateToggles(
                    {
                      masterEnabled: true,
                      collectRides: true,
                      collectFinance: true,
                      collectPartners: true,
                      collectPassengers: true,
                      collectFleetZones: true,
                      collectSupportSafety: true,
                      verbalMemoryEnabled: true,
                      autoSpeakResponses: true,
                    },
                    'all-on'
                  )
                }
                className="px-2.5 py-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-[11px] font-bold text-ds-text whitespace-nowrap"
              >
                {tr(lang, 'All ON', 'سب آن')}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateToggles(
                    {
                      collectRides: false,
                      collectFinance: false,
                      collectPartners: false,
                      collectPassengers: false,
                      collectFleetZones: false,
                      collectSupportSafety: false,
                    },
                    'all-data-off'
                  )
                }
                className="px-2.5 py-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-[11px] font-bold text-zinc-600 whitespace-nowrap"
              >
                {tr(lang, 'Data OFF', 'ڈیٹا آف')}
              </button>
            </div>
          </div>

          <div className="divide-y divide-zinc-100">
            {categorySwitchDefs.map((item) => {
              const checked = Boolean(toggles[item.key]);
              const effectivelyOff =
                item.key !== 'verbalMemoryEnabled' &&
                item.key !== 'autoSpeakResponses' &&
                !toggles.masterEnabled;
              const isOn = checked && !effectivelyOff;

              return (
                <div
                  key={item.key}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-ds-text">
                        {tr(lang, item.titleEn, item.titleUr)}
                      </span>
                      {item.targetTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab(item.targetTab!)}
                          className="text-[10.5px] font-semibold text-amber-800 hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>{tr(lang, 'Open', 'کھولیں')}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      {tr(lang, item.descEn, item.descUr)}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    disabled={savingToggleKey !== null}
                    onClick={() => {
                      if (effectivelyOff) {
                        void updateToggles({ masterEnabled: true, [item.key]: true }, String(item.key));
                      } else {
                        void updateToggles({ [item.key]: !checked }, String(item.key));
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isOn
                        ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                        : 'bg-zinc-200 border-zinc-300 text-zinc-700 hover:bg-zinc-300'
                    }`}
                  >
                    {isOn ? tr(lang, 'ON', 'آن') : tr(lang, 'OFF', 'آف')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Voice + Text Admin AI Copilot */}
        <div className="xl:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-ds-text">
                {tr(lang, 'Voice & Written AI Executive Copilot', 'آواز اور تحریری ایڈمن AI اسسٹنٹ')}
              </h2>
              <p className="text-[11.5px] text-zinc-500 mt-0.5">
                {tr(
                  lang,
                  'Speak with the Mic or type a question/rule. AI answers verbally and points directly to stored data.',
                  'مائیک سے بولیں یا لکھ کر سوال/ہدایت دیں۔ AI زبانی جواب دے گی اور ڈیٹا کی صحیح جگہ بھی بتائے گی۔'
                )}
              </p>
            </div>
            {speakingId && (
              <button
                type="button"
                onClick={stopSpeech}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 bg-white text-xs font-bold text-ds-text hover:bg-zinc-50"
              >
                <VolumeX className="w-3.5 h-3.5 text-red-600" />
                <span>{tr(lang, 'Stop Voice', 'آواز بند کریں')}</span>
              </button>
            )}
          </div>

          {/* Quick Owner Prompts */}
          <div className="flex flex-wrap gap-2">
            {[
              {
                en: 'Where is all my saved data stored?',
                ur: 'میرا جمع کیا ہوا سارا ڈیٹا کہاں کہاں ملے گا؟',
              },
              {
                en: 'Summarize enabled live stats right now',
                ur: 'جو کیٹیگریز آن ہیں ان کی تازہ صورتحال بتائیں',
              },
              {
                en: 'Remember: Prioritize pending driver documents & wallet top-ups daily',
                ur: 'یاد رکھو: روزانہ پینڈنگ ڈرائیور کاغذات اور والیٹ ٹاپ اپس سب سے پہلے چیک کرنے ہیں',
              },
            ].map((q, i) => (
              <button
                key={i}
                type="button"
                disabled={asking}
                onClick={() => handleAskAssistant(tr(lang, q.en, q.ur))}
                className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:border-ds-gold hover:bg-amber-50/40 text-[11px] font-semibold text-ds-text text-start transition-colors"
              >
                {tr(lang, q.en, q.ur)}
              </button>
            ))}
          </div>

          {/* Input Box + Mic + Save as Memory Toggle */}
          <div className="space-y-2.5">
            <div className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={handleToggleVoiceMic}
                title={tr(lang, 'Speak instruction / question', 'بول کر سوال یا ہدایت دیں')}
                className={`px-3.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-bold shrink-0 cursor-pointer ${
                  listening
                    ? 'bg-red-600 border-red-700 text-white'
                    : 'bg-zinc-100 border-zinc-300 text-ds-text hover:bg-zinc-200'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{listening ? tr(lang, 'Listening...', 'سن رہا ہے...') : tr(lang, 'Speak', 'بولیں')}</span>
              </button>

              <input
                type="text"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleAskAssistant();
                  }
                }}
                placeholder={tr(
                  lang,
                  'Ask AI or dictate rule to remember (e.g. "Remember from tomorrow...")',
                  'AI سے پوچھیں یا یاد رکھنے کے لیے بولیں/لکھیں (مثلاً: یاد رکھو کل سے...)'
                )}
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-zinc-300 text-xs text-ds-text focus:outline-none focus:border-ds-gold"
              />

              <button
                type="button"
                disabled={asking || !promptText.trim()}
                onClick={() => handleAskAssistant()}
                className="px-4 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright hover:bg-zinc-800 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{asking ? tr(lang, 'Thinking...', 'جواب...') : tr(lang, 'Send', 'بھیجیں')}</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={forceSaveMemory}
                onChange={(e) => setForceSaveMemory(e.target.checked)}
                className="rounded border-zinc-300 accent-[#D4A017]"
              />
              <span>
                {tr(
                  lang,
                  'Save this exchange permanently to Verbal Memories',
                  'اس بات کو مستقل زبانی و تحریری یادداشت میں محفوظ کریں'
                )}
              </span>
            </label>
          </div>

          {/* Conversation Log */}
          <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
            {chatHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-4 text-xs text-zinc-600 leading-relaxed">
                {tr(
                  lang,
                  'Ready. Toggle any ON/OFF data collection switches on the left, click "Collect Enabled Data Now", or speak/ask any question above. All saved snapshots & verbal memories appear permanently below.',
                  'تیار ہے۔ بائیں جانب آن/آف بٹن سیٹ کریں، "آن کیٹیگریز کا ڈیٹا جمع کریں" دبائیں، یا اوپر بول کر/لکھ کر کوئی بھی سوال یا ہدایت دیں۔ محفوظ شدہ تمام رپورٹس اور یادداشتیں نیچے ہمیشہ دستیاب رہیں گی۔'
                )}
              </div>
            ) : (
              chatHistory.map((entry) => (
                <div
                  key={entry.id}
                  className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                    entry.role === 'admin'
                      ? 'border-zinc-200 bg-zinc-50 text-ds-text'
                      : 'border-amber-200 bg-amber-50/40 text-ds-text'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold uppercase tracking-wide text-[10.5px] text-zinc-500">
                      {entry.role === 'admin'
                        ? tr(lang, 'Super Admin', 'سپر ایڈمن')
                        : tr(lang, 'Admin AI Assistant', 'ایڈمن اے آئی اسسٹنٹ')}
                    </span>
                    {entry.role === 'assistant' && (entry.spokenSummary || entry.text) && (
                      <button
                        type="button"
                        onClick={() => speakText(entry.spokenSummary || entry.text, entry.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-300 bg-white text-[11px] font-bold text-amber-900 hover:bg-amber-50"
                      >
                        {speakingId === entry.id ? (
                          <VolumeX className="w-3 h-3 text-red-600" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        <span>
                          {speakingId === entry.id
                            ? tr(lang, 'Stop', 'روکیں')
                            : tr(lang, 'Listen', 'سنیں')}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="whitespace-pre-wrap leading-relaxed text-[12.5px] font-medium">
                    {entry.text}
                  </div>

                  {entry.role === 'assistant' && entry.storageLocation && (
                    <div className="pt-2 border-t border-amber-200/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-amber-950 font-semibold">
                        <FolderOpen className="w-3.5 h-3.5 text-ds-gold-deep shrink-0" />
                        <span>
                          {tr(lang, 'Where to find:', 'کہاں ملے گا:')}{' '}
                          <span className="font-extrabold">{entry.storageLocation}</span>
                        </span>
                      </div>
                      {entry.targetTab && entry.targetTab !== 'ai_assistant' && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab(entry.targetTab!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ds-obsidian text-ds-gold-bright font-bold hover:bg-zinc-800"
                        >
                          <span>{tr(lang, 'Open Section', 'سیکشن کھولیں')}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Quick Storage Directory Guide ("Where All Saved & Live Data Lives") */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-ds-gold-deep" />
          <h2 className="font-display text-base font-bold text-ds-text">
            {tr(lang, 'Where Every Data Type Is Stored (1-Click Navigation)', 'کون سا ڈیٹا کس جگہ محفوظ ہے (فوری کھولیں)')}
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {storageLocations.map((loc) => (
            <button
              key={loc.tab + loc.category}
              type="button"
              onClick={() => onNavigateTab(loc.tab)}
              className="rounded-xl border border-zinc-200 bg-zinc-50/70 hover:border-ds-gold hover:bg-amber-50/30 p-3 text-start transition-colors flex items-start justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-ds-text truncate">
                  {tr(lang, loc.labelEn, loc.labelUr)}
                </div>
                <div className="text-[11px] text-zinc-600 mt-0.5 leading-snug">
                  {tr(lang, loc.whereEn, loc.whereUr)}
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-ds-gold-deep shrink-0 mt-0.5" />
            </button>
          ))}
        </div>
      </div>

      {/* Quick Add Memory + Saved Data & Verbal Memory Archive */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-ds-text">
              {tr(lang, 'Saved Data Archive & Verbal Memories', 'محفوظ شدہ ڈیٹا اور زبانی یادداشتوں کا ریکارڈ')}
            </h2>
            <p className="text-[11.5px] text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Everything AI collected or remembered stays here across sessions. Click Listen to hear any item verbally.',
                'AI نے جو بھی ڈیٹا جمع کیا یا یاد رکھا وہ ہمیشہ یہاں محفوظ رہتا ہے۔ کسی بھی ریکارڈ کو سننے کے لیے "سنیں" دبائیں۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder={tr(lang, 'Search archive...', 'تلاش کریں...')}
                className="ps-8 pe-3 py-1.5 rounded-xl border border-zinc-300 text-xs focus:outline-none focus:border-ds-gold"
              />
            </div>

            {(['all', 'snapshot', 'memory'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setArchiveFilter(f)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap ${
                  archiveFilter === f
                    ? 'bg-ds-obsidian border-ds-obsidian text-ds-gold-bright'
                    : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                {f === 'all'
                  ? tr(lang, 'All', 'سب')
                  : f === 'snapshot'
                  ? tr(lang, 'Collected Reports', 'جمع شدہ رپورٹس')
                  : tr(lang, 'Memories', 'یادداشتیں')}
              </button>
            ))}
          </div>
        </div>

        {/* Inline Add Memory Form */}
        <form
          onSubmit={handleSaveDirectMemory}
          className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
        >
          <input
            type="text"
            value={newMemoryTitle}
            onChange={(e) => setNewMemoryTitle(e.target.value)}
            placeholder={tr(lang, 'Memory title (e.g. Fare Policy)', 'عنوان (مثلاً: کرایہ پالیسی)')}
            className="md:col-span-3 px-3 py-2 rounded-xl border border-zinc-300 bg-white text-xs focus:outline-none focus:border-ds-gold"
          />
          <input
            type="text"
            value={newMemoryBody}
            onChange={(e) => setNewMemoryBody(e.target.value)}
            placeholder={tr(
              lang,
              'Instruction or note AI must remember...',
              'ایڈمن کی ہدایت یا بات جو AI کو ہمیشہ یاد رکھنی ہے...'
            )}
            className="md:col-span-7 px-3 py-2 rounded-xl border border-zinc-300 bg-white text-xs focus:outline-none focus:border-ds-gold"
          />
          <button
            type="submit"
            disabled={savingDirectMemory || !toggles.verbalMemoryEnabled}
            className="md:col-span-2 px-3 py-2 rounded-xl bg-ds-gold hover:bg-ds-gold-bright text-[#0D0D10] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Save Memory', 'محفوظ کریں')}</span>
          </button>
        </form>

        {/* Records List */}
        {loading ? (
          <div className="py-8 text-center text-xs text-zinc-500">
            {tr(lang, 'Loading saved records...', 'محفوظ ریکارڈ لوڈ ہو رہے ہیں...')}
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
            {tr(
              lang,
              'No saved records yet. Click "Collect Enabled Data Now" or save a memory above.',
              'ابھی کوئی ریکارڈ محفوظ نہیں ہے۔ اوپر سے "آن کیٹیگریز کا ڈیٹا جمع کریں" دبائیں یا کوئی یادداشت محفوظ کریں۔'
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRecords.map((rec) => {
              const expanded = expandedRecordId === rec.id;
              return (
                <div
                  key={rec.id}
                  className="rounded-xl border border-zinc-200 bg-white p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold">
                        <span className="uppercase tracking-wide text-amber-800">
                          {rec.kind === 'memory'
                            ? tr(lang, 'Verbal Memory', 'زبانی یادداشت')
                            : tr(lang, 'Collected Snapshot', 'جمع شدہ رپورٹ')}
                        </span>
                        <span className="text-zinc-400">·</span>
                        <span className="text-zinc-500 truncate max-w-xs">{rec.category}</span>
                        <span className="text-zinc-400">·</span>
                        <span className="text-zinc-500 font-mono">
                          {rec.createdAt ? new Date(rec.createdAt).toLocaleString() : ''}
                        </span>
                      </div>
                      <h3 className="text-sm font-extrabold text-ds-text">{rec.title}</h3>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => speakText(rec.spokenSummary || rec.summary, rec.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-[11px] font-bold text-ds-text"
                      >
                        {speakingId === rec.id ? (
                          <VolumeX className="w-3.5 h-3.5 text-red-600" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-ds-gold-deep" />
                        )}
                        <span>{speakingId === rec.id ? tr(lang, 'Stop', 'روکیں') : tr(lang, 'Listen', 'سنیں')}</span>
                      </button>

                      {rec.targetTab && rec.targetTab !== 'ai_assistant' && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab(rec.targetTab as AdminAiNavTargetTab)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-[11px] font-bold text-ds-text"
                        >
                          <span>{tr(lang, 'Open Section', 'کھولیں')}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setExpandedRecordId(expanded ? null : rec.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-[11px] font-semibold text-zinc-600"
                      >
                        {expanded ? tr(lang, 'Hide Raw', 'بند کریں') : tr(lang, 'Details', 'تفصیل')}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteRecord(rec.id)}
                        title={tr(lang, 'Delete record', 'حذف کریں')}
                        className="p-1.5 rounded-lg border border-zinc-200 hover:border-red-300 hover:bg-red-50 text-zinc-500 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-700 leading-relaxed whitespace-pre-wrap">
                    {rec.summary}
                  </p>

                  <div className="text-[11px] text-zinc-500 font-medium">
                    {tr(lang, 'Storage Location:', 'محفوظ جگہ:')} {rec.storageLocation}
                  </div>

                  {expanded && rec.payloadJson && (
                    <pre className="rounded-xl bg-zinc-950 text-zinc-100 p-3 text-[11px] overflow-x-auto max-h-60 font-mono">
                      {(() => {
                        try {
                          return JSON.stringify(JSON.parse(rec.payloadJson), null, 2);
                        } catch {
                          return rec.payloadJson;
                        }
                      })()}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
