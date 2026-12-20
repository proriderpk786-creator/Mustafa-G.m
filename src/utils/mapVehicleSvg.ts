import { normalizeFleetCategoryId } from './fleetCategory';

export type MapVehicleKind = 'bike' | 'rickshaw' | 'van' | 'coaster' | 'car';

export function resolveMapVehicleKind(
  vehicleCategoryId?: string | null,
  vehicleLabel?: string | null
): MapVehicleKind {
  const canonical = normalizeFleetCategoryId(vehicleCategoryId, vehicleLabel);
  if (canonical === 'fleet-bike') return 'bike';
  if (canonical === 'fleet-rickshaw') return 'rickshaw';
  if (canonical === 'fleet-coaster') return 'coaster';
  if (
    canonical === 'fleet-van-7' ||
    canonical === 'fleet-van-12' ||
    canonical === 'fleet-van-15'
  ) {
    return 'van';
  }
  return 'car';
}

/** Deterministic subtle street heading angle (degrees) when real GPS heading is absent */
export function resolveMarkerHeadingDeg(id: string, explicitHeading?: number): number {
  if (typeof explicitHeading === 'number' && Number.isFinite(explicitHeading)) {
    return explicitHeading;
  }
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const presets = [-42, 34, 128, -118, 68, -22, 152, -76];
  return presets[Math.abs(hash) % presets.length];
}

export function formatShortCaptainName(fullName?: string | null): string {
  const raw = String(fullName || '').trim();
  if (!raw || raw.toUpperCase() === 'PRO') return 'Captain';
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Captain';
  const common = new Set([
    'muhammad',
    'mohammad',
    'mohammed',
    'md',
    'malik',
    'syed',
    'raja',
    'chaudhry',
    'ch',
    'sheikh',
    'haji',
    'mirza',
    'rana',
    'sardar',
    'mian',
    'qazi',
  ]);
  if (parts.length >= 2 && common.has(parts[0].toLowerCase())) {
    return parts[1].length > 12 ? `${parts[1].slice(0, 11)}…` : parts[1];
  }
  return parts[0].length > 12 ? `${parts[0].slice(0, 11)}…` : parts[0];
}

/**
 * Clean, realistic top-down aerial SVG string for map vehicle markers.
 * Sleek compact silhouette with slim tinted glass and crisp pearl-white / gold bodywork.
 */
