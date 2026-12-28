import * as THREE from 'three';
import { StadiumLighting, StadiumTheme, WeatherType } from './types';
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
  setWeather: (weather: WeatherType) => void;
  updateDynamicElements: (
    elapsed: number,
    dt: number,
    crowdExcitement: number,
    leftNetRipple: number,
    rightNetRipple: number,
  ) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();

const THEME_PALETTES: Record<
  StadiumTheme,
  {
    outerGround: string;
    apron: string;
    concrete: string;
    roof: string;
    fascia: string;
    trim: string;
    hasRoof: boolean;
    hasPalms: boolean;
    /** Coastal: sea + beach + lighthouse + sailboats beyond the north stand. */
    hasSea: boolean;
    /** Alpine: snow-capped peaks + pine forest around the bowl. */
    hasPines: boolean;
    pylon: string;
  }
> = {
  european: {
    outerGround: '#121b22',
    apron: '#1b3c2b',
    concrete: '#222c3c',
    roof: '#172030',
    fascia: '#0f172a',
    trim: '#0284c7',
    hasRoof: true,
    hasPalms: false,
    hasSea: false,
    hasPines: false,
    pylon: '#334155',
  },
  desert: {
    outerGround: '#3d2e20',
    apron: '#21452d',
    concrete: '#6c5139',
    roof: '#9a7144',
    fascia: '#4b3422',
    trim: '#f59e0b',
    hasRoof: true,
    hasPalms: true,
    hasSea: false,
    hasPines: false,
    pylon: '#785a3a',
  },
  classic: {
    outerGround: '#16261d',
    apron: '#1e422b',
    concrete: '#4c2626',
    roof: '#2d3748',
    fascia: '#3a1a1a',
    trim: '#10b981',
    hasRoof: false,
    hasPalms: false,
    hasSea: false,
    hasPines: false,
    pylon: '#475569',
  },
  // Seaside bowl: white concrete, teal trim, sandy surrounds, open sea view.
  coastal: {
    outerGround: '#8a7a5c',
    apron: '#1e4d3a',
    concrete: '#d8dee2',
    roof: '#e8eef2',
    fascia: '#0e3a4a',
    trim: '#06b6d4',
    hasRoof: true,
    hasPalms: true,
    hasSea: true,
    hasPines: false,
    pylon: '#64748b',
  },
  // Snowy mountain bowl: pale snowfield surrounds, slate + ice-blue trim.
  alpine: {
    outerGround: '#c9d6e2',
    apron: '#2a5a44',
    concrete: '#5b6b7d',
    roof: '#eef4fa',
    fascia: '#26364a',
    trim: '#38bdf8',
    hasRoof: true,
    hasPalms: false,
    hasSea: false,
    hasPines: true,
    pylon: '#475569',
  },
};

