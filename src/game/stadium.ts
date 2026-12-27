import * as THREE from 'three';
import { StadiumLighting } from './types';
import {
  createAdBoardTexture,
  createGoalNetTexture,
  createPitchTexture,
} from './textures';

export const PITCH_LENGTH = 96; // X axis: -48 to +48
export const PITCH_WIDTH = 62; // Z axis: -31 to +31
export const HALF_L = PITCH_LENGTH / 2; // 48
export const HALF_W = PITCH_WIDTH / 2; // 31
export const GOAL_WIDTH = 8.6; // Z: -4.3 to +4.3
export const GOAL_HEIGHT = 3.1;
export const GOAL_DEPTH = 2.6;
export const PENALTY_BOX_DEPTH = 15.2;
export const PENALTY_BOX_HALF_W = 18.2;

export interface StadiumRig {
  group: THREE.Group;
  leftNet: THREE.Mesh;
  rightNet: THREE.Mesh;
  cornerFlags: THREE.Mesh[];
  crowdInstanced: THREE.InstancedMesh;
  crowdBaseTransforms: { x: number; y: number; z: number; rotY: number; phase: number }[];
  adBoardTexture: THREE.CanvasTexture;
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  floodlightMaterials: THREE.MeshStandardMaterial[];
  applyLighting: (mode: StadiumLighting) => void;
  updateDynamicElements: (
    elapsed: number,
    dt: number,
    crowdExcitement: number,
    leftNetRipple: number,
    rightNetRipple: number,
  ) => void;
}

const _dummy = new THREE.Object3D();

/**
 * Constructs a full 3D FIFA Stadium with:
 * - High-res FIFA striped pitch & turf apron
 * - 3D metallic goals with rear supports & rippling nets
 * - 4 animated corner flags
 * - Scrolling Arabic LED perimeter advertising boards
 * - 4-sided multi-tiered stadium seating bowl & roof canopies
 * - 560+ InstancedMesh cheering 3D spectators in team colors
 * - 4 towering floodlight pylons + outer horizon grounds (no floating box void)
 */
