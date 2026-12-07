import React, { useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  Send,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

interface SecureCallAndChatModalProps {
  isOpen: boolean;
  role: 'passenger' | 'partner';
  peerName: string;
  peerRoleLabel: string;
  maskedNumber?: string;
  lang: Language;
  onClose: () => void;
}

interface MessageItem {
  id: string;
  sender: 'me' | 'peer' | 'system';
  text: string;
  timestamp: string;
  type?: 'text' | 'voice';
}

export const SecureCallAndChatModal: React.FC<SecureCallAndChatModalProps> = ({
  isOpen,
  role,
  peerName,
  peerRoleLabel,
  maskedNumber = '+92 312 5007782 (Masked PR-786)',
  lang,
  onClose,
}) => {
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState<'chat' | 'call'>('call');
  const [callState, setCallState] = useState<'ringing' | 'connected' | 'ended'>('ringing');
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);

  const [messages, setMessages] = useState<MessageItem[]>([
    {
      id: 'm1',
      sender: 'system',
      text: tr(
        lang,
        'Secure Platform Masking Active: Your personal phone numbers are hidden for privacy and safety.',
        'محفوظ پلیٹ فارم نمبر ماسکنگ فعال: آپ کے ذاتی فون نمبرز پرائیویسی اور سیکیورٹی کے لیے پوشیدہ ہیں۔'
      ),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
    {
      id: 'm2',
      sender: 'peer',
      text: tr(
        lang,
        `Assalam-o-Alaikum! I am on my way to your pickup point.`,
        'السلام علیکم! میں آپ کے پک اپ پوائنٹ کی طرف آ رہا ہوں۔'
      ),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [inputVal, setInputVal] = useState('');

  if (!isOpen) return null;

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputVal.trim()) return;
    const newMsg: MessageItem = {
      id: String(Date.now()),
      sender: 'me',
      text: inputVal.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, newMsg]);
    setInputVal('');

    setTimeout(() => {
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now() + 1),
          sender: 'peer',
          text: tr(lang, 'Got it. Thank you!', 'سمجھ آ گیا، شکریہ!'),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }, 2000);
  };

  const handleSendVoiceMessage = () => {
    const voiceMsg: MessageItem = {
      id: String(Date.now()),
      sender: 'me',
      text: tr(lang, '🎤 Secure Voice Note (0:04s)', '🎤 محفوظ وائس نوٹ (0:04 سیکنڈ)'),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      type: 'voice',
    };
    setMessages((prev) => [...prev, voiceMsg]);
  };

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border flex flex-col ${
          isDark ? 'bg-[#131419] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
        }`}
      >
        {/* Header */}
        <div className="bg-[#0D0D10] text-white px-4 py-3.5 flex items-center justify-between border-b border-[#D4A017]/40 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#D4A017] text-[#0D0D10] flex items-center justify-center font-bold text-base shrink-0 shadow-inner">
              {peerName.charAt(0)}
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-sm sm:text-base text-white truncate">
                {peerName}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#F4C430] font-mono truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{maskedNumber}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="grid grid-cols-2 bg-zinc-900 border-b border-zinc-800 p-1 text-xs font-bold text-center">
          <button
            type="button"
            onClick={() => setActiveTab('call')}
            className={`py-2.5 rounded-xl transition-colors ${
              activeTab === 'call' ? 'bg-[#D4A017] text-[#0D0D10]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {tr(lang, 'Secure In-App Call', 'محفوظ ان ایپ کال')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`py-2.5 rounded-xl transition-colors ${
              activeTab === 'chat' ? 'bg-[#D4A017] text-[#0D0D10]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {tr(lang, 'Secure Chat & Voice', 'محفوظ چیٹ اور وائس')}
          </button>
        </div>

        {/* Call Tab View */}
        {activeTab === 'call' && (
          <div className="p-6 sm:p-8 flex flex-col items-center justify-center space-y-6 bg-gradient-to-b from-[#0D0D10] to-[#16171C]">
            <div className="relative">
              <div className="w-24 h-24 rounded-full bg-gradient-to-br from-[#FEF08A] via-[#F4C430] to-[#D4A017] text-[#0D0D10] flex items-center justify-center font-display font-black text-3xl shadow-[0_0_40px_rgba(244,196,48,0.4)]">
                {peerName.charAt(0)}
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 border-2 border-black flex items-center justify-center">
                <PhoneCall className="w-3 h-3 text-white" />
              </div>
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-lg font-bold text-white">{peerName}</h3>
              <p className="text-xs text-zinc-400">{peerRoleLabel}</p>
              <p className="text-xs font-mono text-emerald-400 pt-2">
                {callState === 'ringing'
                  ? tr(lang, 'Secure Masked Proxy Ringing...', 'محفوظ پراکسی کال مل رہی ہے...')
                  : callState === 'connected'
                  ? tr(lang, 'Secure Call Connected (01:24)', 'محفوظ کال منسلک ہے (01:24)')
                  : tr(lang, 'Call Ended', 'کال ختم ہو گئی')}
              </p>
            </div>

            {/* In-call controls */}
            <div className="flex items-center gap-4 pt-4">
              <button
                type="button"
                onClick={() => setMuted(!muted)}
                className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
                  muted ? 'bg-red-500/20 border-red-500 text-red-400' : 'bg-zinc-800 border-zinc-700 text-white'
                }`}
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (callState === 'ringing') setCallState('connected');
                  else setCallState('ended');
                }}
                className={`w-16 h-16 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                  callState === 'connected' ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {callState === 'connected' ? <PhoneOff className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
              </button>
              <button
                type="button"
                onClick={() => setSpeaker(!speaker)}
                className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
                  speaker ? 'bg-[#D4A017] text-[#0D0D10] border-[#F4C430]' : 'bg-zinc-800 border-zinc-700 text-white'
                }`}
              >
                <Volume2 className="w-5 h-5" />
              </button>
            </div>

            <div className="text-[11px] text-zinc-500 text-center max-w-xs pt-2">
              {tr(
                lang,
                'Number Masking Protocol: Neither you nor your peer can see real numbers. Calls route via PRO RIDER secure proxy gateways.',
                'نمبر ماسکنگ پروٹوکول: آپ کا یا آپ کے ساتھی کا اصل نمبر ظاہر نہیں ہوتا۔ کالز محفوظ پراکسی کے ذریعے جڑتی ہیں۔'
              )}
            </div>
          </div>
        )}

        {/* Chat Tab View */}
        {activeTab === 'chat' && (
          <div className="flex-1 flex flex-col h-[380px] bg-[#09090D]">
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.sender === 'me'
                      ? 'items-end'
                      : m.sender === 'system'
                      ? 'items-center'
                      : 'items-start'
                  }`}
                >
                  {m.sender === 'system' ? (
                    <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] text-center max-w-sm">
                      {m.text}
                    </div>
                  ) : (
                    <div
                      className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-xs shadow-sm ${
                        m.sender === 'me'
                          ? 'bg-[#D4A017] text-[#0D0D10] rounded-br-xs font-medium'
                          : 'bg-zinc-800 text-zinc-100 rounded-bl-xs'
                      }`}
                    >
                      <div>{m.text}</div>
                      <div className={`text-[9px] mt-1 text-end ${m.sender === 'me' ? 'text-zinc-800' : 'text-zinc-400'}`}>
                        {m.timestamp}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Input bar */}
            <form onSubmit={handleSendText} className="p-3 bg-[#0D0D10] border-t border-zinc-800 flex items-center gap-2">
              <button
                type="button"
                onClick={handleSendVoiceMessage}
                className="p-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-[#F4C430] shrink-0"
                title={tr(lang, 'Send Voice Message', 'وائس میسج بھیجیں')}
              >
                <Mic className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder={tr(lang, 'Type a secure message...', 'محفوظ پیغام لکھیں...')}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-[#D4A017]"
              />
              <button
                type="submit"
                className="p-2.5 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-bold shrink-0 shadow-md"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
