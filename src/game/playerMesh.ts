import * as THREE from 'three';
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
  indicatorRing?: THREE.Mesh;
  powerArc?: THREE.Mesh;
  shadowPlane: THREE.Mesh;
}

const SKIN_TONES = ['#f1c29b', '#d99e73', '#b87a52', '#8c5535', '#e4b28a'];
const HAIR_COLORS = ['#18181b', '#2c1e16', '#4a3220', '#111827'];

// Shared static character geometries so all 15 characters reuse GPU vertex buffers
interface SharedCharacterGeos {
  pelvis: THREE.BoxGeometry;
  chest: THREE.CylinderGeometry;
  shoulderCap: THREE.BoxGeometry;
  neck: THREE.CylinderGeometry;
  cranium: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  eye: THREE.BoxGeometry;
  upperArm: THREE.CylinderGeometry;
  forearm: THREE.CylinderGeometry;
  handOutfield: THREE.SphereGeometry;
  handGK: THREE.SphereGeometry;
  refCard: THREE.BoxGeometry;
  thigh: THREE.CylinderGeometry;
  knee: THREE.CylinderGeometry;
  sock: THREE.CylinderGeometry;
  boot: THREE.BoxGeometry;
  shadowPlane: THREE.PlaneGeometry;
  indicatorRing: THREE.RingGeometry;
  powerArc: THREE.RingGeometry;
}

let sharedGeos: SharedCharacterGeos | null = null;