export function buildStadium(
  scene: THREE.Scene,
  homePrimary: string,
  awayPrimary: string,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): StadiumRig {
  const group = new THREE.Group();
  scene.add(group);

  // Outer stadium grounds extending to horizon so scene never floats in an empty void
  const outerGround = new THREE.Mesh(
    new THREE.CircleGeometry(320, 48),
    new THREE.MeshStandardMaterial({
      color: '#121b22',
      roughness: 0.96,
      metalness: 0.02,
    }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.18;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // Stadium running-track / technical apron surround
  const apronMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH_LENGTH + 26, PITCH_WIDTH + 24),
    new THREE.MeshStandardMaterial({
      color: '#1b3c2b',
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.y = -0.04;
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // Main FIFA striped pitch (slightly wider than playable lines to include texture apron)
  // In createPitchTexture: padX = 110 / 2048 -> pitchW = 1828 / 2048.
  // So total plane X = PITCH_LENGTH * (2048 / 1828), plane Z = PITCH_WIDTH * (1360 / 1170)
  const pitchTex = createPitchTexture(maxAnisotropy);
  const planeW = PITCH_LENGTH * (2048 / 1828);
  const planeH = PITCH_WIDTH * (1360 / 1170);
  const pitchMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(planeW, planeH),
    new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);

  // Build Goals (left = -HALF_L, right = +HALF_L)
  const postMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.25,
    metalness: 0.65,
  });
  const netTex = createGoalNetTexture(maxAnisotropy);

  const buildGoal = (side: -1 | 1): THREE.Mesh => {
    const goalGroup = new THREE.Group();
    const xLine = side * HALF_L;
    const xBack = side * (HALF_L + GOAL_DEPTH);
    const halfG = GOAL_WIDTH / 2;
    const postR = 0.095;

    // Two vertical posts
    const postGeo = new THREE.CylinderGeometry(postR, postR, GOAL_HEIGHT, 12);
    const post1 = new THREE.Mesh(postGeo, postMat);
    post1.position.set(xLine, GOAL_HEIGHT / 2, -halfG);
    post1.castShadow = true;
    const post2 = post1.clone();
    post2.position.z = halfG;

    // Crossbar
    const barGeo = new THREE.CylinderGeometry(postR, postR, GOAL_WIDTH + postR * 2, 12);
    const crossbar = new THREE.Mesh(barGeo, postMat);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(xLine, GOAL_HEIGHT, 0);
    crossbar.castShadow = true;

    // Rear angled support stanchions
    const rearPostGeo = new THREE.CylinderGeometry(0.055, 0.055, GOAL_HEIGHT * 0.92, 8);
    const rPost1 = new THREE.Mesh(rearPostGeo, postMat);
    rPost1.position.set(xBack, GOAL_HEIGHT * 0.46, -halfG);
    const rPost2 = rPost1.clone();
    rPost2.position.z = halfG;

    const topDepthGeo = new THREE.CylinderGeometry(0.055, 0.055, GOAL_DEPTH, 8);
    const tBar1 = new THREE.Mesh(topDepthGeo, postMat);
    tBar1.rotation.z = Math.PI / 2;
    tBar1.position.set((xLine + xBack) / 2, GOAL_HEIGHT - 0.12, -halfG);
    const tBar2 = tBar1.clone();
    tBar2.position.z = halfG;

    const backBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, GOAL_WIDTH, 8),
      postMat,
    );
    backBar.rotation.x = Math.PI / 2;
    backBar.position.set(xBack, GOAL_HEIGHT - 0.14, 0);

    // Goal Net Box (open at front facing pitch)
    const netMat = new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      roughness: 0.9,
      depthWrite: false,
    });
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_WIDTH, GOAL_HEIGHT, 8, 4), netMat);
    backNet.position.set(xBack, GOAL_HEIGHT / 2, 0);
    backNet.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;

    const sideNetGeo = new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_HEIGHT);
    const sideNet1 = new THREE.Mesh(sideNetGeo, netMat);
    sideNet1.position.set((xLine + xBack) / 2, GOAL_HEIGHT / 2, -halfG);
    const sideNet2 = sideNet1.clone();
    sideNet2.position.z = halfG;

    const roofNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_WIDTH), netMat);
    roofNet.rotation.x = Math.PI / 2;
    roofNet.position.set((xLine + xBack) / 2, GOAL_HEIGHT - 0.05, 0);

    goalGroup.add(
      post1,
      post2,
      crossbar,
      rPost1,
      rPost2,
      tBar1,
      tBar2,
      backBar,
      backNet,
      sideNet1,
      sideNet2,
      roofNet,
    );
    group.add(goalGroup);
    return backNet;
  };

  const leftNet = buildGoal(-1);
  const rightNet = buildGoal(1);

  // 4 Corner Flags with waving fabric
  const cornerFlags: THREE.Mesh[] = [];
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
  const flagClothMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const corners: [number, number][] = [
    [-HALF_L, -HALF_W],
    [HALF_L, -HALF_W],
    [HALF_L, HALF_W],
    [-HALF_L, HALF_W],
  ];
  corners.forEach(([cx, cz]) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.75, 6), flagPoleMat);
    pole.position.set(cx, 0.875, cz);
    group.add(pole);

    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.36), flagClothMat);
    cloth.position.set(cx + 0.29, 1.54, cz);
    group.add(cloth);
    cornerFlags.push(cloth);
  });

  // LED Perimeter Advertising Boards around the pitch
  const adBoardTexture = createAdBoardTexture(maxAnisotropy);
  const adBoardMat = new THREE.MeshStandardMaterial({
    map: adBoardTexture,
    emissiveMap: adBoardTexture,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.42,
    roughness: 0.35,
  });

  const boardHeight = 1.15;
  const boardNorth = new THREE.Mesh(
    new THREE.BoxGeometry(PITCH_LENGTH + 8, boardHeight, 0.35),
    adBoardMat,
  );
  boardNorth.position.set(0, boardHeight / 2, -HALF_W - 4.4);
  group.add(boardNorth);

  const boardSouth = boardNorth.clone();
  boardSouth.position.z = HALF_W + 4.4;
  group.add(boardSouth);

  const boardWest = new THREE.Mesh(
    new THREE.BoxGeometry(0.35, boardHeight, PITCH_WIDTH + 6),
    adBoardMat,
  );
  boardWest.position.set(-HALF_L - 5.2, boardHeight / 2, 0);
  group.add(boardWest);

  const boardEast = boardWest.clone();
  boardEast.position.x = HALF_L + 5.2;
  group.add(boardEast);

  // Stadium Multi-Tiered Stands & Roof Canopies (4 sides)
  const concreteMat = new THREE.MeshStandardMaterial({
    color: '#222c3c',
    roughness: 0.88,
    metalness: 0.08,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#172030',
    roughness: 0.45,
    metalness: 0.55,
  });
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.5,
    metalness: 0.35,
  });

  const crowdBaseTransforms: { x: number; y: number; z: number; rotY: number; phase: number }[] =
    [];

  // Helper to build a tiered grandstand and populate spectator seat positions
  const buildStand = (
    orientation: 'north' | 'south' | 'west' | 'east',
    span: number,
    distFromCenter: number,
  ) => {
    const tiers = 7;
    const tierDepth = 2.1;
    const tierHeight = 1.25;

    for (let t = 0; t < tiers; t++) {
      const h = (t + 1) * tierHeight + 0.8;
      const offset = distFromCenter + t * tierDepth;

      let geo: THREE.BoxGeometry;
      let px = 0;
      let pz = 0;
      if (orientation === 'north' || orientation === 'south') {
        geo = new THREE.BoxGeometry(span, tierHeight, tierDepth);
        pz = orientation === 'north' ? -offset : offset;
      } else {
        geo = new THREE.BoxGeometry(tierDepth, tierHeight, span);
        px = orientation === 'west' ? -offset : offset;
      }

      const stepMesh = new THREE.Mesh(geo, concreteMat);
      stepMesh.position.set(px, h - tierHeight / 2, pz);
      stepMesh.receiveShadow = true;
      group.add(stepMesh);

      // Populate spectators on this tier (skip south front rows lightly so camera never clips)
      const seatSpacing = orientation === 'north' || orientation === 'south' ? 3.2 : 3.4;
      const seatsInRow = Math.floor((span - 6) / seatSpacing);
      for (let s = 0; s < seatsInRow; s++) {
        if (Math.random() < 0.14) continue; // natural sparse empty seats
        const along = -span / 2 + 3 + s * seatSpacing + (Math.random() - 0.5) * 0.6;
        let sx = px;
        let sz = pz;
        let rotY = 0;
        if (orientation === 'north') {
          sx = along;
          rotY = 0;
        } else if (orientation === 'south') {
          sx = along;
          rotY = Math.PI;
        } else if (orientation === 'west') {
          sz = along;
          rotY = Math.PI / 2;
        } else {
          sz = along;
          rotY = -Math.PI / 2;
        }
        crowdBaseTransforms.push({
          x: sx,
          y: h + 0.55,
          z: sz,
          rotY,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    // Exterior back wall & cantilevered roof canopy (omit south roof so broadcast camera stays 100% clear)
    const wallOffset = distFromCenter + tiers * tierDepth + 0.8;
    const totalH = tiers * tierHeight + 5.8;

    if (orientation === 'north') {
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(span + 6, totalH, 1.2), fasciaMat);
      backWall.position.set(0, totalH / 2, -wallOffset);
      group.add(backWall);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(span + 6, 0.7, 19), roofMat);
      roof.position.set(0, totalH, -wallOffset + 8.5);
      roof.rotation.x = 0.08;
      group.add(roof);
    } else if (orientation === 'west' || orientation === 'east') {
      const dir = orientation === 'west' ? -1 : 1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, totalH, span + 6), fasciaMat);
      backWall.position.set(dir * wallOffset, totalH / 2, 0);
      group.add(backWall);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(19, 0.7, span + 6), roofMat);
      roof.position.set(dir * (wallOffset - 8.5), totalH, 0);
      roof.rotation.z = dir * -0.08;
      group.add(roof);
    }
  };

  buildStand('north', PITCH_LENGTH + 14, HALF_W + 8.5);
  buildStand('south', PITCH_LENGTH + 14, HALF_W + 9.5);
  buildStand('west', PITCH_WIDTH + 10, HALF_L + 9.5);
  buildStand('east', PITCH_WIDTH + 10, HALF_L + 9.5);

  // InstancedMesh 3D Spectators (cheering fans in team & neutral colors!)
  const fanGeo = new THREE.CapsuleGeometry(0.32, 0.62, 4, 6);
  const fanMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.82,
    metalness: 0.02,
  });
  const fanCount = crowdBaseTransforms.length;
  const crowdInstanced = new THREE.InstancedMesh(fanGeo, fanMat, fanCount);
  crowdInstanced.frustumCulled = false;

  const palette = [
    new THREE.Color(homePrimary),
    new THREE.Color(homePrimary).offsetHSL(0, 0, 0.15),
    new THREE.Color(awayPrimary),
    new THREE.Color('#f8fafc'),
    new THREE.Color('#334155'),
    new THREE.Color('#f59e0b'),
  ];

  crowdBaseTransforms.forEach((t, i) => {
    const scale = 0.88 + (i % 7) * 0.04;
    _dummy.position.set(t.x, t.y, t.z);
    _dummy.rotation.set(0, t.rotY, 0);
    _dummy.scale.set(scale, scale, scale);
    _dummy.updateMatrix();
    crowdInstanced.setMatrixAt(i, _dummy.matrix);
    // Home fans dominate West & North stands; Away fans cluster in East stand
    const isEast = t.x > HALF_L;
    const colorChoice = isEast
      ? i % 3 === 0
        ? palette[2]
        : palette[3 + (i % 3)]
      : i % 2 === 0
        ? palette[0]
        : palette[i % palette.length];
    crowdInstanced.setColorAt(i, colorChoice);
  });
  crowdInstanced.instanceMatrix.needsUpdate = true;
  if (crowdInstanced.instanceColor) crowdInstanced.instanceColor.needsUpdate = true;
  crowdInstanced.computeBoundingSphere();
  group.add(crowdInstanced);

  // 4 Towering Stadium Floodlight Pylons
  const pylonMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.45,
    metalness: 0.72,
  });
  const floodlightMaterials: THREE.MeshStandardMaterial[] = [];
  const pylonPositions: [number, number][] = [
    [-HALF_L - 16, -HALF_W - 14],
    [HALF_L + 16, -HALF_W - 14],
    [-HALF_L - 16, HALF_W + 14],
    [HALF_L + 16, HALF_W + 14],
  ];

  pylonPositions.forEach(([px, pz]) => {
    const tower = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 36, 10), pylonMat);
    pole.position.set(px, 18, pz);
    tower.add(pole);

    const headMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#fffbeb'),
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    floodlightMaterials.push(headMat);

    const bank = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.2, 1.1), headMat);
    bank.position.set(px, 36.2, pz);
    bank.lookAt(0, 0, 0);
    tower.add(bank);

    group.add(tower);
  });

  // Balanced 3-Point Stadium Lighting Rig (Key + Warm/Cool Hemi + Rim)
  const hemiLight = new THREE.HemisphereLight('#93c5fd', '#14532d', 0.85);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff7ed', 2.25);
  keyLight.position.set(36, 58, 32);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.camera.near = 10;
  keyLight.shadow.camera.far = 160;
  keyLight.shadow.camera.left = -58;
  keyLight.shadow.camera.right = 58;
  keyLight.shadow.camera.top = 44;
  keyLight.shadow.camera.bottom = -44;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.025;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#bae6fd', 0.9);
  rimLight.position.set(-42, 34, -36);
  scene.add(rimLight);

  const applyLighting = (mode: StadiumLighting) => {
    if (mode === 'night') {
      const bg = new THREE.Color('#09101f');
      scene.background = bg;
      scene.fog = new THREE.FogExp2('#09101f', 0.0046);
      hemiLight.color.set('#7dd3fc');
      hemiLight.groundColor.set('#14532d');
      hemiLight.intensity = 0.78;
      keyLight.color.set('#fffbeb');
      keyLight.intensity = 2.35;
      keyLight.position.set(34, 56, 28);
      rimLight.color.set('#93c5fd');
      rimLight.intensity = 1.0;
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = 2.2));
    } else if (mode === 'sunset') {
      const bg = new THREE.Color('#2c1d2e');
      scene.background = bg;
      scene.fog = new THREE.FogExp2('#2c1d2e', 0.0044);
      hemiLight.color.set('#fdba74');
      hemiLight.groundColor.set('#1e3a29');
      hemiLight.intensity = 0.95;
      keyLight.color.set('#fed7aa');
      keyLight.intensity = 2.45;
      keyLight.position.set(-55, 28, 30);
      rimLight.color.set('#a5b4fc');
      rimLight.intensity = 0.85;
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = 1.4));
    } else {
      const bg = new THREE.Color('#6495c4');
      scene.background = bg;
      scene.fog = new THREE.FogExp2('#6495c4', 0.0032);
      hemiLight.color.set('#e0f2fe');
      hemiLight.groundColor.set('#166534');
      hemiLight.intensity = 1.1;
      keyLight.color.set('#fffdf5');
      keyLight.intensity = 2.2;
      keyLight.position.set(42, 68, 22);
      rimLight.color.set('#e0f2fe');
      rimLight.intensity = 0.65;
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = 0.25));
    }
  };

  applyLighting('night');

  let crowdAnimAccum = 0;

  const updateDynamicElements = (
    elapsed: number,
    dt: number,
    crowdExcitement: number,
    leftNetRipple: number,
    rightNetRipple: number,
  ) => {
    // Scroll perimeter LED ad boards smoothly
    adBoardTexture.offset.x = (elapsed * 0.045) % 1;

    // Flutter corner flags gently in the breeze
    cornerFlags.forEach((flag, idx) => {
      flag.rotation.y = Math.sin(elapsed * 4.2 + idx * 1.4) * 0.28;
    });

    // Goal net ripple when a goal is scored
    leftNet.position.x = -HALF_L - GOAL_DEPTH - Math.sin(elapsed * 26) * 0.42 * leftNetRipple;
    rightNet.position.x = HALF_L + GOAL_DEPTH + Math.sin(elapsed * 26) * 0.42 * rightNetRipple;

    // Animate 3D stadium spectators jumping & cheering (throttled lightly for smoothness)
    crowdAnimAccum += dt;
    if (crowdAnimAccum >= 0.04) {
      crowdAnimAccum = 0;
      const bounceHeight = 0.06 + crowdExcitement * 0.58;
      const freq = 3.2 + crowdExcitement * 7.5;
      for (let i = 0; i < fanCount; i++) {
        const t = crowdBaseTransforms[i];
        const jump = Math.max(0, Math.sin(elapsed * freq + t.phase)) * bounceHeight;
        const scale = 0.88 + (i % 7) * 0.04;
        _dummy.position.set(t.x, t.y + jump, t.z);
        _dummy.rotation.set(0, t.rotY, 0);
        _dummy.scale.set(scale, scale, scale);
        _dummy.updateMatrix();
        crowdInstanced.setMatrixAt(i, _dummy.matrix);
      }
      crowdInstanced.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    leftNet,
    rightNet,
    cornerFlags,
    crowdInstanced,
    crowdBaseTransforms,
    adBoardTexture,
    keyLight,
    hemiLight,
    rimLight,
    floodlightMaterials,
    applyLighting,
    updateDynamicElements,
  };
}
