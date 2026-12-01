import {
  formatGeminiError,
  parseJsonBody,
  runMapsGrounding,
  setCorsHeaders,
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (setCorsHeaders(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = parseJsonBody(req);
  const { query, lang, lat, lng } = body;
  if (!query || !String(query).trim()) {
    res.status(400).json({ error: 'Search query is required for Google Maps grounding.' });
    return;
  }

  const safeLang = lang === 'ur' ? 'ur' : 'en';
  try {

    const result = await runMapsGrounding({
      query: String(query).slice(0, 1000),
      lat: Number.isFinite(Number(lat)) ? Number(lat) : undefined,
      lng: Number.isFinite(Number(lng)) ? Number(lng) : undefined,
      lang: safeLang,
    });
    res.status(200).json(result);
  } catch (err: any) {
    const formatted = formatGeminiError(err, 'Google Maps grounding failed.');
    res.status(formatted.status).json({ error: formatted.message });
  }
}
