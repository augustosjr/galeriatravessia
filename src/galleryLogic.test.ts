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
  computeCompressedDimensions,
  validateHttpsActionUrl,
  normalizeArtworkStatus,
  sanitizeImportedExhibition,
} from './galleryLogic';

test('drag vs click enforces strict < 5px movement threshold', () => {
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 100, y: 200 }), true);
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 103, y: 203.9 }), true);
  assert.equal(isValidArtworkClick({ x: 100, y: 200 }, { x: 103, y: 204 }), false);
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

  const landscape = computeArtworkFrameMetrics(16 / 9);
  assert.ok(Math.abs(landscape.artWidth / landscape.artHeight - 16 / 9) < 1e-6);
  assert.ok(landscape.artWidth > landscape.artHeight);
});

test('6 artworks distribute evenly around the room facing center', () => {
  const placements = Array.from({ length: 6 }, (_, i) => computeArtworkPlacement(i, 6));
  assert.ok(Math.abs(placements[0].position.x) < 1e-6);
  assert.ok(placements[0].position.z < 0);
  assert.ok(Math.abs(placements[3].position.x) < 1e-6);
  assert.ok(placements[3].position.z > 0);
  for (const p of placements) {
    const dot = p.position.x * p.normal.x + p.position.z * p.normal.z;
    assert.ok(dot < 0);
  }
});

test('exponential damping and shortest-path angle interpolation converge smoothly', () => {
  const stepped = dampValue(0, 10, 6, 0.016);
  assert.ok(stepped > 0 && stepped < 10);

  const angleStep = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 8, 0.05);
  assert.ok(angleStep > Math.PI - 0.1);
});

test('client-side image resize caps longest side at 1200px proportionally without upscaling', () => {
  const landscape = computeCompressedDimensions(2400, 1600, 1200);
  assert.deepEqual(landscape, { width: 1200, height: 800, aspectRatio: 1.5 });

  const portrait = computeCompressedDimensions(1800, 2400, 1200);
  assert.deepEqual(portrait, { width: 900, height: 1200, aspectRatio: 0.75 });

  const small = computeCompressedDimensions(800, 600, 1200);
  assert.deepEqual(small, { width: 800, height: 600, aspectRatio: 800 / 600 });
});

test('linkAcao strictly allows only https:// URLs and rejects javascript:, data:, and http://', () => {
  assert.equal(validateHttpsActionUrl('https://travessiastudio.com.br/obra/1').valid, true);
  assert.equal(validateHttpsActionUrl('').valid, true);
  assert.equal(validateHttpsActionUrl('', false).valid, false);
  assert.equal(validateHttpsActionUrl('http://travessiastudio.com.br').valid, false);
  assert.equal(validateHttpsActionUrl('javascript:alert(1)').valid, false);
  assert.equal(validateHttpsActionUrl('data:text/html,<script>alert(1)</script>').valid, false);
  assert.equal(validateHttpsActionUrl('https://bad url.com').valid, false);
});

test('status normalization restricts values to Disponível, Sob Encomenda, or Vendida', () => {
  assert.equal(normalizeArtworkStatus('Disponível'), 'Disponível');
  assert.equal(normalizeArtworkStatus('Sob Encomenda'), 'Sob Encomenda');
  assert.equal(normalizeArtworkStatus('Vendida'), 'Vendida');
  assert.equal(normalizeArtworkStatus('<script>xss</script>'), 'Disponível');
});

test('JSON exhibition import sanitizer enforces schema, strips unsafe URLs, and validates base64 MIME', () => {
  const result = sanitizeImportedExhibition({
    version: 1,
    obras: [
      {
        id: 'pao-01',
        titulo: '<img src=x onerror=alert(1)> Barro',
        serie: 'Série Paó',
        tecnica: 'Fine Art',
        dimensoes: 'A3',
        status: 'Sob Encomenda',
        linkAcao: 'javascript:alert(1)',
        aspectRatio: 1.5,
        imageBase64: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      },
      {
        id: 'pao-02',
        titulo: 'Rio Seco',
        status: 'Vendida',
        linkAcao: 'https://catalogo.travessia.com.br/rio',
        aspectRatio: 99,
        imageBase64: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', // SVG blocked!
      },
      {
        id: '__proto__',
        titulo: 'Malicious slot',
      },
    ],
  });

  assert.equal(result.length, 2);
  // Raw text is preserved for textContent rendering, unsafe linkAcao stripped
  assert.equal(result[0].titulo, '<img src=x onerror=alert(1)> Barro');
  assert.equal(result[0].linkAcao, '');
  assert.equal(result[0].status, 'Sob Encomenda');
  assert.ok(result[0].imageDataUrl?.startsWith('data:image/webp;base64,'));

  // Valid https link kept, extreme aspectRatio clamped, SVG imageDataUrl rejected
  assert.equal(result[1].linkAcao, 'https://catalogo.travessia.com.br/rio');
  assert.equal(result[1].aspectRatio, 3.0);
  assert.equal(result[1].imageDataUrl, null);
});

test('archive protection activates on blur or hidden tab and respects editable inputs for Ctrl+C', () => {
  assert.equal(shouldBlurArchive({ windowFocused: true, documentHidden: false }), false);
  assert.equal(shouldBlurArchive({ windowFocused: false, documentHidden: false }), true);
  assert.equal(shouldBlurArchive({ windowFocused: true, documentHidden: true }), true);

  assert.equal(isRestrictedShortcut({ key: 'F12', ctrlKey: false, metaKey: false, shiftKey: false }), true);
  assert.equal(isRestrictedShortcut({ key: 's', ctrlKey: true, metaKey: false, shiftKey: false }), true);
  assert.equal(isRestrictedShortcut({ key: 'c', ctrlKey: true, metaKey: false, shiftKey: false, isEditableTarget: false }), true);
  assert.equal(isRestrictedShortcut({ key: 'c', ctrlKey: true, metaKey: false, shiftKey: false, isEditableTarget: true }), false);
});
