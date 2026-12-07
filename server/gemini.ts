import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';

export function getGeminiClient(apiVersion: 'v1' | 'v1beta' = 'v1beta'): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing from the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export type ChatDepth = 'fast' | 'general' | 'deep';
export type AiPersona = 'passenger' | 'partner' | 'general';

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

function isTransientDemandError(err: any): boolean {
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

export async function runAiChat(params: {
  message: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  depth?: ChatDepth;
  persona?: AiPersona;
  lang?: 'en' | 'ur';
}) {
  const ai = getGeminiClient('v1beta');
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
    // Brief backoff retry on secondary active free-tier model so temporary demand spikes succeed seamlessly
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
  const ai = getGeminiClient('v1beta');
  const config: Record<string, any> = {
    tools: [{ googleMaps: {} }],
    systemInstruction: `You are PRO RIDER AI Local Places Guide powered by Google Maps grounding. Give accurate, helpful place suggestions and landmarks in Pakistan (${params.lang === 'ur' ? 'reply in Urdu script if appropriate' : 'English'}). Do not invent places or URLs.`,
  };

  if (typeof params.lat === 'number' && typeof params.lng === 'number' && Number.isFinite(params.lat) && Number.isFinite(params.lng)) {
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
  const ai = getGeminiClient('v1beta');
  let response;
  try {
    response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: params.query,
      config: {
        tools: [{ googleSearch: {} }],
        systemInstruction: `You are PRO RIDER AI Live Travel & Fuel Analyst. Use Google Search grounding to answer with current real-world Pakistan fuel rates, road closures, traffic updates, weather, and commute insights. Be concise (${params.lang === 'ur' ? 'Urdu or English matching the query' : 'English'}).`,
      },
    });
  } catch (err: any) {
    const raw = String(err?.message || '').toLowerCase();
    const shouldRetry = raw.includes('503') || raw.includes('unavailable') || raw.includes('overloaded') || raw.includes('404');
    if (shouldRetry) {
      response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: params.query,
        config: {
          tools: [{ googleSearch: {} }],
          systemInstruction: `You are PRO RIDER AI Live Travel & Fuel Analyst. Use Google Search grounding to answer with current real-world Pakistan fuel rates, road closures, traffic updates, weather, and commute insights. Be concise (${params.lang === 'ur' ? 'Urdu or English matching the query' : 'English'}).`,
        },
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
  const ai = getGeminiClient('v1beta');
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

export async function createLiveGeminiSession(params: {
  persona: AiPersona;
  lang: 'en' | 'ur';
  onAudio: (base64Pcm24k: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onTurnComplete: () => void;
  onInterrupted: () => void;
  onError: (message: string) => void;
  onClose: () => void;
}) {
  const ai = getGeminiClient('v1beta');
  const systemInstruction = `${buildSystemInstruction(params.persona, params.lang)} Keep spoken replies natural, warm, concise (2-4 sentences), and easy to listen to while travelling.`;

  const session = await ai.live.connect({
    model: 'gemini-3.8-live',
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
      systemInstruction,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    },
    callbacks: {
      onopen: () => {},
      onmessage: (message: any) => {
        const sc = message?.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          params.onInterrupted();
        }
        if (sc.inputTranscription?.text) {
          params.onInputTranscript(sc.inputTranscription.text);
        }
        if (sc.outputTranscription?.text) {
          params.onOutputTranscript(sc.outputTranscription.text);
        }
        const parts = sc.modelTurn?.parts || [];
        for (const part of parts) {
          if (part?.inlineData?.data && part?.inlineData?.mimeType?.includes('audio')) {
            params.onAudio(part.inlineData.data);
          }
        }
        if (sc.turnComplete) {
          params.onTurnComplete();
        }
      },
      onerror: (err: any) => {
        params.onError(err?.message || 'Live voice session error');
      },
      onclose: () => {
        params.onClose();
      },
    },
  });

  return session;
}

// =============================================================================
// FOUR PILLARS OF GEMINI AUTONOMOUS TRANSPORT ECOSYSTEM (Structured JSON Core)
// =============================================================================
async function runStructuredJsonPrompt<T>(params: {
  prompt: string;
  systemInstruction: string;
  responseSchema: Record<string, any>;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = getGeminiClient('v1beta');

  const execWithModel = async (modelName: string) => {
    const config: Record<string, any> = {
      systemInstruction: params.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema,
    };
    if (modelName === 'gemini-4-hydrogen') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    const resp = await ai.models.generateContent({
      model: modelName,
      contents: params.prompt,
      config,
    });
    const raw = (resp.text || '{}').replace(/```json/gi, '').replace(/```/g, '').trim();
    return {
      data: JSON.parse(raw) as T,
      modelUsed: modelName,
    };
  };

  try {
    return await Promise.race([
      execWithModel('gemini-4-hydrogen'),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('503 primary model latency timeout')), 12000)
      ),
    ]);
  } catch (err: any) {
    if (!isTransientDemandError(err)) throw err;
    return await execWithModel('gemini-3.1-flash-lite');
  }
}

