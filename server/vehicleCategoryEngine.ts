import type { CanonicalFleetCategoryId } from '../src/utils/fleetCategory.ts';

export type DetectedVehicleType = 'Bike' | 'Rickshaw' | 'Car' | 'Van' | 'Coaster';
export type AiVerificationStatus = 'AUTO_APPROVED' | 'PENDING_MANUAL_REVIEW';

export interface RawAiOnboardingExtraction {
  vehicle_type?: string | null;
  make?: string | null;
  model?: string | null;
  model_year?: number | string | null;
  engine_cc?: number | string | null;
  plate_number_doc?: string | null;
  owner_name?: string | null;
  visual_vehicle_type?: string | null;
  visual_make_model?: string | null;
  plate_number_photo?: string | null;
  full_name_cnic?: string | null;
  cnic_number?: string | null;
  full_name_license?: string | null;
  license_number?: string | null;
  license_expiry_date?: string | null;
  license_vehicle_class?: string | null;
  plate_match?: boolean | null;
  visual_model_match?: boolean | null;
  selfie_present?: boolean | null;
  confidence_score?: number | null;
  flags?: string[] | null;
  doc_summary?: string | null;
}

export interface EvaluatedOnboardingVerification {
  vehicle_type: DetectedVehicleType;
  make: string;
  model: string;
  year: number | null;
  engine_cc: number | null;
  plate_number_doc: string;
  plate_number_photo: string;
  plate_match: boolean;
  visual_model_match: boolean;
  assigned_category: string;
  assigned_category_id: CanonicalFleetCategoryId;
  seating_capacity: number;
  license_valid: boolean;
  confidence_score: number;
  status: AiVerificationStatus;
  flags: string[];
  owner_name: string;
  full_name_cnic: string;
  full_name_license: string;
  name_match: boolean;
  cnic_number: string;
  license_number: string;
  license_expiry_date: string;
  license_vehicle_class: string;
  visual_vehicle_type: string;
  visual_make_model: string;
  doc_summary: string;
}

const CAR_CATEGORY_TIER_RANK: Record<string, number> = {
  'fleet-bike': 0,
  'fleet-rickshaw': 0,
  'fleet-economy': 1,
  'fleet-comfort': 2,
  'fleet-comfort-plus': 3,
  'fleet-sedan': 4,
  'fleet-suv': 5,
  'fleet-premium': 6,
  'fleet-luxury': 7,
  'fleet-van-7': 3,
  'fleet-van-12': 4,
  'fleet-van-15': 5,
  'fleet-coaster': 6,
};

export function getCategoryTierRank(categoryId?: string | null): number {
  return CAR_CATEGORY_TIER_RANK[String(categoryId || '').trim()] ?? 1;
}

/**
 * Returns true if the requested category attempts to upgrade above the AI-locked category
 * or switch vehicle kind (e.g. Bike/Rickshaw -> Car, Economy -> Comfort Plus).
 */
export function isCategoryUpgradeAttempt(
  lockedCategoryId: string | null | undefined,
  requestedCategoryId: string | null | undefined
): boolean {
  const locked = String(lockedCategoryId || '').trim();
  const requested = String(requestedCategoryId || '').trim();
  if (!locked || !requested || locked === requested) return false;
  if (locked === 'fleet-bike' || locked === 'fleet-rickshaw') return true;
  const lockedVan = ['fleet-van-7', 'fleet-van-12', 'fleet-van-15', 'fleet-coaster'].includes(locked);
  const reqVan = ['fleet-van-7', 'fleet-van-12', 'fleet-van-15', 'fleet-coaster'].includes(requested);
  if (lockedVan !== reqVan) return true;
  return getCategoryTierRank(requested) > getCategoryTierRank(locked);
}

