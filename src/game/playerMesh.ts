import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createJerseyTexture } from './textures';

export interface ArticulatedCharacterRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  cardMesh?: THREE.Mesh; // Referee yellow/red card prop
  eyelids: THREE.Mesh[]; // upper lids, scaled by the blink cycle
  blinkPhase: number; // per-character blink offset (seconds)
  chestMesh?: THREE.Mesh; // jersey chest, scaled by the breathing cycle
  indicatorRing?: THREE.Mesh;
  powerArc?: THREE.Mesh;
  shadowPlane: THREE.Mesh;
}

/** Goal-celebration variants for {@link animateCharacterRig}. */
export type CelebrationStyle = 0 | 1 | 2 | 3;
// 0 = jump with both hands up (the original celebration)
// 1 = knee slide, arms spread wide, leaning back
// 2 = full spin with arms outstretched
// 3 = dance / sway with alternating arms and stepping feet

const SKIN_TONES = ['#f1c29b', '#d99e73', '#b87a52', '#8c5535', '#e4b28a', '#6f4226'];
const HAIR_COLORS = ['#18181b', '#2c1e16', '#4a3220', '#111827', '#6b4a2f', '#7c3f21', '#3f3f46'];
// Bright boot / glove accents so the two-tone kit reads from the broadcast camera.
const ACCENT_COLORS = ['#facc15', '#38bdf8', '#f472b6', '#a3e635', '#fb923c', '#f8fafc'];

// ---------------------------------------------------------------------------
// Shared geometries: every character reuses the same GPU vertex buffers.
// ---------------------------------------------------------------------------
interface SharedCharacterGeos {
  pelvis: THREE.CylinderGeometry;
  waistband: THREE.BoxGeometry;
  pelvisStripe: THREE.BoxGeometry;
  chest: THREE.CylinderGeometry;
  shoulderCap: THREE.SphereGeometry;
  shoulderStripe: THREE.BoxGeometry;
  collar: THREE.TorusGeometry;
  vNeck: THREE.BoxGeometry;
  neck: THREE.CylinderGeometry;
  cranium: THREE.SphereGeometry;
  jaw: THREE.SphereGeometry;
  ear: THREE.SphereGeometry;
  innerEar: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  hairBackPanel: THREE.SphereGeometry;
  ponytail: THREE.CylinderGeometry;
  hairTie: THREE.TorusGeometry;
  curl: THREE.SphereGeometry;
  mohawkFin: THREE.BoxGeometry;
  fringe: THREE.BoxGeometry;
  sideburn: THREE.BoxGeometry;
  baldSideHair: THREE.SphereGeometry;
  beard: THREE.SphereGeometry;
  goatee: THREE.SphereGeometry;
  moustache: THREE.BoxGeometry;
  eyeWhite: THREE.SphereGeometry;
  pupil: THREE.SphereGeometry;
  eyeHighlight: THREE.SphereGeometry;
  brow: THREE.BoxGeometry;
  nose: THREE.ConeGeometry;
  noseTip: THREE.SphereGeometry;
  nostril: THREE.SphereGeometry;
  mouth: THREE.TorusGeometry;
  shoulderJoint: THREE.SphereGeometry;
  upperArm: THREE.CylinderGeometry;
  sleeveCuff: THREE.CylinderGeometry;
  elbow: THREE.SphereGeometry;
  forearm: THREE.CylinderGeometry;
  handOutfield: THREE.SphereGeometry;
  handGK: THREE.SphereGeometry;
  gloveCuff: THREE.CylinderGeometry;
  glovePalm: THREE.BoxGeometry;
  refCard: THREE.BoxGeometry;
  thigh: THREE.CylinderGeometry;
  shortsHem: THREE.CylinderGeometry;
  shortsStripe: THREE.BoxGeometry;
  knee: THREE.CylinderGeometry;
  sock: THREE.CylinderGeometry;
  sockStripe: THREE.CylinderGeometry;
  sockStripeThin: THREE.CylinderGeometry;
  ankleCollar: THREE.CylinderGeometry;
  boot: THREE.BoxGeometry;
  bootToe: THREE.BoxGeometry;
  bootSole: THREE.BoxGeometry;
  bootStripe: THREE.BoxGeometry;
  iris: THREE.CircleGeometry;
  cornea: THREE.SphereGeometry;
  eyelid: THREE.SphereGeometry;
  hairChunk: THREE.ConeGeometry;
  trapezius: THREE.CylinderGeometry;
  bicep: THREE.SphereGeometry;
  calf: THREE.SphereGeometry;
  palm: THREE.BoxGeometry;
  finger: THREE.CylinderGeometry;
  thumb: THREE.CylinderGeometry;
  bootStuds: THREE.BufferGeometry;
  shadowPlane: THREE.PlaneGeometry;
  indicatorRing: THREE.RingGeometry;
  powerArc: THREE.RingGeometry;
}

let sharedGeos: SharedCharacterGeos | null = null;