export function getTopDownVehicleSvgMarkup(
  kind: MapVehicleKind,
  opts?: { accent?: 'silver' | 'gold' | 'viewing' | 'calling'; sizePx?: number }
): string {
  const accent = opts?.accent || 'silver';
  const size =
    opts?.sizePx ||
    (kind === 'bike' ? 19 : kind === 'rickshaw' ? 21 : kind === 'car' ? 22 : 24);
  const height = Math.round(size * 1.48);

  const bodyFill =
    accent === 'gold'
      ? '#F7D056'
      : accent === 'calling'
      ? '#ECFDF5'
      : accent === 'viewing'
      ? '#FFFBEB'
      : '#FFFFFF';
  const bodyStroke =
    accent === 'gold'
      ? '#B45309'
      : accent === 'calling'
      ? '#059669'
      : accent === 'viewing'
      ? '#D97706'
      : '#94A3B8';
  const roofFill =
    accent === 'gold'
      ? '#FEF3C7'
      : accent === 'calling'
      ? '#FFFFFF'
      : accent === 'viewing'
      ? '#FFFDF5'
      : '#F8FAFC';

  if (kind === 'bike') {
    return `<svg width="${size}" height="${height}" viewBox="0 0 28 42" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 3px rgba(0,0,0,0.32));">
      <rect x="11.8" y="2.5" width="4.4" height="8.5" rx="2.2" fill="#1E293B"/>
      <rect x="11.5" y="30" width="5" height="9.5" rx="2.5" fill="#1E293B"/>
      <path d="M7.5 11.5H20.5" stroke="#475569" stroke-width="2.2" stroke-linecap="round"/>
      <ellipse cx="14" cy="6.5" rx="1.9" ry="1.3" fill="#FEF08A"/>
      <rect x="9.8" y="10.2" width="8.4" height="14.5" rx="4" fill="${accent === 'gold' ? '#F4C430' : '#FFFFFF'}" stroke="${bodyStroke}" stroke-width="1"/>
      <rect x="11" y="17.2" width="6" height="10.5" rx="3" fill="#334155"/>
      <circle cx="14" cy="20.2" r="3.1" fill="#F8FAFC" stroke="#475569" stroke-width="0.9"/>
    </svg>`;
  }

  if (kind === 'rickshaw') {
    return `<svg width="${size}" height="${height}" viewBox="0 0 32 44" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3));">
      <rect x="13.2" y="2.5" width="5.6" height="5.5" rx="1.8" fill="#1E293B"/>
      <rect x="3.8" y="29" width="4.2" height="7.5" rx="1.6" fill="#1E293B"/>
      <rect x="24" y="29" width="4.2" height="7.5" rx="1.6" fill="#1E293B"/>
      <path d="M7.2 14.5C7.2 9.4 11.2 5.6 16 5.6C20.8 5.6 24.8 9.4 24.8 14.5V34.5C24.8 36.8 22.8 38.8 20.4 38.8H11.6C9.2 38.8 7.2 36.8 7.2 34.5V14.5Z" fill="#059669" stroke="#F4C430" stroke-width="1.2"/>
      <path d="M10 13.4C10.4 11.4 12.6 10.2 16 10.2C19.4 10.2 21.6 11.4 22 13.4L21.3 15H10.7L10 13.4Z" fill="#334155"/>
      <path d="M12.2 11.4L14.8 14.2" stroke="#CBD5E1" stroke-opacity="0.45" stroke-width="0.9" stroke-linecap="round"/>
      <rect x="8.6" y="16" width="14.8" height="19.2" rx="3" fill="#10B981" stroke="#D1FAE5" stroke-opacity="0.55" stroke-width="0.8"/>
      <ellipse cx="16" cy="7.1" rx="2.2" ry="1.1" fill="#FEF08A"/>
    </svg>`;
  }

  if (kind === 'van' || kind === 'coaster') {
    const w = kind === 'coaster' ? size + 2 : size;
    const h = Math.round(height * 1.1);
    return `<svg width="${w}" height="${h}" viewBox="0 0 34 52" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.28));">
      <rect x="5.2" y="3" width="23.6" height="46" rx="6.8" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="1.2"/>
      <path d="M8.5 11.8C8.9 9.7 11.6 8.8 17 8.8C22.4 8.8 25.1 9.7 25.5 11.8L24.5 14H9.5L8.5 11.8Z" fill="#334155"/>
      <path d="M11.5 9.8L14.6 13.2" stroke="#E2E8F0" stroke-opacity="0.45" stroke-width="1" stroke-linecap="round"/>
      <rect x="8.2" y="15.2" width="17.6" height="26.2" rx="3.2" fill="${roofFill}" stroke="${bodyStroke}" stroke-opacity="0.4" stroke-width="0.8"/>
      ${
        kind === 'coaster'
          ? '<rect x="12" y="21" width="10" height="4.5" rx="1.5" fill="#E2E8F0"/><rect x="12" y="30" width="10" height="4.5" rx="1.5" fill="#E2E8F0"/>'
          : ''
      }
      <rect x="9.8" y="42.6" width="14.4" height="2.4" rx="1.2" fill="#475569"/>
      <rect x="7.4" y="3.8" width="4.2" height="1.8" rx="0.9" fill="#FEF08A"/>
      <rect x="22.4" y="3.8" width="4.2" height="1.8" rx="0.9" fill="#FEF08A"/>
      <rect x="7.8" y="46.8" width="3.8" height="1.4" rx="0.7" fill="#EF4444"/>
      <rect x="22.4" y="46.8" width="3.8" height="1.4" rx="0.7" fill="#EF4444"/>
    </svg>`;
  }

  // Default: sleek top-down pearl sedan car with slim realistic tinted glass
  return `<svg width="${size}" height="${height}" viewBox="0 0 32 48" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.28));">
    <rect x="3.8" y="14.8" width="2.2" height="3.6" rx="1.1" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="0.75"/>
    <rect x="26" y="14.8" width="2.2" height="3.6" rx="1.1" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="0.75"/>
    <path d="M5.6 11.4C5.6 6.3 9.6 3.5 16 3.5C22.4 3.5 26.4 6.3 26.4 11.4V37.6C26.4 41.8 23.1 44.5 16 44.5C8.9 44.5 5.6 41.8 5.6 37.6V11.4Z" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="1.2"/>
    <path d="M9.8 7.6L10.6 11.4M22.2 7.6L21.4 11.4" stroke="${bodyStroke}" stroke-opacity="0.32" stroke-width="0.8" stroke-linecap="round"/>
    <path d="M9.2 14.5C9.6 12.6 12 11.9 16 11.9C20 11.9 22.4 12.6 22.8 14.5L21.7 17.3H10.3L9.2 14.5Z" fill="#334155"/>
    <path d="M11.6 12.8L14.3 16.4" stroke="#E2E8F0" stroke-opacity="0.45" stroke-width="0.95" stroke-linecap="round"/>
    <rect x="8" y="19" width="1.1" height="12.5" rx="0.55" fill="#475569" fill-opacity="0.72"/>
    <rect x="22.9" y="19" width="1.1" height="12.5" rx="0.55" fill="#475569" fill-opacity="0.72"/>
    <rect x="9.8" y="18.1" width="12.4" height="15.2" rx="3" fill="${roofFill}" stroke="${bodyStroke}" stroke-opacity="0.4" stroke-width="0.8"/>
    <path d="M10.4 34.1H21.6L22.3 36.8C21.3 37.7 19.1 38.1 16 38.1C12.9 38.1 10.7 37.7 9.7 36.8L10.4 34.1Z" fill="#475569"/>
    <ellipse cx="9.4" cy="5.7" rx="1.9" ry="1" fill="#FEF08A"/>
    <ellipse cx="22.6" cy="5.7" rx="1.9" ry="1" fill="#FEF08A"/>
    <rect x="8.1" y="42.4" width="3.6" height="1.35" rx="0.65" fill="#EF4444"/>
    <rect x="20.3" y="42.4" width="3.6" height="1.35" rx="0.65" fill="#EF4444"/>
  </svg>`;
}