export function normalizePlate(raw?: string | null): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function platesMatch(docPlate?: string | null, photoPlate?: string | null): boolean {
  const a = normalizePlate(docPlate);
  const b = normalizePlate(photoPlate);
  if (!a || !b || a.length < 3 || b.length < 3) return false;
  if (a === b) return true;
  // Allow single-character OCR fuzz only when length >= 6 and numeric tail matches
  if (a.length >= 6 && Math.abs(a.length - b.length) <= 1) {
    const digitsA = a.replace(/\D/g, '');
    const digitsB = b.replace(/\D/g, '');
    if (digitsA.length >= 3 && digitsA === digitsB) {
      let diff = 0;
      const minLen = Math.min(a.length, b.length);
      for (let i = 0; i < minLen; i++) {
        if (a[i] !== b[i]) diff++;
      }
      diff += Math.abs(a.length - b.length);
      return diff <= 1;
    }
  }
  return false;
}

export function normalizePersonName(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\b(muhammad|mohammad|md|m\.|mr\.|mrs\.|ms\.|syed|sardar|rana|ch|ch\.|chaudhry|malik|raja|haji|hafiz)\b/g, ' ')
    .replace(/[^a-z\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function namesMatch(nameA?: string | null, nameB?: string | null): boolean {
  const a = normalizePersonName(nameA);
  const b = normalizePersonName(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  const tokA = a.split(' ').filter((t) => t.length >= 2);
  const tokB = b.split(' ').filter((t) => t.length >= 2);
  if (!tokA.length || !tokB.length) return false;
  const setB = new Set(tokB);
  const overlap = tokA.filter((t) => setB.has(t)).length;
  const ratio = overlap / Math.min(tokA.length, tokB.length);
  return ratio >= 0.6 || (overlap >= 1 && (tokA.length === 1 || tokB.length === 1));
}

export function parseYear(raw?: number | string | null): number | null {
  const m = String(raw || '').match(/(19\d{2}|20\d{2})/);
  if (!m) return null;
  const yr = Number(m[1]);
  const maxYear = new Date().getFullYear() + 1;
  return yr >= 1970 && yr <= maxYear ? yr : null;
}

export function parseEngineCc(raw?: number | string | null): number | null {
  const m = String(raw || '').replace(/,/g, '').match(/(\d{2,4})/);
  if (!m) return null;
  const cc = Number(m[1]);
  return cc >= 45 && cc <= 8000 ? cc : null;
}

export function isLicenseDateValid(rawDate?: string | null): boolean {
  const s = String(rawDate || '').trim();
  if (!s) return false;

  let parsed: Date | null = null;
  // Support ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    parsed = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 23, 59, 59));
  } else {
    // Support DD-MM-YYYY / DD/MM/YYYY (standard Pakistani license format)
    const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (dmy) {
      parsed = new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 23, 59, 59));
    } else {
      const attempt = new Date(s);
      if (!Number.isNaN(attempt.getTime())) parsed = attempt;
    }
  }
  if (!parsed || Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return parsed.getTime() >= today.getTime();
}

export interface ClassifiedPakistanCategory {
  vehicle_type: DetectedVehicleType;
  assigned_category_id: CanonicalFleetCategoryId;
  assigned_category: string;
  seating_capacity: number;
}

/**
 * Deterministic Pakistan Market Vehicle Classification Engine.
 * Prevents drivers from self-upgrading to higher ride tiers.
 */
export function classifyPakistanVehicleCategory(params: {
  vehicleType?: string | null;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  engineCc?: number | null;
}): ClassifiedPakistanCategory {
  const typeRaw = String(params.vehicleType || '').toLowerCase();
  const makeModel = `${String(params.make || '')} ${String(params.model || '')}`.toLowerCase();
  const combined = `${typeRaw} ${makeModel}`.trim();
  const year = params.year ?? null;
  const cc = params.engineCc ?? null;

  // 1. Bike (2-wheeler)
  if (
    typeRaw.includes('bike') ||
    typeRaw.includes('motor') ||
    /\b(cd\s*70|cd70|cg\s*125|cg125|pridor|ybr|gs\s*150|gs150|cb\s*150|cb150|hi[\s-]*speed|united\s*70|super\s*power|road\s*prince|unique\s*70|yamaha|benelli|motorcycle|scooter|e-bike|ebike|70cc|100cc|110cc|125cc|150cc)\b/.test(
      combined
    ) ||
    (cc !== null && cc > 0 && cc <= 250 && !/auto|rickshaw|chingchi|mehran|alto/.test(combined))
  ) {
    return {
      vehicle_type: 'Bike',
      assigned_category_id: 'fleet-bike',
      assigned_category: 'Bike',
      seating_capacity: 1,
    };
  }

  // 2. Rickshaw (3-wheeler auto / Chingchi / loader)
  if (
    typeRaw.includes('rickshaw') ||
    /\b(rickshaw|chingchi|chinghi|qingqi|sazgar|rozgar|auto\s*rickshaw|3[\s-]*wheel|three[\s-]*wheel|tuk[\s-]*tuk|loader\s*rickshaw|cng\s*auto)\b/.test(
      combined
    )
  ) {
    return {
      vehicle_type: 'Rickshaw',
      assigned_category_id: 'fleet-rickshaw',
      assigned_category: 'Rickshaw',
      seating_capacity: 3,
    };
  }

  // 3. Coaster (28-seater)
  if (typeRaw.includes('coaster') || /\b(coaster|rosa|saloon\s*coaster)\b/.test(combined)) {
    return {
      vehicle_type: 'Coaster',
      assigned_category_id: 'fleet-coaster',
      assigned_category: 'Coaster',
      seating_capacity: 28,
    };
  }

  // 4. Van (Bolan/Every/APV -> 7, HiAce -> 12, Grand Cabin -> 15)
  if (/\b(grand\s*cabin|hiace\s*grand|commuter|15[\s-]*seat)\b/.test(combined)) {
    return {
      vehicle_type: 'Van',
      assigned_category_id: 'fleet-van-15',
      assigned_category: '15-Seater Van',
      seating_capacity: 15,
    };
  }
  if (/\b(hiace|hi[\s-]*ace|urvan|h[\s-]*100|h100|box\s*hiace|12[\s-]*seat)\b/.test(combined)) {
    return {
      vehicle_type: 'Van',
      assigned_category_id: 'fleet-van-12',
      assigned_category: '12-Seater HiAce',
      seating_capacity: 12,
    };
  }
  if (
    typeRaw.includes('van') ||
    /\b(bolan|carry\s*dabba|carry\s*daba|suzuki\s*every|\bevery\b|\bapv\b|changan\s*karvaan|karvaan|k07|hi[\s-]*jet|hijet|faw\s*x-pv|minivan|7[\s-]*seat)\b/.test(
      combined
    )
  ) {
    return {
      vehicle_type: 'Van',
      assigned_category_id: 'fleet-van-7',
      assigned_category: '7-Seater Van',
      seating_capacity: 7,
    };
  }

  // 5. Luxury (1800cc+ SUVs / luxury sedans, typically 2020+)
  const isLuxuryBrandOrSuv =
    /\b(audi|bmw|mercedes|benz|porsche|lexus|jaguar|range\s*rover|land\s*cruiser|prado|fortuner|revo|hilux|sportage|tucson|haval|mg\s*hs|hs\b|chery\s*tiggo\s*8|tiggo\s*8|sorento|santa\s*fe|peugeot\s*2008|camry|accord|crown|mark\s*x|hr-v|hrv|br-v|brv|vezzel|vezel|cr-v|crv|osham|oshan\s*x7|x7|proton\s*x70|x70|dfsk\s*glory|glory\s*580|s50|corolla\s*cross)\b/.test(
      makeModel
    );
  if (isLuxuryBrandOrSuv) {
    const isModernLuxury = !year || year >= 2020 || /\b(audi|bmw|mercedes|benz|lexus|prado|fortuner|land\s*cruiser|range\s*rover|porsche)\b/.test(makeModel);
    if (isModernLuxury && (cc === null || cc >= 1500)) {
      return {
        vehicle_type: 'Car',
        assigned_category_id: 'fleet-luxury',
        assigned_category: 'Luxury',
        seating_capacity: /\b(fortuner|prado|land\s*cruiser|sorento|br-v|brv|x7|glory)\b/.test(makeModel) ? 7 : 4,
      };
    }
    return {
      vehicle_type: 'Car',
      assigned_category_id: 'fleet-premium',
      assigned_category: 'Premium',
      seating_capacity: 4,
    };
  }

  // 6. Premium (1500–1800cc executive sedans/crossovers, typically 2018+)
  const isPremiumModel =
    /\b(civic|altis|grande|elantra|sonata|stonic|mg\s*zs|zs\b|mg\s*5|civic\s*rs|turbo|reborn|rebirth|corolla\s*1\.8|1\.8|1\.6\s*altis)\b/.test(
      makeModel
    );
  if (isPremiumModel) {
    if (!year || year >= 2018) {
      return {
        vehicle_type: 'Car',
        assigned_category_id: 'fleet-premium',
        assigned_category: 'Premium',
        seating_capacity: 4,
      };
    }
    // Older pre-2018 executive sedans drop one tier to Comfort Plus
    return {
      vehicle_type: 'Car',
      assigned_category_id: 'fleet-comfort-plus',
      assigned_category: 'Comfort Plus',
      seating_capacity: 4,
    };
  }

  // 7. Comfort Plus (1200–1500cc sedans with full boot space, typically 2017+)
  const isComfortPlusModel =
    /\b(yaris|honda\s*city|\bcity\b|alsvin|ciaz|gli|xli|corolla|saga|attrage|grace|prius|aqua|note|demio|axio|premio|allion|liana|baleno\s*sedan)\b/.test(
      makeModel
    );
  if (isComfortPlusModel) {
    if (!year || year >= 2017) {
      return {
        vehicle_type: 'Car',
        assigned_category_id: 'fleet-comfort-plus',
        assigned_category: 'Comfort Plus',
        seating_capacity: 4,
      };
    }
    if (year >= 2012) {
      return {
        vehicle_type: 'Car',
        assigned_category_id: 'fleet-comfort',
        assigned_category: 'Comfort',
        seating_capacity: 4,
      };
    }
    return {
      vehicle_type: 'Car',
      assigned_category_id: 'fleet-economy',
      assigned_category: 'Economy',
      seating_capacity: 4,
    };
  }

  // 8. Strictly Economy older/660-1000cc Pakistan hatchbacks
  const isStrictEconomy =
    /\b(mehran|boss|khyber|fx\b|margalla|cuore|santro|mira|alto|wagon\s*r|wagonr|n[\s-]*one|dayz|move|lino|pixis|ek\s*wagon|boon|liana\s*old|charade|matiz)\b/.test(
      makeModel
    );
  if (isStrictEconomy) {
    return {
      vehicle_type: 'Car',
      assigned_category_id: 'fleet-economy',
      assigned_category: 'Economy',
      seating_capacity: 4,
    };
  }

  // 9. Comfort (1000–1200cc modern hatchbacks/compact sedans, typically 2016+)
  const isComfortModel = /\b(cultus|swift|vitz|passo|picanto|celerio|baleno|faw\s*v2|v2\b|prince\s*pearl|pearl|bravo|march)\b/.test(
    makeModel
  );
  if (isComfortModel) {
    if (!year || year >= 2016) {
      return {
        vehicle_type: 'Car',
        assigned_category_id: 'fleet-comfort',
        assigned_category: 'Comfort',
        seating_capacity: 4,
      };
    }
    return {
      vehicle_type: 'Car',
      assigned_category_id: 'fleet-economy',
      assigned_category: 'Economy',
      seating_capacity: 4,
    };
  }

  // 10. CC + Year fallback strictly following Pakistan Market Standards
  if (cc !== null) {
    if (cc >= 1800) {
      return !year || year >= 2020
        ? { vehicle_type: 'Car', assigned_category_id: 'fleet-luxury', assigned_category: 'Luxury', seating_capacity: 4 }
        : { vehicle_type: 'Car', assigned_category_id: 'fleet-premium', assigned_category: 'Premium', seating_capacity: 4 };
    }
    if (cc >= 1500) {
      return !year || year >= 2018
        ? { vehicle_type: 'Car', assigned_category_id: 'fleet-premium', assigned_category: 'Premium', seating_capacity: 4 }
        : { vehicle_type: 'Car', assigned_category_id: 'fleet-comfort-plus', assigned_category: 'Comfort Plus', seating_capacity: 4 };
    }
    if (cc >= 1200) {
      return !year || year >= 2017
        ? { vehicle_type: 'Car', assigned_category_id: 'fleet-comfort-plus', assigned_category: 'Comfort Plus', seating_capacity: 4 }
        : { vehicle_type: 'Car', assigned_category_id: 'fleet-comfort', assigned_category: 'Comfort', seating_capacity: 4 };
    }
    if (cc >= 1000) {
      return !year || year >= 2016
        ? { vehicle_type: 'Car', assigned_category_id: 'fleet-comfort', assigned_category: 'Comfort', seating_capacity: 4 }
        : { vehicle_type: 'Car', assigned_category_id: 'fleet-economy', assigned_category: 'Economy', seating_capacity: 4 };
    }
    return {
      vehicle_type: 'Car',
      assigned_category_id: 'fleet-economy',
      assigned_category: 'Economy',
      seating_capacity: 4,
    };
  }

  // Safe lowest car default when neither model nor engine CC can be confirmed
  return {
    vehicle_type: 'Car',
    assigned_category_id: 'fleet-economy',
    assigned_category: 'Economy',
    seating_capacity: 4,
  };
}

export function evaluateOnboardingVerification(
  raw: RawAiOnboardingExtraction,
  options?: {
    hasRegDoc?: boolean;
    hasVehiclePhoto?: boolean;
    hasCnic?: boolean;
    hasLicense?: boolean;
    hasSelfie?: boolean;
  }
): EvaluatedOnboardingVerification {
  const flags: string[] = [];
  if (Array.isArray(raw.flags)) {
    for (const f of raw.flags) {
      const clean = String(f || '').trim();
      if (clean && !flags.includes(clean)) flags.push(clean);
    }
  }

  const make = String(raw.make || '').trim();
  const model = String(raw.model || '').trim();
  const year = parseYear(raw.model_year);
  const engine_cc = parseEngineCc(raw.engine_cc);
  const plate_number_doc = String(raw.plate_number_doc || '').trim().toUpperCase();
  const plate_number_photo = String(raw.plate_number_photo || '').trim().toUpperCase();
  const owner_name = String(raw.owner_name || '').trim();
  const full_name_cnic = String(raw.full_name_cnic || '').trim();
  const full_name_license = String(raw.full_name_license || '').trim();
  const cnic_number = String(raw.cnic_number || '').trim();
  const license_number = String(raw.license_number || '').trim();
  const license_expiry_date = String(raw.license_expiry_date || '').trim();
  const license_vehicle_class = String(raw.license_vehicle_class || '').trim();
  const visual_vehicle_type = String(raw.visual_vehicle_type || '').trim();
  const visual_make_model = String(raw.visual_make_model || '').trim();

  // Deterministic plate check (never trust raw AI boolean blindly when both strings exist)
  const plate_match =
    Boolean(plate_number_doc && plate_number_photo) && platesMatch(plate_number_doc, plate_number_photo);
  if (options?.hasRegDoc && options?.hasVehiclePhoto && !plate_match) {
    if (!plate_number_doc) flags.push('MISSING_PLATE_IN_REGISTRATION_DOC');
    else if (!plate_number_photo) flags.push('NUMBER_PLATE_NOT_VISIBLE_IN_VEHICLE_PHOTO');
    else flags.push(`PLATE_MISMATCH (doc:${plate_number_doc} vs photo:${plate_number_photo})`);
  }

  // Visual vehicle type / model match check
  let visual_model_match = raw.visual_model_match !== false;
  if (options?.hasRegDoc && options?.hasVehiclePhoto) {
    const docClass = classifyPakistanVehicleCategory({
      vehicleType: raw.vehicle_type,
      make,
      model,
      year,
      engineCc: engine_cc,
    });
    const photoClass = visual_vehicle_type || visual_make_model
      ? classifyPakistanVehicleCategory({
          vehicleType: visual_vehicle_type,
          make: '',
          model: visual_make_model,
          year,
          engineCc: null,
        })
      : null;

    if (photoClass && docClass.vehicle_type !== photoClass.vehicle_type) {
      visual_model_match = false;
      flags.push(`VEHICLE_TYPE_MISMATCH (doc:${docClass.vehicle_type} vs photo:${photoClass.vehicle_type})`);
    }
    if (raw.visual_model_match === false) {
      visual_model_match = false;
      flags.push('VISUAL_MODEL_MISMATCH_DETECTED');
    }
  } else {
    visual_model_match = false;
  }

  // Name cross-check (CNIC vs Driving License)
  const name_match = Boolean(full_name_cnic && full_name_license) && namesMatch(full_name_cnic, full_name_license);
  if (options?.hasCnic && options?.hasLicense && !name_match) {
    if (!full_name_cnic || !full_name_license) {
      flags.push('MISSING_NAME_ON_CNIC_OR_LICENSE');
    } else {
      flags.push(`NAME_MISMATCH (cnic:${full_name_cnic} vs license:${full_name_license})`);
    }
  }

  // License expiry check
  const license_valid = isLicenseDateValid(license_expiry_date);
  if (options?.hasLicense && !license_valid) {
    flags.push(license_expiry_date ? `EXPIRED_OR_INVALID_LICENSE (${license_expiry_date})` : 'LICENSE_EXPIRY_UNREADABLE');
  }

  // Required document presence flags
  if (options?.hasRegDoc === false) flags.push('MISSING_REGISTRATION_DOCUMENT');
  if (options?.hasVehiclePhoto === false) flags.push('MISSING_VEHICLE_PHOTO');
  if (options?.hasCnic === false) flags.push('MISSING_CNIC');
  if (options?.hasLicense === false) flags.push('MISSING_DRIVING_LICENSE');
  if (options?.hasSelfie === false) flags.push('MISSING_DRIVER_SELFIE');

  // Lock Pakistan market vehicle category deterministically
  const classified = classifyPakistanVehicleCategory({
    vehicleType: raw.vehicle_type || visual_vehicle_type,
    make,
    model: model || visual_make_model,
    year,
    engineCc: engine_cc,
  });

  // License class sanity check for cars vs bikes
  if (license_vehicle_class) {
    const licClassLower = license_vehicle_class.toLowerCase();
    const isCarOrVan = classified.vehicle_type === 'Car' || classified.vehicle_type === 'Van' || classified.vehicle_type === 'Coaster';
    const isBikeOnly = /\b(m\/cycle|motorcycle|bike)\b/.test(licClassLower) && !/\b(m\/car|car|jeep|ltv|htv|psv)\b/.test(licClassLower);
    if (isCarOrVan && isBikeOnly) {
      flags.push(`LICENSE_CLASS_MISMATCH (class:${license_vehicle_class} vs vehicle:${classified.vehicle_type})`);
    }
  }

  // Normalize confidence score to [0, 1]
  let confidence_score = Number(raw.confidence_score ?? 0);
  if (!Number.isFinite(confidence_score)) confidence_score = 0;
  if (confidence_score > 1) confidence_score = confidence_score / 100;
  confidence_score = Math.max(0, Math.min(1, Number(confidence_score.toFixed(3))));

  const allCriticalDocsPresent =
    options?.hasRegDoc !== false &&
    options?.hasVehiclePhoto !== false &&
    options?.hasCnic !== false &&
    options?.hasLicense !== false &&
    options?.hasSelfie !== false;

  const isCleanPass =
    allCriticalDocsPresent &&
    plate_match &&
    visual_model_match &&
    name_match &&
    license_valid &&
    confidence_score >= 0.85 &&
    flags.length === 0;

  return {
    vehicle_type: classified.vehicle_type,
    make,
    model,
    year,
    engine_cc,
    plate_number_doc,
    plate_number_photo,
    plate_match,
    visual_model_match,
    assigned_category: classified.assigned_category,
    assigned_category_id: classified.assigned_category_id,
    seating_capacity: classified.seating_capacity,
    license_valid,
    confidence_score,
    status: isCleanPass ? 'AUTO_APPROVED' : 'PENDING_MANUAL_REVIEW',
    flags,
    owner_name,
    full_name_cnic,
    full_name_license,
    name_match,
    cnic_number,
    license_number,
    license_expiry_date,
    license_vehicle_class,
    visual_vehicle_type,
    visual_make_model,
    doc_summary: String(raw.doc_summary || '').trim(),
  };
}
