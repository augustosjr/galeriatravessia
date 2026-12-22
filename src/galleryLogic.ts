/**
 * Pure spatial, interaction, local-first validation, compression, and protection logic
 * for Travessia Studio 360° Gallery.
 * Mirrors the exact deterministic algorithms embedded in the standalone index.html.
 */

export const GALLERY_CONSTANTS = {
  CLICK_THRESHOLD_PX: 5,
  MIN_PITCH_RAD: -0.58,
  MAX_PITCH_RAD: 0.72,
  ROOM_APOTHEM: 5.4,
  EYE_HEIGHT: 1.62,
  ARTWORK_CENTER_Y: 1.72,
  INSPECT_DISTANCE: 2.58,
  FRAME_BAR_THICKNESS: 0.032,
  PASSE_PARTOUT_MARGIN: 0.14,
  MAX_UPLOAD_DIMENSION: 1200,
  WEBP_QUALITY: 0.82,
  IDB_NAME: 'TravessiaGaleriaDB',
  IDB_STORE: 'obras',
} as const;

export const ALLOWED_ARTWORK_STATUSES = [
  'Disponível',
  'Sob Encomenda',
  'Vendida',
] as const;

export type ArtworkStatus = (typeof ALLOWED_ARTWORK_STATUSES)[number];

export const VALID_SLOT_IDS = [
  'pao-01',
  'pao-02',
  'pao-03',
  'pao-04',
  'pao-05',
  'pao-06',
] as const;

export interface PointerSample {
  x: number;
  y: number;
}

export interface ArtworkFrameMetrics {
  artWidth: number;
  artHeight: number;
  matWidth: number;
  matHeight: number;
  outerWidth: number;
  outerHeight: number;
  aspectRatio: number;
}

export interface ArtworkPlacement {
  angleRad: number;
  position: { x: number; y: number; z: number };
  normal: { x: number; y: number; z: number };
  rotationY: number;
}

export interface CompressedDimensions {
  width: number;
  height: number;
  aspectRatio: number;
}

export interface UrlValidationResult {
  valid: boolean;
  sanitized: string;
  error: string | null;
}

export interface SanitizedExportSlot {
  id: string;
  titulo: string;
  serie: string;
  tecnica: string;
  dimensoes: string;
  status: ArtworkStatus;
  linkAcao: string;
  aspectRatio: number;
  ano: string;
  textoCuratorial: string;
  imageDataUrl: string | null;
}

/**
 * Critical Drag vs Click rule:
 * Returns true strictly when pointer travel between press and release is < 5px.
 */
export function isValidArtworkClick(
  start: PointerSample,
  end: PointerSample,
  thresholdPx: number = GALLERY_CONSTANTS.CLICK_THRESHOLD_PX,
): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return Math.hypot(dx, dy) < thresholdPx;
}

/**
 * Clamps vertical camera pitch so the visitor never clips or stares straight through
 * the ceiling oculus or dark floor.
 */
export function clampVerticalPitch(
  pitchRad: number,
  minPitch: number = GALLERY_CONSTANTS.MIN_PITCH_RAD,
  maxPitch: number = GALLERY_CONSTANTS.MAX_PITCH_RAD,
): number {
  return Math.max(minPitch, Math.min(maxPitch, pitchRad));
}

/**
 * Computes distortion-free artwork, passe-partout, and outer frame dimensions
 * preserving the original portrait or landscape aspect ratio.
 */
