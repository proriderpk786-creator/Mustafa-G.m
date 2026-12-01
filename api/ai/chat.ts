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