export function buildStadium(
  scene: THREE.Scene,
  homePrimary: string,
  awayPrimary: string,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  theme: StadiumTheme = 'european',
  initialWeather: WeatherType = 'clear',
  compactGpu = false,
): StadiumRig {
  const pal = THEME_PALETTES[theme];
  const group = new THREE.Group();
  scene.add(group);

  // Outer stadium grounds extending to horizon
  const outerGround = new THREE.Mesh(
    new THREE.CircleGeometry(320, 48),
    new THREE.MeshStandardMaterial({
      color: pal.outerGround,
      roughness: 0.96,
      metalness: 0.02,
    }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.18;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // Apron surround
  const apronMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH_LENGTH + 26, PITCH_WIDTH + 24),
    new THREE.MeshStandardMaterial({
      color: pal.apron,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.y = -0.04;
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // Main FIFA striped pitch
  const pitchTex = createPitchTexture(maxAnisotropy, compactGpu);
  const planeW = PITCH_LENGTH * (2048 / 1828);
  const planeH = PITCH_WIDTH * (1360 / 1170);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    roughness: 0.88,
    metalness: 0.0,
  });
  const pitchMesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);

  // Goals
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

    const postGeo = new THREE.CylinderGeometry(postR, postR, GOAL_HEIGHT, 12);
    const post1 = new THREE.Mesh(postGeo, postMat);
    post1.position.set(xLine, GOAL_HEIGHT / 2, -halfG);
    post1.castShadow = true;
    const post2 = post1.clone();
    post2.position.z = halfG;

    const barGeo = new THREE.CylinderGeometry(postR, postR, GOAL_WIDTH + postR * 2, 12);
    const crossbar = new THREE.Mesh(barGeo, postMat);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(xLine, GOAL_HEIGHT, 0);
    crossbar.castShadow = true;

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

  // Corner Flags
  const cornerFlags: THREE.Mesh[] = [];
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
  const flagClothMat = new THREE.MeshStandardMaterial({
    color: pal.trim,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const corners: [number, number][] = [
    [-HALF_L, -HALF_W],
    [HALF_L, -HALF_W],
    [HALF_L, HALF_W],
    [-HALF_L, HALF_W],
  ];
  const flagPoleGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.75, 6);
  const flagClothGeo = new THREE.PlaneGeometry(0.58, 0.36);
  corners.forEach(([cx, cz]) => {
    const pole = new THREE.Mesh(flagPoleGeo, flagPoleMat);
    pole.position.set(cx, 0.875, cz);
    group.add(pole);

    const cloth = new THREE.Mesh(flagClothGeo, flagClothMat);
    cloth.position.set(cx + 0.29, 1.54, cz);
    group.add(cloth);
    cornerFlags.push(cloth);
  });

  // LED Perimeter Boards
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

  // Stands & Canopies (themed)
  const concreteMat = new THREE.MeshStandardMaterial({
    color: pal.concrete,
    roughness: 0.88,
    metalness: 0.08,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: pal.roof,
    roughness: 0.45,
    metalness: theme === 'desert' ? 0.22 : 0.55,
  });
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: pal.fascia,
    roughness: 0.55,
    metalness: 0.28,
  });
  const trimStripMat = new THREE.MeshStandardMaterial({
    color: pal.trim,
    emissive: new THREE.Color(pal.trim),
    emissiveIntensity: 0.65,
    roughness: 0.3,
  });

  const crowdBaseTransforms: { x: number; y: number; z: number; rotY: number; phase: number }[] =
    [];

  const buildStand = (
    orientation: 'north' | 'south' | 'west' | 'east',
    span: number,
    distFromCenter: number,
  ) => {
    const tiers = 7;
    const tierDepth = 2.1;
    const tierHeight = 1.25;

    const stepGeo =
      orientation === 'north' || orientation === 'south'
        ? new THREE.BoxGeometry(span, tierHeight, tierDepth)
        : new THREE.BoxGeometry(tierDepth, tierHeight, span);

    for (let t = 0; t < tiers; t++) {
      const h = (t + 1) * tierHeight + 0.8;
      const offset = distFromCenter + t * tierDepth;

      let px = 0;
      let pz = 0;
      if (orientation === 'north' || orientation === 'south') {
        pz = orientation === 'north' ? -offset : offset;
      } else {
        px = orientation === 'west' ? -offset : offset;
      }

      const stepMesh = new THREE.Mesh(stepGeo, concreteMat);
      stepMesh.position.set(px, h - tierHeight / 2, pz);
      stepMesh.receiveShadow = true;
      group.add(stepMesh);

      const seatSpacing = orientation === 'north' || orientation === 'south' ? 3.2 : 3.4;
      const seatsInRow = Math.floor((span - 6) / seatSpacing);
      for (let s = 0; s < seatsInRow; s++) {
        if (Math.random() < 0.14) continue;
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

    const wallOffset = distFromCenter + tiers * tierDepth + 0.8;
    const totalH = tiers * tierHeight + (pal.hasRoof ? 5.8 : 2.8);

    if (orientation === 'north') {
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(span + 6, totalH, 1.2), fasciaMat);
      backWall.position.set(0, totalH / 2, -wallOffset);
      group.add(backWall);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(span + 6, 0.45, 0.5), trimStripMat);
      strip.position.set(0, totalH - 0.5, -wallOffset + 0.8);
      group.add(strip);

      if (pal.hasRoof) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(span + 6, 0.7, 19), roofMat);
        roof.position.set(0, totalH, -wallOffset + 8.5);
        roof.rotation.x = 0.08;
        group.add(roof);
      }
    } else if (orientation === 'west' || orientation === 'east') {
      const dir = orientation === 'west' ? -1 : 1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, totalH, span + 6), fasciaMat);
      backWall.position.set(dir * wallOffset, totalH / 2, 0);
      group.add(backWall);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, span + 6), trimStripMat);
      strip.position.set(dir * (wallOffset - 0.8), totalH - 0.5, 0);
      group.add(strip);

      if (pal.hasRoof) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(19, 0.7, span + 6), roofMat);
        roof.position.set(dir * (wallOffset - 8.5), totalH, 0);
        roof.rotation.z = dir * -0.08;
        group.add(roof);
      }
    }
  };

  buildStand('north', PITCH_LENGTH + 14, HALF_W + 8.5);
  buildStand('south', PITCH_LENGTH + 14, HALF_W + 9.5);
  buildStand('west', PITCH_WIDTH + 10, HALF_L + 9.5);
  buildStand('east', PITCH_WIDTH + 10, HALF_L + 9.5);

  // Desert Theme decorative palm silhouettes outside stadium corners
  if (pal.hasPalms) {
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.92 });
    const frondMat = new THREE.MeshStandardMaterial({ color: '#1b4d2e', roughness: 0.85 });
    const palmSpots: [number, number][] = [
      [-HALF_L - 28, -HALF_W - 22],
      [HALF_L + 28, -HALF_W - 22],
      [-HALF_L - 32, -HALF_W - 10],
      [HALF_L + 32, -HALF_W - 10],
      [-HALF_L - 18, -HALF_W - 30],
      [HALF_L + 18, -HALF_W - 30],
    ];
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.55, 14, 7);
    const frondGeo = new THREE.ConeGeometry(1.1, 5.2, 5);
    palmSpots.forEach(([px, pz]) => {
      const palm = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 7;
      palm.add(trunk);
      for (let f = 0; f < 6; f++) {
        const frond = new THREE.Mesh(frondGeo, frondMat);
        frond.position.set(Math.cos((f * Math.PI) / 3) * 2.1, 13.6, Math.sin((f * Math.PI) / 3) * 2.1);
        frond.rotation.z = -Math.cos((f * Math.PI) / 3) * 1.1;
        frond.rotation.x = Math.sin((f * Math.PI) / 3) * 1.1;
        palm.add(frond);
      }
      palm.position.set(px, 0, pz);
      group.add(palm);
    });
  }

  // Animated scenery refs (coastal sea/boats/lighthouse), driven in update loop
  const seaFoamStrips: THREE.Mesh[] = [];
  const sailboats: THREE.Group[] = [];
  let lighthouseLampMat: THREE.MeshStandardMaterial | null = null;

  // Coastal Theme: open sea, foam line, sailboats and a striped lighthouse
  if (pal.hasSea) {
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 210),
      new THREE.MeshStandardMaterial({
        color: '#0e7490',
        roughness: 0.32,
        metalness: 0.12,
        emissive: new THREE.Color('#083344'),
        emissiveIntensity: 0.35,
      }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -0.12, -178);
    group.add(sea);

    const foamMat = new THREE.MeshStandardMaterial({
      color: '#f0fdff',
      roughness: 0.6,
      transparent: true,
      opacity: 0.75,
    });
    for (let i = 0; i < 3; i++) {
      const foam = new THREE.Mesh(new THREE.PlaneGeometry(340 - i * 40, 1.1), foamMat);
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(0, -0.05, -76 - i * 7);
      group.add(foam);
      seaFoamStrips.push(foam);
    }

    const hullMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.7 });
    const sailMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    const mastMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5 });
    const boatSpots: [number, number, number][] = [
      [-64, -118, 1],
      [28, -142, 1.35],
      [92, -104, 0.85],
    ];
    boatSpots.forEach(([bx, bz, bs]) => {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(7, 1.4, 2.2), hullMat);
      hull.position.y = 0.7;
      boat.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 8, 6), mastMat);
      mast.position.y = 5;
      boat.add(mast);
      const sail = new THREE.Mesh(new THREE.ConeGeometry(2.4, 6.4, 3), sailMat);
      sail.scale.set(1, 1, 0.16);
      sail.position.set(1.1, 5.2, 0);
      boat.add(sail);
      boat.position.set(bx, 0, bz);
      boat.scale.setScalar(bs);
      group.add(boat);
      sailboats.push(boat);
    });

    // Striped lighthouse on the north-west shore
    const lighthouse = new THREE.Group();
    const stripeMats = [
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.6 }),
    ];
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(2.6 - i * 0.35, 2.95 - i * 0.35, 5.5, 12),
        stripeMats[i % 2],
      );
      seg.position.y = 2.75 + i * 5.5;
      lighthouse.add(seg);
    }
    const lampRoom = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.5, 2.2, 10),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4 }),
    );
    lampRoom.position.y = 23.2;
    lighthouse.add(lampRoom);
    lighthouseLampMat = new THREE.MeshStandardMaterial({
      color: '#fef9c3',
      emissive: new THREE.Color('#fde047'),
      emissiveIntensity: 2.4,
      roughness: 0.2,
    });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), lighthouseLampMat);
    lamp.position.y = 23.2;
    lighthouse.add(lamp);
    const lampCap = new THREE.Mesh(
      new THREE.ConeGeometry(2, 1.8, 10),
      new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.6 }),
    );
    lampCap.position.y = 25.2;
    lighthouse.add(lampCap);
    lighthouse.position.set(-86, 0, -74);
    group.add(lighthouse);
  }

  // Alpine Theme: snow-capped peaks and a pine forest around the bowl
  if (pal.hasPines) {
    const rockMat = new THREE.MeshStandardMaterial({ color: '#5d7186', roughness: 0.95 });
    const snowCapMat = new THREE.MeshStandardMaterial({ color: '#f4f9fd', roughness: 0.85 });
    const peaks: [number, number, number, number][] = [
      // x, z, radius, height — north ridge + flanks (south stays open for camera)
      [-120, -150, 62, 78],
      [-38, -168, 74, 96],
      [52, -158, 66, 84],
      [132, -142, 56, 68],
      [-158, -52, 52, 62],
      [162, -44, 54, 66],
      [-150, 42, 44, 50],
      [156, 48, 46, 54],
    ];
    peaks.forEach(([px, pz, pr, ph]) => {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(pr, ph, 7), rockMat);
      peak.position.set(px, ph / 2 - 2, pz);
      group.add(peak);
      const capH = ph * 0.42;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(pr * 0.43, capH, 7), snowCapMat);
      cap.position.set(px, ph - 2 - capH / 2, pz);
      group.add(cap);
    });

    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 0.92 });
    const pineMat = new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.88 });
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.45, 2.6, 6);
    const tierGeos = [
      new THREE.ConeGeometry(2.5, 4.6, 8),
      new THREE.ConeGeometry(1.85, 3.8, 8),
      new THREE.ConeGeometry(1.2, 3, 8),
    ];
    const pineSpots: [number, number][] = [
      [-72, -58], [-52, -64], [58, -62], [76, -54], [-84, -30], [86, -28],
      [-88, 6], [90, 10], [-82, 38], [84, 42], [-38, -70], [34, -72],
      [-66, -70], [68, -68], [-96, -52], [98, -48],
    ];
    pineSpots.forEach(([px, pz], idx) => {
      const pine = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.3;
      pine.add(trunk);
      tierGeos.forEach((geo, t) => {
        const tier = new THREE.Mesh(geo, pineMat);
        tier.position.y = 4 + t * 2.5;
        pine.add(tier);
      });
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 8), snowCapMat);
      tip.position.y = 10.6;
      pine.add(tip);
      pine.position.set(px, 0, pz);
      pine.scale.setScalar(0.9 + (idx % 5) * 0.14);
      group.add(pine);
    });
  }

  // InstancedMesh 3D Spectators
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

  // 4 Floodlight Pylons
  const pylonMat = new THREE.MeshStandardMaterial({
    color: pal.pylon,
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

  const pylonPoleGeo = new THREE.CylinderGeometry(0.45, 0.85, 36, 10);
  const pylonBankGeo = new THREE.BoxGeometry(6.8, 3.2, 1.1);
  pylonPositions.forEach(([px, pz]) => {
    const tower = new THREE.Group();
    const pole = new THREE.Mesh(pylonPoleGeo, pylonMat);
    pole.position.set(px, 18, pz);
    tower.add(pole);

    const headMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#fffbeb'),
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    floodlightMaterials.push(headMat);

    const bank = new THREE.Mesh(pylonBankGeo, headMat);
    bank.position.set(px, 36.2, pz);
    bank.lookAt(0, 0, 0);
    tower.add(bank);
    group.add(tower);
  });

  // 3D Rain Weather Particle System (GPU-friendly LineSegments, zero GC in loop)
  const RAIN_COUNT = 850;
  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  const rainSpeeds = new Float32Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = (Math.random() - 0.5) * 124;
    const ry = Math.random() * 38;
    const rz = (Math.random() - 0.5) * 86;
    rainPositions[i * 6] = rx;
    rainPositions[i * 6 + 1] = ry;
    rainPositions[i * 6 + 2] = rz;
    rainPositions[i * 6 + 3] = rx - 0.14;
    rainPositions[i * 6 + 4] = ry - 1.35;
    rainPositions[i * 6 + 5] = rz + 0.08;
    rainSpeeds[i] = 28 + Math.random() * 14;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: '#cbd5e1',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = initialWeather === 'rain';
  group.add(rainLines);

  // Snowfall particle system (Points, slow drift + sway, zero GC in loop)
  const SNOW_COUNT = compactGpu ? 550 : 950;
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowSpeeds = new Float32Array(SNOW_COUNT);
  const snowPhases = new Float32Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 130;
    snowPositions[i * 3 + 1] = Math.random() * 40;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 92;
    snowSpeeds[i] = 2.2 + Math.random() * 2.6;
    snowPhases[i] = Math.random() * Math.PI * 2;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowPoints = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.42,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  snowPoints.frustumCulled = false;
  snowPoints.visible = initialWeather === 'snow';
  group.add(snowPoints);

  // Snow settled along the touchlines / behind the goals (snow weather only)
  const settledSnowMat = new THREE.MeshStandardMaterial({ color: '#f4f9fd', roughness: 0.9 });
  const settledSnow = new THREE.Group();
  const snowStripLong = new THREE.BoxGeometry(PITCH_LENGTH + 10, 0.14, 2.6);
  const snowStripShort = new THREE.BoxGeometry(2.6, 0.14, PITCH_WIDTH + 6);
  [-HALF_W - 2.2, HALF_W + 2.2].forEach((z) => {
    const strip = new THREE.Mesh(snowStripLong, settledSnowMat);
    strip.position.set(0, 0.05, z);
    settledSnow.add(strip);
  });
  [-HALF_L - 2.4, HALF_L + 2.4].forEach((x) => {
    const strip = new THREE.Mesh(snowStripShort, settledSnowMat);
    strip.position.set(x, 0.05, 0);
    settledSnow.add(strip);
  });
  settledSnow.visible = initialWeather === 'snow';
  group.add(settledSnow);

  // Low fog banks drifting across the pitch edges (fog weather only)
  const fogBanks: THREE.Mesh[] = [];
  const fogBankMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    transparent: true,
    opacity: 0.16,
    roughness: 1,
    depthWrite: false,
  });
  for (let i = 0; i < 4; i++) {
    const bank = new THREE.Mesh(new THREE.PlaneGeometry(72, 16), fogBankMat);
    bank.rotation.x = -Math.PI / 2;
    bank.position.set((i - 1.5) * 26, 1.1 + i * 0.55, i % 2 === 0 ? -HALF_W + 4 : HALF_W - 4);
    bank.visible = initialWeather === 'fog';
    group.add(bank);
    fogBanks.push(bank);
  }

  // Balanced 3-Point Stadium Lighting Rig (attached to group so rebuilding stadium cleans them up!)
  const hemiLight = new THREE.HemisphereLight('#93c5fd', '#14532d', 0.85);
  group.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff7ed', 2.25);
  keyLight.position.set(36, 58, 32);
  const shadowSize = compactGpu ? 1024 : 2048;
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.width = shadowSize;
  keyLight.shadow.mapSize.height = shadowSize;
  keyLight.shadow.camera.near = 10;
  keyLight.shadow.camera.far = 160;
  keyLight.shadow.camera.left = -58;
  keyLight.shadow.camera.right = 58;
  keyLight.shadow.camera.top = 44;
  keyLight.shadow.camera.bottom = -44;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.025;
  group.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#bae6fd', 0.9);
  rimLight.position.set(-42, 34, -36);
  group.add(rimLight);

  let currentLighting: StadiumLighting = 'night';
  let currentWeather: WeatherType = initialWeather;

  const applyLightingAndWeather = () => {
    const rainy = currentWeather === 'rain';
    const foggy = currentWeather === 'fog';
    const snowy = currentWeather === 'snow';
    rainLines.visible = rainy;
    snowPoints.visible = snowy;
    settledSnow.visible = snowy;
    fogBanks.forEach((b) => (b.visible = foggy));
    // Wet grass reflects stadium floodlights with crisp sheen; snow pales
    // and roughens the pitch, fog leaves it untouched.
    pitchMat.roughness = rainy ? 0.38 : snowy ? 0.96 : 0.88;
    pitchMat.metalness = rainy ? 0.08 : 0.0;
    pitchMat.color.set(snowy ? '#cfe3d8' : '#ffffff');

    if (currentLighting === 'night') {
      const bg = new THREE.Color(rainy ? '#0b1526' : '#09101f');
      scene.background = bg;
      scene.fog = new THREE.FogExp2(rainy ? '#0b1526' : '#09101f', rainy ? 0.0064 : 0.0046);
      hemiLight.color.set(rainy ? '#64748b' : '#7dd3fc');
      hemiLight.groundColor.set('#14532d');
      hemiLight.intensity = rainy ? 0.68 : 0.78;
      keyLight.color.set(rainy ? '#dbeafe' : '#fffbeb');
      keyLight.intensity = rainy ? 1.95 : 2.35;
      keyLight.position.set(34, 56, 28);
      rimLight.color.set('#93c5fd');
      rimLight.intensity = 1.0;
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = 2.2));
    } else if (currentLighting === 'sunset') {
      const bg = new THREE.Color(rainy ? '#222634' : theme === 'desert' ? '#3d241c' : '#2c1d2e');
      scene.background = bg;
      scene.fog = new THREE.FogExp2(bg.getHex(), rainy ? 0.0062 : 0.0044);
      hemiLight.color.set(rainy ? '#94a3b8' : '#fdba74');
      hemiLight.groundColor.set('#1e3a29');
      hemiLight.intensity = 0.92;
      keyLight.color.set(rainy ? '#cbd5e1' : '#fed7aa');
      keyLight.intensity = rainy ? 1.85 : 2.45;
      keyLight.position.set(-55, 28, 30);
      rimLight.color.set('#a5b4fc');
      rimLight.intensity = 0.85;
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = 1.5));
    } else {
      const bg = new THREE.Color(rainy ? '#475569' : theme === 'desert' ? '#7ba9c9' : '#6495c4');
      scene.background = bg;
      scene.fog = new THREE.FogExp2(bg.getHex(), rainy ? 0.0058 : 0.0032);
      hemiLight.color.set(rainy ? '#cbd5e1' : '#e0f2fe');
      hemiLight.groundColor.set('#166534');
      hemiLight.intensity = rainy ? 0.88 : 1.1;
      keyLight.color.set(rainy ? '#e2e8f0' : '#fffdf5');
      keyLight.intensity = rainy ? 1.65 : 2.2;
      keyLight.position.set(42, 68, 22);
      rimLight.color.set('#e0f2fe');
      rimLight.intensity = 0.65;
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = rainy ? 1.3 : 0.25));
    }

    // Fog weather: dense scene fog swallows the far stands at any hour and
    // the floodlights burn through it; snow brightens the haze slightly.
    if (foggy) {
      const fogColor =
        currentLighting === 'night'
          ? '#334155'
          : currentLighting === 'sunset'
            ? '#6b5a63'
            : '#aebfd0';
      scene.background = new THREE.Color(fogColor);
      scene.fog = new THREE.FogExp2(fogColor, 0.0115);
      hemiLight.intensity = Math.max(hemiLight.intensity, 0.95);
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = 2.6));
    } else if (snowy) {
      const snowFog =
        currentLighting === 'night'
          ? '#1c2a3d'
          : currentLighting === 'sunset'
            ? '#4a3d4a'
            : '#9db8cc';
      scene.fog = new THREE.FogExp2(snowFog, 0.0052);
      floodlightMaterials.forEach((m) => (m.emissiveIntensity = Math.max(m.emissiveIntensity, 1.6)));
    }
  };

  const applyLighting = (mode: StadiumLighting) => {
    currentLighting = mode;
    applyLightingAndWeather();
  };

  const setWeather = (weather: WeatherType) => {
    currentWeather = weather;
    applyLightingAndWeather();
  };

  applyLightingAndWeather();

  let crowdAnimAccum = 0;

  const updateDynamicElements = (
    elapsed: number,
    dt: number,
    crowdExcitement: number,
    leftNetRipple: number,
    rightNetRipple: number,
  ) => {
    adBoardTexture.offset.x = (elapsed * 0.045) % 1;

    cornerFlags.forEach((flag, idx) => {
      // Rain whips the flags, coastal breeze keeps them lively, fog stills them.
      const windMult =
        currentWeather === 'rain'
          ? 1.6
          : currentWeather === 'fog'
            ? 0.35
            : currentWeather === 'snow'
              ? 0.8
              : pal.hasSea
                ? 1.35
                : 1.0;
      flag.rotation.y = Math.sin(elapsed * 4.2 * windMult + idx * 1.4) * 0.28 * windMult;
    });

    // Coastal life: foam breathing on the shore, boats bobbing, lamp pulsing
    seaFoamStrips.forEach((foam, i) => {
      foam.position.z = -76 - i * 7 + Math.sin(elapsed * 0.55 + i * 1.3) * 1.6;
    });
    sailboats.forEach((boat, i) => {
      boat.position.y = Math.sin(elapsed * 0.9 + i * 2.1) * 0.35;
      boat.rotation.z = Math.sin(elapsed * 0.7 + i * 1.7) * 0.05;
      boat.position.x += dt * (0.55 + i * 0.22);
      if (boat.position.x > 150) boat.position.x = -150;
    });
    if (lighthouseLampMat) {
      lighthouseLampMat.emissiveIntensity = 1.7 + Math.max(0, Math.sin(elapsed * 1.4)) * 2.2;
    }

    // Fog banks crawl slowly across the pitch edges
    if (currentWeather === 'fog') {
      fogBanks.forEach((bank, i) => {
        bank.position.x += dt * (i % 2 === 0 ? 1.15 : -0.9);
        if (bank.position.x > 62) bank.position.x = -62;
        if (bank.position.x < -62) bank.position.x = 62;
      });
    }

    // Falling snow with sideways sway
    if (currentWeather === 'snow') {
      const posAttr = snowGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < SNOW_COUNT; i++) {
        const idx = i * 3;
        arr[idx + 1] -= snowSpeeds[i] * dt;
        arr[idx] += Math.sin(elapsed * 1.6 + snowPhases[i]) * dt * 1.4;
        if (arr[idx + 1] < 0.15) {
          arr[idx] = (Math.random() - 0.5) * 130;
          arr[idx + 1] = 34 + Math.random() * 8;
          arr[idx + 2] = (Math.random() - 0.5) * 92;
        }
      }
      posAttr.needsUpdate = true;
    }

    leftNet.position.x = -HALF_L - GOAL_DEPTH - Math.sin(elapsed * 26) * 0.42 * leftNetRipple;
    rightNet.position.x = HALF_L + GOAL_DEPTH + Math.sin(elapsed * 26) * 0.42 * rightNetRipple;

    // Update falling rain streaks if raining
    if (currentWeather === 'rain') {
      const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const drop = rainSpeeds[i] * dt;
        const idx = i * 6;
        arr[idx + 1] -= drop;
        arr[idx + 4] -= drop;
        arr[idx] -= drop * 0.08;
        arr[idx + 3] -= drop * 0.08;
        if (arr[idx + 1] < 0.2) {
          const rx = (Math.random() - 0.5) * 124;
          const ry = 32 + Math.random() * 8;
          const rz = (Math.random() - 0.5) * 86;
          arr[idx] = rx;
          arr[idx + 1] = ry;
          arr[idx + 2] = rz;
          arr[idx + 3] = rx - 0.14;
          arr[idx + 4] = ry - 1.35;
          arr[idx + 5] = rz + 0.08;
        }
      }
      posAttr.needsUpdate = true;
    }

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

  const dispose = () => {
    scene.remove(group);
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTex = new Set<THREE.Texture>();

    group.traverse((obj) => {
      if (
        (obj as THREE.Mesh).isMesh ||
        (obj as THREE.LineSegments).isLineSegments ||
        (obj as THREE.Points).isPoints
      ) {
        const m = obj as THREE.Mesh;
        if (m.geometry && !disposedGeos.has(m.geometry)) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!mat || disposedMats.has(mat)) continue;
          disposedMats.add(mat);
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map && !disposedTex.has(std.map)) {
            disposedTex.add(std.map);
            std.map.dispose();
          }
          if (std.emissiveMap && !disposedTex.has(std.emissiveMap)) {
            disposedTex.add(std.emissiveMap);
            std.emissiveMap.dispose();
          }
          mat.dispose();
        }
      }
    });

    if (!disposedTex.has(pitchTex)) pitchTex.dispose();
    if (!disposedTex.has(netTex)) netTex.dispose();
    if (!disposedTex.has(adBoardTexture)) adBoardTexture.dispose();
    if (keyLight.shadow.map) {
      keyLight.shadow.map.dispose();
      keyLight.shadow.map = null;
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
    setWeather,
    updateDynamicElements,
    dispose,
  };
}