export function computeArtworkFrameMetrics(
  aspectRatio: number,
  maxArtWidth: number = 1.48,
  maxArtHeight: number = 1.42,
): ArtworkFrameMetrics {
  const safeRatio =
    Number.isFinite(aspectRatio) && aspectRatio > 0
      ? Math.max(0.35, Math.min(3.0, aspectRatio))
      : 0.75;

  let artWidth: number;
  let artHeight: number;

  if (safeRatio >= 1) {
    artWidth = maxArtWidth;
    artHeight = artWidth / safeRatio;
    if (artHeight > maxArtHeight) {
      artHeight = maxArtHeight;
      artWidth = artHeight * safeRatio;
    }
  } else {
    artHeight = maxArtHeight;
    artWidth = artHeight * safeRatio;
    if (artWidth > maxArtWidth) {
      artWidth = maxArtWidth;
      artHeight = artWidth / safeRatio;
    }
  }

  const matWidth = artWidth + GALLERY_CONSTANTS.PASSE_PARTOUT_MARGIN * 2;
  const matHeight = artHeight + GALLERY_CONSTANTS.PASSE_PARTOUT_MARGIN * 2;
  const outerWidth = matWidth + GALLERY_CONSTANTS.FRAME_BAR_THICKNESS * 2;
  const outerHeight = matHeight + GALLERY_CONSTANTS.FRAME_BAR_THICKNESS * 2;

  return {
    artWidth,
    artHeight,
    matWidth,
    matHeight,
    outerWidth,
    outerHeight,
    aspectRatio: artWidth / artHeight,
  };
}

/**
 * Places N artworks evenly around the flat bays of the circular/dodecagonal room,
 * starting straight ahead (-Z) at index 0 and facing inward toward the center.
 */
export function computeArtworkPlacement(
  index: number,
  totalArtworks: number,
  wallDistance: number = GALLERY_CONSTANTS.ROOM_APOTHEM - 0.04,
  centerY: number = GALLERY_CONSTANTS.ARTWORK_CENTER_Y,
): ArtworkPlacement {
  const angleRad = (index / totalArtworks) * Math.PI * 2;
  const x = Math.sin(angleRad) * wallDistance;
  const z = -Math.cos(angleRad) * wallDistance;

  const nx = -Math.sin(angleRad);
  const nz = Math.cos(angleRad);

  return {
    angleRad,
    position: { x, y: centerY, z },
    normal: { x: nx, y: 0, z: nz },
    rotationY: -angleRad,
  };
}

/**
 * Exponential frame-rate independent damping helper for smooth camera transitions.
 */
export function dampValue(
  current: number,
  target: number,
  lambda: number,
  deltaSec: number,
): number {
  const clampedDelta = Math.min(Math.max(deltaSec, 0), 0.1);
  return current + (target - current) * (1 - Math.exp(-lambda * clampedDelta));
}

/**
 * Shortest-path angular damping (handles wrap-around at +/- PI).
 */
export function dampAngle(
  current: number,
  target: number,
  lambda: number,
  deltaSec: number,
): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  const clampedDelta = Math.min(Math.max(deltaSec, 0), 0.1);
  return current + diff * (1 - Math.exp(-lambda * clampedDelta));
}

/**
 * Computes proportional target dimensions capping the longest side at maxSide (1200px)
 * without upscaling smaller images.
 */
export function computeCompressedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxSide: number = GALLERY_CONSTANTS.MAX_UPLOAD_DIMENSION,
): CompressedDimensions {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    throw new Error('Dimensões de imagem inválidas.');
  }

  const longest = Math.max(naturalWidth, naturalHeight);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  return {
    width,
    height,
    aspectRatio: width / height,
  };
}

/**
 * Strict HTTPS validation for `linkAcao`:
 * - Empty string is allowed (disables external button) when allowEmpty is true.
 * - Any non-empty URL MUST begin with "https://" and parse cleanly with protocol "https:".
 * - Rejects http://, javascript:, data:, vbscript:, relative paths, or control characters.
 */
export function validateHttpsActionUrl(
  rawUrl: unknown,
  allowEmpty: boolean = true,
): UrlValidationResult {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';

  if (!trimmed) {
    return allowEmpty
      ? { valid: true, sanitized: '', error: null }
      : { valid: false, sanitized: '', error: 'Informe um link iniciado com https://.' };
  }

  if (!trimmed.startsWith('https://')) {
    return {
      valid: false,
      sanitized: '',
      error: 'O link de ação deve começar obrigatoriamente com "https://".',
    };
  }

  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return {
      valid: false,
      sanitized: '',
      error: 'O link contém espaços ou caracteres inválidos.',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        valid: false,
        sanitized: '',
        error: 'Informe um endereço HTTPS completo e válido (ex: https://sua-loja.com.br).',
      };
    }
    return { valid: true, sanitized: parsed.href, error: null };
  } catch {
    return {
      valid: false,
      sanitized: '',
      error: 'Endereço URL inválido. Utilize o formato https://...',
    };
  }
}

