/**
 * Pure spatial, interaction, and protection logic for Travessia Studio 360° Gallery.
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
} as const;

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
  let artWidth: number;
  let artHeight: number;

  if (aspectRatio >= 1) {
    artWidth = maxArtWidth;
    artHeight = artWidth / aspectRatio;
    if (artHeight > maxArtHeight) {
      artHeight = maxArtHeight;
      artWidth = artHeight * aspectRatio;
    }
  } else {
    artHeight = maxArtHeight;
    artWidth = artHeight * aspectRatio;
    if (artWidth > maxArtWidth) {
      artWidth = maxArtWidth;
      artHeight = artWidth / aspectRatio;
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

  // Inward-pointing unit normal toward room center (0, centerY, 0)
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
}): boolean {
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;

  if (key === 'f12' || key === 'printscreen') return true;
  if (mod && (key === 's' || key === 'u' || key === 'p' || key === 'c')) return true;
  if (mod && event.shiftKey && (key === 'i' || key === 'j' || key === 'c')) return true;
  return false;
}
