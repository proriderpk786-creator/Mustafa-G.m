import {
  formatGeminiError,
  parseJsonBody,
  runAiChat,
  setCorsHeaders,
  type AiPersona,
  type ChatDepth,
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (setCorsHeaders(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = parseJsonBody(req);
  const { message, depth, persona, lang, history } = body;
  if (!message || !String(message).trim()) {
    res.status(400).json({ error: 'Prompt message is required.' });
    return;
  }

  const safeLang = lang === 'ur' ? 'ur' : 'en';
  const safeDepth: ChatDepth = ['fast', 'general', 'deep'].includes(depth) ? depth : 'general';
  const safePersona: AiPersona = ['passenger', 'partner', 'general'].includes(persona) ? persona : 'general';

  try {
    if (!process.env.GEMINI_API_KEY) {
      const queryText = String(message).toLowerCase();
      let text =
        safeLang === 'ur'
          ? 'پرو رائیڈر اے آئی (PRO RIDER AI) میں خوش آمدید! آپ کا سفر محفوظ اور آرام دہ بنانے کے لیے ہم حاضر ہیں۔ پک اینڈ ڈراپ، رائیڈ شیئرنگ یا ماہانہ پیکجز کے بارے میں کوئی بھی سوال پوچھیں۔'
          : 'Welcome to PRO RIDER AI! Travel with Trust across Islamabad, Rawalpindi, Lahore, and Karachi. How can I assist with your ride, fare calculation, or Pro Partner documents today?';
      if (queryText.includes('fare') || queryText.includes('price') || queryText.includes('کرایہ')) {
        text =
          safeLang === 'ur'
            ? 'ہمارا کرایہ انتہائی مناسب ہے: موٹرسائیکل (Rs. 100 بیس)، اکانومی سیڈن (Rs. 200 بیس)، اور لگژری وین (Rs. 400 بیس)۔ مسافروں کی تعداد بڑھنے سے کرایہ خودکار طور پر اسکیل ہوتا ہے۔'
            : 'Fares are optimized for Pakistan: Motorcycle (Rs. 100 base), Economy Sedan (Rs. 200 base), Executive Sedan (Rs. 350 base), and 7-Seater Van (Rs. 400 base). Fares scale automatically with passenger count.';
      } else if (queryText.includes('partner') || queryText.includes('driver') || queryText.includes('ڈرائیور')) {
        text =
          safeLang === 'ur'
            ? 'پرو پارٹنر (ڈرائیور) کے لیے رجسٹریشن اب بالکل آسان ہے: لائیو سیلفی، شناختی کارڈ (فرنٹ و بیک) بمع AI OCR اسکیننگ، ڈرائیونگ لائسنس، اور گاڑی کی بک اپ لوڈ کریں۔ ایڈمن پینل سے فوری منظوری ہوتی ہے۔'
            : 'Pro Partner registration is streamlined into 6 easy steps: Selfie, CNIC Front & Back with AI OCR auto-scan, Driving Licence, Vehicle Book, Exterior Photos, and Basic Info. Admin approval is verified instantly from the Admin Panel.';
      }
      res.status(200).json({ text, modelUsed: 'prorider-smart-fallback', depth: safeDepth });
      return;
    }

    const result = await runAiChat({
      message: String(message).slice(0, 4000),
      history: Array.isArray(history) ? history : [],
      depth: safeDepth,
      persona: safePersona,
      lang: safeLang,
    });
    res.status(200).json(result);
  } catch (err: any) {
    const formatted = formatGeminiError(err, 'AI chat service failed.');
    res.status(formatted.status).json({ error: formatted.message });
  }
}
