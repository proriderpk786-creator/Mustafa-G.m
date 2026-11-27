import {
  formatGeminiError,
  parseJsonBody,
  setCorsHeaders,
  transcribeAudioBuffer,
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (setCorsHeaders(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = parseJsonBody(req);
  const { audioBase64, mimeType, lang } = body;
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    res.status(400).json({ error: 'Base64 audio payload is required.' });
    return;
  }

  try {
    const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
    const result = await transcribeAudioBuffer({
      base64Audio: cleanBase64,
      mimeType: typeof mimeType === 'string' && mimeType ? mimeType : 'audio/webm',
      hintLang: lang === 'ur' ? 'ur' : 'en',
    });
    res.status(200).json(result);
  } catch (err: any) {
    const formatted = formatGeminiError(err, 'Audio transcription failed.');
    res.status(formatted.status).json({ error: formatted.message });
  }
}