function getSharedCharacterGeos(): SharedCharacterGeos {
  if (sharedGeos) return sharedGeos;
  const chest = new THREE.CylinderGeometry(0.24, 0.21, 0.56, 12);
  chest.scale(1.08, 1, 0.72);
  sharedGeos = {
    pelvis: new THREE.BoxGeometry(0.46, 0.24, 0.28),
    chest,
    shoulderCap: new THREE.BoxGeometry(0.56, 0.14, 0.24),
    neck: new THREE.CylinderGeometry(0.075, 0.085, 0.12, 8),
    cranium: new THREE.SphereGeometry(0.185, 16, 14),
    hairCap: new THREE.SphereGeometry(0.195, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    eye: new THREE.BoxGeometry(0.036, 0.022, 0.02),
    upperArm: new THREE.CylinderGeometry(0.072, 0.062, 0.26, 8),
    forearm: new THREE.CylinderGeometry(0.056, 0.048, 0.28, 8),
    handOutfield: new THREE.SphereGeometry(0.052, 8, 8),
    handGK: new THREE.SphereGeometry(0.07, 8, 8),
    refCard: new THREE.BoxGeometry(0.11, 0.16, 0.015),
    thigh: new THREE.CylinderGeometry(0.095, 0.08, 0.32, 8),
    knee: new THREE.CylinderGeometry(0.072, 0.066, 0.16, 8),
    sock: new THREE.CylinderGeometry(0.066, 0.056, 0.34, 8),
    boot: new THREE.BoxGeometry(0.11, 0.1, 0.24),
    shadowPlane: new THREE.PlaneGeometry(1.15, 1.15),
    indicatorRing: new THREE.RingGeometry(0.62, 0.78, 28),
    powerArc: new THREE.RingGeometry(0.84, 1.02, 24),
  };
  return sharedGeos;
}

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
 * Builds an articulated 11-part 3D footballer or referee character (`THREE.Group`),
 * pivoted precisely at bottom-center (y = 0) so boots sit flush on the stadium turf.
 */
export function buildCharacterRig(opts: CharacterBuildOptions): ArticulatedCharacterRig {
  const geos = getSharedCharacterGeos();
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const skinColor = SKIN_TONES[opts.seed % SKIN_TONES.length];
  const hairColor = HAIR_COLORS[(opts.seed * 3) % HAIR_COLORS.length];

  // Distinct PBR roughness/metalness variation across fabrics, skin, and glossy boots
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.72,
    metalness: 0.02,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: hairColor,
    roughness: 0.88,
    metalness: 0.04,
  });

  const jerseyTex = createJerseyTexture(
    opts.jerseyColor,
    opts.secondaryColor,
    opts.jerseyNumber,
    opts.maxAnisotropy,
  );
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.82,
    metalness: 0.02,
  });

  const sleeveMat = new THREE.MeshStandardMaterial({
    color: opts.jerseyColor,
    roughness: 0.82,
    metalness: 0.02,
  });

  const shortsMat = new THREE.MeshStandardMaterial({
    color: opts.shortsColor,
    roughness: 0.85,
    metalness: 0.02,
  });

  const socksMat = new THREE.MeshStandardMaterial({
    color: opts.socksColor,
    roughness: 0.88,
    metalness: 0.0,
  });

  const bootMat = new THREE.MeshStandardMaterial({
    color: opts.isReferee ? '#111827' : opts.seed % 2 === 0 ? '#0f172a' : '#f8fafc',
    roughness: 0.28,
    metalness: 0.25,
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.55,
    metalness: 0.05,
  });

  // 1. Pelvis / Shorts hip block (y ≈ 0.96)
  const pelvis = new THREE.Mesh(geos.pelvis, shortsMat);
  pelvis.position.set(0, 0.96, 0);
  pelvis.castShadow = true;
  bodyTilt.add(pelvis);

  // 2. Torso Group (chest + shoulders + collar)
  const torso = new THREE.Group();
  torso.position.set(0, 1.06, 0);
  bodyTilt.add(torso);

  const chest = new THREE.Mesh(geos.chest, jerseyMat);
  chest.position.set(0, 0.28, 0);
  // Rotate so back number faces -Z (behind player when facing +Z)
  chest.rotation.y = Math.PI;
  chest.castShadow = true;
  torso.add(chest);

  // Shoulder trim cap
  const shoulderCap = new THREE.Mesh(geos.shoulderCap, sleeveMat);
  shoulderCap.position.set(0, 0.49, 0);
  shoulderCap.castShadow = true;
  torso.add(shoulderCap);

  // 3. Head + Neck + Sculpted Hair + Brow detail
  const head = new THREE.Group();
  head.position.set(0, 0.58, 0);
  torso.add(head);

  const neck = new THREE.Mesh(geos.neck, skinMat);
  neck.position.set(0, 0.05, 0);
  head.add(neck);

  const cranium = new THREE.Mesh(geos.cranium, skinMat);
  cranium.position.set(0, 0.21, 0);
  cranium.scale.set(0.95, 1.06, 1.0);
  cranium.castShadow = true;
  head.add(cranium);

  // Sculpted hair cap
  const hairCap = new THREE.Mesh(geos.hairCap, hairMat);
  hairCap.position.set(0, 0.23, -0.015);
  hairCap.rotation.x = -0.18;
  head.add(hairCap);

  // Subtle face orientation marker (eyes/brows on +Z front face)
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4 });
  const leftEye = new THREE.Mesh(geos.eye, eyeMat);
  leftEye.position.set(-0.062, 0.23, 0.172);
  const rightEye = leftEye.clone();
  rightEye.position.x = 0.062;
  head.add(leftEye, rightEye);
  // Nose + brows so the face reads as a person, not a ball
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.09, 8), skinMat);
  nose.position.set(0, 0.17, 0.185);
  nose.rotation.x = Math.PI / 2.4;
  head.add(nose);
  const browGeo = new THREE.BoxGeometry(0.075, 0.018, 0.02);
  const browL = new THREE.Mesh(browGeo, hairMat);
  browL.position.set(-0.062, 0.275, 0.17);
  const browR = browL.clone();
  browR.position.x = 0.062;
  head.add(browL, browR);
  // Beard / moustache variety by seed (referee stays clean-shaven)
  if (!opts.isReferee && opts.seed % 3 !== 0) {
    const beard = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 12, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
      hairMat,
    );
    beard.position.set(0, 0.16, 0.035);
    beard.scale.set(0.92, 1.05, 0.95);
    head.add(beard);
  }
  // Hair style variety: mohawk strip for some seeds
  if (opts.seed % 5 === 4) {
    const mohawk = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.3), hairMat);
    mohawk.position.set(0, 0.42, -0.01);
    head.add(mohawk);
  }

  // 4 & 5. Articulated Arms (upper sleeve + forearm + hand/GK glove)
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.31, 0.5, 0);

    const upper = new THREE.Mesh(geos.upperArm, sleeveMat);
    upper.position.set(0, -0.13, 0);
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Mesh(geos.forearm, opts.isGoalkeeper ? sleeveMat : skinMat);
    forearm.position.set(0, -0.37, 0.02);
    forearm.castShadow = true;
    arm.add(forearm);

    const hand = new THREE.Mesh(
      opts.isGoalkeeper ? geos.handGK : geos.handOutfield,
      opts.isGoalkeeper ? gloveMat : skinMat,
    );
    hand.position.set(0, -0.52, 0.03);
    arm.add(hand);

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
    cardMesh.position.set(0, -0.58, 0.06);
    cardMesh.visible = false;
    rightArm.add(cardMesh);
  }

  // 6 & 7. Articulated Legs (shorts thigh + knee/calf + tall sock + sculpted boot)
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.13, 0.9, 0);

    const thigh = new THREE.Mesh(geos.thigh, shortsMat);
    thigh.position.set(0, -0.16, 0);
    thigh.castShadow = true;
    leg.add(thigh);

    const knee = new THREE.Mesh(geos.knee, skinMat);
    knee.position.set(0, -0.38, 0);
    leg.add(knee);

    const sock = new THREE.Mesh(geos.sock, socksMat);
    sock.position.set(0, -0.62, 0);
    sock.castShadow = true;
    leg.add(sock);

    // Football boot with toe box facing +Z
    const boot = new THREE.Mesh(geos.boot, bootMat);
    boot.position.set(0, -0.84, 0.045);
    boot.castShadow = true;
    leg.add(boot);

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
    indicatorRing,
    powerArc,
    shadowPlane,
  };
}

