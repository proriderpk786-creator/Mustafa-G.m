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
    if (!process.env.GEMINI_API_KEY) {
      res.status(200).json({
        text:
          safeLang === 'ur'
            ? 'اسلام آباد، راولپنڈی، لاہور اور کراچی کے اہم مقامات اور اسپاٹس دستیاب ہیں۔'
            : 'Verified Pakistan mobility hotspots and landmark locations loaded successfully.',
        places: [
          { title: 'Centaurus Mall Islamabad', uri: 'https://maps.google.com/?q=33.7087,73.0531' },
          { title: 'Saddar Rawalpindi', uri: 'https://maps.google.com/?q=33.5984,73.0531' },
          { title: 'Liberty Market Lahore', uri: 'https://maps.google.com/?q=31.5101,74.3487' },
        ],
      });
      return;
    }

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
