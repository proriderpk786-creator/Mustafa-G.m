import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export type ChatDepth = 'fast' | 'general' | 'deep';
export type AiPersona = 'passenger' | 'partner' | 'general';

export function setCorsHeaders(req: any, res: any): boolean {
  const origin = req?.headers?.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req?.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export function parseJsonBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'object') {
    return req.body as Record<string, any>;
  }
  return {};
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in deployment environment variables or Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function buildSystemInstruction(persona: AiPersona, lang: 'en' | 'ur' = 'en'): string {
  const roleGuidance =
    persona === 'partner'
      ? 'You are PRO RIDER AI Partner Co-Pilot helping verified Pro Partner drivers in Pakistan with route efficiency, fuel savings, CNIC/licence/vehicle verification compliance, profile privacy visibility settings, Bell/Heatmap/Accept-Details-Cancel ride workflow, PKR fare fairness, and trip best practices.'
      : persona === 'passenger'
      ? 'You are PRO RIDER AI Passenger Travel Concierge helping riders in Pakistan choose between Go Now, Schedule, Pick & Drop, Ride Sharing, Fuel Sharing, and Monthly Packages across Islamabad, Rawalpindi, Lahore, and Karachi, plus booking guidance and travel tips.'
      : 'You are PRO RIDER AI Assistant — Pakistan smart mobility platform ("Travel with Trust") supporting Passengers and Pro Partners across Pick & Drop, Ride Sharing, Fuel Sharing, Go Now, Scheduled Rides, and Monthly Packages.';

  const platformFacts =
    'Platform knowledge: Fleet includes Motorcycle, Auto Rickshaw, Economy Sedan, Executive Sedan, SUV 4x4, HiAce / Luxury Van 7-Seater, and Coaster. Drivers upload CNIC, Driving Licence, Vehicle Registration, Live Selfie, and Vehicle Photo in Partner Docs & Profile, and can toggle public visibility for each item in Profile Privacy. Official Support WhatsApp/Phone: 03125007782. Official Email: ProRider.pk786@gmail.com. Currency: Pakistani Rupees (PKR / Rs.). Never reveal internal admin secrets or passwords.';

  const langRule =
    lang === 'ur'
      ? 'Respond fluently, warmly, and clearly in clean Urdu script (اردو) when the user writes in Urdu, Roman Urdu, or asks in Urdu UI mode, or match English cleanly if the user writes in English. NEVER use Hindi/Devanagari.'
      : 'Respond clearly and concisely in English, or in clean Urdu script (اردو) whenever the user writes in Urdu or Roman Urdu. Keep PKR amounts realistic for Pakistan.';

  return `${roleGuidance}\n${platformFacts}\n${langRule}`;
}

export function isTransientDemandError(err: any): boolean {
  const raw = String(err?.message || err || '').toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('429') ||
    raw.includes('404') ||
    raw.includes('not_found') ||
    raw.includes('not found') ||
    raw.includes('resource_exhausted') ||
    raw.includes('try again later')
  );
}

export function formatGeminiError(err: any, fallbackMsg: string): { status: number; message: string } {
  const raw = String(err?.message || err || '');
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Gemini API quota or rate limit reached on the current key. Please retry shortly or check Settings > Secrets.',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API key permission denied or invalid. Please check your key in Settings > Secrets.',
    };
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      return { status: 502, message: String(parsed.error.message) };
    }
  } catch {
    // not JSON
  }
  return { status: 502, message: raw || fallbackMsg };
}

export async function runAiChat(params: {
  message: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  depth?: ChatDepth;
  persona?: AiPersona;
  lang?: 'en' | 'ur';
}) {
  const ai = getGeminiClient();
  const depth = params.depth || 'general';
  const primaryModel = depth === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
  const systemInstruction = buildSystemInstruction(params.persona || 'general', params.lang || 'en');
  const cleanHistory = (params.history || []).slice(-16).map((h) => ({
    role: h.role,
    parts: [{ text: h.text }],
  }));

  const sendWithModel = async (modelName: string) => {
    const config: Record<string, any> = { systemInstruction };
    if (modelName === 'gemini-4-hydrogen') {
      config.thinkingConfig = {
        thinkingLevel: depth === 'deep' ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
      };
    }
    const chat = ai.chats.create({
      model: modelName,
      config,
      history: cleanHistory,
    });
    const response = await chat.sendMessage({ message: params.message });
    return {
      text: response.text || 'I could not generate a response right now. Please try again.',
      modelUsed: modelName,
      depth,
    };
  };

  try {
    if (primaryModel === 'gemini-4-hydrogen' && depth === 'general') {
      return await Promise.race([
        sendWithModel(primaryModel),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('503 primary model latency timeout')), 12000)
        ),
      ]);
    }
    return await sendWithModel(primaryModel);
  } catch (err: any) {
    if (!isTransientDemandError(err)) {
      throw err;
    }
    await new Promise((r) => setTimeout(r, 300));
    const fallbackModel = primaryModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
    return await sendWithModel(fallbackModel);
  }
}