function getSharedCharacterGeos(): SharedCharacterGeos {
  if (sharedGeos) return sharedGeos;
  const chest = new THREE.CylinderGeometry(0.24, 0.21, 0.56, 16);
  chest.scale(1.08, 1, 0.72);
  sharedGeos = {
    pelvis: (() => { const g = new THREE.CylinderGeometry(0.235, 0.215, 0.26, 18); g.scale(1, 1, 0.62); return g; })(),
    waistband: new THREE.BoxGeometry(0.475, 0.055, 0.295),
    pelvisStripe: new THREE.BoxGeometry(0.02, 0.22, 0.09),
    chest,
    shoulderCap: (() => { const g = new THREE.SphereGeometry(0.28, 18, 12); g.scale(1.0, 0.33, 0.5); return g; })(),
    shoulderStripe: new THREE.BoxGeometry(0.57, 0.03, 0.1),
    collar: new THREE.TorusGeometry(0.105, 0.03, 8, 18),
    vNeck: new THREE.BoxGeometry(0.036, 0.14, 0.022),
    neck: new THREE.CylinderGeometry(0.075, 0.088, 0.13, 10),
    cranium: new THREE.SphereGeometry(0.185, 20, 16),
    jaw: new THREE.SphereGeometry(0.132, 16, 12),
    ear: new THREE.SphereGeometry(0.046, 10, 8),
    innerEar: new THREE.SphereGeometry(0.026, 8, 6),
    hairCap: new THREE.SphereGeometry(0.197, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6),
    hairBackPanel: new THREE.SphereGeometry(0.19, 14, 12),
    ponytail: new THREE.CylinderGeometry(0.05, 0.026, 0.36, 10),
    hairTie: new THREE.TorusGeometry(0.052, 0.02, 8, 14),
    curl: new THREE.SphereGeometry(0.06, 10, 8),
    mohawkFin: new THREE.BoxGeometry(0.055, 0.17, 0.08),
    fringe: new THREE.BoxGeometry(0.25, 0.095, 0.075),
    sideburn: new THREE.BoxGeometry(0.03, 0.11, 0.06),
    baldSideHair: new THREE.SphereGeometry(0.1, 12, 10),
    // Front-only beard shell (phi centred on +Z) so the back of the neck stays skin.
    beard: new THREE.SphereGeometry(
      0.158,
      16,
      12,
      Math.PI / 2 - 1.15,
      2.3,
      Math.PI * 0.5,
      Math.PI * 0.5,
    ),
    goatee: new THREE.SphereGeometry(0.085, 12, 10),
    moustache: new THREE.BoxGeometry(0.105, 0.028, 0.03),
    eyeWhite: new THREE.SphereGeometry(0.033, 12, 10),
    pupil: new THREE.SphereGeometry(0.0165, 10, 8),
    eyeHighlight: new THREE.SphereGeometry(0.006, 6, 6),
    brow: new THREE.BoxGeometry(0.082, 0.021, 0.026),
    nose: new THREE.ConeGeometry(0.031, 0.1, 10),
    noseTip: new THREE.SphereGeometry(0.029, 10, 8),
    nostril: new THREE.SphereGeometry(0.0075, 6, 6),
    mouth: new THREE.TorusGeometry(0.05, 0.011, 6, 14, Math.PI),
    shoulderJoint: new THREE.SphereGeometry(0.08, 12, 10),
    upperArm: new THREE.CylinderGeometry(0.074, 0.064, 0.26, 10),
    sleeveCuff: new THREE.CylinderGeometry(0.07, 0.066, 0.075, 10),
    elbow: new THREE.SphereGeometry(0.056, 10, 8),
    forearm: new THREE.CylinderGeometry(0.057, 0.048, 0.28, 10),
    handOutfield: new THREE.SphereGeometry(0.053, 10, 8),
    handGK: new THREE.SphereGeometry(0.074, 12, 10),
    gloveCuff: new THREE.CylinderGeometry(0.066, 0.06, 0.09, 10),
    glovePalm: new THREE.BoxGeometry(0.105, 0.13, 0.035),
    refCard: new THREE.BoxGeometry(0.11, 0.16, 0.015),
    thigh: new THREE.CylinderGeometry(0.096, 0.081, 0.32, 10),
    shortsHem: new THREE.CylinderGeometry(0.09, 0.086, 0.055, 10),
    shortsStripe: new THREE.BoxGeometry(0.018, 0.3, 0.055),
    knee: new THREE.CylinderGeometry(0.073, 0.067, 0.16, 10),
    sock: new THREE.CylinderGeometry(0.067, 0.056, 0.34, 10),
    sockStripe: new THREE.CylinderGeometry(0.071, 0.069, 0.05, 10),
    sockStripeThin: new THREE.CylinderGeometry(0.069, 0.067, 0.026, 10),
    ankleCollar: new THREE.CylinderGeometry(0.062, 0.066, 0.07, 10),
    boot: new THREE.BoxGeometry(0.11, 0.1, 0.24),
    bootToe: new THREE.BoxGeometry(0.112, 0.082, 0.085),
    bootSole: new THREE.BoxGeometry(0.118, 0.032, 0.255),
    bootStripe: new THREE.BoxGeometry(0.014, 0.04, 0.17),
    iris: new THREE.CircleGeometry(0.021, 20),
    cornea: new THREE.SphereGeometry(0.0345, 14, 10),
    eyelid: new THREE.SphereGeometry(0.036, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
    hairChunk: new THREE.ConeGeometry(0.045, 0.16, 7),
    trapezius: (() => { const g = new THREE.CylinderGeometry(0.078, 0.2, 0.15, 14); g.scale(1.1, 1, 0.6); return g; })(),
    bicep: new THREE.SphereGeometry(0.082, 12, 10),
    calf: new THREE.SphereGeometry(0.075, 12, 10),
    palm: new THREE.BoxGeometry(0.085, 0.095, 0.032),
    finger: new THREE.CylinderGeometry(0.0095, 0.0115, 0.075, 6),
    thumb: new THREE.CylinderGeometry(0.011, 0.013, 0.06, 6),
    bootStuds: (() => {
      const parts: THREE.BufferGeometry[] = [];
      for (const [sx, sz] of [[-0.04, 0.13], [0.04, 0.13], [-0.042, 0.02], [0.042, 0.02], [-0.04, -0.07], [0.04, -0.07]] as const) {
        const stud = new THREE.ConeGeometry(0.013, 0.03, 6);
        stud.rotateX(Math.PI);
        stud.translate(sx, -0.012, sz);
        parts.push(stud);
      }
      return mergeGeometries(parts)!;
    })(),
    shadowPlane: new THREE.PlaneGeometry(1.15, 1.15),
    indicatorRing: new THREE.RingGeometry(0.62, 0.78, 28),
    powerArc: new THREE.RingGeometry(0.84, 1.02, 24),
  };
  return sharedGeos;
}

// ---------------------------------------------------------------------------
// Shared materials, cached by colour/finish. Kit, skin and hair colours repeat
// across the squad, so one material serves many characters. Cached materials
// are flagged `userData.shared` and skipped by disposeCharacterRig.
// ---------------------------------------------------------------------------
const materialCache = new Map<string, THREE.MeshStandardMaterial>();

function cachedMat(color: string, roughness: number, metalness = 0.02): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}`;
  let mat = materialCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    mat.userData.shared = true;
    materialCache.set(key, mat);
  }
  return mat;
}

// ---------------------------------------------------------------------------
// Procedural realism textures (shared canvases, generated once). Grayscale
// detail maps multiply the per-character colour, so one texture serves every
// skin tone / kit / hair colour and draw state stays shared.
// ---------------------------------------------------------------------------
function makeCanvas(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// Deterministic pseudo-random so textures are identical every load.
function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Skin detail: near-white albedo speckle (pores, freckles, faint mottling)
// plus a matching roughness variation (oilier patches = smoother).
const skinDetailTex = makeCanvas(256, (ctx, size) => {
  const rand = seededRand(1234567);
  ctx.fillStyle = '#fbf6f1';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) { // soft tonal mottling
    const x = rand() * size, y = rand() * size, r = 8 + rand() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = rand() > 0.5;
    g.addColorStop(0, warm ? 'rgba(214,164,138,0.08)' : 'rgba(255,246,238,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 5200; i++) { // pores
    ctx.fillStyle = rand() > 0.5 ? 'rgba(150,105,85,0.13)' : 'rgba(255,252,248,0.14)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 0.5 + rand() * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 75; i++) { // freckles / moles, sparse
    ctx.fillStyle = 'rgba(120,78,55,0.22)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 0.8 + rand() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
});
skinDetailTex.colorSpace = THREE.SRGBColorSpace;
skinDetailTex.repeat.set(2, 2);
const skinRoughTex = makeCanvas(128, (ctx, size) => {
  const rand = seededRand(7654321);
  ctx.fillStyle = '#9a9a9a';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 200; i++) {
    const x = rand() * size, y = rand() * size, r = 6 + rand() * 24;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() > 0.5 ? 'rgba(70,70,70,0.35)' : 'rgba(190,190,190,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
});

// Hair strands: vertical streaks, darker roots to lighter tips, used as
// map variation so hair stops reading as a smooth helmet.
const hairStrandTex = makeCanvas(128, (ctx, size) => {
  const rand = seededRand(24680);
  ctx.fillStyle = '#f3eee9';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const light = rand() > 0.45;
    ctx.strokeStyle = light ? 'rgba(255,250,240,0.42)' : 'rgba(40,30,25,0.30)';
    ctx.lineWidth = 0.7 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, -4);
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 10, size * 0.5, x + (rand() - 0.5) * 16, size + 4);
    ctx.stroke();
  }
});
hairStrandTex.colorSpace = THREE.SRGBColorSpace;

// Sclera with faint veins, warm off-white (never pure white).
const scleraTex = makeCanvas(128, (ctx, size) => {
  const rand = seededRand(13579);
  ctx.fillStyle = '#f6f1ea';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = 'rgba(196,120,110,0.30)';
    ctx.lineWidth = 0.6 + rand();
    const x = rand() * size, y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 30, y + (rand() - 0.5) * 18, x + (rand() - 0.5) * 46, y + (rand() - 0.5) * 26);
    ctx.stroke();
  }
});
scleraTex.colorSpace = THREE.SRGBColorSpace;

const IRIS_COLORS = ['#4a2f1d', '#2e1c10', '#5b4632', '#31435c', '#3d4a2a'];
function irisTexture(base: string): THREE.CanvasTexture {
  return makeCanvas(128, (ctx, size) => {
    const rand = seededRand(base.length * 977 + base.charCodeAt(1) * 131);
    const c = size / 2;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    // Radial fibres from pupil to limbal ring.
    for (let i = 0; i < 340; i++) {
      const a = rand() * Math.PI * 2;
      const r0 = size * 0.16 + rand() * size * 0.05;
      const r1 = size * 0.42 + rand() * size * 0.07;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,235,200,0.28)' : 'rgba(10,6,4,0.34)';
      ctx.lineWidth = 0.7 + rand() * 1.3;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      ctx.lineTo(c + Math.cos(a + (rand() - 0.5) * 0.08) * r1, c + Math.sin(a + (rand() - 0.5) * 0.08) * r1);
      ctx.stroke();
    }
    // Dark limbal ring + pupil + catch-light baked under the cornea.
    ctx.strokeStyle = 'rgba(12,8,6,0.85)';
    ctx.lineWidth = size * 0.04;
    ctx.beginPath(); ctx.arc(c, c, size * 0.465, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.arc(c, c, size * 0.205, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(c - size * 0.09, c - size * 0.11, size * 0.045, 0, Math.PI * 2); ctx.fill();
  });
}

// Shared physical materials, cached per colour/finish like cachedMat.
const physicalCache = new Map<string, THREE.MeshStandardMaterial>();
function physicalMat(key: string, build: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let mat = physicalCache.get(key);
  if (!mat) {
    mat = build();
    mat.userData.shared = true;
    physicalCache.set(key, mat);
  }
  return mat;
}

function skinMatFor(color: string): THREE.MeshStandardMaterial {
  return physicalMat(`skin|${color}`, () => new THREE.MeshStandardMaterial({
    color,
    map: skinDetailTex,
    roughnessMap: skinRoughTex,
    roughness: 0.62,
    metalness: 0,
    envMapIntensity: 0.55,
  }));
}

function hairMatFor(color: string): THREE.MeshStandardMaterial {
  return physicalMat(`hair|${color}`, () => new THREE.MeshStandardMaterial({
    color,
    map: hairStrandTex,
    roughness: 0.55,
    metalness: 0,
    envMapIntensity: 0.75,
  }));
}

function clothMatFor(color: string, roughness = 0.86): THREE.MeshStandardMaterial {
  return physicalMat(`cloth|${color}|${roughness}`, () => new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0,
    envMapIntensity: 0.32,
  }));
}

function bootMatFor(color: string): THREE.MeshStandardMaterial {
  return physicalMat(`boot|${color}`, () => new THREE.MeshStandardMaterial({
    color,
    roughness: 0.3,
    metalness: 0.08,
    envMapIntensity: 1.0,
  }));
}

const eyeWhiteMat = (() => {
  const m = new THREE.MeshPhysicalMaterial({
    map: scleraTex, roughness: 0.32, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25,
    envMapIntensity: 0.8,
  });
  m.userData.shared = true;
  return m;
})();
const corneaMat = (() => {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.6, depthWrite: false,
  });
  m.userData.shared = true;
  return m;
})();
const irisMats = IRIS_COLORS.map((c) => {
  const tex = irisTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshPhysicalMaterial({
    map: tex, roughness: 0.22, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.15,
    envMapIntensity: 0.9,
  });
  m.userData.shared = true;
  return m;
});
const mouthMat = (() => {
  const m = new THREE.MeshStandardMaterial({ color: '#6b3428', roughness: 0.5, metalness: 0 });
  m.userData.shared = true;
  return m;
})();

// Curl cluster offsets [x, y, z, scale] over the crown, deterministic per style.
const CURL_OFFSETS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0.4, 0.02, 1.15],
  [-0.09, 0.38, 0.06, 1],
  [0.09, 0.38, 0.06, 1],
  [-0.14, 0.33, -0.02, 0.95],
  [0.14, 0.33, -0.02, 0.95],
  [-0.07, 0.39, -0.09, 1.05],
  [0.07, 0.39, -0.09, 1.05],
  [0, 0.36, 0.13, 0.9],
  [-0.15, 0.27, 0.07, 0.85],
  [0.15, 0.27, 0.07, 0.85],
  [0, 0.34, -0.15, 1],
];

export interface CharacterBuildOptions {
  jerseyColor: string;
  secondaryColor: string;
  shortsColor: string;
  socksColor: string;
  jerseyNumber: number;
  isGoalkeeper?: boolean;
  isReferee?: boolean;
  seed: number;
  shadowTexture: THREE.Texture;
  maxAnisotropy: number;
}

/**
 * Builds an articulated 3D footballer or referee character (`THREE.Group`),
 * pivoted precisely at bottom-center (y = 0) so boots sit flush on the turf.
 *
 * Appearance variety is deterministic from `seed`: face features are always
 * modelled (eyes with whites/pupils, brows, nose, mouth, ears), while hair
 * style cycles short / long tied-back / bald / curly / mohawk / swept fringe
 * and facial hair cycles clean / full beard / goatee / moustache.
 */
export function buildCharacterRig(opts: CharacterBuildOptions): ArticulatedCharacterRig {
  const geos = getSharedCharacterGeos();
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const seed = Math.abs(Math.floor(opts.seed));
  const skinColor = SKIN_TONES[seed % SKIN_TONES.length];
  const hairColor = HAIR_COLORS[(seed * 3 + 1) % HAIR_COLORS.length];
  const accentColor = ACCENT_COLORS[(seed * 3) % ACCENT_COLORS.length];
  // 0 short, 1 long tied, 2 bald, 3 curly, 4 mohawk, 5 swept fringe.
  // Squad seeds step by 7, so seed % 6 walks through every style in a team.
  const hairStyle = opts.isReferee ? 0 : seed % 6;
  // 0 clean, 1 full beard, 2 goatee, 3 moustache (referee stays clean-shaven).
  const beardStyle = opts.isReferee ? 0 : (seed * 5 + 2) % 4;

  const skinMat = skinMatFor(skinColor);
  // Slightly darker skin for inner ears / nose shading, cached by derived hex.
  const skinShadowMat = skinMatFor(
    `#${new THREE.Color(skinColor).offsetHSL(0, 0.02, -0.09).getHexString()}`,
  );
  const hairMat = hairMatFor(hairColor);
  const sleeveMat = clothMatFor(opts.jerseyColor, 0.84);
  const secondaryMat = clothMatFor(opts.secondaryColor, 0.82);
  const shortsMat = clothMatFor(opts.shortsColor, 0.87);
  const socksMat = clothMatFor(opts.socksColor, 0.9);
  const accentMat = cachedMat(accentColor, 0.45, 0.08);
  const irisMat = irisMats[(seed * 7 + 2) % irisMats.length];

  // Squad variety: no two players share the exact build. Height and shoulder
  // width vary a few percent by seed; bodyTilt scale keeps boots on the turf
  // and leaves the selection ring / contact shadow untouched.
  const heightScale = 0.965 + ((seed * 13) % 9) * 0.009; // 0.965 .. 1.037
  const buildScale = 0.94 + ((seed * 7) % 7) * 0.02; // 0.94 .. 1.06
  bodyTilt.scale.set(buildScale, heightScale, buildScale);

  // Two-tone boots: base alternates dark / white / club colour by seed, with
  // a bright accent toe cap, side stripe and sole so they pop on the turf.
  const bootBaseColor = opts.isReferee
    ? '#111827'
    : seed % 3 === 0
      ? '#0f172a'
      : seed % 3 === 1
        ? '#f8fafc'
        : opts.jerseyColor;
  const bootMat = bootMatFor(bootBaseColor);
  const bootAccentMat = opts.isReferee ? bootMatFor('#1f2937') : accentMat;

  // Goalkeeper gloves are deliberately oversized and bright, never skin-toned.
  const gloveMat = cachedMat(accentColor, 0.5, 0.05);
  const glovePalmMat = cachedMat('#1f2937', 0.65, 0.02);

  const jerseyTex = createJerseyTexture(
    opts.jerseyColor,
    opts.secondaryColor,
    opts.jerseyNumber,
    opts.maxAnisotropy,
  );
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.84,
    metalness: 0,
    envMapIntensity: 0.32,
  });

  const add = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow = false,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    parent.add(mesh);
    return mesh;
  };

  // 1. Pelvis / shorts block with waistband and side stripes (y ≈ 0.96)
  add(bodyTilt, geos.pelvis, shortsMat, 0, 0.96, 0, true);
  add(bodyTilt, geos.waistband, secondaryMat, 0, 1.05, 0);
  add(bodyTilt, geos.pelvisStripe, secondaryMat, -0.232, 0.95, 0);
  add(bodyTilt, geos.pelvisStripe, secondaryMat, 0.232, 0.95, 0);

  // 2. Torso (numbered chest + shoulders + collar)
  const torso = new THREE.Group();
  torso.position.set(0, 1.06, 0);
  bodyTilt.add(torso);

  // No Y rotation: cylinder u=0.5 faces -Z, so the texture's big number sits
  // on the back and its small number / crest sit on the front (+Z).
  const chestMesh = add(torso, geos.chest, jerseyMat, 0, 0.28, 0, true);
  add(torso, geos.shoulderCap, sleeveMat, 0, 0.49, 0, true);
  // Trapezius slope from neck to shoulders so the head sits on a body,
  // not on a tube (skin visible inside the collar).
  add(torso, geos.trapezius, skinMat, 0, 0.55, 0);
  add(torso, geos.shoulderStripe, secondaryMat, 0, 0.545, 0);

  // Ribbed collar ring + V-neck insert in the secondary colour.
  const collar = add(torso, geos.collar, secondaryMat, 0, 0.565, 0);
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1, 0.82, 1);
  const vLeft = add(torso, geos.vNeck, secondaryMat, -0.047, 0.5, 0.166);
  vLeft.rotation.z = 0.62;
  vLeft.rotation.x = 0.12;
  const vRight = add(torso, geos.vNeck, secondaryMat, 0.047, 0.5, 0.166);
  vRight.rotation.z = -0.62;
  vRight.rotation.x = 0.12;

  // 3. Head: neck, cranium, jaw, ears and a fully modelled face
  const head = new THREE.Group();
  head.position.set(0, 0.58, 0);
  torso.add(head);

  add(head, geos.neck, skinMat, 0, 0.05, 0);
  const cranium = add(head, geos.cranium, skinMat, 0, 0.21, 0, true);
  cranium.scale.set(0.94, 1.07, 0.99);
  const jaw = add(head, geos.jaw, skinMat, 0, 0.1, 0.028);
  jaw.scale.set(0.88, 0.82, 0.92);

  // Ears with a darker inner ear, clear of the hairline.
  for (const side of [-1, 1] as const) {
    const ear = add(head, geos.ear, skinMat, side * 0.17, 0.205, 0.002);
    ear.scale.set(0.48, 1, 0.72);
    const inner = add(head, geos.innerEar, skinShadowMat, side * 0.188, 0.21, 0.008);
    inner.scale.set(0.4, 1, 0.65);
  }

  // Layered eyes: veined sclera, recessed iris disc (radial fibres, limbal
  // ring, pupil, catch-light in its texture), clearcoat cornea bulge proud
  // of the sclera, and a skin upper lid the blink cycle scales down.
  const eyelids: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const white = add(head, geos.eyeWhite, eyeWhiteMat, side * 0.064, 0.235, 0.156);
    white.scale.set(0.95, 1.0, 0.55);
    white.rotation.y = side * 0.32;
    const iris = add(head, geos.iris, irisMat, side * 0.066, 0.237, 0.1745);
    iris.rotation.y = side * 0.32;
    const cornea = add(head, geos.cornea, corneaMat, side * 0.064, 0.235, 0.156);
    cornea.scale.set(0.95, 1.0, 0.62);
    cornea.rotation.y = side * 0.32;
    const lid = add(head, geos.eyelid, skinMat, side * 0.064, 0.239, 0.157);
    lid.scale.set(0.98, 0.34, 0.6);
    lid.rotation.y = side * 0.32;
    lid.rotation.x = -0.38;
    eyelids.push(lid);
    // Brows angled down toward the nose: focused, match-ready expression.
    // Slight per-seed asymmetry so faces are not mirror-perfect CG.
    const brow = add(head, geos.brow, hairMat, side * 0.066, 0.282 + (side > 0 ? (seed % 3) * 0.0022 : 0), 0.158);
    brow.rotation.y = side * 0.3;
    brow.rotation.z = side * 0.14;
    brow.scale.set(1, 1.05, 1);
  }

  // Nose: bridge cone, rounded tip and nostrils.
  const nose = add(head, geos.nose, skinMat, 0, 0.19, 0.172);
  nose.rotation.x = Math.PI / 2.35;
  const noseTip = add(head, geos.noseTip, skinMat, 0, 0.162, 0.19);
  noseTip.scale.set(1.18, 0.8, 0.82);
  add(head, geos.nostril, mouthMat, -0.015, 0.15, 0.2);
  add(head, geos.nostril, mouthMat, 0.015, 0.15, 0.2);

  // Mouth: a shallow smile arc (lower half of the torus).
  const mouth = add(head, geos.mouth, mouthMat, 0, 0.124, 0.163);
  mouth.rotation.z = Math.PI;
  mouth.rotation.x = -0.18;
  mouth.scale.set(1, 0.72, 1);

  // Facial hair by seed.
  if (beardStyle === 1) {
    const beard = add(head, geos.beard, hairMat, 0, 0.175, 0.018);
    beard.scale.set(0.96, 1.06, 0.98);
  } else if (beardStyle === 2) {
    const goatee = add(head, geos.goatee, hairMat, 0, 0.07, 0.108);
    goatee.scale.set(0.62, 0.95, 0.62);
  }
  if (beardStyle !== 0) {
    const moustache = add(head, geos.moustache, hairMat, 0, 0.14, 0.172);
    moustache.rotation.x = 0.15;
  }

  // Hair style by seed.
  if (hairStyle === 2) {
    // Bald: clean crown, only side hair above the ears.
    for (const side of [-1, 1] as const) {
      const patch = add(head, geos.baldSideHair, hairMat, side * 0.148, 0.26, -0.015);
      patch.scale.set(0.34, 0.78, 1.08);
    }
  } else if (hairStyle === 3) {
    // Curly: thin cap under a cluster of curls.
    const cap = add(head, geos.hairCap, hairMat, 0, 0.225, -0.012);
    cap.rotation.x = -0.14;
    cap.scale.set(0.98, 0.92, 0.98);
    for (const [cx, cy, cz, cs] of CURL_OFFSETS) {
      const curl = add(head, geos.curl, hairMat, cx, cy, cz);
      curl.scale.setScalar(cs);
    }
  } else if (hairStyle === 4) {
    // Mohawk: shaved-looking low cap plus a fin of spikes, accent-tipped.
    const cap = add(head, geos.hairCap, hairMat, 0, 0.24, -0.01);
    cap.rotation.x = -0.1;
    cap.scale.set(0.97, 0.72, 0.97);
    for (let i = 0; i < 5; i++) {
      const t = i / 4; // 0 front .. 1 back
      const fin = add(
        head,
        geos.mohawkFin,
        i === 2 ? accentMat : hairMat,
        0,
        0.415 - Math.abs(t - 0.5) * 0.09,
        0.13 - t * 0.27,
      );
      fin.scale.y = 1.15 - Math.abs(t - 0.5) * 0.7;
      fin.rotation.x = (t - 0.5) * 0.55;
    }
  } else {
    // Short / long tied / swept fringe share the sculpted cap, broken up by
    // swept strand chunks so it never reads as a smooth helmet.
    const cap = add(head, geos.hairCap, hairMat, 0, 0.23, -0.015);
    cap.rotation.x = -0.18;
    const chunkAngles = [-0.85, -0.45, -0.1, 0.3, 0.7, 1.05];
    chunkAngles.forEach((a, i) => {
      const chunk = add(
        head,
        geos.hairChunk,
        hairMat,
        Math.sin(a) * 0.12,
        0.385 - Math.abs(a) * 0.05,
        Math.cos(a) * 0.07 - 0.05,
      );
      chunk.scale.set(1.0, 0.78 + ((seed + i) % 3) * 0.13, 1.12);
      chunk.rotation.set(2.0 + Math.abs(a) * 0.2, a * 0.5, -a * 0.5);
    });
    for (const side of [-1, 1] as const) {
      add(head, geos.sideburn, hairMat, side * 0.162, 0.27, 0.045);
    }
    if (hairStyle === 1) {
      // Long hair tied back: back panel, ponytail and a club-colour tie.
      const panel = add(head, geos.hairBackPanel, hairMat, 0, 0.14, -0.115);
      panel.scale.set(0.92, 1.35, 0.55);
      const tail = add(head, geos.ponytail, hairMat, 0, -0.03, -0.205);
      tail.rotation.x = 0.22;
      const tie = add(head, geos.hairTie, secondaryMat, 0, 0.145, -0.185);
      tie.rotation.x = 1.25;
    } else if (hairStyle === 5) {
      // Swept fringe across the forehead.
      const fringe = add(head, geos.fringe, hairMat, 0.022, 0.35, 0.128);
      fringe.rotation.set(0.38, 0, -0.14);
    } else {
      // Short crop: a neat front hairline strip.
      const hairline = add(head, geos.fringe, hairMat, 0, 0.355, 0.118);
      hairline.scale.set(0.92, 0.55, 0.8);
      hairline.rotation.x = 0.42;
    }
  }

  // 4 & 5. Articulated arms (shoulder ball, sleeved upper arm with cuffed
  // sleeve edge, elbow, forearm, hand or oversized GK glove)
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.31, 0.5, 0);

    const shoulder = add(arm, geos.shoulderJoint, sleeveMat, 0, -0.01, 0, true);
    shoulder.scale.set(1, 0.88, 1);
    add(arm, geos.upperArm, sleeveMat, 0, -0.14, 0, true);
    // Bicep mass under the sleeve.
    const bicep = add(arm, geos.bicep, sleeveMat, 0, -0.12, 0.012);
    bicep.scale.set(0.78, 1.2, 0.78);
    // Sleeve cuff band in the secondary colour at the sleeve edge.
    add(arm, geos.sleeveCuff, secondaryMat, 0, -0.255, 0);
    add(arm, geos.elbow, opts.isGoalkeeper ? sleeveMat : skinMat, 0, -0.29, 0.005);
    add(
      arm,
      geos.forearm,
      opts.isGoalkeeper ? sleeveMat : skinMat,
      0,
      -0.42,
      0.015,
      true,
    );

    if (opts.isGoalkeeper) {
      // Distinct keeper glove: wrist strap, big padded hand, dark palm, thumb.
      add(arm, geos.gloveCuff, glovePalmMat, 0, -0.545, 0.02);
      const glove = add(arm, geos.handGK, gloveMat, 0, -0.64, 0.025, true);
      glove.scale.set(1.05, 1.28, 0.72);
      add(arm, geos.glovePalm, glovePalmMat, 0, -0.645, 0.068);
      const thumb = add(arm, geos.handOutfield, gloveMat, -side * 0.062, -0.6, 0.04);
      thumb.scale.set(0.75, 1.1, 0.75);
    } else {
      // Fingered hand: palm, four tapered fingers with a natural curl and
      // varied lengths, opposed thumb. A ball hand is the robot tell.
      const palm = add(arm, geos.palm, skinMat, 0, -0.575, 0.025);
      palm.scale.set(1, 1, 1);
      const fingerLengths = [0.82, 1, 0.94, 0.72];
      for (let f = 0; f < 4; f++) {
        const finger = add(
          arm,
          geos.finger,
          skinMat,
          (f - 1.5) * 0.021,
          -0.648,
          0.028,
        );
        finger.scale.y = fingerLengths[f];
        finger.rotation.x = 0.32; // relaxed curl toward the palm
        finger.rotation.z = (f - 1.5) * 0.045; // slight fan
      }
      const thumb = add(arm, geos.thumb, skinMat, -side * 0.048, -0.585, 0.038);
      thumb.rotation.z = side * 0.7;
      thumb.rotation.x = 0.25;
    }
    return arm;
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  torso.add(leftArm, rightArm);

  // Referee card mesh attached to right hand (hidden until showing yellow/red card)
  let cardMesh: THREE.Mesh | undefined;
  if (opts.isReferee) {
    cardMesh = new THREE.Mesh(
      geos.refCard,
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 }),
    );
    cardMesh.position.set(0, -0.66, 0.06);
    cardMesh.visible = false;
    rightArm.add(cardMesh);
  }

  // 6 & 7. Articulated legs (shorts thigh with hem + side stripe, knee,
  // striped sock, two-tone boot)
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.13, 0.9, 0);

    add(leg, geos.thigh, shortsMat, 0, -0.16, 0, true);
    add(leg, geos.shortsStripe, secondaryMat, side * 0.09, -0.16, 0);
    // Shorts hem band where the shorts end above the knee.
    add(leg, geos.shortsHem, secondaryMat, 0, -0.315, 0);
    add(leg, geos.knee, skinMat, 0, -0.4, 0);
    add(leg, geos.sock, socksMat, 0, -0.63, 0, true);
    // Calf muscle bulge at the back of the sock.
    const calf = add(leg, geos.calf, socksMat, 0, -0.56, -0.028);
    calf.scale.set(0.85, 1.45, 0.85);
    // Double sock stripe at the top of the sock.
    add(leg, geos.sockStripe, secondaryMat, 0, -0.485, 0);
    add(leg, geos.sockStripeThin, cachedMat('#f8fafc', 0.85, 0), 0, -0.535, 0);

    // Two-tone boot: base, accent toe cap / side stripe / sole, ankle collar.
    add(leg, geos.ankleCollar, bootAccentMat, 0, -0.795, 0.01);
    add(leg, geos.boot, bootMat, 0, -0.845, 0.045, true);
    add(leg, geos.bootToe, bootAccentMat, 0, -0.85, 0.135);
    const stripe = add(leg, geos.bootStripe, bootAccentMat, side * 0.058, -0.845, 0.04);
    stripe.rotation.x = 0.18;
    add(leg, geos.bootSole, bootAccentMat, 0, -0.884, 0.05);
    // Moulded studs under the sole (one merged mesh per boot).
    add(leg, geos.bootStuds, bootAccentMat, 0, -0.9, 0.05);

    return leg;
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyTilt.add(leftLeg, rightLeg);

  // Soft contact shadow plane directly beneath boots (offset y=0.025 to avoid Z-fighting)
  const shadowPlane = new THREE.Mesh(
    geos.shadowPlane,
    new THREE.MeshBasicMaterial({
      map: opts.shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  // Active player selection ground ring + shot power arc (only on field players)
  let indicatorRing: THREE.Mesh | undefined;
  let powerArc: THREE.Mesh | undefined;
  if (!opts.isReferee) {
    indicatorRing = new THREE.Mesh(
      geos.indicatorRing,
      new THREE.MeshBasicMaterial({
        color: '#facc15',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    indicatorRing.rotation.x = -Math.PI / 2;
    indicatorRing.position.y = 0.04;
    indicatorRing.visible = false;
    root.add(indicatorRing);

    powerArc = new THREE.Mesh(
      geos.powerArc,
      new THREE.MeshBasicMaterial({
        color: '#22c55e',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    powerArc.rotation.x = -Math.PI / 2;
    powerArc.position.y = 0.045;
    powerArc.visible = false;
    root.add(powerArc);
  }

  return {
    root,
    bodyTilt,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    cardMesh,
    eyelids,
    blinkPhase: ((seed * 37) % 40) / 10,
    chestMesh,
    indicatorRing,
    powerArc,
    shadowPlane,
  };
}

/**
 * Safely disposes per-character materials and jersey textures without
 * touching shared character geometries, cached shared materials, or the
 * shared contact shadow texture.
 */
export function disposeCharacterRig(
  rig: ArticulatedCharacterRig,
  sharedShadowTexture?: THREE.Texture,
): void {
  const seenMats = new Set<THREE.Material>();
  rig.root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat || seenMats.has(mat) || mat.userData.shared) continue;
      seenMats.add(mat);
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map && std.map !== sharedShadowTexture) {
        std.map.dispose();
      }
      mat.dispose();
    }
  });
}

/**
 * Procedural kinematic animation update for running stride, kicking,
 * slide tackles, throw-ins, goal celebrations, and goalkeeper dives.
 * Pure math on existing transforms — no per-frame allocations.
 *
 * `celebrationStyle` is optional and only selects the variant while
 * `celebrating` is true; omitting it keeps the original jumping celebration,
 * so existing callers are unaffected.
 */
export function animateCharacterRig(
  rig: ArticulatedCharacterRig,
  params: {
    speed: number;
    phase: number;
    kickTimer: number;
    tackleTimer: number;
    skillTimer?: number;
    diveDir: number; // -1 left, 0 none, 1 right
    diveTimer: number;
    celebrating: boolean;
    celebrationStyle?: CelebrationStyle;
    throwInPose: boolean;
    showCardColor?: 'yellow' | 'red' | null;
    elapsed: number;
  },
): void {
  const {
    speed,
    phase,
    kickTimer,
    tackleTimer,
    skillTimer = 0,
    diveDir,
    diveTimer,
    celebrating,
    celebrationStyle = 0,
    throwInPose,
    showCardColor,
    elapsed,
  } = params;

  // Reset shared pose channels so no branch leaks into the next one
  // (celebration dance/spin touch torso, head and sideways limb swings).
  rig.bodyTilt.position.set(0, 0, 0);
  rig.bodyTilt.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.leftArm.rotation.z = 0;
  rig.rightArm.rotation.z = 0;
  rig.leftLeg.rotation.z = 0;
  rig.rightLeg.rotation.z = 0;
  if (rig.cardMesh && !showCardColor) rig.cardMesh.visible = false;

  // Face/body life, cheap and allocation-free: a 160ms blink every ~3.4s
  // (offset per character so the squad never blinks in unison) and a slow
  // breathing swell of the chest. Runs in every pose branch.
  const blinkCycle = (elapsed + rig.blinkPhase) % 3.4;
  const blinkT = blinkCycle < 0.16 ? Math.sin((blinkCycle / 0.16) * Math.PI) : 0;
  for (const lid of rig.eyelids) lid.scale.y = 0.34 + blinkT * 0.78;
  if (rig.chestMesh) {
    const breath = 1 + Math.sin(elapsed * 1.7 + rig.blinkPhase) * 0.012;
    rig.chestMesh.scale.set(breath, 1, breath);
  }

  if (diveTimer > 0 && diveDir !== 0) {
    // Goalkeeper full-stretch dive animation
    const t = Math.sin(Math.min(1, diveTimer / 0.55) * Math.PI);
    rig.bodyTilt.rotation.z = diveDir * 1.32 * t;
    rig.bodyTilt.position.y = 0.45 * t;
    rig.leftArm.rotation.x = -2.85;
    rig.rightArm.rotation.x = -2.85;
    rig.leftLeg.rotation.x = 0.25;
    rig.rightLeg.rotation.x = -0.15;
    return;
  }

  if (tackleTimer > 0) {
    // Aggressive slide tackle pose
    rig.bodyTilt.position.y = -0.45;
    rig.bodyTilt.rotation.x = -1.12;
    rig.rightLeg.rotation.x = -0.95;
    rig.leftLeg.rotation.x = 0.55;
    rig.leftArm.rotation.x = 0.8;
    rig.rightArm.rotation.x = -0.5;
    return;
  }

  if (skillTimer > 0) {
    // 360° Roulette Skill Move Spin!
    const progress = 1 - Math.min(1, skillTimer / 0.48);
    rig.bodyTilt.rotation.y = progress * Math.PI * 2;
    rig.bodyTilt.rotation.x = 0.22;
    rig.bodyTilt.position.y = Math.sin(progress * Math.PI) * 0.16;
    rig.leftArm.rotation.z = 0.65;
    rig.rightArm.rotation.z = -0.65;
    rig.leftArm.rotation.x = -0.35;
    rig.rightArm.rotation.x = 0.35;
    rig.leftLeg.rotation.x = Math.sin(progress * Math.PI * 2) * 0.7;
    rig.rightLeg.rotation.x = -Math.sin(progress * Math.PI * 2) * 0.7;
    return;
  }

  if (celebrating) {
    const t = elapsed;
    if (celebrationStyle === 1) {
      // Knee slide: low on both knees, leaning back, arms spread wide.
      const bob = Math.abs(Math.sin(t * 5)) * 0.035;
      rig.bodyTilt.position.y = -0.5 + bob;
      rig.bodyTilt.rotation.x = -0.32 + Math.sin(t * 2.5) * 0.045;
      rig.bodyTilt.rotation.z = Math.sin(t * 2.5) * 0.05;
      rig.torso.rotation.x = -0.14;
      rig.head.rotation.x = -0.28;
      rig.leftArm.rotation.x = 0.72 + Math.sin(t * 5) * 0.12;
      rig.rightArm.rotation.x = 0.72 - Math.sin(t * 5) * 0.12;
      rig.leftArm.rotation.z = -0.88;
      rig.rightArm.rotation.z = 0.88;
      rig.leftLeg.rotation.x = 1.38;
      rig.rightLeg.rotation.x = 1.5;
      rig.leftLeg.rotation.z = -0.12;
      rig.rightLeg.rotation.z = 0.12;
    } else if (celebrationStyle === 2) {
      // Spin: continuous full turns, arms out in a T, light hops.
      rig.bodyTilt.rotation.y = t * 6.5;
      rig.bodyTilt.position.y = Math.abs(Math.sin(t * 7)) * 0.18;
      rig.head.rotation.z = 0.12;
      rig.leftArm.rotation.x = 0;
      rig.rightArm.rotation.x = 0;
      rig.leftArm.rotation.z = -1.35 + Math.sin(t * 7) * 0.12;
      rig.rightArm.rotation.z = 1.35 - Math.sin(t * 7) * 0.12;
      rig.leftLeg.rotation.x = Math.sin(t * 10) * 0.35;
      rig.rightLeg.rotation.x = -Math.sin(t * 10) * 0.35;
    } else if (celebrationStyle === 3) {
      // Dance / sway: hips sway side to side, arms alternate overhead,
      // feet step in place, torso twists with the beat.
      const sway = Math.sin(t * 6);
      rig.bodyTilt.position.x = sway * 0.085;
      rig.bodyTilt.position.y = Math.abs(Math.cos(t * 6)) * 0.07;
      rig.bodyTilt.rotation.z = sway * 0.17;
      rig.torso.rotation.y = sway * 0.36;
      rig.head.rotation.z = Math.sin(t * 6 + 0.6) * 0.22;
      rig.head.rotation.x = -0.08;
      rig.leftArm.rotation.x = -0.3;
      rig.rightArm.rotation.x = -0.3;
      rig.leftArm.rotation.z = -0.45 - Math.max(0, sway) * 1.85;
      rig.rightArm.rotation.z = 0.45 + Math.max(0, -sway) * 1.85;
      rig.leftLeg.rotation.x = -Math.max(0, -sway) * 0.65;
      rig.rightLeg.rotation.x = -Math.max(0, sway) * 0.65;
      rig.leftLeg.rotation.z = -0.16;
      rig.rightLeg.rotation.z = 0.16;
    } else {
      // Style 0 (default): jumping celebration with raised arms — the
      // original behaviour for callers that pass only `celebrating`.
      const bounce = Math.abs(Math.sin(t * 8.5));
      rig.bodyTilt.position.y = bounce * 0.42;
      rig.head.rotation.x = -0.16;
      rig.leftArm.rotation.x = -2.65 + Math.sin(t * 12) * 0.25;
      rig.rightArm.rotation.x = -2.65 - Math.sin(t * 12) * 0.25;
      rig.leftArm.rotation.z = 0.35;
      rig.rightArm.rotation.z = -0.35;
      rig.leftLeg.rotation.x = Math.sin(t * 10) * 0.35;
      rig.rightLeg.rotation.x = -Math.sin(t * 10) * 0.35;
    }
    return;
  }

  if (throwInPose) {
    // Both hands overhead holding ball for throw-in
    rig.leftArm.rotation.x = -2.85;
    rig.rightArm.rotation.x = -2.85;
    rig.leftArm.rotation.z = -0.18;
    rig.rightArm.rotation.z = 0.18;
    rig.leftLeg.rotation.x = 0.15;
    rig.rightLeg.rotation.x = -0.15;
    return;
  }

  // Normal running / jogging / idle cycle
  const strideAmp = Math.min(1.05, speed * 0.082);
  const swing = Math.sin(phase) * strideAmp;

  rig.leftLeg.rotation.x = swing;
  rig.rightLeg.rotation.x = -swing;

  rig.leftArm.rotation.z = 0.08;
  rig.rightArm.rotation.z = -0.08;
  rig.leftArm.rotation.x = -swing * 0.82;
  rig.rightArm.rotation.x = swing * 0.82;

  // Idle life: micro head sway and gaze drift when standing, fading out
  // as speed rises so running heads stay stabilised.
  const idleAmt = Math.max(0, 1 - speed * 0.35);
  rig.head.rotation.y = Math.sin(elapsed * 0.55 + rig.blinkPhase * 2.1) * 0.16 * idleAmt;
  rig.head.rotation.x = Math.sin(elapsed * 0.8 + rig.blinkPhase) * 0.045 * idleAmt;
  rig.head.rotation.z = Math.sin(elapsed * 0.42 + rig.blinkPhase * 1.3) * 0.03 * idleAmt;
  // Arms hang with a slight natural bend and sway, never locked straight.
  rig.leftArm.rotation.x += Math.sin(elapsed * 1.7 + rig.blinkPhase) * 0.03 * idleAmt;
  rig.rightArm.rotation.x -= Math.sin(elapsed * 1.7 + rig.blinkPhase) * 0.03 * idleAmt;

  // Forward athletic lean + vertical running bounce
  rig.bodyTilt.rotation.x = Math.min(0.22, speed * 0.014);
  rig.bodyTilt.position.y = strideAmp > 0.08 ? Math.abs(Math.cos(phase)) * 0.09 * strideAmp : 0;

  // Kick strike follow-through overrides right leg
  if (kickTimer > 0) {
    const k = Math.sin((kickTimer / 0.28) * Math.PI);
    rig.rightLeg.rotation.x = -1.25 * k;
    rig.leftArm.rotation.x = -0.85 * k;
    rig.bodyTilt.rotation.x = 0.18 * k;
  }

  // Referee holding up yellow/red card
  if (rig.cardMesh && showCardColor) {
    rig.cardMesh.visible = true;
    (rig.cardMesh.material as THREE.MeshStandardMaterial).color.set(
      showCardColor === 'yellow' ? '#facc15' : '#ef4444',
    );
    rig.rightArm.rotation.x = -2.85;
    rig.rightArm.rotation.z = -0.1;
  }
}