export interface PredictiveRouteAnalysis {
  recommendedCorridor: string;
  alternateCorridor: string;
  congestionScore: number;
  estimatedTimeSavedMin: number;
  fuelEfficiencyGainPct: number;
  advisorySummary: string;
}

export async function runPredictiveRoutingAnalysis(params: {
  city: string;
  pickupLabel: string;
  dropoffLabel: string;
  distanceKm: number;
  durationMin: number;
  hourOfDay: number;
  lang?: 'en' | 'ur';
}) {
  const langRule =
    params.lang === 'ur'
      ? 'Write recommendedCorridor, alternateCorridor, and advisorySummary in natural Urdu script (اردو).'
      : 'Write recommendedCorridor, alternateCorridor, and advisorySummary concisely in English.';
  return runStructuredJsonPrompt<PredictiveRouteAnalysis>({
    systemInstruction: `You are PRO RIDER AI Pillar 1 Predictive Routing Engine for Pakistan cities (Islamabad, Rawalpindi, Lahore, Karachi). Analyze origin, destination, distance, and peak-hour mobility trends. ${langRule}`,
    prompt: `City: ${params.city}. Origin: "${params.pickupLabel}". Destination: "${params.dropoffLabel}". Distance: ${params.distanceKm} km, Nominal ETA: ${params.durationMin} min, Local Hour (24h): ${params.hourOfDay}. Suggest optimal highway/expressway corridor, alternate bypass, congestionScore (0-100), estimatedTimeSavedMin (0-35), fuelEfficiencyGainPct (2-25), and 2-sentence driver/passenger advisory.`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        recommendedCorridor: { type: Type.STRING },
        alternateCorridor: { type: Type.STRING },
        congestionScore: { type: Type.NUMBER },
        estimatedTimeSavedMin: { type: Type.NUMBER },
        fuelEfficiencyGainPct: { type: Type.NUMBER },
        advisorySummary: { type: Type.STRING },
      },
      required: [
        'recommendedCorridor',
        'alternateCorridor',
        'congestionScore',
        'estimatedTimeSavedMin',
        'fuelEfficiencyGainPct',
        'advisorySummary',
      ],
    },
  });
}

export interface SafetyMonitorAnalysis {
  status: 'secure' | 'warning' | 'critical';
  riskScore: number;
  anomalyDetected: boolean;
  actionRequired: string;
  recommendedResponse: string;
}

export async function runSafetyMonitoringAnalysis(params: {
  eventType: string;
  city: string;
  speedKmh: number;
  acousticLevelDb: number;
  audioTranscript?: string;
  notes?: string;
  lang?: 'en' | 'ur';
}) {
  const langRule =
    params.lang === 'ur'
      ? 'Write actionRequired and recommendedResponse in clear Urdu script (اردو).'
      : 'Write actionRequired and recommendedResponse in clear English.';
  return runStructuredJsonPrompt<SafetyMonitorAnalysis>({
    systemInstruction: `You are PRO RIDER AI Pillar 2 Multi-Dimensional Safety Monitoring System evaluating telemetry, acoustic alerts, vision cues, and emergency distress triggers during live trips. ${langRule}`,
    prompt: `Trigger Type: ${params.eventType}. City: ${params.city}. Vehicle Speed: ${params.speedKmh} km/h. Cabin Acoustic dB: ${params.acousticLevelDb} dB. Voice/Distress Audio: "${params.audioTranscript || 'none'}". Operator Notes: "${params.notes || 'routine check'}". Classify status ('secure', 'warning', or 'critical'), riskScore (0-100), anomalyDetected boolean, immediate actionRequired, and passenger/admin recommendedResponse.`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING },
        riskScore: { type: Type.NUMBER },
        anomalyDetected: { type: Type.BOOLEAN },
        actionRequired: { type: Type.STRING },
        recommendedResponse: { type: Type.STRING },
      },
      required: ['status', 'riskScore', 'anomalyDetected', 'actionRequired', 'recommendedResponse'],
    },
  });
}