export async function runMapsGrounding(params: {
  query: string;
  lat?: number;
  lng?: number;
  lang?: 'en' | 'ur';
}) {
  const ai = getGeminiClient();
  const config: Record<string, any> = {
    tools: [{ googleMaps: {} }],
    systemInstruction: `You are PRO RIDER AI Local Places Guide powered by Google Maps grounding. Give accurate, helpful place suggestions and landmarks in Pakistan (${params.lang === 'ur' ? 'reply in Urdu script if appropriate' : 'English'}). Do not invent places or URLs.`,
  };

  if (
    typeof params.lat === 'number' &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng)
  ) {
    config.toolConfig = {
      retrievalConfig: {
        latLng: {
          latitude: params.lat,
          longitude: params.lng,
        },
      },
    };
  }

  let response;
  try {
    response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: params.query,
      config,
    });
  } catch (err: any) {
    const raw = String(err?.message || '').toLowerCase();
    const shouldRetry = raw.includes('503') || raw.includes('unavailable') || raw.includes('overloaded') || raw.includes('404');
    if (shouldRetry) {
      response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: params.query,
        config,
      });
    } else {
      throw err;
    }
  }

  const candidate = response.candidates?.[0];
  const chunks = candidate?.groundingMetadata?.groundingChunks || [];
  const places: Array<{ title: string; uri: string; reviewSnippets?: string[] }> = [];

  for (const chunk of chunks as any[]) {
    if (chunk?.maps?.uri) {
      const snippets: string[] = [];
      const rawSnippets = chunk.maps.placeAnswerSources?.reviewSnippets;
      if (Array.isArray(rawSnippets)) {
        for (const s of rawSnippets.slice(0, 2)) {
          if (typeof s?.content === 'string') snippets.push(s.content);
          else if (typeof s === 'string') snippets.push(s);
        }
      }
      places.push({
        title: chunk.maps.title || 'Google Maps Location',
        uri: chunk.maps.uri,
        ...(snippets.length ? { reviewSnippets: snippets } : {}),
      });
    }
  }

  return {
    text: response.text || '',
    places,
  };
}

export async function runSearchGrounding(params: {
  query: string;
  lang?: 'en' | 'ur';
}) {
  const ai = getGeminiClient();
  const config = {
    tools: [{ googleSearch: {} }],
    systemInstruction: `You are PRO RIDER AI Live Travel & Fuel Analyst. Use Google Search grounding to answer with current real-world Pakistan fuel rates, road closures, traffic updates, weather, and commute insights. Be concise (${params.lang === 'ur' ? 'Urdu or English matching the query' : 'English'}).`,
  };

  let response;
  try {
    response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: params.query,
      config,
    });
  } catch (err: any) {
    const raw = String(err?.message || '').toLowerCase();
    const shouldRetry = raw.includes('503') || raw.includes('unavailable') || raw.includes('overloaded') || raw.includes('404');
    if (shouldRetry) {
      response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: params.query,
        config,
      });
    } else {
      throw err;
    }
  }

  const candidate = response.candidates?.[0];
  const chunks = candidate?.groundingMetadata?.groundingChunks || [];
  const sources: Array<{ title: string; uri: string }> = [];
  const seen = new Set<string>();

  for (const chunk of chunks as any[]) {
    if (chunk?.web?.uri && !seen.has(chunk.web.uri)) {
      seen.add(chunk.web.uri);
      sources.push({
        title: chunk.web.title || chunk.web.uri,
        uri: chunk.web.uri,
      });
    }
  }

  return {
    text: response.text || '',
    sources,
  };
}

export async function transcribeAudioBuffer(params: {
  base64Audio: string;
  mimeType: string;
  hintLang?: 'en' | 'ur';
}) {
  const ai = getGeminiClient();
  const contents = {
    parts: [
      {
        inlineData: {
          mimeType: params.mimeType || 'audio/webm',
          data: params.base64Audio,
        },
      },
      {
        text:
          params.hintLang === 'ur'
            ? 'Transcribe this spoken audio accurately into Urdu script or English as spoken (never Devanagari/Hindi). Output only the clean transcript. If silent or unintelligible, return an empty string.'
            : 'Transcribe this spoken audio accurately. If the speaker speaks English or Urdu/Roman Urdu (e.g. Pakistan street names and sectors like F-10, Blue Area, Gulberg), transcribe clearly. Output only the clean transcript text. If silent or empty audio, return an empty string.',
      },
    ],
  };

  let response;
  try {
    response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents,
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('404') || msg.includes('NOT_FOUND')) {
      response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
      });
    } else {
      throw err;
    }
  }

  return {
    transcript: (response.text || '').trim(),
  };
}
