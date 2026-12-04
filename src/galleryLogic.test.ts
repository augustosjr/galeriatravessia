import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GALLERY_CONSTANTS,
  isValidArtworkClick,
  clampVerticalPitch,
  computeArtworkFrameMetrics,
  computeArtworkPlacement,
  dampValue,
  dampAngle,
  shouldBlurArchive,
  isRestrictedShortcut,
} from './galleryLogic';

test('drag vs click enforces strict < 5px movement threshold', () => {
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 100, y: 200 }), true);
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 103, y: 203.9 }), true);
  // Distance exactly 5px (3-4-5 triangle) must NOT trigger click
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 103, y: 204 }), false);
  // Larger drag must NOT trigger click
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 185, y: 205 }), false);
});

test('vertical pitch clamping prevents camera from crossing ceiling or floor', () => {
  assert.equal(clampVerticalPitch(0), 0);
  assert.equal(clampVerticalPitch(2.5), GALLERY_CONSTANTS.MAX_PITCH_RAD);
  assert.equal(clampVerticalPitch(-2.5), GALLERY_CONSTANTS.MIN_PITCH_RAD);
  assert.ok(clampVerticalPitch(0.3) === 0.3);
});

test('artwork frame metrics preserve faithful portrait and landscape aspect ratios', () => {
  const portrait = computeArtworkFrameMetrics(3 / 4);
  assert.ok(Math.abs(portrait.artWidth / portrait.artHeight - 0.75) < 1e-6);
  assert.ok(portrait.artHeight > portrait.artWidth);
  assert.ok(portrait.matWidth > portrait.artWidth);
  assert.ok(portrait.outerWidth > portrait.matWidth);

  const landscape = computeArtworkFrameMetrics(4 / 3);
  assert.ok(Math.abs(landscape.artWidth / landscape.artHeight - 4 / 3) < 1e-6);
  assert.ok(landscape.artWidth > landscape.artHeight);
});

test('6 artworks distribute evenly around the room facing center', () => {
  const placements = Array.from({ length: 6 }, (_, i) => computeArtworkPlacement(i, 6));
  // First painting is straight ahead along -Z
  assert.ok(Math.abs(placements[0].position.x) < 1e-6);
  assert.ok(placements[0].position.z < 0);
  // Opposite painting (index 3) is straight behind along +Z
  assert.ok(Math.abs(placements[3].position.x) < 1e-6);
  assert.ok(placements[3].position.z > 0);
  // Every artwork normal points inward toward origin (dot(pos, normal) < 0)
  for (const p of placements) {
    const dot = p.position.x * p.normal.x + p.position.z * p.normal.z;
    assert.ok(dot < 0);
  }
});

test('exponential damping and shortest-path angle interpolation converge smoothly', () => {
  const stepped = dampValue(0, 10, 6, 0.016);
  assert.ok(stepped > 0 && stepped < 10);

  // Wrapping across +PI / -PI should take shortest path
  const angleStep = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 8, 0.05);
  assert.ok(angleStep > Math.PI - 0.1);
});

test('archive protection activates on blur or hidden tab and blocks inspection shortcuts', () => {
  assert.equal(shouldBlurArchive({ windowFocused: true, documentHidden: false }), false);
  assert.equal(shouldBlurArchive({ windowFocused: false, documentHidden: false }), true);
  assert.equal(shouldBlurArchive({ windowFocused: true, documentHidden: true }), true);

  assert.equal(isRestrictedShortcut({ key: 'F12', ctrlKey: false, metaKey: false, shiftKey: false }), true);
  assert.equal(isRestrictedShortcut({ key: 's', ctrlKey: true, metaKey: false, shiftKey: false }), true);
  assert.equal(isRestrictedShortcut({ key: 'u', ctrlKey: true, metaKey: false, shiftKey: false }), true);
  assert.equal(isRestrictedShortcut({ key: 'I', ctrlKey: true, metaKey: false, shiftKey: true }), true);
  assert.equal(isRestrictedShortcut({ key: 'ArrowRight', ctrlKey: false, metaKey: false, shiftKey: false }), false);
});
