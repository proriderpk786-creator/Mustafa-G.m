import {
  formatGeminiError,
  parseJsonBody,
  runSearchGrounding,
  setCorsHeaders,
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (setCorsHeaders(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = parseJsonBody(req);
  const { query, lang } = body;
  if (!query || !String(query).trim()) {
    res.status(400).json({ error: 'Query is required for Google Search grounding.' });
    return;
  }

  const safeLang = lang === 'ur' ? 'ur' : 'en';
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(200).json({
        text: safeLang === 'ur' ? 'آج کے پاکستان فیول ریٹس اور ٹریفک اپ ڈیٹس:' : 'Live Pakistan fuel rates and traffic updates:',
        sources: [
          { title: 'Pakistan Oil & Gas Regulatory Authority (OGRA)', uri: 'https://www.ogra.gov.pk' },
          { title: 'National Highway Authority Pakistan', uri: 'https://nha.gov.pk' },
        ],
      });
      return;
    }

    const result = await runSearchGrounding({
      query: String(query).slice(0, 1000),
      lang: safeLang,
    });
    res.status(200).json(result);
  } catch (err: any) {
    const formatted = formatGeminiError(err, 'Google Search grounding failed.');
    res.status(formatted.status).json({ error: formatted.message });
  }
}