/**
 * Safely disposes all per-character materials and jersey textures without
 * touching shared character BufferGeometries or the shared contact shadow texture.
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
      if (!mat || seenMats.has(mat)) continue;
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
    throwInPose,
    showCardColor,
    elapsed,
  } = params;

  // Reset root tilt smoothly
  rig.bodyTilt.position.y = 0;
  rig.bodyTilt.rotation.set(0, 0, 0);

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
    // Jumping celebration with raised arms!
    const bounce = Math.abs(Math.sin(elapsed * 8.5));
    rig.bodyTilt.position.y = bounce * 0.42;
    rig.leftArm.rotation.x = -2.65 + Math.sin(elapsed * 12) * 0.25;
    rig.rightArm.rotation.x = -2.65 - Math.sin(elapsed * 12) * 0.25;
    rig.leftArm.rotation.z = 0.35;
    rig.rightArm.rotation.z = -0.35;
    rig.leftLeg.rotation.x = Math.sin(elapsed * 10) * 0.35;
    rig.rightLeg.rotation.x = -Math.sin(elapsed * 10) * 0.35;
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
  if (rig.cardMesh) {
    if (showCardColor) {
      rig.cardMesh.visible = true;
      (rig.cardMesh.material as THREE.MeshStandardMaterial).color.set(
        showCardColor === 'yellow' ? '#facc15' : '#ef4444',
      );
      rig.rightArm.rotation.x = -2.85;
      rig.rightArm.rotation.z = -0.1;
    } else {
      rig.cardMesh.visible = false;
    }
  }
}