/**
 * Normalizes artwork status against the strict allowlist.
 */
export function normalizeArtworkStatus(rawStatus: unknown): ArtworkStatus {
  if (typeof rawStatus === 'string') {
    const match = ALLOWED_ARTWORK_STATUSES.find((s) => s === rawStatus.trim());
    if (match) return match;
  }
  return 'Disponível';
}

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

/**
 * Sanitizes and validates an untrusted JSON exhibition import payload.
 * Never trusts prototype keys, enforces slot IDs, text length bounds, status enum,
 * strict HTTPS action links, and Base64 image MIME allowlist.
 */
export function sanitizeImportedExhibition(payload: unknown): SanitizedExportSlot[] {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Arquivo JSON inválido.');
  }

  const record = payload as Record<string, unknown>;
  const rawList = Array.isArray(record.obras) ? record.obras : null;
  if (!rawList || rawList.length === 0) {
    throw new Error('O arquivo JSON não contém uma lista válida em "obras".');
  }

  const validSlotSet = new Set<string>(VALID_SLOT_IDS);
  const seen = new Set<string>();
  const sanitized: SanitizedExportSlot[] = [];

  const cleanText = (val: unknown, maxLen: number): string => {
    if (typeof val !== 'string') return '';
    return val.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  };

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = cleanText(obj.id, 32);
    if (!validSlotSet.has(id) || seen.has(id)) continue;
    seen.add(id);

    const urlCheck = validateHttpsActionUrl(obj.linkAcao, true);
    const rawRatio = typeof obj.aspectRatio === 'number' ? obj.aspectRatio : Number(obj.aspectRatio);
    const aspectRatio =
      Number.isFinite(rawRatio) && rawRatio > 0 ? Math.max(0.35, Math.min(3.0, rawRatio)) : 0.75;

    let imageDataUrl: string | null = null;
    if (typeof obj.imageBase64 === 'string' && SAFE_IMAGE_DATA_URL_RE.test(obj.imageBase64.trim())) {
      imageDataUrl = obj.imageBase64.trim();
    } else if (typeof obj.imageDataUrl === 'string' && SAFE_IMAGE_DATA_URL_RE.test(obj.imageDataUrl.trim())) {
      imageDataUrl = obj.imageDataUrl.trim();
    }

    sanitized.push({
      id,
      titulo: cleanText(obj.titulo, 140),
      serie: cleanText(obj.serie, 80),
      tecnica: cleanText(obj.tecnica, 160),
      dimensoes: cleanText(obj.dimensoes, 120),
      status: normalizeArtworkStatus(obj.status),
      linkAcao: urlCheck.valid ? urlCheck.sanitized : '',
      aspectRatio,
      ano: cleanText(obj.ano, 12),
      textoCuratorial: cleanText(obj.textoCuratorial, 1200),
      imageDataUrl,
    });
  }

  if (sanitized.length === 0) {
    throw new Error('Nenhuma obra compatível com os 6 slots da galeria foi encontrada no JSON.');
  }

  return sanitized;
}

/**
 * Determines whether the archive protection blur curtain must be active.
 */
export function shouldBlurArchive(params: {
  windowFocused: boolean;
  documentHidden: boolean;
}): boolean {
  return !params.windowFocused || params.documentHidden;
}

/**
 * Checks whether a keyboard shortcut is restricted for archive protection.
 */
export function isRestrictedShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isEditableTarget?: boolean;
}): boolean {
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;

  if (key === 'f12' || key === 'printscreen') return true;
  if (mod && (key === 's' || key === 'u' || key === 'p')) return true;
  if (mod && key === 'c' && !event.isEditableTarget) return true;
  if (mod && event.shiftKey && (key === 'i' || key === 'j' || key === 'c')) return true;
  return false;
}
