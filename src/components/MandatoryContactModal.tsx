import React, { useState } from 'react';
import { CheckCircle2, LogOut, MessageCircle, Phone, ShieldAlert } from 'lucide-react';
import { tr } from '../i18n/translations';
import type { Language, User } from '../types';
import { apiRequest, isNotFoundOrOfflineError, setStoredRoleUser } from '../utils/api';
import { extractRealPhone, isValidMobileDigits, normalizeContactPhoneInput } from '../utils/phonePrivacy';
import { useFirebase } from '../contexts/FirebaseContext';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

interface MandatoryContactModalProps {
  user: User;
  role: 'passenger' | 'partner';
  lang: Language;
  dark?: boolean;
  onSaved: (updatedUser: User) => void;
  onLogout: () => void;
}

export const MandatoryContactModal: React.FC<MandatoryContactModalProps> = ({
  user,
  role,
  lang,
  dark = false,
  onSaved,
  onLogout,
}) => {
  const { firebaseUser } = useFirebase();
  const initialPhone = extractRealPhone(user.phone);
  const initialWhatsapp = extractRealPhone(user.whatsapp);

  const [phone, setPhone] = useState(initialPhone);
  const [whatsapp, setWhatsapp] = useState(initialWhatsapp || initialPhone);
  const [sameAsPhone, setSameAsPhone] = useState(() => !initialWhatsapp || initialWhatsapp === initialPhone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveWhatsapp = sameAsPhone ? phone : whatsapp;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanPhone = normalizeContactPhoneInput(phone);
    const cleanWa = normalizeContactPhoneInput(effectiveWhatsapp);

    if (!isValidMobileDigits(cleanPhone)) {
      setError(
        tr(
          lang,
          'Please enter a valid 10+ digit Mobile Number (e.g. 03125007782).',
          'براہ کرم درست موبائل نمبر درج کریں (مثال: 03125007782)۔'
        )
      );
      return;
    }
    if (!isValidMobileDigits(cleanWa)) {
      setError(
        tr(
          lang,
          'Please enter a valid 10+ digit WhatsApp Number (e.g. 03125007782).',
          'براہ کرم درست واٹس ایپ نمبر درج کریں (مثال: 03125007782)۔'
        )
      );
      return;
    }

    setSaving(true);
    try {
      let updatedUser: User = {
        ...user,
        phone: cleanPhone,
        whatsapp: cleanWa,
        phone_verified: 1,
      };

      try {
        const res = await apiRequest<{ ok: boolean; user: User }>('/api/user/contact-numbers', {
          method: 'POST',
          role,
          body: { phone: cleanPhone, whatsapp: cleanWa },
        });
        if (res?.user) {
          updatedUser = { ...updatedUser, ...res.user, phone: cleanPhone, whatsapp: cleanWa, phone_verified: 1 };
        }
      } catch (apiErr: any) {
        if (!isNotFoundOrOfflineError(apiErr)) {
          throw apiErr;
        }
      }

      const activeUid = firebaseUser?.uid || user.firebase_uid;
      if (activeUid) {
        try {
          await setDoc(
            doc(db, 'users', activeUid, 'private', 'info'),
            {
              uid: activeUid,
              email: user.email || firebaseUser?.email || `${activeUid}@prorider.pk`,
              phone: cleanPhone.slice(0, 32),
              whatsapp: cleanWa.slice(0, 32),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // Firestore offline/rules fallback ignored gracefully
        }
      }

      const storageUid = user.firebase_uid || firebaseUser?.uid || user.id;
      setStoredRoleUser(role, updatedUser, storageUid);
      onSaved(updatedUser);
    } catch (err: any) {
      setError(
        err?.message ||
          tr(
            lang,
            'Could not save your contact numbers. Please check and try again.',
            'نمبر محفوظ نہ ہو سکے۔ براہ کرم چیک کر کے دوبارہ کوشش کریں۔'
          )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[10060] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${
          dark
            ? 'bg-ds-obsidian text-white border-ds-gold/50'
            : 'bg-white text-ds-text border-ds-gold/60'
        }`}
      >
        <div className="bg-ds-obsidian text-white px-5 py-4 border-b border-ds-gold/30 flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-ds-gold/15 border border-ds-gold/50 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-ds-gold-bright" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-ds-gold-bright block">
              {tr(lang, 'REQUIRED VERIFICATION', 'لازمی تصدیق')}
            </span>
            <h2 className="font-display text-base font-extrabold leading-snug mt-0.5">
              {tr(
                lang,
                'Add Mobile Phone & WhatsApp Number',
                'موبائل فون اور واٹس ایپ نمبر درج کریں'
              )}
            </h2>
            <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
              {role === 'partner'
                ? tr(
                    lang,
                    'To ensure safe dispatch and direct coordination with passengers, Admin requires both your active Mobile & WhatsApp numbers.',
                    'ایڈمن کی ہدایت کے مطابق ڈرائیور حضرات کے لیے ایپ میں داخل ہونے سے پہلے اپنا اصلی موبائل نمبر اور واٹس ایپ نمبر دینا لازمی ہے۔'
                  )
                : tr(
                    lang,
                    'For ride coordination and safety updates, Admin requires both your active Mobile & WhatsApp numbers before continuing.',
                    'ایڈمن کی ہدایت کے مطابق سفر کی تصدیق اور رابطے کے لیے اپنا اصلی موبائل نمبر اور واٹس ایپ نمبر درج کرنا لازمی ہے۔'
                  )}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-red-700 font-semibold">
              {error}
            </div>
          )}

          <div>
            <label className="block font-bold mb-1.5">
              {tr(lang, 'Active Mobile Phone Number *', 'فعال موبائل فون نمبر *')}
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-ds-gold absolute start-3.5 top-3.5" />
              <input
                type="tel"
                required
                dir="ltr"
                placeholder="03XX-XXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`w-full ps-10 pe-3.5 py-3 rounded-xl border font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-ds-gold ${
                  dark
                    ? 'bg-zinc-900 border-zinc-700 text-white placeholder:text-zinc-500'
                    : 'bg-zinc-50 border-zinc-300 text-ds-text'
                }`}
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sameAsPhone}
              onChange={(e) => setSameAsPhone(e.target.checked)}
              className="w-4 h-4 accent-[#D4A017] rounded"
            />
            <span className={`font-semibold ${dark ? 'text-zinc-200' : 'text-zinc-700'}`}>
              {tr(
                lang,
                'My WhatsApp number is the same as my Mobile number',
                'میرا واٹس ایپ نمبر اور موبائل نمبر ایک ہی ہے'
              )}
            </span>
          </label>

          {!sameAsPhone && (
            <div>
              <label className="block font-bold mb-1.5">
                {tr(lang, 'Active WhatsApp Number *', 'فعال واٹس ایپ نمبر *')}
              </label>
              <div className="relative">
                <MessageCircle className="w-4 h-4 text-[#25D366] absolute start-3.5 top-3.5" />
                <input
                  type="tel"
                  required
                  dir="ltr"
                  placeholder="03XX-XXXXXXX"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className={`w-full ps-10 pe-3.5 py-3 rounded-xl border font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#25D366] ${
                    dark
                      ? 'bg-zinc-900 border-zinc-700 text-white placeholder:text-zinc-500'
                      : 'bg-zinc-50 border-zinc-300 text-ds-text'
                  }`}
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 rounded-2xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-extrabold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-70"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? tr(lang, 'Saving Numbers...', 'نمبر محفوظ ہو رہے ہیں...')
              : tr(lang, 'Save & Enter App', 'محفوظ کریں اور ایپ میں داخل ہوں')}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className={`w-full py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
              dark
                ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            {tr(lang, 'Sign Out / Switch Account', 'لاگ آؤٹ / اکاؤنٹ تبدیل کریں')}
          </button>
        </form>
      </div>
    </div>
  );
};