export interface DynamicPricingAnalysis {
  multiplier: number;
  demandLevel: 'normal' | 'moderate' | 'peak' | 'weather_surge';
  recommendedFarePkr: number;
  rationale: string;
}

export async function runDynamicPricingAnalysis(params: {
  city: string;
  serviceType: string;
  vehicleName: string;
  baseFarePkr: number;
  weatherCondition: string;
  onlinePartnersCount: number;
  activeDemandCount: number;
  hourOfDay: number;
  lang?: 'en' | 'ur';
}) {
  const langRule =
    params.lang === 'ur'
      ? 'Write rationale in clear Urdu script (اردو).'
      : 'Write rationale in clear English.';
  return runStructuredJsonPrompt<DynamicPricingAnalysis>({
    systemInstruction: `You are PRO RIDER AI Pillar 3 Dynamic Pricing Engine for Pakistan mobility. Keep multiplier realistic and fair between 1.0 and 1.6 based on real-time supply vs demand and weather. ${langRule}`,
    prompt: `City: ${params.city}. Service: ${params.serviceType}. Vehicle: ${params.vehicleName}. Base Fare: Rs ${params.baseFarePkr}. Weather: ${params.weatherCondition}. Live Online Drivers: ${params.onlinePartnersCount}. Live Searching Rides: ${params.activeDemandCount}. Hour: ${params.hourOfDay}. Compute fair multiplier (1.0 to 1.6), demandLevel ('normal' | 'moderate' | 'peak' | 'weather_surge'), rounded recommendedFarePkr, and brief transparent rationale.`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        multiplier: { type: Type.NUMBER },
        demandLevel: { type: Type.STRING },
        recommendedFarePkr: { type: Type.NUMBER },
        rationale: { type: Type.STRING },
      },
      required: ['multiplier', 'demandLevel', 'recommendedFarePkr', 'rationale'],
    },
  });
}

export interface DriverAssistanceAnalysis {
  fatigueScore: number;
  fatigueStatus: 'alert' | 'break_recommended' | 'critical';
  breakRecommendedMin: number;
  interventionMessage: string;
}

export async function runDriverAssistanceAnalysis(params: {
  partnerName: string;
  continuousDriveMins: number;
  tripsToday: number;
  harshEvents: number;
  hourOfDay: number;
  lang?: 'en' | 'ur';
}) {
  const langRule =
    params.lang === 'ur'
      ? 'Write interventionMessage warmly in Urdu script (اردو).'
      : 'Write interventionMessage warmly in English.';
  return runStructuredJsonPrompt<DriverAssistanceAnalysis>({
    systemInstruction: `You are PRO RIDER AI Pillar 4 Intelligent Driver Assistance evaluating biometric/behavioral fatigue patterns and driving duration to prevent drowsiness accidents. ${langRule}`,
    prompt: `Captain: ${params.partnerName}. Continuous Online Driving: ${params.continuousDriveMins} mins. Completed Trips Today: ${params.tripsToday}. Harsh Braking/Speed Variance Events: ${params.harshEvents}. Local Hour (24h): ${params.hourOfDay}. Return fatigueScore (0-100), fatigueStatus ('alert' | 'break_recommended' | 'critical'), breakRecommendedMin (0-30), and helpful active interventionMessage.`,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        fatigueScore: { type: Type.NUMBER },
        fatigueStatus: { type: Type.STRING },
        breakRecommendedMin: { type: Type.NUMBER },
        interventionMessage: { type: Type.STRING },
      },
      required: ['fatigueScore', 'fatigueStatus', 'breakRecommendedMin', 'interventionMessage'],
    },
  });
}

