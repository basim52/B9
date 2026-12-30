import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { StadiumAudioEngine } from './audio';
import { MatchCommentator } from './commentator';
import { getClubName } from './i18n';
import {
  animateCharacterRig,
  ArticulatedCharacterRig,
  buildCharacterRig,
  disposeCharacterRig,
} from './playerMesh';
import {
  buildStadium,
  GOAL_DEPTH,
  GOAL_HEIGHT,
  GOAL_WIDTH,
  HALF_L,
  HALF_W,
  PENALTY_BOX_DEPTH,
  PENALTY_BOX_HALF_W,
  StadiumRig,
} from './stadium';
import { createBallTexture, createContactShadowTexture } from './textures';
import {
  ActivePlayerSummary,
  BenchMember,
  CameraMode,
  ClubKit,
  CLUBS,
  createEmptyTeamStats,
  DifficultyLevel,
  FormationId,
  GameHudSnapshot,
  Language,
  MatchEvent,
  MatchPhase,
  PenaltyShootoutState,
  PlayerRole,
  RadarDot,
  StadiumLighting,
  StadiumTheme,
  TacticMode,
  TeamMatchStats,
  TeamSide,
  WeatherType,
} from './types';
import type { GuestAction, GuestInput, OnlineSnapshot } from './online';

const BALL_RADIUS = 0.28;
const GRAVITY = 22.5;
const PLAYER_RADIUS = 0.56;

// Pre-allocated scratch vectors for zero-GC animation loop
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _camDesiredLook = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3();

interface PlayerEntity {
  id: string;
  team: TeamSide;
  name: string;
  nameEn: string;
  number: number;
  role: PlayerRole;
  baseSpeed: number;
  shooting: number;
  passing: number;
  homeAnchorX: number;
  homeAnchorZ: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  facing: number;
  stamina: number;
  stridePhase: number;
  kickTimer: number;
  tackleTimer: number;
  tackleCooldown: number;
  skillTimer: number;
  skillCooldown: number;
  diveTimer: number;
  diveDir: number;
  stunTimer: number;
  stealTimer: number;
  yellowCards: number;
  sentOff: boolean;
  offsideFlag: boolean;
  rig: ArticulatedCharacterRig;
}

interface RefereeEntity {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  facing: number;
  stridePhase: number;
  cardTimer: number;
  cardColor: 'yellow' | 'red' | null;
  rig: ArticulatedCharacterRig;
}

interface ReplayFrame {
  ballX: number;
  ballY: number;
  ballZ: number;
  ballRotX: number;
  ballRotZ: number;
  ballSpeed: number;
  players: {
    x: number;
    z: number;
    facing: number;
    speed: number;
    stride: number;
    kick: number;
    tackle: number;
    skill: number;
    diveDir: number;
    diveTimer: number;
  }[];
}

export interface VirtualInputState {
  moveX: number;
  moveZ: number;
  sprint: boolean;
}

export interface MatchStartOptions {
  isKnockout?: boolean;
  formation?: FormationId;
  weather?: WeatherType;
  stadiumTheme?: StadiumTheme;
}

/** Home-team shape anchors per selectable formation (7v7: GK + 6).
 *  Roles are re-slotted, so the shape really changes where players stand:
 *  2-3-1 packs midfield, 3-2-1 drops CAM into a back three,
 *  2-1-3 pushes both wide men high beside the striker. */
const FORMATION_ANCHORS: Record<FormationId, Record<PlayerRole, { x: number; z: number }>> = {
  '2-2-2': {
    GK: { x: -0.94, z: 0 }, LB: { x: -0.58, z: -0.44 }, RB: { x: -0.58, z: 0.44 },
    CM: { x: -0.22, z: -0.18 }, CAM: { x: 0.08, z: 0.2 },
    LW: { x: 0.4, z: -0.46 }, ST: { x: 0.52, z: 0.14 },
  },
  '2-3-1': {
    GK: { x: -0.94, z: 0 }, LB: { x: -0.6, z: -0.4 }, RB: { x: -0.6, z: 0.4 },
    CM: { x: -0.18, z: -0.42 }, CAM: { x: -0.05, z: 0 },
    LW: { x: -0.18, z: 0.42 }, ST: { x: 0.5, z: 0 },
  },
  '3-2-1': {
    GK: { x: -0.94, z: 0 }, LB: { x: -0.62, z: -0.48 }, RB: { x: -0.62, z: 0.48 },
    CM: { x: -0.25, z: -0.22 }, CAM: { x: -0.66, z: 0 },
    LW: { x: -0.02, z: 0.3 }, ST: { x: 0.48, z: -0.05 },
  },
  '2-1-3': {
    GK: { x: -0.94, z: 0 }, LB: { x: -0.56, z: -0.42 }, RB: { x: -0.56, z: 0.42 },
    CM: { x: -0.12, z: 0 }, CAM: { x: 0.34, z: 0 },
    LW: { x: 0.46, z: -0.5 }, ST: { x: 0.52, z: 0.38 },
  },
};

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function detectMobileGpu(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua)) return true;
  // Touch tablets in desktop-UA mode (e.g. Android tablets or iPadOS Chrome/Safari)
  return (
    navigator.maxTouchPoints > 1 &&
    typeof window !== 'undefined' &&
    Math.min(window.screen.width, window.screen.height) < 1280
  );
}

export class FootballEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: GameHudSnapshot) => void;
  private onMatchComplete: (
    homeClub: ClubKit,
    awayClub: ClubKit,
    homeStats: TeamMatchStats,
    awayStats: TeamMatchStats,
    difficulty: DifficultyLevel,
    penHome?: number,
    penAway?: number,
    isKnockout?: boolean,
  ) => void;

  public readonly audio = new StadiumAudioEngine();
  public readonly commentator: MatchCommentator;

  private language: Language = 'ar';
  private commentaryText: string | null = null;
  private isSoftwareGl: boolean;
  private isMobileGpu: boolean;
  private safeModeGpu = false;
  private contextLost = false;
  private contextRecoveryTimer: number | null = null;
  private renderer!: THREE.WebGLRenderer;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private stadium!: StadiumRig;
  private lastStadiumKey = '';
  private shadowTexture: THREE.CanvasTexture;

  private ballMesh!: THREE.Mesh;
  private ballShadow!: THREE.Mesh;
  private ballPos = new THREE.Vector3(0, BALL_RADIUS, 0);
  private ballVel = new THREE.Vector3(0, 0, 0);
  private ballSpin = new THREE.Vector3(0, 0, 0);
  private ballOwner: PlayerEntity | null = null;
  private lastTouchTeam: TeamSide = 'home';
  private lastTouchPlayer: PlayerEntity | null = null;
  private kickLockTimer = 0;

  private players: PlayerEntity[] = [];
  private referee!: RefereeEntity;
  private controlledPlayer: PlayerEntity | null = null;

  // Match Config & Rules State
  private homeClub: ClubKit = CLUBS[0];
  private awayClub: ClubKit = CLUBS[2];
  private difficulty: DifficultyLevel = 'medium';
  private halfRealSeconds = 180;
  private isKnockout = false;

  private phase: MatchPhase = 'menu';
  private half: 1 | 2 = 1;
  private halfElapsedReal = 0;
  private stoppageMinutes = 2;
  private phaseTimer = 0;
  private isPaused = false;
  private matchRecorded = false;

  private homeStats: TeamMatchStats = createEmptyTeamStats();
  private awayStats: TeamMatchStats = createEmptyTeamStats();
  private events: MatchEvent[] = [];

  // Live Tactics & Substitutions
  private tactic: TacticMode = 'balanced';
  private formation: FormationId = '2-2-2';
  private homeBench: BenchMember[] = [];
  private subsRemaining = 3;

  // Weather & Stadium Theme
  private weather: WeatherType = 'clear';
  private stadiumTheme: StadiumTheme = 'european';

  // Slow-Motion Goal Replay Buffer (two automatic angles)
  private replayFrames: ReplayFrame[] = [];
  private replaySampleAccum = 0;
  private replayPlaybackIndex = 0;
  private replayGoalX = HALF_L;
  private replayPass: 0 | 1 = 0;
  private replayShotIndex = 0;

  // Decisive AI possession: a carrier may never just hold the ball.
  private aiOwnerId: string | null = null;
  private aiHoldTime = 0;
  private aiHoldStartProgress = 0;
  private aiBestProgress = 0;
  private aiDecisionTimer = 0;
  private aiDribbleZ = 0;
  private possessionTeam: TeamSide | null = null;
  private possessionTime = 0;
  private possessionStartProgress = 0;
  private possessionBestProgress = 0;
  private intendedReceiver: PlayerEntity | null = null;
  private passFlightTimer = 0;

  // Goal celebration cast
  private celebrationScorer: PlayerEntity | null = null;
  private celebrationTeam: TeamSide | null = null;
  private celebrationSecondBurstDone = false;
  private celebrationStyle: 0 | 1 | 2 | 3 = 0;

  // Kick feel: aim arrow, ball trail, confetti, camera punch
  private aimArrow!: THREE.Group;
  private aimArrowMat!: THREE.MeshBasicMaterial;
  private aimShaft!: THREE.Mesh;
  private aimHead!: THREE.Mesh;
  private ballTrail!: THREE.Line;
  private ballTrailMat!: THREE.LineBasicMaterial;
  private ballTrailPos = new Float32Array(26 * 3);
  private ballTrailAccum = 0;
  private confetti!: THREE.Points;
  private confettiMat!: THREE.PointsMaterial;
  private confettiPos = new Float32Array(320 * 3);
  private confettiCol = new Float32Array(320 * 3);
  private confettiVel = new Float32Array(320 * 3);
  private confettiLife = new Float32Array(320);
  private confettiCursor = 0;
  private kickShake = 0;
  private fovKick = 0;

  // Penalty Shootout State
  private shootout: PenaltyShootoutState | null = null;
  private shootoutTaker: PlayerEntity | null = null;
  private shootoutGk: PlayerEntity | null = null;
  private shootoutTimer = 0;
  private shootoutKickResolved = false;

  private bannerTitle: string | null = null;
  private bannerSubtitle: string | null = null;
  private bannerAccent: 'emerald' | 'amber' | 'rose' | 'sky' = 'emerald';
  private bannerTimer = 0;

  // Set-piece context
  private setPieceTeam: TeamSide | null = null;
  private setPieceSpot = new THREE.Vector3();
  private setPieceTaker: PlayerEntity | null = null;
  private setPieceAutoTimer = 0;

  // Visual effects
  private cameraMode: CameraMode = 'broadcast';
  private lighting: StadiumLighting = 'night';
  private crowdExcitement = 0.2;
  private leftNetRipple = 0;
  private rightNetRipple = 0;

  // Input state
  private keys = new Set<string>();
  private virtualInput: VirtualInputState = { moveX: 0, moveZ: 0, sprint: false };

  // Online vs friend (see online.ts). 'off' = solo: every online branch below
  // is inert, so single-player behaviour is unchanged. Host simulates and
  // controls home; the guest's input drives the away controlled player here,
  // while the guest engine only renders snapshots (replica targets).
  private onlineRole: 'off' | 'host' | 'guest' = 'off';
  private remoteInput: VirtualInputState = { moveX: 0, moveZ: 0, sprint: false };
  private remoteInputAt = 0;
  private remoteControlled: PlayerEntity | null = null;
  private remoteChargingShot = false;
  private remoteShotPower = 0;
  private onlineSeq = 0;
  private replicaTargets = new Map<string, { x: number; z: number; facing: number }>();
  private replicaBallTarget: { x: number; y: number; z: number } | null = null;
  private replicaRefTarget: { x: number; z: number; facing: number } | null = null;
  private replicaRadar: RadarDot[] | null = null;
  private replicaGuestSkillCooldown = 0;
  private chargingShot = false;
  private shotPower = 0;

  // Loop management
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private hudEmitAccum = 0;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: GameHudSnapshot) => void,
    onMatchComplete: (
      homeClub: ClubKit,
      awayClub: ClubKit,
      homeStats: TeamMatchStats,
      awayStats: TeamMatchStats,
      difficulty: DifficultyLevel,
      penHome?: number,
      penAway?: number,
      isKnockout?: boolean,
    ) => void,
    initialConfig?: {
      language?: Language;
      commentatorEnabled?: boolean;
      stadiumTheme?: StadiumTheme;
      weather?: WeatherType;
    },
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onMatchComplete = onMatchComplete;
    this.commentator = new MatchCommentator((text) => {
      this.commentaryText = text;
      this.emitHud();
    });

    if (initialConfig?.language) {
      this.language = initialConfig.language;
      this.commentator.setLanguage(initialConfig.language);
    }
    if (typeof initialConfig?.commentatorEnabled === 'boolean') {
      this.commentator.setEnabled(initialConfig.commentatorEnabled);
    }
    if (initialConfig?.stadiumTheme) {
      this.stadiumTheme = initialConfig.stadiumTheme;
    }
    if (initialConfig?.weather) {
      this.weather = initialConfig.weather;
    }

    this.handleResize = this.handleResize.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handleContextLost = this.handleContextLost.bind(this);
    this.handleContextRestored = this.handleContextRestored.bind(this);
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);

    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobileGpu = detectMobileGpu();

    this.scene = new THREE.Scene();
    this.initRenderer(false);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.5, 420);
    this.camera.position.set(0, 29, 44);
    this.camera.lookAt(0, 0, 0);

    this.shadowTexture = createContactShadowTexture();
    const maxAniso = this.getSafeAnisotropy();

    this.stadium = buildStadium(
      this.scene,
      this.homeClub.primaryColor,
      this.awayClub.primaryColor,
      maxAniso,
      this.isSoftwareGl || this.safeModeGpu,
      this.stadiumTheme,
      this.weather,
      this.isMobileGpu || this.safeModeGpu,
    );
    this.lastStadiumKey = this.computeStadiumKey();
    this.buildBall(maxAniso);
    this.buildKickFx();
    this.buildReferee(maxAniso);
    this.rebuildTeams(this.homeClub, this.awayClub);

    if (!this.isSoftwareGl && !this.isMobileGpu) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // Ignore shader pre-warm failure on constrained GPUs
      }
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.emitHud();
    this.startLoop();
  }

  private getSafeAnisotropy(): number {
    try {
      return Math.min(this.renderer.capabilities.getMaxAnisotropy(), 4);
    } catch {
      return 1;
    }
  }

  private computeStadiumKey(): string {
    return `${this.homeClub.primaryColor}|${this.awayClub.primaryColor}|${this.stadiumTheme}|${this.safeModeGpu ? 'safe' : 'std'}`;
  }

  private setupEnvironmentMap(): void {
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.envRenderTarget = pmrem.fromScene(room, 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      room.dispose();
      pmrem.dispose();
    } catch {
      this.scene.environment = null;
    }
  }

  private initRenderer(forceSafeMode: boolean): void {
    if (forceSafeMode) this.safeModeGpu = true;
    const lowVram = this.isSoftwareGl || this.isMobileGpu || this.safeModeGpu;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !lowVram,
        powerPreference: lowVram ? 'default' : 'high-performance',
        failIfMajorPerformanceCaveat: false,
      });
    } catch {
      this.safeModeGpu = true;
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      });
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const dprCap =
      this.isSoftwareGl || this.safeModeGpu ? 1 : this.isMobileGpu ? 1.25 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));

    renderer.shadowMap.enabled = !this.isSoftwareGl && !this.safeModeGpu;
    // three r188 removed PCFSoftShadowMap (it warns and falls back to PCF);
    // declare PCF directly so the console stays clean on desktop too.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight,
    );

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.backgroundColor = '#09101f';

    this.container.innerHTML = '';
    this.container.appendChild(renderer.domElement);

    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
      false,
    );

    this.renderer = renderer;
    this.setupEnvironmentMap();
  }

  private markAllTexturesForUpload(): void {
    const seen = new Set<THREE.Texture>();
    const flag = (tex: THREE.Texture | null | undefined) => {
      if (tex && !seen.has(tex)) {
        seen.add(tex);
        tex.needsUpdate = true;
      }
    };
    flag(this.shadowTexture);
    this.scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        flag(std?.map);
        flag(std?.emissiveMap);
      }
    });
  }

  private handleContextLost(e: Event): void {
    e.preventDefault();
    if (this.disposed) return;
    this.contextLost = true;
    // Immediately hide broken canvas so Chrome never flashes a white broken-canvas icon
    if (this.renderer?.domElement) {
      this.renderer.domElement.style.visibility = 'hidden';
    }
    this.emitHud();

    if (this.contextRecoveryTimer !== null) {
      window.clearTimeout(this.contextRecoveryTimer);
    }
    // If browser doesn't auto-restore within 1.8s, rebuild renderer in low-VRAM safe mode
    this.contextRecoveryTimer = window.setTimeout(() => {
      this.contextRecoveryTimer = null;
      if (!this.disposed && this.contextLost) {
        this.recoverWebGLContext();
      }
    }, 1800);
  }

  private handleContextRestored(): void {
    if (this.disposed) return;
    if (this.contextRecoveryTimer !== null) {
      window.clearTimeout(this.contextRecoveryTimer);
      this.contextRecoveryTimer = null;
    }
    this.contextLost = false;
    if (this.renderer?.domElement) {
      this.renderer.domElement.style.visibility = 'visible';
    }
    this.setupEnvironmentMap();
    this.markAllTexturesForUpload();
    this.handleResize();
    this.emitHud();
  }

  /**
   * Rebuilds the WebGLRenderer in low-VRAM safe mode while preserving the active
   * match state (score, clock, players, ball, and camera).
   */
  public recoverWebGLContext(): void {
    if (this.disposed) return;
    if (this.contextRecoveryTimer !== null) {
      window.clearTimeout(this.contextRecoveryTimer);
      this.contextRecoveryTimer = null;
    }
    try {
      if (this.renderer) {
        this.renderer.domElement.removeEventListener(
          'webglcontextlost',
          this.handleContextLost,
        );
        this.renderer.domElement.removeEventListener(
          'webglcontextrestored',
          this.handleContextRestored,
        );
        this.renderer.dispose();
      }
      this.initRenderer(true);
      if (this.stadium) {
        this.stadium.keyLight.castShadow = false;
        if (this.stadium.keyLight.shadow.map) {
          this.stadium.keyLight.shadow.map.dispose();
          this.stadium.keyLight.shadow.map = null;
        }
      }
      this.markAllTexturesForUpload();
      this.contextLost = false;
      this.handleResize();
      this.emitHud();
    } catch {
      this.contextLost = true;
      this.emitHud();
    }
  }

  private handleVisibilityChange(): void {
    if (this.disposed || document.hidden) return;
    try {
      const gl = this.renderer?.getContext();
      if (this.contextLost || !gl || gl.isContextLost()) {
        this.recoverWebGLContext();
      }
    } catch {
      this.recoverWebGLContext();
    }
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    // Portrait phones: wider FOV so players read larger and the pitch fits
    this.camera.fov = w < h ? 56 : 44;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private buildBall(maxAniso: number): void {
    const ballTex = createBallTexture(maxAniso);
    const geo = new THREE.SphereGeometry(BALL_RADIUS, 20, 16);
    const mat = new THREE.MeshStandardMaterial({
      map: ballTex,
      roughness: 0.34,
      metalness: 0.06,
    });
    this.ballMesh = new THREE.Mesh(geo, mat);
    this.ballMesh.castShadow = true;
    this.ballMesh.position.copy(this.ballPos);
    this.scene.add(this.ballMesh);

    this.ballShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 0.85),
      new THREE.MeshBasicMaterial({
        map: this.shadowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.56,
      }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.03;
    this.scene.add(this.ballShadow);
  }

  private vibrate(pattern: number | number[]): void {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(pattern);
      }
    } catch {
      // Haptics are best-effort only.
    }
  }

  private buildKickFx(): void {
    // Direction arrow shown at the controlled player's feet: it previews the
    // pass target, and while charging a shot it points at the goal and grows
    // / reddens with power, so direction + strength read before the kick.
    this.aimArrowMat = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.aimArrow = new THREE.Group();
    const shaftGeo = new THREE.BoxGeometry(0.52, 0.03, 1);
    shaftGeo.translate(0, 0, 0.5);
    this.aimShaft = new THREE.Mesh(shaftGeo, this.aimArrowMat);
    const headGeo = new THREE.ConeGeometry(0.78, 1.5, 4);
    headGeo.rotateX(Math.PI / 2);
    headGeo.scale(1, 0.16, 1);
    this.aimHead = new THREE.Mesh(headGeo, this.aimArrowMat);
    this.aimArrow.add(this.aimShaft, this.aimHead);
    this.aimArrow.position.y = 0.06;
    this.aimArrow.visible = false;
    this.aimArrow.renderOrder = 5;
    this.scene.add(this.aimArrow);

    // Ball trail: a short fading streak whose strength follows ball speed.
    for (let i = 0; i < 26; i++) {
      this.ballTrailPos[i * 3] = this.ballPos.x;
      this.ballTrailPos[i * 3 + 1] = this.ballPos.y;
      this.ballTrailPos[i * 3 + 2] = this.ballPos.z;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.ballTrailPos, 3));
    this.ballTrailMat = new THREE.LineBasicMaterial({
      color: '#f8fafc',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.ballTrail = new THREE.Line(trailGeo, this.ballTrailMat);
    this.ballTrail.frustumCulled = false;
    this.ballTrail.renderOrder = 4;
    this.scene.add(this.ballTrail);

    // Confetti pool for goal celebrations (ring buffer, zero allocation).
    for (let i = 0; i < 320; i++) this.confettiPos[i * 3 + 1] = -50;
    const confGeo = new THREE.BufferGeometry();
    confGeo.setAttribute('position', new THREE.BufferAttribute(this.confettiPos, 3));
    confGeo.setAttribute('color', new THREE.BufferAttribute(this.confettiCol, 3));
    this.confettiMat = new THREE.PointsMaterial({
      size: 0.3,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.confetti = new THREE.Points(confGeo, this.confettiMat);
    this.confetti.frustumCulled = false;
    this.confetti.renderOrder = 6;
    this.scene.add(this.confetti);
  }

  private burstConfetti(x: number, z: number, team: TeamSide, count = 150): void {
    const club = team === 'home' ? this.homeClub : this.awayClub;
    const palette = [
      new THREE.Color(club.primaryColor),
      new THREE.Color('#fbbf24'),
      new THREE.Color('#ffffff'),
      new THREE.Color(club.secondaryColor),
    ];
    for (let n = 0; n < count; n++) {
      const i = this.confettiCursor;
      this.confettiCursor = (this.confettiCursor + 1) % 320;
      const angle = Math.random() * Math.PI * 2;
      const spread = 1.5 + Math.random() * 5.5;
      this.confettiPos[i * 3] = x + (Math.random() - 0.5) * 3;
      this.confettiPos[i * 3 + 1] = 1 + Math.random() * 2.5;
      this.confettiPos[i * 3 + 2] = z + (Math.random() - 0.5) * 3;
      this.confettiVel[i * 3] = Math.cos(angle) * spread;
      this.confettiVel[i * 3 + 1] = 7.5 + Math.random() * 6.5;
      this.confettiVel[i * 3 + 2] = Math.sin(angle) * spread;
      const c = palette[n % palette.length];
      this.confettiCol[i * 3] = c.r;
      this.confettiCol[i * 3 + 1] = c.g;
      this.confettiCol[i * 3 + 2] = c.b;
      this.confettiLife[i] = 2.2 + Math.random() * 1.4;
    }
    (this.confetti.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateConfetti(dt: number): void {
    let anyAlive = false;
    for (let i = 0; i < 320; i++) {
      if (this.confettiLife[i] <= 0) continue;
      anyAlive = true;
      this.confettiLife[i] -= dt;
      if (this.confettiLife[i] <= 0) {
        this.confettiPos[i * 3 + 1] = -50;
        continue;
      }
      this.confettiVel[i * 3 + 1] -= 8.5 * dt;
      const drag = Math.pow(0.35, dt);
      this.confettiVel[i * 3] *= drag;
      this.confettiVel[i * 3 + 2] *= drag;
      this.confettiPos[i * 3] +=
        (this.confettiVel[i * 3] + Math.sin(this.elapsed * 9 + i) * 0.9) * dt;
      this.confettiPos[i * 3 + 1] = Math.max(
        0.08,
        this.confettiPos[i * 3 + 1] + this.confettiVel[i * 3 + 1] * dt,
      );
      this.confettiPos[i * 3 + 2] += this.confettiVel[i * 3 + 2] * dt;
    }
    this.confetti.visible = anyAlive;
    if (anyAlive) {
      (this.confetti.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
        true;
    }
  }

  private resetBallTrail(): void {
    for (let i = 0; i < 26; i++) {
      this.ballTrailPos[i * 3] = this.ballPos.x;
      this.ballTrailPos[i * 3 + 1] = this.ballPos.y;
      this.ballTrailPos[i * 3 + 2] = this.ballPos.z;
    }
    this.ballTrailMat.opacity = 0;
  }

  private updateBallTrail(dt: number): void {
    this.ballTrailAccum += dt;
    if (this.ballTrailAccum >= 0.016) {
      this.ballTrailAccum = 0;
      for (let i = 25; i > 0; i--) {
        this.ballTrailPos[i * 3] = this.ballTrailPos[(i - 1) * 3];
        this.ballTrailPos[i * 3 + 1] = this.ballTrailPos[(i - 1) * 3 + 1];
        this.ballTrailPos[i * 3 + 2] = this.ballTrailPos[(i - 1) * 3 + 2];
      }
      this.ballTrailPos[0] = this.ballPos.x;
      this.ballTrailPos[1] = this.ballPos.y;
      this.ballTrailPos[2] = this.ballPos.z;
      (this.ballTrail.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
        true;
    }
    const speed = this.ballOwner ? 0 : this.ballVel.length();
    const target = THREE.MathUtils.clamp((speed - 10) / 26, 0, 1) * 0.8;
    this.ballTrailMat.opacity = THREE.MathUtils.damp(
      this.ballTrailMat.opacity,
      target,
      14,
      dt,
    );
  }

  /** Micro camera shake + FOV punch after a kick; decays quickly. */
  private applyCameraKick(dt: number): void {
    if (this.kickShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.kickShake;
      this.camera.position.y += (Math.random() - 0.5) * this.kickShake * 0.7;
      this.kickShake *= Math.pow(0.0015, dt);
    } else {
      this.kickShake = 0;
    }
    this.fovKick *= Math.pow(0.004, dt);
    if (this.fovKick < 0.01) this.fovKick = 0;
    const fov = 44 + this.fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private buildReferee(maxAniso: number): void {
    const rig = buildCharacterRig({
      jerseyColor: '#eab308',
      secondaryColor: '#0f172a',
      shortsColor: '#0f172a',
      socksColor: '#0f172a',
      jerseyNumber: 0,
      isReferee: true,
      seed: 99,
      shadowTexture: this.shadowTexture,
      maxAnisotropy: maxAniso,
    });
    this.scene.add(rig.root);
    this.referee = {
      pos: new THREE.Vector3(0, 0, -10),
      vel: new THREE.Vector3(),
      facing: 0,
      stridePhase: 0,
      cardTimer: 0,
      cardColor: null,
      rig,
    };
  }

  private rebuildStadiumMesh(force = false): void {
    const nextKey = this.computeStadiumKey();
    if (!force && nextKey === this.lastStadiumKey && this.stadium) {
      this.stadium.applyLighting(this.lighting);
      this.stadium.setWeather(this.weather);
      return;
    }
    this.stadium.dispose();
    const maxAniso = this.getSafeAnisotropy();
    this.stadium = buildStadium(
      this.scene,
      this.homeClub.primaryColor,
      this.awayClub.primaryColor,
      maxAniso,
      this.isSoftwareGl || this.safeModeGpu,
      this.stadiumTheme,
      this.weather,
      this.isMobileGpu || this.safeModeGpu,
    );
    this.lastStadiumKey = nextKey;
    this.stadium.applyLighting(this.lighting);
    this.stadium.setWeather(this.weather);
  }

  private rebuildTeams(home: ClubKit, away: ClubKit): void {
    for (const p of this.players) {
      this.scene.remove(p.rig.root);
      disposeCharacterRig(p.rig, this.shadowTexture);
    }
    this.players = [];

    const maxAniso = this.getSafeAnisotropy();

    const spawnClub = (club: ClubKit, team: TeamSide) => {
      club.roster.forEach((member, idx) => {
        const isGK = member.role === 'GK';
        const anchor = FORMATION_ANCHORS[team === 'home' ? this.formation : '2-2-2'][member.role];
        const rig = buildCharacterRig({
          jerseyColor: isGK ? club.gkColor : club.primaryColor,
          secondaryColor: club.secondaryColor,
          shortsColor: isGK ? '#111827' : club.shortsColor,
          socksColor: isGK ? club.gkColor : club.socksColor,
          jerseyNumber: member.number,
          isGoalkeeper: isGK,
          seed: (team === 'home' ? 11 : 47) + idx * 7,
          shadowTexture: this.shadowTexture,
          maxAnisotropy: maxAniso,
        });
        this.scene.add(rig.root);

        this.players.push({
          id: `${team}-${member.role}-${member.number}-${idx}`,
          team,
          name: member.name,
          nameEn: member.nameEn,
          number: member.number,
          role: member.role,
          baseSpeed: 8.6 + (member.speed - 70) * 0.145,
          shooting: member.shooting,
          passing: member.passing,
          homeAnchorX: anchor.x,
          homeAnchorZ: anchor.z,
          pos: new THREE.Vector3(),
          vel: new THREE.Vector3(),
          facing: team === 'home' ? Math.PI / 2 : -Math.PI / 2,
          stamina: 100,
          stridePhase: Math.random() * Math.PI * 2,
          kickTimer: 0,
          tackleTimer: 0,
          tackleCooldown: 0,
          skillTimer: 0,
          skillCooldown: 0,
          diveTimer: 0,
          diveDir: 0,
          stunTimer: 0,
          stealTimer: 0,
          yellowCards: 0,
          sentOff: false,
          offsideFlag: false,
          rig,
        });
      });
    };

    spawnClub(home, 'home');
    spawnClub(away, 'away');
    this.homeBench = (home.bench || []).map((b) => ({ ...b, used: false }));
    this.subsRemaining = 3;
    this.positionForKickoff('home');
  }

  private getAttackDir(team: TeamSide): 1 | -1 {
    if (this.half === 1) return team === 'home' ? 1 : -1;
    return team === 'home' ? -1 : 1;
  }

  public startNewMatch(
    homeClub: ClubKit,
    awayClub: ClubKit,
    difficulty: DifficultyLevel,
    halfMinutes: 2 | 3 | 5,
    options: MatchStartOptions = {},
  ): void {
    this.audio.unlock();
    this.homeClub = homeClub;
    this.awayClub = awayClub;
    this.difficulty = difficulty;
    this.halfRealSeconds = halfMinutes * 60;
    this.isKnockout = Boolean(options.isKnockout);
    if (options.formation) this.formation = options.formation;
    if (options.weather) this.weather = options.weather;
    if (options.stadiumTheme) this.stadiumTheme = options.stadiumTheme;

    this.rebuildStadiumMesh();
    this.rebuildTeams(homeClub, awayClub);

    this.half = 1;
    this.halfElapsedReal = 0;
    this.stoppageMinutes = 2;
    this.homeStats = createEmptyTeamStats();
    this.awayStats = createEmptyTeamStats();
    this.events = [];
    this.replayFrames = [];
    this.shootout = null;
    this.tactic = 'balanced';
    this.isPaused = false;
    this.matchRecorded = false;

    this.audio.setLiveMatch(true);
    this.audio.setWeather(this.weather);

    const homeName = getClubName(homeClub, this.language);
    const awayName = getClubName(awayClub, this.language);
    this.startKickoff(
      'home',
      this.language === 'ar' ? 'بداية الشوط الأول' : 'First Half Kick-Off',
      this.language === 'ar' ? `${homeName} ضد ${awayName}` : `${homeName} vs ${awayName}`,
    );
    this.commentator.announce('kickoff', { homeTeam: homeName, awayTeam: awayName });
    if (this.weather !== 'clear') {
      const weatherKind = this.weather;
      window.setTimeout(() => {
        if (!this.disposed && this.phase === 'playing') {
          this.commentator.announce(weatherKind);
        }
      }, 4500);
    }
  }

  public startStandaloneShootout(
    homeClub: ClubKit,
    awayClub: ClubKit,
    difficulty: DifficultyLevel,
    weather: WeatherType,
    stadiumTheme: StadiumTheme,
  ): void {
    this.audio.unlock();
    this.homeClub = homeClub;
    this.awayClub = awayClub;
    this.difficulty = difficulty;
    this.isKnockout = false;
    this.weather = weather;
    this.stadiumTheme = stadiumTheme;

    this.rebuildStadiumMesh();
    this.rebuildTeams(homeClub, awayClub);

    this.half = 1;
    this.homeStats = createEmptyTeamStats();
    this.awayStats = createEmptyTeamStats();
    this.events = [];
    this.isPaused = false;
    this.matchRecorded = false;
    this.audio.setLiveMatch(true);
    this.audio.setWeather(this.weather);

    this.startPenaltyShootout();
  }

  public setLanguage(lang: Language): void {
    this.language = lang;
    this.commentator.setLanguage(lang);
    this.emitHud();
  }

  public setWeather(weather: WeatherType): void {
    this.weather = weather;
    this.stadium.setWeather(weather);
    this.audio.setWeather(weather);
    if (this.phase === 'playing' && weather !== 'clear') {
      this.commentator.announce(weather);
    }
    this.emitHud();
  }

  public setStadiumTheme(theme: StadiumTheme): void {
    if (this.stadiumTheme === theme) return;
    this.stadiumTheme = theme;
    this.rebuildStadiumMesh();
    this.emitHud();
  }

  public setTactic(tactic: TacticMode): void {
    if (this.tactic === tactic) return;
    this.tactic = tactic;
    const labels: Record<TacticMode, { ar: string; en: string }> = {
      attacking: { ar: 'الهجوم الضاغط', en: 'High Attacking Press' },
      balanced: { ar: 'التوازن التكتيكي', en: 'Balanced Shape' },
      defensive: { ar: 'الدفاع والمرتدات', en: 'Counter-Attack Defense' },
    };
    const ar = this.language === 'ar';
    this.showBanner(
      ar ? 'تغيير تكتيكي' : 'Tactical Shift',
      ar ? labels[tactic].ar : labels[tactic].en,
      'sky',
      2.0,
    );
    this.commentator.announce('tactic', {
      tacticLabel: ar ? labels[tactic].ar : labels[tactic].en,
    });
    this.emitHud();
  }

  /** Change the home shape live: re-slot every home anchor; players
   *  drift to the new spots through normal AI positioning. */
  public setFormation(formation: FormationId): void {
    if (this.formation === formation) return;
    this.formation = formation;
    for (const p of this.players) {
      if (p.team !== 'home') continue;
      const anchor = FORMATION_ANCHORS[formation][p.role];
      p.homeAnchorX = anchor.x;
      p.homeAnchorZ = anchor.z;
    }
    const ar = this.language === 'ar';
    this.showBanner(
      ar ? 'تغيير الخطة' : 'Formation Change',
      formation,
      'sky',
      2.0,
    );
    this.emitHud();
  }

  public substitutePlayer(outPlayerId: string, benchIndex: number): boolean {
    if (this.onlineRole === 'guest') return false;
    if (this.subsRemaining <= 0) return false;
    const benchMember = this.homeBench[benchIndex];
    if (!benchMember || benchMember.used) return false;
    const target = this.players.find(
      (p) => p.id === outPlayerId && p.team === 'home' && !p.sentOff && p.role !== 'GK',
    );
    if (!target) return false;

    const oldName = this.pName(target);
    benchMember.used = true;
    this.subsRemaining--;

    // Replace player identity, attributes, stamina & 3D jersey rig
    target.name = benchMember.name;
    target.nameEn = benchMember.nameEn;
    target.number = benchMember.number;
    target.baseSpeed = 8.6 + (benchMember.speed - 70) * 0.145;
    target.shooting = benchMember.shooting;
    target.passing = benchMember.passing;
    target.stamina = 100;
    target.stunTimer = 0;

    this.scene.remove(target.rig.root);
    disposeCharacterRig(target.rig, this.shadowTexture);
    const maxAniso = this.getSafeAnisotropy();
    const newRig = buildCharacterRig({
      jerseyColor: this.homeClub.primaryColor,
      secondaryColor: this.homeClub.secondaryColor,
      shortsColor: this.homeClub.shortsColor,
      socksColor: this.homeClub.socksColor,
      jerseyNumber: benchMember.number,
      isGoalkeeper: false,
      seed: 31 + benchIndex * 13,
      shadowTexture: this.shadowTexture,
      maxAnisotropy: maxAniso,
    });
    newRig.root.position.copy(target.pos);
    newRig.root.rotation.y = target.facing;
    this.scene.add(newRig.root);
    target.rig = newRig;

    const newName = this.pName(target);
    const ar = this.language === 'ar';
    this.audio.playApplause();
    this.pushEvent(
      'home',
      'sub',
      newName,
      ar ? `تبديل: دخول ${newName} وخروج ${oldName}` : `Sub: ${newName} ON for ${oldName}`,
    );
    this.showBanner(
      ar ? 'تبديل لاعب!' : 'SUBSTITUTION!',
      ar ? `دخول ${newName} (#${target.number})` : `${newName} (#${target.number}) enters`,
      'emerald',
      2.4,
    );
    this.commentator.announce('substitution', { player: oldName, playerIn: newName });
    this.emitHud();
    return true;
  }

  public triggerSkillMove(): void {
    if (this.onlineRole === 'guest') return;
    this.audio.unlock();
    if (this.isPaused || this.phase !== 'playing') return;
    const p = this.controlledPlayer;
    if (!p || p.sentOff || p.skillCooldown > 0 || p.tackleTimer > 0) return;

    p.skillTimer = 0.48;
    p.skillCooldown = 2.6;
    p.stamina = Math.max(0, p.stamina - 8);

    // Burst forward along facing direction
    const burst = p.baseSpeed * 1.42;
    p.vel.set(Math.sin(p.facing) * burst, 0, Math.cos(p.facing) * burst);
    this.audio.playSkillWhoosh();
    if (this.ballOwner === p) {
      this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.25);
      this.commentator.announce('skill', { player: this.pName(p) });
    }
    this.emitHud();
  }

  public skipReplay(): void {
    if (this.onlineRole === 'guest') return;
    if (this.phase !== 'goal_replay') return;
    this.finishGoalReplayAndKickoff();
  }

  private pName(p: PlayerEntity): string {
    return this.language === 'ar' ? p.name : p.nameEn;
  }

  private cName(team: TeamSide): string {
    return getClubName(team === 'home' ? this.homeClub : this.awayClub, this.language);
  }

  public returnToMenu(): void {
    this.resetPossessionTracking();
    this.celebrationScorer = null;
    this.phase = 'menu';
    this.isPaused = false;
    this.shootout = null;
    this.audio.setLiveMatch(false);
    this.commentator.stopSpeech();
    this.commentaryText = null;
    this.bannerTitle = null;
    this.bannerSubtitle = null;
    this.positionForKickoff('home');
    this.emitHud();
  }

  public startSecondHalf(): void {
    if (this.onlineRole === 'guest') return;
    if (this.phase !== 'halftime') return;
    this.audio.unlock();
    this.half = 2;
    this.halfElapsedReal = 0;
    this.stoppageMinutes = 3;
    for (const p of this.players) {
      if (!p.sentOff) p.stamina = Math.min(100, p.stamina + 42);
    }
    this.startKickoff(
      'away',
      this.language === 'ar' ? 'بداية الشوط الثاني' : 'Second Half Kick-Off',
      this.language === 'ar'
        ? 'تم تبديل الملاعب وفق قوانين الفيفا'
        : 'Teams have swapped ends per FIFA rules',
    );
    this.commentator.announce('second_half');
  }

  public togglePause(): void {
    if (this.onlineRole === 'guest') return;
    if (
      this.phase === 'menu' ||
      this.phase === 'halftime' ||
      this.phase === 'fulltime'
    )
      return;
    this.isPaused = !this.isPaused;
    if (this.isPaused) this.commentator.stopSpeech();
    this.emitHud();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitHud();
  }

  public setLighting(mode: StadiumLighting): void {
    this.lighting = mode;
    this.stadium.applyLighting(mode);
    this.emitHud();
  }

  public setVirtualInput(input: Partial<VirtualInputState>): void {
    Object.assign(this.virtualInput, input);
  }

  // ===================== ONLINE VS FRIEND (host-authoritative) =====================

  public setOnlineRole(role: 'off' | 'host' | 'guest'): void {
    this.onlineRole = role;
    this.onlineSeq = 0; // a new room/host restarts snapshot sequencing
    this.remoteInput = { moveX: 0, moveZ: 0, sprint: false };
    this.remoteChargingShot = false;
    this.remoteShotPower = 0;
    this.replicaTargets.clear();
    this.replicaBallTarget = null;
    this.replicaRefTarget = null;
    this.replicaRadar = null;
    if (role === 'host') this.ensureRemoteControlled();
    if (role === 'off') this.remoteControlled = null;
  }

  public getOnlineRole(): 'off' | 'host' | 'guest' {
    return this.onlineRole;
  }

  private ensureRemoteControlled(): void {
    if (this.remoteControlled && !this.remoteControlled.sentOff) return;
    this.remoteControlled =
      this.players.find((p) => p.team === 'away' && !p.sentOff && p.role === 'ST') ||
      this.players.find((p) => p.team === 'away' && !p.sentOff && p.role !== 'GK') ||
      null;
  }

  /** Host only: latest guest joystick/buttons state (already clamped in online.ts). */
  public applyGuestInput(input: GuestInput): void {
    if (this.onlineRole !== 'host') return;
    this.remoteInput = {
      moveX: THREE.MathUtils.clamp(input.moveX, -1, 1),
      moveZ: THREE.MathUtils.clamp(input.moveZ, -1, 1),
      sprint: input.sprint,
    };
    this.remoteInputAt = performance.now();
  }

  private switchRemotePlayer(): void {
    const candidates = this.players.filter(
      (p) => p.team === 'away' && !p.sentOff && p.role !== 'GK',
    );
    if (candidates.length === 0) return;
    candidates.sort(
      (a, b) => a.pos.distanceToSquared(this.ballPos) - b.pos.distanceToSquared(this.ballPos),
    );
    this.remoteControlled =
      this.remoteControlled && candidates[0].id === this.remoteControlled.id && candidates[1]
        ? candidates[1]
        : candidates[0];
  }

  /** Host only: execute a guest button press on the away team. Mirrors the
   *  home trigger* methods so both players get identical rules. */
  public applyGuestAction(action: GuestAction): void {
    if (this.onlineRole !== 'host') return;
    if (action === 'pause') { this.togglePause(); return; }
    if (action === 'secondHalf') { this.startSecondHalf(); return; }
    if (action === 'skipReplay') { this.skipReplay(); return; }
    if (this.isPaused) return;
    this.ensureRemoteControlled();
    const remote = this.remoteControlled;

    // Guest set piece (throw/corner/free/penalty for away)
    if (
      this.setPieceTeam === 'away' &&
      this.setPieceTaker &&
      (this.phase === 'throw_in' || this.phase === 'corner_kick' ||
        this.phase === 'goal_kick' || this.phase === 'free_kick' ||
        this.phase === 'penalty_kick')
    ) {
      if (action === 'pass') this.executeSetPiece(this.setPieceTaker, 'pass', 0.72);
      else if (action === 'lob') this.executeSetPiece(this.setPieceTaker, 'lob', 0.72);
      else if (action === 'shootStart') {
        this.remoteChargingShot = true;
        this.remoteShotPower = 0.25;
      } else if (action === 'shootRelease') {
        const power = Math.max(0.45, this.remoteShotPower);
        this.remoteChargingShot = false;
        this.remoteShotPower = 0;
        this.executeSetPiece(this.setPieceTaker, 'shoot', power);
      }
      return;
    }
    if (this.phase !== 'playing') return;

    switch (action) {
      case 'pass':
        if (this.ballOwner && this.ballOwner.team === 'away') {
          this.performPass(this.ballOwner, false);
        } else {
          this.switchRemotePlayer();
        }
        break;
      case 'lob':
        if (this.ballOwner && this.ballOwner.team === 'away') {
          this.performPass(this.ballOwner, true);
        } else if (remote) {
          this.performSlideTackle(remote);
        }
        break;
      case 'shootStart':
        this.remoteChargingShot = true;
        this.remoteShotPower = 0.25;
        break;
      case 'shootRelease': {
        if (!this.remoteChargingShot) break;
        this.remoteChargingShot = false;
        const power = Math.max(0.45, this.remoteShotPower);
        this.remoteShotPower = 0;
        if (this.ballOwner && this.ballOwner.team === 'away') {
          this.performShot(this.ballOwner, power);
        } else if (remote && remote.pos.distanceTo(this.ballPos) < 2.2) {
          this.performShot(remote, power * 0.85);
        }
        break;
      }
      case 'skill': {
        const p = remote;
        if (!p || p.sentOff || p.skillCooldown > 0 || p.tackleTimer > 0) break;
        p.skillTimer = 0.48;
        p.skillCooldown = 2.6;
        p.stamina = Math.max(0, p.stamina - 8);
        const burst = p.baseSpeed * 1.42;
        p.vel.set(Math.sin(p.facing) * burst, 0, Math.cos(p.facing) * burst);
        if (this.ballOwner === p) {
          this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.25);
          this.commentator.announce('skill', { player: this.pName(p) });
        }
        break;
      }
      case 'switch':
        this.switchRemotePlayer();
        break;
      default:
        break;
    }
  }

  private getRemoteMoveDir(): { x: number; z: number } {
    // Stale-input failsafe: a dropped guest must not run forever.
    if (performance.now() - this.remoteInputAt > 1000) return { x: 0, z: 0 };
    let ix = this.remoteInput.moveX;
    let iz = this.remoteInput.moveZ;
    const len = Math.hypot(ix, iz);
    if (len > 1) { ix /= len; iz /= len; }
    return { x: ix, z: iz };
  }

  /** Host only: authoritative snapshot for the guest (~20 Hz from App). */
  public getOnlineSnapshot(): OnlineSnapshot {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const radar: RadarDot[] = this.players.map((p) => ({
      id: p.id,
      x: r2(p.pos.x / HALF_L),
      z: r2(p.pos.z / HALF_W),
      team: p.team,
      controlled: p === this.remoteControlled,
      sentOff: p.sentOff,
    }));
    radar.push({
      id: 'ball',
      x: r2(this.ballPos.x / HALF_L),
      z: r2(this.ballPos.z / HALF_W),
      team: 'ball',
    });
    return {
      seq: ++this.onlineSeq,
      phase: this.phase,
      half: this.half,
      matchMinutes: this.getCurrentMatchMinute(),
      stoppageMinutes: this.stoppageMinutes,
      isPaused: this.isPaused,
      homeStats: { ...this.homeStats },
      awayStats: { ...this.awayStats },
      bannerTitle: this.bannerTitle,
      bannerSubtitle: this.bannerSubtitle,
      bannerAccent: this.bannerAccent,
      commentaryText: this.commentaryText,
      setPieceTeam: this.setPieceTeam,
      events: this.events.slice(0, 5).map((e) => ({ ...e })),
      radar,
      crowdExcitement: r2(this.crowdExcitement),
      tactic: this.tactic,
      formation: this.formation,
      weather: this.weather,
      stadiumTheme: this.stadiumTheme,
      subsRemaining: this.subsRemaining,
      shootout: this.shootout ? { ...this.shootout } : null,
      controlledHomeId: this.controlledPlayer?.id ?? null,
      controlledAwayId: this.remoteControlled?.id ?? null,
      guestShotPower: r2(this.remoteShotPower),
      guestSkillCooldown: this.remoteControlled
        ? Math.min(1, Math.max(0, this.remoteControlled.skillCooldown / 2.6))
        : 0,
      ball: {
        x: r2(this.ballPos.x), y: r2(this.ballPos.y), z: r2(this.ballPos.z),
        vx: r2(this.ballVel.x), vy: r2(this.ballVel.y), vz: r2(this.ballVel.z),
        ownerId: this.ballOwner?.id ?? null,
      },
      players: this.players.map((p) => ({
        id: p.id,
        x: r2(p.pos.x), z: r2(p.pos.z),
        vx: r2(p.vel.x), vz: r2(p.vel.z),
        facing: r2(p.facing),
        stamina: Math.round(p.stamina),
        sentOff: p.sentOff,
        kickTimer: r2(p.kickTimer),
        tackleTimer: r2(p.tackleTimer),
        skillTimer: r2(p.skillTimer),
        skillCooldown: r2(p.skillCooldown),
        diveDir: p.diveDir,
        diveTimer: r2(p.diveTimer),
      })),
      referee: {
        x: r2(this.referee.pos.x), z: r2(this.referee.pos.z),
        vx: r2(this.referee.vel.x), vz: r2(this.referee.vel.z),
        facing: r2(this.referee.facing),
      },
    };
  }

  /** Guest only: adopt the host's authoritative state. Positions become
   *  interpolation targets (snapped only when far, e.g. kickoff resets). */
  public applyOnlineSnapshot(snap: OnlineSnapshot): void {
    if (this.onlineRole !== 'guest') return;
    if (snap.seq <= this.onlineSeq && this.onlineSeq > 0) return; // out of order
    this.onlineSeq = snap.seq;

    this.phase = snap.phase;
    this.half = snap.half;
    this.stoppageMinutes = snap.stoppageMinutes;
    // Keep the guest clock display identical to the host's minute.
    const baseMinute = snap.half === 1 ? 0 : 45;
    this.halfElapsedReal =
      ((snap.matchMinutes - baseMinute + 0.01) / 45) * this.halfRealSeconds;
    this.isPaused = snap.isPaused;
    this.homeStats = { ...snap.homeStats };
    this.awayStats = { ...snap.awayStats };
    this.bannerTitle = snap.bannerTitle;
    this.bannerSubtitle = snap.bannerSubtitle;
    this.bannerAccent = snap.bannerAccent;
    this.bannerTimer = snap.bannerTitle ? Math.max(this.bannerTimer, 0.6) : 0;
    this.commentaryText = snap.commentaryText;
    this.setPieceTeam = snap.setPieceTeam;
    this.events = snap.events.map((e) => ({ ...e }));
    this.replicaRadar = snap.radar;
    this.crowdExcitement = snap.crowdExcitement;
    this.tactic = snap.tactic;
    this.formation = snap.formation;
    this.subsRemaining = snap.subsRemaining;
    this.shootout = snap.shootout;
    this.shotPower = snap.guestShotPower;
    this.chargingShot = snap.guestShotPower > 0;
    this.replicaGuestSkillCooldown = snap.guestSkillCooldown;
    if (snap.weather !== this.weather) this.setWeather(snap.weather);
    if (snap.stadiumTheme !== this.stadiumTheme) this.setStadiumTheme(snap.stadiumTheme);

    const byId = new Map(this.players.map((p) => [p.id, p]));
    for (const sp of snap.players) {
      const p = byId.get(sp.id);
      if (!p) continue;
      p.vel.set(sp.vx, 0, sp.vz);
      p.stamina = sp.stamina;
      p.sentOff = sp.sentOff;
      p.kickTimer = sp.kickTimer;
      p.tackleTimer = sp.tackleTimer;
      p.skillTimer = sp.skillTimer;
      p.skillCooldown = sp.skillCooldown;
      p.diveDir = sp.diveDir;
      p.diveTimer = sp.diveTimer;
      const far = Math.hypot(p.pos.x - sp.x, p.pos.z - sp.z) > 4;
      if (far) {
        p.pos.set(sp.x, 0, sp.z);
        p.facing = sp.facing;
      }
      this.replicaTargets.set(sp.id, { x: sp.x, z: sp.z, facing: sp.facing });
    }
    this.ballVel.set(snap.ball.vx, snap.ball.vy, snap.ball.vz);
    if (Math.hypot(this.ballPos.x - snap.ball.x, this.ballPos.z - snap.ball.z) > 5) {
      this.ballPos.set(snap.ball.x, snap.ball.y, snap.ball.z);
    }
    this.replicaBallTarget = { x: snap.ball.x, y: snap.ball.y, z: snap.ball.z };
    this.ballOwner = snap.ball.ownerId ? byId.get(snap.ball.ownerId) ?? null : null;
    this.referee.vel.set(snap.referee.vx, 0, snap.referee.vz);
    this.replicaRefTarget = {
      x: snap.referee.x, z: snap.referee.z, facing: snap.referee.facing,
    };
    // The guest's controlled player is the away one the host is driving.
    this.controlledPlayer = snap.controlledAwayId
      ? byId.get(snap.controlledAwayId) ?? this.controlledPlayer
      : this.controlledPlayer;
    this.emitHud();
  }

  /** Guest only: render-side update — extrapolate + ease toward the latest
   *  snapshot targets. No AI, no physics decisions, no clock of its own. */
  private updateReplica(dt: number): void {
    const ease = 1 - Math.exp(-14 * dt);
    for (const p of this.players) {
      p.kickTimer = Math.max(0, p.kickTimer - dt);
      p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      p.skillTimer = Math.max(0, p.skillTimer - dt);
      p.diveTimer = Math.max(0, p.diveTimer - dt);
      const t = this.replicaTargets.get(p.id);
      if (t) {
        t.x += p.vel.x * dt;
        t.z += p.vel.z * dt;
        p.pos.x += (t.x - p.pos.x) * ease;
        p.pos.z += (t.z - p.pos.z) * ease;
        p.facing = this.dampAngle(p.facing, t.facing, 14, dt);
      } else {
        p.pos.addScaledVector(p.vel, dt);
      }
    }
    if (this.replicaBallTarget) {
      const t = this.replicaBallTarget;
      t.x += this.ballVel.x * dt;
      t.z += this.ballVel.z * dt;
      t.y = Math.max(BALL_RADIUS, t.y + this.ballVel.y * dt);
      this.ballPos.x += (t.x - this.ballPos.x) * ease;
      this.ballPos.z += (t.z - this.ballPos.z) * ease;
      this.ballPos.y += (t.y - this.ballPos.y) * ease;
    }
    if (this.replicaRefTarget) {
      const t = this.replicaRefTarget;
      t.x += this.referee.vel.x * dt;
      t.z += this.referee.vel.z * dt;
      this.referee.pos.x += (t.x - this.referee.pos.x) * ease;
      this.referee.pos.z += (t.z - this.referee.pos.z) * ease;
      this.referee.facing = this.dampAngle(this.referee.facing, t.facing, 14, dt);
    }
    this.ballMesh.position.copy(this.ballPos);
    this.ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
    this.updateCamera(dt);
    this.updateAllCharacterRigs(dt);
  }

  public triggerPassOrSwitch(): void {
    if (this.onlineRole === 'guest') return;
    this.audio.unlock();
    if (this.isPaused) return;
    if (this.phase === 'goal_replay') {
      this.skipReplay();
      return;
    }
    if (this.phase === 'penalty_shootout') {
      this.handleShootoutHumanAction(0.72);
      return;
    }
    if (this.handleSetPieceAction('pass')) return;
    if (this.phase !== 'playing') return;

    if (this.ballOwner && this.ballOwner.team === 'home') {
      this.performPass(this.ballOwner, false);
    } else {
      this.switchControlledPlayer();
    }
  }

  public triggerLobOrTackle(): void {
    if (this.onlineRole === 'guest') return;
    this.audio.unlock();
    if (this.isPaused) return;
    if (this.handleSetPieceAction('lob')) return;
    if (this.phase !== 'playing') return;

    if (this.ballOwner && this.ballOwner.team === 'home') {
      this.performPass(this.ballOwner, true);
    } else if (this.controlledPlayer) {
      this.performSlideTackle(this.controlledPlayer);
    }
  }

  public triggerShootStart(): void {
    if (this.onlineRole === 'guest') return;
    this.audio.unlock();
    if (this.isPaused) return;
    if (
      this.phase === 'playing' ||
      this.isHumanSetPiece() ||
      (this.phase === 'penalty_shootout' &&
        this.shootout?.turn === 'home' &&
        this.shootout.phase === 'aiming')
    ) {
      this.chargingShot = true;
      this.shotPower = 0.25;
    }
  }

  public triggerShootRelease(): void {
    if (this.onlineRole === 'guest') return;
    if (!this.chargingShot) return;
    this.chargingShot = false;
    const power = Math.max(0.45, this.shotPower);
    this.shotPower = 0;

    if (this.phase === 'penalty_shootout') {
      this.handleShootoutHumanAction(power);
      return;
    }
    if (this.handleSetPieceAction('shoot', power)) return;
    if (this.phase !== 'playing') return;

    if (this.ballOwner && this.ballOwner.team === 'home') {
      this.performShot(this.ballOwner, power);
    } else if (this.controlledPlayer) {
      const dist = this.controlledPlayer.pos.distanceTo(this.ballPos);
      if (dist < 2.2) {
        this.performShot(this.controlledPlayer, power * 0.85);
      }
    }
  }

  public switchControlledPlayer(): void {
    if (this.onlineRole === 'guest') return;
    const candidates = this.players.filter(
      (p) => p.team === 'home' && !p.sentOff && p.role !== 'GK',
    );
    if (candidates.length === 0) return;

    candidates.sort(
      (a, b) => a.pos.distanceToSquared(this.ballPos) - b.pos.distanceToSquared(this.ballPos),
    );
    if (this.controlledPlayer && candidates[0].id === this.controlledPlayer.id && candidates[1]) {
      this.controlledPlayer = candidates[1];
    } else {
      this.controlledPlayer = candidates[0];
    }
    this.emitHud();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)
    ) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.audio.unlock();
    this.keys.add(e.code);

    if (e.code === 'Escape' || e.code === 'KeyP') {
      this.togglePause();
      return;
    }

    if (this.phase === 'menu' || this.phase === 'halftime' || this.phase === 'fulltime') {
      return;
    }

    if (e.code === 'Space' || e.code === 'KeyL') {
      this.triggerShootStart();
    } else if (e.code === 'KeyJ' || e.code === 'KeyX' || e.code === 'Enter') {
      this.triggerPassOrSwitch();
    } else if (e.code === 'KeyK' || e.code === 'KeyC') {
      this.triggerLobOrTackle();
    } else if (e.code === 'KeyV' || e.code === 'KeyF') {
      this.triggerSkillMove();
    } else if (e.code === 'KeyQ' || e.code === 'KeyE' || e.code === 'Tab') {
      this.switchControlledPlayer();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (e.code === 'Space' || e.code === 'KeyL') {
      this.triggerShootRelease();
    }
  }

  private isHumanSetPiece(): boolean {
    return (
      this.setPieceTeam === 'home' &&
      (this.phase === 'throw_in' ||
        this.phase === 'corner_kick' ||
        this.phase === 'goal_kick' ||
        this.phase === 'free_kick' ||
        this.phase === 'penalty_kick')
    );
  }

  private handleSetPieceAction(
    kind: 'pass' | 'lob' | 'shoot',
    power = 0.72,
  ): boolean {
    if (!this.isHumanSetPiece() || !this.setPieceTaker) return false;
    this.executeSetPiece(this.setPieceTaker, kind, power);
    return true;
  }

  // ===================== INTERACTIVE PENALTY SHOOTOUT =====================

  public startPenaltyShootout(): void {
    this.audio.unlock();
    this.phase = 'penalty_shootout';
    this.isPaused = false;
    this.ballOwner = null;
    this.chargingShot = false;
    this.shotPower = 0;
    this.crowdExcitement = 0.92;

    this.shootout = {
      active: true,
      round: 1,
      turn: 'home',
      phase: 'aiming',
      homeHistory: [],
      awayHistory: [],
      homeScore: 0,
      awayScore: 0,
      finished: false,
      winner: null,
      lastOutcomeText: null,
    };

    this.commentator.announce('shootout_start');
    this.audio.playWhistle('long');
    this.setupNextShootoutKick();
  }

  private setupNextShootoutKick(): void {
    if (!this.shootout) return;
    const ar = this.language === 'ar';
    const turn = this.shootout.turn;
    const defTeam: TeamSide = turn === 'home' ? 'away' : 'home';

    const takers = this.players.filter((p) => p.team === turn && p.role !== 'GK');
    const takerIdx =
      (turn === 'home' ? this.shootout.homeHistory.length : this.shootout.awayHistory.length) %
      Math.max(1, takers.length);
    const taker = takers[takerIdx] || this.players.find((p) => p.team === turn)!;
    const gk = this.players.find((p) => p.team === defTeam && p.role === 'GK')!;

    this.shootoutTaker = taker;
    this.shootoutGk = gk;
    this.shootout.phase = 'aiming';
    this.shootoutKickResolved = false;
    this.shootoutTimer = turn === 'home' ? 7.0 : 2.2;

    // Always stage shootout at the Right Goal (+HALF_L) for consistent broadcast drama
    const penX = HALF_L - 10.6;
    this.ballPos.set(penX, BALL_RADIUS, 0);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.ballMesh.position.copy(this.ballPos);

    for (const p of this.players) {
      p.vel.set(0, 0, 0);
      p.diveTimer = 0;
      p.diveDir = 0;
      p.kickTimer = 0;
      p.rig.root.visible = !p.sentOff;
      if (p === taker) {
        p.pos.set(penX - 2.4, 0, 0);
        p.facing = Math.PI / 2;
      } else if (p === gk) {
        p.pos.set(HALF_L - 0.75, 0, 0);
        p.facing = -Math.PI / 2;
      } else {
        // Teammates wait nervously at the halfway circle
        const idx = this.players.indexOf(p);
        p.pos.set(-2 - (idx % 3) * 1.4, 0, (idx - 7) * 1.8);
        p.facing = Math.PI / 2;
      }
      p.rig.root.position.copy(p.pos);
      p.rig.root.rotation.y = p.facing;
    }

    this.controlledPlayer = turn === 'home' ? taker : gk;
    this.showBanner(
      ar ? `ركلة ترجيح — الجولة ${this.shootout.round}` : `Shootout — Round ${this.shootout.round}`,
      turn === 'home'
        ? ar
          ? `${this.pName(taker)} يسدد! وجّه بعصا 360° واضغط تسديد`
          : `${this.pName(taker)} to kick! Aim with 360° stick & press SHOOT`
        : ar
          ? `دور حارسك! وجّه بعصا 360° يميناً أو يساراً للتصدي!`
          : `SAVE IT! Push 360° stick Left or Right to dive!`,
      turn === 'home' ? 'emerald' : 'amber',
      2.6,
    );
    this.emitHud();
  }

  private handleShootoutHumanAction(power: number): void {
    if (!this.shootout || this.shootout.phase !== 'aiming' || this.shootout.turn !== 'home') {
      return;
    }
    this.fireShootoutKick(power);
  }

  private fireShootoutKick(power: number): void {
    if (!this.shootout || !this.shootoutTaker || !this.shootoutGk) return;
    this.shootout.phase = 'kicking';
    this.shootoutTimer = 1.65;
    this.shootoutKickResolved = false;

    const taker = this.shootoutTaker;
    const gk = this.shootoutGk;
    const isHomeKick = this.shootout.turn === 'home';

    let aimZ = 0;
    if (isHomeKick) {
      const m = this.getHumanMoveDir();
      // Combine stick Z or X for intuitive left/right corner aiming!
      const steer = Math.abs(m.z) > 0.12 ? m.z : m.x;
      aimZ = THREE.MathUtils.clamp(steer * (GOAL_WIDTH * 0.44), -GOAL_WIDTH * 0.44, GOAL_WIDTH * 0.44);
      // Slight miss risk if completely maxed power
      if (power > 0.96) aimZ += (aimZ >= 0 ? 1 : -1) * 0.65;
    } else {
      const corners = [-GOAL_WIDTH * 0.37, 0, GOAL_WIDTH * 0.37];
      aimZ = corners[Math.floor(Math.random() * corners.length)] + (Math.random() - 0.5) * 0.6;
    }

    const dx = HALF_L - this.ballPos.x;
    const dz = aimZ - this.ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const speed = 25 + power * 9.5;
    const lift = 1.9 + power * 2.4;

    taker.kickTimer = 0.28;
    this.ballPos.y = BALL_RADIUS + 0.05;
    this.ballVel.set((dx / dist) * speed, lift, (dz / dist) * speed);
    this.audio.playKick(0.95);

    // Goalkeeper Dive Decision!
    if (isHomeKick) {
      // AI GK dives with difficulty-calibrated read accuracy
      const readChance = this.difficulty === 'hard' ? 0.55 : this.difficulty === 'medium' ? 0.38 : 0.24;
      let diveZ = 0;
      if (Math.random() < readChance) {
        diveZ = aimZ > 0.7 ? 1 : aimZ < -0.7 ? -1 : 0;
      } else {
        diveZ = [-1, 0, 1][Math.floor(Math.random() * 3)];
      }
      if (diveZ !== 0) {
        gk.diveDir = diveZ;
        gk.diveTimer = 0.58;
        gk.vel.z = diveZ * 9.8;
      }
    } else {
      // Human controls GK dive using 360° Joystick!
      const m = this.getHumanMoveDir();
      const steer = Math.abs(m.z) > 0.12 ? m.z : m.x;
      if (Math.abs(steer) > 0.16) {
        gk.diveDir = steer > 0 ? 1 : -1;
        gk.diveTimer = 0.58;
        gk.vel.z = gk.diveDir * 10.6;
      }
    }
  }

  private resolveShootoutKick(scored: boolean): void {
    if (!this.shootout || this.shootoutKickResolved) return;
    this.shootoutKickResolved = true;
    this.shootout.phase = 'result';
    this.shootoutTimer = 1.75;

    const ar = this.language === 'ar';
    const turn = this.shootout.turn;
    const takerName = this.shootoutTaker ? this.pName(this.shootoutTaker) : '';

    if (turn === 'home') {
      this.shootout.homeHistory.push(scored ? 'goal' : 'miss');
      if (scored) this.shootout.homeScore++;
    } else {
      this.shootout.awayHistory.push(scored ? 'goal' : 'miss');
      if (scored) this.shootout.awayScore++;
    }

    if (scored) {
      this.rightNetRipple = 1.0;
      this.ballVel.multiplyScalar(0.22);
      this.audio.playNetSwish();
      this.audio.playGoalRoar(turn === 'home');
      this.commentator.announce('shootout_goal', { player: takerName });
      this.shootout.lastOutcomeText = ar ? 'هدف!' : 'GOAL!';
      this.showBanner(
        ar ? 'هدف في الترجيح!' : 'SCORED!',
        takerName,
        turn === 'home' ? 'emerald' : 'rose',
        1.6,
      );
    } else {
      this.audio.playCrowdGasp();
      this.audio.playApplause();
      this.commentator.announce('shootout_miss', { player: takerName });
      this.shootout.lastOutcomeText = ar ? 'ضاعت / تصدي!' : 'SAVED / MISSED!';
      this.showBanner(
        ar ? 'تصدي رائع!' : 'SAVED!',
        ar ? 'الحارس ينقذ ركلة الترجيح!' : 'Denied from the spot!',
        turn === 'home' ? 'rose' : 'sky',
        1.6,
      );
    }

    // Check FIFA early-clinch & sudden-death rules
    const hTaken = this.shootout.homeHistory.length;
    const aTaken = this.shootout.awayHistory.length;
    const hScore = this.shootout.homeScore;
    const aScore = this.shootout.awayScore;

    let finished = false;
    let winner: TeamSide | null = null;

    if (hTaken <= 5 && aTaken <= 5) {
      const hRem = 5 - hTaken;
      const aRem = 5 - aTaken;
      if (hScore > aScore + aRem) {
        finished = true;
        winner = 'home';
      } else if (aScore > hScore + hRem) {
        finished = true;
        winner = 'away';
      }
    } else if (hTaken === aTaken && hScore !== aScore) {
      finished = true;
      winner = hScore > aScore ? 'home' : 'away';
    }

    if (finished && winner) {
      this.shootout.finished = true;
      this.shootout.winner = winner;
      this.shootoutTimer = 2.4;
      this.audio.playWhistle('fulltime');
      this.audio.playGoalRoar(winner === 'home');
      this.showBanner(
        winner === 'home'
          ? ar
            ? 'فوز بركلات الترجيح!'
            : 'SHOOTOUT VICTORY!'
          : ar
            ? 'خسارة بركلات الترجيح'
            : 'SHOOTOUT DEFEAT',
        `${this.shootout.homeScore} - ${this.shootout.awayScore}`,
        winner === 'home' ? 'emerald' : 'rose',
        4.0,
      );
    }

    this.emitHud();
  }

  private updatePenaltyShootout(dt: number): void {
    if (!this.shootout) return;
    const gk = this.shootoutGk;

    if (this.shootout.phase === 'aiming') {
      this.shootoutTimer -= dt;
      // Allow GK subtle lateral readiness sway
      if (gk && this.shootout.turn === 'away') {
        const m = this.getHumanMoveDir();
        const steer = Math.abs(m.z) > 0.12 ? m.z : m.x;
        gk.pos.z = THREE.MathUtils.damp(gk.pos.z, steer * 1.1, 8, dt);
      }
      if (this.shootoutTimer <= 0) {
        this.fireShootoutKick(0.68 + Math.random() * 0.22);
      }
    } else if (this.shootout.phase === 'kicking') {
      this.shootoutTimer -= dt;

      // Update ball flight
      this.ballVel.y -= GRAVITY * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);
      if (this.ballPos.y <= BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        this.ballVel.y = -this.ballVel.y * 0.5;
      }
      this.ballMesh.position.copy(this.ballPos);
      this.ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
      this.resolveGoalpostCollisions();

      // Move diving GK
      if (gk) {
        gk.diveTimer = Math.max(0, gk.diveTimer - dt);
        gk.pos.z = THREE.MathUtils.clamp(
          gk.pos.z + gk.vel.z * dt,
          -GOAL_WIDTH * 0.5,
          GOAL_WIDTH * 0.5,
        );
        gk.vel.z *= Math.pow(0.18, dt);

        // Check GK Save!
        const distToBall = Math.hypot(gk.pos.x - this.ballPos.x, gk.pos.z - this.ballPos.z);
        if (!this.shootoutKickResolved && distToBall < 1.55 && this.ballPos.y < 2.65) {
          this.ballVel.x = -Math.abs(this.ballVel.x) * 0.45;
          this.ballVel.z += (Math.random() - 0.5) * 8;
          this.audio.playKick(0.8);
          this.resolveShootoutKick(false);
        }
      }

      // Check Goal!
      if (
        !this.shootoutKickResolved &&
        this.ballPos.x > HALF_L + BALL_RADIUS * 0.55 &&
        Math.abs(this.ballPos.z) < GOAL_WIDTH / 2 - 0.14 &&
        this.ballPos.y < GOAL_HEIGHT - 0.1
      ) {
        this.resolveShootoutKick(true);
      } else if (
        !this.shootoutKickResolved &&
        (this.ballPos.x > HALF_L + 2.5 || this.shootoutTimer <= 0)
      ) {
        this.resolveShootoutKick(false);
      }
    } else if (this.shootout.phase === 'result') {
      this.shootoutTimer -= dt;
      this.updateBallPhysics(dt, true);
      if (this.shootoutTimer <= 0) {
        if (this.shootout.finished) {
          this.phase = 'fulltime';
          if (!this.matchRecorded) {
            this.matchRecorded = true;
            this.onMatchComplete(
              this.homeClub,
              this.awayClub,
              { ...this.homeStats },
              { ...this.awayStats },
              this.difficulty,
              this.shootout.homeScore,
              this.shootout.awayScore,
              this.isKnockout,
            );
          }
          this.emitHud();
          return;
        }
        // Switch kicker turn
        if (this.shootout.turn === 'home') {
          this.shootout.turn = 'away';
        } else {
          this.shootout.turn = 'home';
          this.shootout.round++;
        }
        this.setupNextShootoutKick();
      }
    }

    this.updateCamera(dt);
    this.updateAllCharacterRigs(dt);
  }

  // ===================== KICKOFF & SET PIECES =====================

  private startKickoff(kickingTeam: TeamSide, title: string, subtitle: string): void {
    this.phase = 'kickoff';
    this.phaseTimer = 1.5;
    this.setPieceTeam = kickingTeam;
    this.positionForKickoff(kickingTeam);
    this.showBanner(title, subtitle, 'emerald', 2.2);
    this.audio.playWhistle('short');
    this.audio.playApplause();
    this.emitHud();
  }

  private positionForKickoff(kickingTeam: TeamSide): void {
    this.resetPossessionTracking();
    this.celebrationScorer = null;
    this.celebrationTeam = null;
    this.ballPos.set(0, BALL_RADIUS, 0);
    this.resetBallTrail();
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.ballOwner = null;
    this.kickLockTimer = 0;

    for (const p of this.players) {
      p.vel.set(0, 0, 0);
      p.tackleTimer = 0;
      p.skillTimer = 0;
      p.diveTimer = 0;
      p.stunTimer = 0;
      p.offsideFlag = false;

      if (p.sentOff) {
        p.pos.set(0, 0, -HALF_W - 14);
        p.rig.root.visible = false;
        continue;
      }
      p.rig.root.visible = true;

      const dir = this.getAttackDir(p.team);
      let x = -dir * Math.abs(p.homeAnchorX * 0.55 + 0.45) * (HALF_L * 0.72);
      let z = p.homeAnchorZ * HALF_W * 0.8;

      if (p.role === 'GK') {
        x = -dir * (HALF_L - 2.4);
        z = 0;
      } else if (p.role === 'ST') {
        if (p.team === kickingTeam) {
          x = -dir * 0.9;
          z = 0.35;
        } else {
          x = -dir * 10.5;
          z = 0;
        }
      } else if (p.role === 'LW') {
        x = -dir * 4.5;
        z = -11;
      } else if (p.role === 'CAM') {
        x = -dir * 9.5;
        z = 7.5;
      } else if (p.role === 'CM') {
        x = -dir * 15;
        z = -6;
      } else if (p.role === 'LB') {
        x = -dir * 26;
        z = -12;
      } else if (p.role === 'RB') {
        x = -dir * 26;
        z = 12;
      }

      p.pos.set(x, 0, z);
      p.facing = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      p.rig.root.position.copy(p.pos);
      p.rig.root.rotation.y = p.facing;
    }

    const homeST =
      this.players.find((p) => p.team === 'home' && !p.sentOff && p.role === 'ST') ||
      this.players.find((p) => p.team === 'home' && !p.sentOff && p.role !== 'GK') ||
      null;
    this.controlledPlayer = homeST;
    if (this.onlineRole === 'host') {
      this.remoteControlled =
        this.players.find((p) => p.team === 'away' && !p.sentOff && p.role === 'ST') ||
        this.players.find((p) => p.team === 'away' && !p.sentOff && p.role !== 'GK') ||
        null;
    }

    this.referee.pos.set(0, 0, -11);
    this.referee.facing = 0;
  }

  private showBanner(
    title: string,
    subtitle: string,
    accent: 'emerald' | 'amber' | 'rose' | 'sky',
    duration = 2.5,
  ): void {
    this.bannerTitle = title;
    this.bannerSubtitle = subtitle;
    this.bannerAccent = accent;
    this.bannerTimer = duration;
  }

  private getCurrentMatchMinute(): number {
    const base = this.half === 1 ? 0 : 45;
    const raw = (this.halfElapsedReal / this.halfRealSeconds) * 45;
    return Math.min(base + 45 + this.stoppageMinutes, Math.floor(base + raw));
  }

  private pushEvent(
    team: TeamSide,
    type: MatchEvent['type'],
    playerName: string,
    description: string,
  ): void {
    this.events.unshift({
      id: `${Date.now()}-${Math.random()}`,
      minute: Math.max(1, this.getCurrentMatchMinute()),
      team,
      type,
      playerName,
      description,
    });
    if (this.events.length > 24) this.events.pop();
  }

  private setupSetPiece(
    type: 'throw_in' | 'corner_kick' | 'goal_kick' | 'free_kick' | 'penalty_kick',
    awardedTo: TeamSide,
    spot: THREE.Vector3,
    title: string,
    subtitle: string,
    accent: 'emerald' | 'amber' | 'rose' | 'sky' = 'sky',
  ): void {
    this.phase = type;
    this.setPieceTeam = awardedTo;
    this.setPieceSpot.copy(spot);
    this.setPieceAutoTimer =
      awardedTo === 'away' && this.onlineRole !== 'host' ? 1.35 : 5.5;
    this.ballOwner = null;
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.chargingShot = false;
    this.shotPower = 0;
    this.resetPossessionTracking();

    const candidates = this.players.filter((p) => p.team === awardedTo && !p.sentOff);
    let taker: PlayerEntity | undefined;
    if (type === 'goal_kick') {
      taker = candidates.find((p) => p.role === 'GK') || candidates[0];
    } else if (type === 'penalty_kick') {
      taker =
        candidates.find((p) => p.role === 'ST') ||
        candidates.find((p) => p.role === 'CAM') ||
        candidates.find((p) => p.role !== 'GK');
    } else {
      const outfield = candidates.filter((p) => p.role !== 'GK');
      outfield.sort(
        (a, b) => a.pos.distanceToSquared(spot) - b.pos.distanceToSquared(spot),
      );
      taker = outfield[0] || candidates[0];
    }
    this.setPieceTaker = taker || null;

    const dir = this.getAttackDir(awardedTo);

    if (type === 'penalty_kick') {
      const penX = dir * (HALF_L - 10.6);
      this.setPieceSpot.set(penX, BALL_RADIUS, 0);
      this.ballPos.copy(this.setPieceSpot);

      const defTeam: TeamSide = awardedTo === 'home' ? 'away' : 'home';
      for (const p of this.players) {
        if (p.sentOff) continue;
        p.vel.set(0, 0, 0);
        p.offsideFlag = false;
        if (p === this.setPieceTaker) {
          p.pos.set(penX - dir * 2.2, 0, 0);
          p.facing = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
        } else if (p.team === defTeam && p.role === 'GK') {
          p.pos.set(dir * (HALF_L - 0.8), 0, 0);
          p.facing = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
        } else {
          const spreadIdx = this.players.indexOf(p);
          p.pos.set(
            dir * (HALF_L - PENALTY_BOX_DEPTH - 2.6 - (spreadIdx % 3) * 1.4),
            0,
            ((spreadIdx % 7) - 3) * 4.2,
          );
          p.facing = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
        }
      }
    } else {
      this.ballPos.set(spot.x, type === 'throw_in' ? 1.85 : BALL_RADIUS, spot.z);

      if (taker) {
        if (type === 'throw_in') {
          const zSign = spot.z >= 0 ? 1 : -1;
          taker.pos.set(spot.x, 0, zSign * (HALF_W + 0.55));
          taker.facing = zSign > 0 ? Math.PI : 0;
        } else {
          taker.pos.set(
            THREE.MathUtils.clamp(spot.x - dir * 1.15, -HALF_L + 0.5, HALF_L - 0.5),
            0,
            THREE.MathUtils.clamp(spot.z, -HALF_W + 0.5, HALF_W - 0.5),
          );
          taker.facing = Math.atan2(dir * HALF_L - spot.x, -spot.z);
        }
      }

      let wallCount = 0;
      for (const p of this.players) {
        if (p.sentOff || p === taker) continue;
        p.vel.set(0, 0, 0);
        p.offsideFlag = false;

        if (p.role === 'GK') {
          const gkDir = this.getAttackDir(p.team);
          p.pos.set(-gkDir * (HALF_L - 2.2), 0, 0);
          continue;
        }

        if (type === 'corner_kick') {
          const idx = this.players.indexOf(p);
          p.pos.set(
            dir * (HALF_L - (p.team === awardedTo ? 8.5 : 6.8) - (idx % 3) * 3.4),
            0,
            ((idx % 5) - 2) * 4.0,
          );
        } else if (type === 'free_kick' && p.team !== awardedTo && wallCount < 2) {
          const toGoalX = dir * HALF_L - spot.x;
          const toGoalZ = -spot.z;
          const len = Math.hypot(toGoalX, toGoalZ) || 1;
          const nx = toGoalX / len;
          const nz = toGoalZ / len;
          const offsetSide = wallCount === 0 ? -0.55 : 0.55;
          p.pos.set(
            THREE.MathUtils.clamp(spot.x + nx * 8.6 + -nz * offsetSide, -HALF_L + 3, HALF_L - 3),
            0,
            THREE.MathUtils.clamp(spot.z + nz * 8.6 + nx * offsetSide, -HALF_W + 2, HALF_W - 2),
          );
          p.facing = Math.atan2(-nx, -nz);
          wallCount++;
        } else {
          const dist = p.pos.distanceTo(spot);
          if (p.team !== awardedTo && dist < 8.5) {
            const pushDir = _v1.subVectors(p.pos, spot).setY(0);
            if (pushDir.lengthSq() < 0.01) pushDir.set(-dir, 0, 0.5);
            pushDir.normalize().multiplyScalar(9.0);
            p.pos.set(
              THREE.MathUtils.clamp(spot.x + pushDir.x, -HALF_L + 2, HALF_L - 2),
              0,
              THREE.MathUtils.clamp(spot.z + pushDir.z, -HALF_W + 2, HALF_W - 2),
            );
          }
        }
      }
    }

    if (awardedTo === 'home' && taker) {
      this.controlledPlayer = taker;
    }

    this.showBanner(title, subtitle, accent, 2.5);
    this.emitHud();
  }

  private executeSetPiece(
    taker: PlayerEntity,
    kind: 'pass' | 'lob' | 'shoot',
    power = 0.72,
  ): void {
    const type = this.phase;
    const dir = this.getAttackDir(taker.team);
    taker.kickTimer = 0.28;
    this.lastTouchTeam = taker.team;
    this.lastTouchPlayer = taker;
    this.kickLockTimer = 0.28;

    if (type === 'penalty_kick') {
      const aimZ =
        taker.team === 'home'
          ? this.getHumanMoveDir().z * (GOAL_WIDTH * 0.42)
          : (Math.random() > 0.5 ? 1 : -1) * (GOAL_WIDTH * 0.34);
      const targetX = dir * HALF_L;
      const dx = targetX - this.ballPos.x;
      const dz = aimZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const speed = 26 + power * 10;
      this.ballVel.set((dx / dist) * speed, 2.2 + power * 3.4, (dz / dist) * speed);
      this.ballPos.y = BALL_RADIUS + 0.05;
      this.audio.playKick(0.95);
      this.recordShot(taker.team, true);
    } else if (type === 'throw_in') {
      const target = this.findBestPassTarget(taker, this.getAimVector(taker));
      const tx = target ? target.pos.x : taker.pos.x + dir * 10;
      const tz = target ? target.pos.z : taker.pos.z * 0.35;
      const dx = tx - this.ballPos.x;
      const dz = tz - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const speed = Math.min(18, Math.max(10, dist * 0.95));
      this.ballPos.y = 1.9;
      this.ballVel.set((dx / dist) * speed, 4.2, (dz / dist) * speed);
      this.audio.playKick(0.42);
    } else if (type === 'corner_kick') {
      const targetX = dir * (HALF_L - 8.2);
      const targetZ = (Math.random() - 0.5) * 7.0;
      const dx = targetX - this.ballPos.x;
      const dz = targetZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const speed = 18.5 + power * 4;
      this.ballPos.y = BALL_RADIUS + 0.05;
      this.ballVel.set((dx / dist) * speed, 8.6, (dz / dist) * speed);
      this.ballSpin.set(0, (this.ballPos.z > 0 ? -1 : 1) * 6.5, 0);
      this.audio.playKick(0.85);
    } else if (type === 'goal_kick') {
      const targetZ = (Math.random() - 0.5) * 22;
      const speed = 24 + power * 5;
      this.ballPos.y = BALL_RADIUS + 0.05;
      this.ballVel.set(dir * speed * 0.95, 10.5, (targetZ / 30) * speed * 0.35);
      this.audio.playKick(0.92);
    } else {
      const distToGoal = Math.abs(dir * HALF_L - this.ballPos.x);
      if (kind === 'shoot' || (taker.team === 'away' && distToGoal < 30)) {
        const aimZ =
          taker.team === 'home'
            ? this.getHumanMoveDir().z * (GOAL_WIDTH * 0.38)
            : this.onlineRole === 'host'
              ? this.getRemoteMoveDir().z * (GOAL_WIDTH * 0.38)
              : (Math.random() - 0.5) * (GOAL_WIDTH * 0.7);
        const dx = dir * HALF_L - this.ballPos.x;
        const dz = aimZ - this.ballPos.z;
        const dist = Math.hypot(dx, dz) || 1;
        const speed = 24 + power * 10;
        this.ballPos.y = BALL_RADIUS + 0.05;
        this.ballVel.set((dx / dist) * speed, 6.2 + power * 2.5, (dz / dist) * speed);
        this.ballSpin.set(0, (dz > 0 ? -1 : 1) * 5.2, 0);
        this.audio.playKick(0.92);
        this.recordShot(taker.team, true);
      } else {
        this.performPass(taker, kind === 'lob');
      }
    }

    this.phase = 'playing';
    this.setPieceTeam = null;
    this.setPieceTaker = null;
    this.emitHud();
  }

  private recordShot(team: TeamSide, onTarget: boolean): void {
    const stats = team === 'home' ? this.homeStats : this.awayStats;
    stats.shots++;
    if (onTarget) stats.shotsOnTarget++;
  }

  // ===================== PASSING, SHOOTING & TACKLING =====================

  private getHumanMoveDir(): { x: number; z: number } {
    let ix = this.virtualInput.moveX;
    let iz = this.virtualInput.moveZ;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

    const len = Math.hypot(ix, iz);
    if (len > 1) {
      ix /= len;
      iz /= len;
    }

    if (this.cameraMode === 'behind' && this.phase !== 'penalty_shootout') {
      const dir = this.getAttackDir(this.controlledPlayer?.team ?? 'home');
      return {
        x: -iz * dir,
        z: ix * dir,
      };
    }

    return { x: ix, z: iz };
  }

  private getAimVector(p: PlayerEntity): THREE.Vector3 {
    if (this.onlineRole === 'host' && p === this.remoteControlled) {
      const m = this.getRemoteMoveDir();
      if (Math.hypot(m.x, m.z) > 0.1) {
        return _v2.set(m.x, 0, m.z).normalize();
      }
    }
    if (p.team === 'home' && p === this.controlledPlayer) {
      const m = this.getHumanMoveDir();
      if (Math.hypot(m.x, m.z) > 0.1) {
        return _v2.set(m.x, 0, m.z).normalize();
      }
    }
    return _v2.set(Math.sin(p.facing), 0, Math.cos(p.facing)).normalize();
  }

  private getPassAim(p: PlayerEntity): THREE.Vector3 {
    if (this.onlineRole === 'host' && p === this.remoteControlled) {
      const m = this.getRemoteMoveDir();
      if (Math.hypot(m.x, m.z) > 0.1) return _v2.set(m.x, 0, m.z).normalize();
    }
    if (p.team === 'home' && p === this.controlledPlayer) {
      const m = this.getHumanMoveDir();
      if (Math.hypot(m.x, m.z) > 0.1) return _v2.set(m.x, 0, m.z).normalize();
    }
    const dir = this.getAttackDir(p.team);
    return _v2.set(dir, 0, -p.pos.z * 0.012).normalize();
  }

  private findBestPassTarget(passer: PlayerEntity, aimDir: THREE.Vector3): PlayerEntity | null {
    let best: PlayerEntity | null = null;
    let bestScore = -Infinity;

    for (const mate of this.players) {
      if (mate.team !== passer.team || mate === passer || mate.sentOff) continue;
      const dx = mate.pos.x - passer.pos.x;
      const dz = mate.pos.z - passer.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2 || dist > 48) continue;

      const dot = (dx * aimDir.x + dz * aimDir.z) / dist;
      if (dot < -0.25) continue;

      const score = dot * 4.2 - dist * 0.02 + (mate.role === 'GK' ? -0.9 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  private evaluateOffsideOnPass(passer: PlayerEntity): void {
    const dir = this.getAttackDir(passer.team);
    const opponents = this.players.filter((p) => p.team !== passer.team && !p.sentOff);
    if (opponents.length < 2) return;

    const oppCoords = opponents.map((o) => o.pos.x * dir).sort((a, b) => b - a);
    const secondLastDefCoord = oppCoords[1];
    const ballCoord = this.ballPos.x * dir;
    const offsideLine = Math.max(0, ballCoord, secondLastDefCoord);

    for (const mate of this.players) {
      if (mate.team !== passer.team || mate === passer || mate.sentOff) {
        mate.offsideFlag = false;
        continue;
      }
      const mateCoord = mate.pos.x * dir;
      mate.offsideFlag = mateCoord > offsideLine + 0.45;
    }
  }

  private performPass(
    passer: PlayerEntity,
    lofted: boolean,
    forcedTarget: PlayerEntity | null = null,
  ): void {
    const target = forcedTarget ?? this.findBestPassTarget(passer, this.getPassAim(passer));
    this.evaluateOffsideOnPass(passer);
    const dir = this.getAttackDir(passer.team);

    const passPrecisionBoost = 1 + (passer.passing - 80) * 0.006;
    let dx: number = dir;
    let dz = 0;
    let speed = (lofted ? 19 : 20.5) * passPrecisionBoost;
    let dist = 14;

    if (target) {
      // Lead the receiver by the ball's real travel time (two iterations),
      // with extra through-ball lead when he is already running forward,
      // so the pass arrives in stride instead of behind him.
      let leadX = target.pos.x;
      let leadZ = target.pos.z;
      for (let i = 0; i < 2; i++) {
        dist = Math.hypot(leadX - passer.pos.x, leadZ - passer.pos.z) || 1;
        speed = THREE.MathUtils.clamp(
          (dist * (lofted ? 1.02 : 1.3) + 6) * passPrecisionBoost,
          15,
          lofted ? 30 : 34,
        );
        const travel = dist / Math.max(9, speed * 0.72);
        const through = target.vel.x * dir > 2.2 ? 1.35 : 0;
        leadX = target.pos.x + target.vel.x * travel * 0.85 + dir * through;
        leadZ = target.pos.z + target.vel.z * travel * 0.85;
      }
      dist = Math.hypot(leadX - passer.pos.x, leadZ - passer.pos.z) || 1;
      dx = (leadX - passer.pos.x) / dist;
      dz = (leadZ - passer.pos.z) / dist;
      passer.facing = Math.atan2(dx, dz);

      if (passer.team === 'home' && target.role !== 'GK') {
        this.controlledPlayer = target;
      }
      if (
        this.onlineRole === 'host' &&
        passer.team === 'away' &&
        target.role !== 'GK'
      ) {
        this.remoteControlled = target;
      }
    } else {
      const aim = this.getPassAim(passer);
      dx = aim.x;
      dz = aim.z;
      passer.facing = Math.atan2(dx, dz);
    }

    this.ballOwner = null;
    this.lastTouchTeam = passer.team;
    this.lastTouchPlayer = passer;
    this.intendedReceiver = target;
    this.passFlightTimer = 2.4;
    this.kickLockTimer = 0.22;
    passer.kickTimer = lofted ? 0.3 : 0.26;

    this.ballPos.set(
      passer.pos.x + dx * 0.72,
      BALL_RADIUS + 0.04,
      passer.pos.z + dz * 0.72,
    );
    // Loft height scales with distance: short chips stay low, long switches rise.
    const lift = lofted ? THREE.MathUtils.clamp(4.6 + dist * 0.24, 6, 11.5) : 0.35;
    this.ballVel.set(dx * speed, lift, dz * speed);
    this.ballSpin.set(-dz * 3, 0, dx * 3);
    this.ballTrailMat.color.set(lofted ? '#bae6fd' : '#f8fafc');
    this.resetBallTrail();

    const stats = passer.team === 'home' ? this.homeStats : this.awayStats;
    stats.passesCompleted++;
    // Sound + haptics scale with the actual pass weight.
    this.audio.playKick(THREE.MathUtils.clamp(0.34 + speed / 46, 0.4, 1));
    if (passer.team === 'home') {
      this.vibrate(lofted ? 18 : 11);
      this.kickShake = Math.max(this.kickShake, lofted ? 0.045 : 0.025);
    }
    if (Math.random() < 0.22) {
      this.commentator.announce('pass_play', { player: this.pName(passer) });
    }
  }

  private performShot(shooter: PlayerEntity, power: number): void {
    const dir = this.getAttackDir(shooter.team);
    const goalX = dir * HALF_L;
    this.evaluateOffsideOnPass(shooter);
    const gk = this.players.find(
      (pl) => pl.team !== shooter.team && pl.role === 'GK' && !pl.sentOff,
    );

    let aimZ: number;
    let stickShotDir: { x: number; z: number } | null = null;
    if (
      shooter.team === 'home' ||
      (this.onlineRole === 'host' && shooter === this.remoteControlled)
    ) {
      const m =
        shooter.team === 'home' ? this.getHumanMoveDir() : this.getRemoteMoveDir();
      const mLen = Math.hypot(m.x, m.z);
      if (mLen > 0.1) {
        // Shoot where the stick points: project its ray onto the goal
        // line when it points goalward (wide aim can miss wide), and
        // strike along the stick itself when it points sideways/back
        // (clearance), instead of always blasting at goal.
        const ux = m.x / mLen;
        const uz = m.z / mLen;
        if (ux * dir > 0.25) {
          const t = (goalX - shooter.pos.x) / ux;
          aimZ = THREE.MathUtils.clamp(
            shooter.pos.z + uz * t,
            -GOAL_WIDTH * 0.85,
            GOAL_WIDTH * 0.85,
          );
        } else {
          stickShotDir = { x: ux, z: uz };
          aimZ = shooter.pos.z + uz * 20;
        }
      } else {
        // No stick aim: pick the far corner away from the keeper instead of
        // blasting straight at him.
        const farSide = gk && gk.pos.z > 0 ? -1 : 1;
        const aiJitter =
          shooter === this.controlledPlayer || shooter === this.remoteControlled
            ? 0
            : 1.3;
        aimZ =
          farSide * GOAL_WIDTH * 0.34 + (Math.random() - 0.5) * 2 * aiJitter;
      }
    } else {
      // AI aims at the far corner too; difficulty only shrinks the error.
      const farSide = gk && gk.pos.z > 0 ? -1 : 1;
      const jitter =
        this.difficulty === 'hard' ? 0.9 : this.difficulty === 'medium' ? 1.6 : 2.2;
      aimZ = farSide * GOAL_WIDTH * 0.33 + (Math.random() - 0.5) * 2 * jitter;
    }

    const dx = stickShotDir ? stickShotDir.x * 20 : goalX - shooter.pos.x;
    const dz = stickShotDir ? stickShotDir.z * 20 : aimZ - shooter.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;

    const staminaPenalty = shooter.stamina < 25 ? 0.07 : 0.02;
    const skillFactor = Math.max(0.005, (100 - shooter.shooting) * 0.002);
    // Overcharging is a real trade-off: past ~88% the spread grows fast.
    const overcharge = Math.max(0, power - 0.88) * 0.55;
    const spread =
      (Math.random() - 0.5) * (staminaPenalty + skillFactor + overcharge);

    const finalDx = nx - nz * spread;
    const finalDz = nz + nx * spread;
    const powerBonus = 1 + Math.max(0, shooter.shooting - 80) * 0.008;
    const speed = (23 + power * 17.5) * powerBonus;
    // Low power = driven and flat; full power rises steeply (sky risk).
    const lift = 1.1 + Math.pow(power, 1.7) * 6.6;

    const wasOwner = this.ballOwner === shooter;
    this.ballOwner = null;
    this.lastTouchTeam = shooter.team;
    this.lastTouchPlayer = shooter;
    this.intendedReceiver = null;
    this.passFlightTimer = 0;
    this.kickLockTimer = 0.28;
    shooter.kickTimer = 0.3;
    shooter.facing = Math.atan2(finalDx, finalDz);
    if (wasOwner) {
      // Follow-through step into the strike.
      shooter.vel.x += finalDx * (1.4 + power * 2.2);
      shooter.vel.z += finalDz * (1.4 + power * 2.2);
    }

    this.ballPos.set(
      shooter.pos.x + finalDx * 0.75,
      BALL_RADIUS + 0.06,
      shooter.pos.z + finalDz * 0.75,
    );
    this.ballVel.set(finalDx * speed, lift, finalDz * speed);
    this.ballSpin.set(-finalDz * 6, (aimZ > 0 ? -1 : 1) * (3 + power * 4), finalDx * 6);
    this.ballTrailMat.color.set('#fbbf24');
    this.resetBallTrail();

    const onTarget = Math.abs(aimZ) < GOAL_WIDTH * 0.52 && lift < 7.4;
    this.recordShot(shooter.team, onTarget);
    this.audio.playKick(0.62 + power * 0.38);
    this.kickShake = Math.max(
      this.kickShake,
      shooter.team === 'home' ? 0.05 + power * 0.16 : 0.035 + power * 0.05,
    );
    this.fovKick = Math.max(this.fovKick, power * 2.4);
    if (shooter.team === 'home') this.vibrate(Math.round(22 + power * 34));

    if (dist < 30) {
      this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.4);
      this.audio.playCrowdSurge(this.crowdExcitement);
      this.commentator.announce('danger', { player: this.pName(shooter) });
    }
  }

  private performSlideTackle(tackler: PlayerEntity): void {
    if (tackler.tackleTimer > 0 || tackler.tackleCooldown > 0 || tackler.sentOff) return;
    tackler.tackleTimer = this.weather === 'rain' ? 0.5 : this.weather === 'snow' ? 0.54 : 0.42;
    tackler.tackleCooldown = 1.25;
    const lungeSpeed = this.weather === 'rain' ? 16.2 : 14.5;
    tackler.vel.set(Math.sin(tackler.facing) * lungeSpeed, 0, Math.cos(tackler.facing) * lungeSpeed);
  }

  private checkTackleCollisions(tackler: PlayerEntity): void {
    if (tackler.tackleTimer <= 0 || this.phase !== 'playing') return;

    const ballDist = Math.hypot(
      tackler.pos.x - this.ballPos.x,
      tackler.pos.z - this.ballPos.z,
    );
    if (ballDist < 1.25 && this.ballPos.y < 0.9) {
      if (this.ballOwner && this.ballOwner.team !== tackler.team) {
        // Skill-move roulette dodges clean tackles!
        if (this.ballOwner.skillTimer > 0) return;
        this.ballOwner.stunTimer = 0.55;
      }
      this.ballOwner = null;
      this.intendedReceiver = null;
      this.passFlightTimer = 0;
      this.lastTouchTeam = tackler.team;
      this.lastTouchPlayer = tackler;
      this.kickLockTimer = 0.22;
      this.ballVel.set(
        Math.sin(tackler.facing) * 13.5,
        1.4,
        Math.cos(tackler.facing) * 13.5,
      );
      this.audio.playKick(0.65);
      tackler.tackleTimer = 0.05;
      return;
    }

    if (this.ballOwner && this.ballOwner.team !== tackler.team) {
      const victim = this.ballOwner;
      if (victim.skillTimer > 0) return;
      const oppDist = Math.hypot(tackler.pos.x - victim.pos.x, tackler.pos.z - victim.pos.z);
      if (oppDist < 1.05 && ballDist > 0.95) {
        this.triggerFoul(tackler, victim);
      }
    }
  }

  private triggerFoul(fouler: PlayerEntity, victim: PlayerEntity): void {
    const awardedTeam = victim.team;
    const foulStats = fouler.team === 'home' ? this.homeStats : this.awayStats;
    foulStats.fouls++;

    const foulerDefendGoalX = -this.getAttackDir(fouler.team) * HALF_L;
    const inPenaltyBox =
      Math.abs(victim.pos.x - foulerDefendGoalX) < PENALTY_BOX_DEPTH &&
      Math.abs(victim.pos.z) < PENALTY_BOX_HALF_W;

    const fromBehind = Math.cos(fouler.facing - victim.facing) > 0.45;
    const cardChance = inPenaltyBox ? 0.72 : fromBehind ? 0.65 : 0.35;
    let cardIssued: 'yellow' | 'red' | null = null;

    const ar = this.language === 'ar';
    const foulerName = this.pName(fouler);
    const victimName = this.pName(victim);
    const awardedClubName = this.cName(awardedTeam);

    if (Math.random() < cardChance) {
      fouler.yellowCards++;
      if (fouler.yellowCards >= 2) {
        cardIssued = 'red';
        fouler.sentOff = true;
        foulStats.redCards++;
        this.pushEvent(
          fouler.team,
          'red_card',
          foulerName,
          ar ? `بطاقة حمراء وطرد للاعب ${foulerName}!` : `Red card! ${foulerName} is sent off!`,
        );
      } else {
        cardIssued = 'yellow';
        foulStats.yellowCards++;
        this.pushEvent(
          fouler.team,
          'yellow_card',
          foulerName,
          ar
            ? `بطاقة صفراء للاعب ${foulerName} بعد تدخل عنيف`
            : `Yellow card shown to ${foulerName}`,
        );
      }
    } else {
      this.pushEvent(
        fouler.team,
        'foul',
        foulerName,
        ar ? `خطأ ارتكبه ${foulerName}` : `Foul committed by ${foulerName}`,
      );
    }

    this.audio.playWhistle('foul');
    this.audio.playCrowdBoo();
    this.referee.cardColor = cardIssued;
    this.referee.cardTimer = cardIssued ? 2.8 : 0;

    if (inPenaltyBox) {
      this.pushEvent(
        awardedTeam,
        'penalty',
        victimName,
        ar ? `ركلة جزاء لصالح ${awardedClubName}!` : `Penalty kick awarded to ${awardedClubName}!`,
      );
      this.crowdExcitement = 0.95;
      this.commentator.announce('penalty', { player: foulerName, team: awardedClubName });
      this.setupSetPiece(
        'penalty_kick',
        awardedTeam,
        victim.pos.clone(),
        ar ? 'ركلة جزاء!' : 'PENALTY KICK!',
        ar ? `ركلة جزاء من نقطة 11 متر ضد ${foulerName}` : `11m Penalty Kick — foul by ${foulerName}`,
        'rose',
      );
    } else {
      this.commentator.announce(
        cardIssued === 'red' ? 'red_card' : cardIssued === 'yellow' ? 'yellow_card' : 'foul',
        { player: foulerName, team: awardedClubName },
      );
      this.setupSetPiece(
        'free_kick',
        awardedTeam,
        victim.pos.clone(),
        cardIssued === 'red'
          ? ar
            ? 'بطاقة حمراء وركلة حرة!'
            : 'RED CARD & Free Kick!'
          : cardIssued === 'yellow'
            ? ar
              ? 'بطاقة صفراء وركلة حرة'
              : 'Yellow Card & Free Kick'
            : ar
              ? 'خطأ وركلة حرة'
              : 'Foul & Free Kick',
        ar
          ? `مخالفة من ${foulerName} لصالح ${awardedClubName}`
          : `Foul by ${foulerName} — Free kick to ${awardedClubName}`,
        cardIssued === 'red' ? 'rose' : 'amber',
      );
    }
  }

  // ===================== SLOW-MOTION REPLAY CAPTURE & PLAYBACK =====================

  private recordReplaySample(dt: number): void {
    this.replaySampleAccum += dt;
    if (this.replaySampleAccum < 0.033) return;
    this.replaySampleAccum = 0;

    this.replayFrames.push({
      ballX: this.ballPos.x,
      ballY: this.ballPos.y,
      ballZ: this.ballPos.z,
      ballRotX: this.ballMesh.rotation.x,
      ballRotZ: this.ballMesh.rotation.z,
      ballSpeed: this.ballOwner ? 0 : this.ballVel.length(),
      players: this.players.map((p) => ({
        x: p.pos.x,
        z: p.pos.z,
        facing: p.facing,
        speed: Math.hypot(p.vel.x, p.vel.z),
        stride: p.stridePhase,
        kick: p.kickTimer,
        tackle: p.tackleTimer,
        skill: p.skillTimer,
        diveDir: p.diveDir,
        diveTimer: p.diveTimer,
      })),
    });

    if (this.replayFrames.length > 110) {
      this.replayFrames.shift();
    }
  }

  /**
   * Trim the buffer to the build-up + strike, then play it twice:
   * angle 1 a side dolly at 0.63x, angle 2 low behind the goal at 0.45x
   * from just before the strike. Automatic; skip still exits both.
   */
  private prepareGoalReplay(): void {
    let shotIdx = -1;
    for (let i = this.replayFrames.length - 1; i >= 0; i--) {
      if (this.replayFrames[i].ballSpeed > 17) {
        shotIdx = i;
        break;
      }
    }
    if (shotIdx < 0) shotIdx = Math.max(0, this.replayFrames.length - 18);
    const start = Math.max(0, shotIdx - 34);
    this.replayFrames = this.replayFrames.slice(start).slice(-82);
    this.replayShotIndex = Math.max(0, shotIdx - start);
    this.replayPass = 0;
    this.replayPlaybackIndex = 0;
    this.resetBallTrail();
  }

  private updateGoalReplay(dt: number): void {
    const rate = this.replayPass === 0 ? 19 : 13.5; // of the 30fps buffer
    this.replayPlaybackIndex += dt * rate;
    const idx = Math.floor(this.replayPlaybackIndex);
    if (idx >= this.replayFrames.length - 1) {
      if (this.replayPass === 0 && this.replayFrames.length >= 20) {
        this.replayPass = 1;
        this.replayPlaybackIndex = Math.max(0, this.replayShotIndex - 9);
        this.resetBallTrail();
        this.audio.playApplause();
        this.emitHud();
        return;
      }
      this.finishGoalReplayAndKickoff();
      return;
    }

    const fA = this.replayFrames[idx];
    const fB = this.replayFrames[Math.min(this.replayFrames.length - 1, idx + 1)];
    const alpha = this.replayPlaybackIndex - idx;

    this.ballPos.set(
      THREE.MathUtils.lerp(fA.ballX, fB.ballX, alpha),
      THREE.MathUtils.lerp(fA.ballY, fB.ballY, alpha),
      THREE.MathUtils.lerp(fA.ballZ, fB.ballZ, alpha),
    );
    // Playback velocity (for the ball trail) at this angle's slow rate.
    this.ballVel.set(
      (fB.ballX - fA.ballX) * rate,
      (fB.ballY - fA.ballY) * rate,
      (fB.ballZ - fA.ballZ) * rate,
    );
    this.ballMesh.position.copy(this.ballPos);
    this.ballMesh.rotation.x = THREE.MathUtils.lerp(fA.ballRotX, fB.ballRotX, alpha);
    this.ballMesh.rotation.z = THREE.MathUtils.lerp(fA.ballRotZ, fB.ballRotZ, alpha);
    this.ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
    this.updateBallTrail(dt);

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const pa = fA.players[i];
      const pb = fB.players[i];
      if (!pa || !pb || p.sentOff) continue;

      p.rig.root.position.set(
        THREE.MathUtils.lerp(pa.x, pb.x, alpha),
        0,
        THREE.MathUtils.lerp(pa.z, pb.z, alpha),
      );
      p.rig.root.rotation.y = pa.facing;
      if (p.rig.indicatorRing) p.rig.indicatorRing.visible = false;
      if (p.rig.powerArc) p.rig.powerArc.visible = false;

      animateCharacterRig(p.rig, {
        speed: pa.speed,
        phase: pa.stride,
        kickTimer: pa.kick,
        tackleTimer: pa.tackle,
        skillTimer: pa.skill,
        diveDir: pa.diveDir,
        diveTimer: pa.diveTimer,
        celebrating: false,
        throwInPose: false,
        elapsed: this.elapsed * (this.replayPass === 0 ? 0.63 : 0.45),
      });
    }

    const goalSide = this.replayGoalX > 0 ? 1 : -1;
    if (this.replayPass === 0) {
      // Angle 1: broadcast-side dolly tracking the move into the strike.
      const progress = idx / Math.max(1, this.replayFrames.length);
      _camDesiredPos.set(
        this.ballPos.x - goalSide * 6.5,
        8.2 - progress * 2.4,
        20.5,
      );
      _camDesiredLook.set(this.ballPos.x, Math.max(0.8, this.ballPos.y), this.ballPos.z);
    } else {
      // Angle 2: low behind the goal, watching the strike come at the net.
      const sideSign = this.ballPos.z >= 0 ? -1 : 1;
      _camDesiredPos.set(
        this.replayGoalX + goalSide * 8.5,
        3.4,
        sideSign * 8.5,
      );
      _camDesiredLook.set(this.ballPos.x, Math.max(0.9, this.ballPos.y), this.ballPos.z);
    }
    // First frames of each angle snap-cut like a broadcast replay.
    const cutIn =
      this.replayPlaybackIndex -
        (this.replayPass === 0 ? 0 : Math.max(0, this.replayShotIndex - 9)) <
      1.5;
    if (cutIn) {
      this.camera.position.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
    } else {
      this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-6 * dt));
      _camCurrentLook.lerp(_camDesiredLook, 1 - Math.exp(-9 * dt));
    }
    this.camera.lookAt(_camCurrentLook);
    this.applyCameraKick(dt);
  }

  private finishGoalReplayAndKickoff(): void {
    this.replayFrames = [];
    this.replayPass = 0;
    this.celebrationScorer = null;
    this.celebrationTeam = null;
    const concedingTeam: TeamSide = this.lastTouchTeam === 'home' ? 'away' : 'home';
    const concedingName = this.cName(concedingTeam);
    this.startKickoff(
      concedingTeam,
      this.language === 'ar' ? 'استئناف اللعب' : 'Play Resumes',
      this.language === 'ar'
        ? `ركلة بداية لصالح ${concedingName}`
        : `Kick-off for ${concedingName}`,
    );
  }

  // ===================== MAIN SIMULATION STEP =====================

  private updateSimulation(dt: number): void {
    this.elapsed += dt;
    const rippleDecay = this.phase === 'goal_celebration' ? 0.5 : 1.4;
    this.leftNetRipple = Math.max(0, this.leftNetRipple - dt * rippleDecay);
    this.rightNetRipple = Math.max(0, this.rightNetRipple - dt * rippleDecay);
    this.updateConfetti(dt);
    this.crowdExcitement = THREE.MathUtils.damp(this.crowdExcitement, 0.24, 0.9, dt);
    this.audio.setCrowdExcitement(this.crowdExcitement);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0 && this.phase === 'playing') {
        this.bannerTitle = null;
        this.bannerSubtitle = null;
      }
    }

    if (this.referee.cardTimer > 0) {
      this.referee.cardTimer -= dt;
      if (this.referee.cardTimer <= 0) this.referee.cardColor = null;
    }

    this.stadium.updateDynamicElements(
      this.elapsed,
      dt,
      this.crowdExcitement,
      this.leftNetRipple,
      this.rightNetRipple,
    );

    if (this.phase === 'menu') {
      this.updateMenuShowcaseCamera(dt);
      this.updateAllCharacterRigs(dt);
      return;
    }

    if (this.onlineRole === 'guest') {
      if (!this.isPaused) this.updateReplica(dt);
      return;
    }

    if (this.isPaused) {
      return;
    }

    if (this.chargingShot) {
      this.shotPower = Math.min(1, this.shotPower + dt * 1.25);
    }
    if (this.onlineRole === 'host' && this.remoteChargingShot) {
      this.remoteShotPower = Math.min(1, this.remoteShotPower + dt * 1.25);
    }

    if (this.phase === 'penalty_shootout') {
      this.updatePenaltyShootout(dt);
      return;
    }

    if (this.phase === 'goal_replay') {
      this.updateGoalReplay(dt);
      return;
    }

    // Match Clock during live play
    if (this.phase === 'playing') {
      this.halfElapsedReal += dt;
      const totalHalfWithStoppage =
        this.halfRealSeconds + (this.stoppageMinutes / 45) * this.halfRealSeconds;

      if (this.halfElapsedReal >= totalHalfWithStoppage) {
        if (this.half === 1) {
          this.phase = 'halftime';
          this.audio.playWhistle('fulltime');
          this.audio.playApplause();
          this.showBanner(
            this.language === 'ar' ? 'نهاية الشوط الأول' : 'Half-Time',
            this.language === 'ar' ? 'استراحة قصيرة وتبديل الملاعب' : 'Short break — ends swap next',
            'sky',
            5,
          );
          this.commentator.announce('halftime', {
            homeGoals: this.homeStats.goals,
            awayGoals: this.awayStats.goals,
          });
          this.emitHud();
          return;
        } else {
          this.phase = 'fulltime';
          this.audio.playWhistle('fulltime');
          this.audio.playApplause();
          const isKnockoutDraw = this.isKnockout && this.homeStats.goals === this.awayStats.goals;
          this.showBanner(
            isKnockoutDraw
              ? this.language === 'ar'
                ? 'تعادل! إلى ركلات الترجيح!'
                : 'DRAW! PENALTY SHOOTOUT!'
              : this.language === 'ar'
                ? 'صافرة النهاية!'
                : 'Full-Time!',
            isKnockoutDraw
              ? this.language === 'ar'
                ? 'ركلات الترجيح ستحسم المتأهل في البطولة'
                : 'Spot-kicks will decide the knockout winner'
              : this.language === 'ar'
                ? 'انتهت المباراة'
                : 'Match Complete',
            isKnockoutDraw ? 'amber' : 'emerald',
            10,
          );
          this.commentator.announce('fulltime', {
            homeGoals: this.homeStats.goals,
            awayGoals: this.awayStats.goals,
          });
          // Only record match immediately if NOT a tied knockout waiting for shootout!
          if (!this.matchRecorded && !isKnockoutDraw) {
            this.matchRecorded = true;
            this.onMatchComplete(
              this.homeClub,
              this.awayClub,
              { ...this.homeStats },
              { ...this.awayStats },
              this.difficulty,
              undefined,
              undefined,
              this.isKnockout,
            );
          }
          this.emitHud();
          return;
        }
      }
    }

    if (this.phase === 'kickoff') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        const kicker = this.players.find(
          (p) => p.team === this.setPieceTeam && !p.sentOff && p.role === 'ST',
        );
        if (kicker) {
          this.ballOwner = kicker;
          this.lastTouchTeam = kicker.team;
          this.lastTouchPlayer = kicker;
        }
        this.setPieceTeam = null;
      }
      this.updateCamera(dt);
      this.updateAllCharacterRigs(dt);
      return;
    }

    if (this.phase === 'goal_celebration') {
      this.phaseTimer -= dt;
      this.crowdExcitement = 1;
      this.updateGoalCelebration(dt);
      this.updateBallPhysics(dt, true);
      this.updateCamera(dt);
      this.updateAllCharacterRigs(dt);
      if (this.phaseTimer <= 0) {
        if (this.replayFrames.length >= 16) {
          this.prepareGoalReplay();
          this.phase = 'goal_replay';
          this.bannerTitle = null;
          this.bannerSubtitle = null;
          this.commentator.announce('replay');
          this.emitHud();
        } else {
          this.finishGoalReplayAndKickoff();
        }
      }
      return;
    }

    if (
      this.phase === 'throw_in' ||
      this.phase === 'corner_kick' ||
      this.phase === 'goal_kick' ||
      this.phase === 'free_kick' ||
      this.phase === 'penalty_kick'
    ) {
      this.setPieceAutoTimer -= dt;
      if (this.setPieceAutoTimer <= 0 && this.setPieceTaker) {
        this.executeSetPiece(
          this.setPieceTaker,
          this.phase === 'penalty_kick' ? 'shoot' : 'pass',
          0.74,
        );
      }
      this.ballMesh.position.copy(this.ballPos);
      this.ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
      this.updateCamera(dt);
      this.updateAllCharacterRigs(dt);
      return;
    }

    if (this.phase === 'halftime' || this.phase === 'fulltime') {
      this.updateCamera(dt);
      this.updateAllCharacterRigs(dt);
      return;
    }

    // LIVE OPEN PLAY
    this.kickLockTimer = Math.max(0, this.kickLockTimer - dt);
    this.passFlightTimer = Math.max(0, this.passFlightTimer - dt);
    if (this.passFlightTimer <= 0) this.intendedReceiver = null;
    this.updatePossessionTracking(dt);

    if (this.ballOwner) {
      if (this.ballOwner.team === 'home') this.homeStats.possessionTicks++;
      else this.awayStats.possessionTicks++;
    }

    const dangerRatio = Math.max(0, (Math.abs(this.ballPos.x) - 24) / (HALF_L - 24));
    if (dangerRatio > 0.25) {
      this.crowdExcitement = Math.max(this.crowdExcitement, 0.35 + dangerRatio * 0.45);
    }

    this.updatePlayers(dt);
    this.updateReferee(dt);
    this.updateBallPhysics(dt, false);
    this.recordReplaySample(dt);
    this.updateCamera(dt);
    this.updateAllCharacterRigs(dt);
  }

  private resetPossessionTracking(): void {
    this.aiOwnerId = null;
    this.aiHoldTime = 0;
    this.aiDecisionTimer = 0;
    this.possessionTeam = null;
    this.possessionTime = 0;
    this.intendedReceiver = null;
    this.passFlightTimer = 0;
  }

  /**
   * Team-level possession clock. Individual caps stop one player hogging;
   * this stops a whole team circulating sideways forever: a long spell
   * without territorial progress forces a forward pass or a shot.
   */
  private updatePossessionTracking(dt: number): void {
    const owner = this.ballOwner;
    if (owner) {
      const progress = owner.pos.x * this.getAttackDir(owner.team);
      if (this.possessionTeam !== owner.team) {
        this.possessionTeam = owner.team;
        this.possessionTime = 0;
        this.possessionStartProgress = progress;
        this.possessionBestProgress = progress;
      } else {
        this.possessionTime += dt;
        this.possessionBestProgress = Math.max(this.possessionBestProgress, progress);
      }
    } else if (this.possessionTeam && this.lastTouchTeam === this.possessionTeam) {
      // Pass in flight: the spell continues, at half rate.
      this.possessionTime += dt * 0.5;
    } else {
      this.possessionTeam = null;
      this.possessionTime = 0;
    }
  }

  /** Closest opponent distance to the segment (x1,z1)->(x2,z2): lane openness. */
  private laneClearance(
    team: TeamSide,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
  ): number {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz || 1;
    let best = Infinity;
    for (const opp of this.players) {
      if (opp.team === team || opp.sentOff) continue;
      const t = THREE.MathUtils.clamp(
        ((opp.pos.x - x1) * dx + (opp.pos.z - z1) * dz) / lenSq,
        0,
        1,
      );
      const d = Math.hypot(opp.pos.x - (x1 + dx * t), opp.pos.z - (z1 + dz * t));
      if (d < best) best = d;
    }
    return best;
  }

  private nearestOpponent(p: PlayerEntity): { dist: number; opp: PlayerEntity | null } {
    let dist = Infinity;
    let opp: PlayerEntity | null = null;
    for (const o of this.players) {
      if (o.team === p.team || o.sentOff) continue;
      const d = o.pos.distanceTo(p.pos);
      if (d < dist) {
        dist = d;
        opp = o;
      }
    }
    return { dist, opp };
  }

  /**
   * Best pass by value, not by aim cone: forward progress, receiver openness,
   * lane clearance and role. Backward balls are heavily taxed unless the
   * carrier is being pressed off it, and the keeper is a last resort.
   */
  private chooseAiPass(
    passer: PlayerEntity,
    forceForward: boolean,
  ): { mate: PlayerEntity; score: number; lofted: boolean } | null {
    const dir = this.getAttackDir(passer.team);
    const pressure = this.nearestOpponent(passer).dist;
    let best: { mate: PlayerEntity; score: number; lofted: boolean } | null = null;

    for (const mate of this.players) {
      if (mate.team !== passer.team || mate === passer || mate.sentOff) continue;
      const dist = mate.pos.distanceTo(passer.pos);
      if (dist < 2.6 || dist > 47) continue;
      const forward = (mate.pos.x - passer.pos.x) * dir;
      const mateProgress = mate.pos.x * dir;
      const openness = Math.min(9, this.nearestOpponent(mate).dist);
      const lane = Math.min(
        6,
        this.laneClearance(passer.team, passer.pos.x, passer.pos.z, mate.pos.x, mate.pos.z),
      );
      const roleBonus =
        mate.role === 'ST' || mate.role === 'LW'
          ? 0.75
          : mate.role === 'CAM'
            ? 0.55
            : mate.role === 'GK'
              ? -2.6
              : mate.role === 'CM'
                ? 0.15
                : -0.15;
      let score =
        forward * (forceForward ? 0.3 : 0.17) +
        openness * 0.3 +
        lane * 0.45 -
        dist * 0.045 +
        roleBonus +
        (mateProgress > 16 ? 0.85 : 0);
      if (forward < -4) score -= pressure < 4 ? 0.35 : forceForward ? 3.2 : 1.7;
      if (mate.role === 'GK' && pressure > 3.2) score -= 2.5;

      if (!best || score > best.score) {
        best = {
          mate,
          score,
          lofted: dist > 23 || (lane < 1.35 && dist > 12),
        };
      }
    }
    return best;
  }

  private aiShootScore(p: PlayerEntity): number {
    const dir = this.getAttackDir(p.team);
    const goalX = dir * HALF_L;
    const dist = Math.hypot(goalX - p.pos.x, p.pos.z);
    let score =
      dist < 14 ? 3.3 : dist < 20 ? 2.5 : dist < 26 ? 1.6 : dist < 32 ? 0.75 : -0.8;
    if (Math.abs(p.pos.z) < 6) score += 0.7;
    else if (Math.abs(p.pos.z) > 15) score -= 0.9;
    const lane = this.laneClearance(p.team, p.pos.x, p.pos.z, goalX, 0);
    if (lane > 2.3) score += 0.65;
    else if (lane < 1.1) score -= 1.15;
    const gk = this.players.find(
      (pl) => pl.team !== p.team && pl.role === 'GK' && !pl.sentOff,
    );
    if (gk && Math.abs(gk.pos.z) > 1.7) score += 0.4;
    if (p.role === 'ST' || p.role === 'LW') score += 0.3;
    if (p.role === 'LB' || p.role === 'RB') score -= 0.55;
    return score;
  }

  /**
   * The decisive carrier. Returns true when he has passed/shot.
   * Hard rules, no exceptions:
   *  - a hold cap by zone/difficulty/pressure (shortest in the final third);
   *  - no territorial progress for ~1.5s forces an action;
   *  - a stale team spell forces a forward pass or a shot;
   *  - a clear shooting lane inside range is taken at the next decision tick.
   * Decision ticks (not per-frame coin flips) keep it readable and fair.
   */
  private updateAiBallCarrier(p: PlayerEntity, dt: number): boolean {
    const dir = this.getAttackDir(p.team);
    const progress = p.pos.x * dir;
    if (this.aiOwnerId !== p.id) {
      this.aiOwnerId = p.id;
      this.aiHoldTime = 0;
      this.aiHoldStartProgress = progress;
      this.aiBestProgress = progress;
      this.aiDecisionTimer = 0.42;
      this.aiDribbleZ = p.pos.z;
    }
    this.aiHoldTime += dt;
    this.aiBestProgress = Math.max(this.aiBestProgress, progress);
    this.aiDecisionTimer -= dt;

    const nearest = this.nearestOpponent(p).dist;
    const finalThird = progress > 16;
    const ownThird = progress < -16;
    const capBase =
      p.team === 'home'
        ? 3.8
        : this.difficulty === 'hard'
          ? 3.1
          : this.difficulty === 'medium'
            ? 3.8
            : 4.6;
    let cap = capBase * (finalThird ? 0.6 : ownThird ? 1.15 : 1);
    if (nearest < 3.6) cap *= 0.7;

    const teamStale =
      this.possessionTeam === p.team &&
      this.possessionTime > 8.5 &&
      this.possessionBestProgress - this.possessionStartProgress < 15;
    const teamOverdue = this.possessionTeam === p.team && this.possessionTime > 12.5;
    const noProgress =
      this.aiHoldTime > 1.5 && this.aiBestProgress - this.aiHoldStartProgress < 1.8;
    const mustAct =
      this.aiHoldTime >= cap ||
      noProgress ||
      teamOverdue ||
      (teamStale && this.aiHoldTime > 0.65);

    if (this.aiDecisionTimer > 0 && !mustAct) return false;
    this.aiDecisionTimer =
      (this.difficulty === 'hard' && p.team === 'away' ? 0.27 : 0.36) +
      Math.random() * 0.2;

    const goalDist = Math.hypot(dir * HALF_L - p.pos.x, p.pos.z);
    const shootScore = this.aiShootScore(p);
    const pass = this.chooseAiPass(p, mustAct || teamStale);

    const clearShot =
      (goalDist < 23 && shootScore >= 2.4) ||
      (finalThird && goalDist < 26 && shootScore >= 2.75) ||
      (mustAct && goalDist < 28 && shootScore >= 1.25);
    if (clearShot) {
      const power = THREE.MathUtils.clamp(
        0.52 + goalDist / 55 + Math.random() * 0.12,
        0.55,
        0.92,
      );
      this.performShot(p, power);
      return true;
    }

    // Is the dribble lane itself blocked by a body straight ahead?
    const aheadX = p.pos.x + dir * 4.2;
    const laneBlocked =
      this.laneClearance(p.team, p.pos.x, p.pos.z, aheadX, p.pos.z * 0.8) < 1.25;

    const wantPass =
      mustAct ||
      (nearest < 3.6 && pass !== null && pass.score > 0.2) ||
      (this.aiHoldTime > 1.25 && pass !== null && pass.score > 2.3 && progress < 22) ||
      (this.aiHoldTime > 0.85 && laneBlocked && pass !== null && pass.score > 0.6);

    if (wantPass) {
      if (pass) {
        this.performPass(p, pass.lofted, pass.mate);
      } else if (goalDist < 37) {
        this.performShot(p, 0.72);
      } else {
        // Nobody to hit: drive it into the channel ahead rather than freeze.
        p.facing = Math.atan2(dir, -p.pos.z * 0.02);
        this.performPass(p, true, null);
      }
      return true;
    }
    return false;
  }

  private updatePlayers(dt: number): void {
    if (!this.controlledPlayer || this.controlledPlayer.sentOff) {
      this.switchControlledPlayer();
    }

    if (
      this.ballOwner?.team !== 'home' &&
      this.controlledPlayer &&
      this.controlledPlayer.pos.distanceTo(this.ballPos) > 15
    ) {
      const closestHome = this.players
        .filter((p) => p.team === 'home' && !p.sentOff && p.role !== 'GK')
        .sort(
          (a, b) => a.pos.distanceToSquared(this.ballPos) - b.pos.distanceToSquared(this.ballPos),
        )[0];
      if (closestHome && closestHome.pos.distanceTo(this.ballPos) < 9.5) {
        this.controlledPlayer = closestHome;
      }
    }

    if (this.onlineRole === 'host') {
      this.ensureRemoteControlled();
      if (
        this.ballOwner?.team !== 'away' &&
        this.remoteControlled &&
        this.remoteControlled.pos.distanceTo(this.ballPos) > 15
      ) {
        const closestAway = this.players
          .filter((p) => p.team === 'away' && !p.sentOff && p.role !== 'GK')
          .sort(
            (a, b) =>
              a.pos.distanceToSquared(this.ballPos) - b.pos.distanceToSquared(this.ballPos),
          )[0];
        if (closestAway && closestAway.pos.distanceTo(this.ballPos) < 9.5) {
          this.remoteControlled = closestAway;
        }
      }
    }

    const findPressers = (team: TeamSide): PlayerEntity[] =>
      this.players
        .filter(
          (p) =>
            p.team === team &&
            !p.sentOff &&
            p.role !== 'GK' &&
            !(team === 'home' && p === this.controlledPlayer) &&
            !(team === 'away' && p === this.remoteControlled),
        )
        .sort(
          (a, b) =>
            a.pos.distanceToSquared(this.ballPos) - b.pos.distanceToSquared(this.ballPos),
        )
        .slice(0, 2);
    const awayPressers = findPressers('away');
    const homePressers = findPressers('home');
    const pressRoleOf = (p: PlayerEntity): 0 | 1 | 2 => {
      const list = p.team === 'away' ? awayPressers : homePressers;
      if (list[0] === p) return 1;
      // The cover man only steps out when the ball is on his side of the
      // pitch or he is already close; otherwise he holds the team shape.
      if (list[1] === p && this.ballOwner && this.ballOwner.team !== p.team) {
        const ballProgress = this.ballPos.x * this.getAttackDir(p.team);
        if (ballProgress < 6 || p.pos.distanceTo(this.ballPos) < 17) return 2;
      }
      return 0;
    };

    for (const p of this.players) {
      if (p.sentOff) continue;

      p.kickTimer = Math.max(0, p.kickTimer - dt);
      p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      p.skillTimer = Math.max(0, p.skillTimer - dt);
      p.skillCooldown = Math.max(0, p.skillCooldown - dt);
      p.diveTimer = Math.max(0, p.diveTimer - dt);
      p.stunTimer = Math.max(0, p.stunTimer - dt);
      p.stealTimer = Math.max(0, p.stealTimer - dt);

      if (p.tackleTimer > 0) {
        p.tackleTimer -= dt;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(Math.pow(this.weather === 'rain' ? 0.14 : this.weather === 'snow' ? 0.18 : 0.08, dt));
        this.checkTackleCollisions(p);
        this.clampPlayerToStadium(p);
        continue;
      }

      if (p.stunTimer > 0) {
        p.vel.multiplyScalar(Math.pow(0.04, dt));
        p.pos.addScaledVector(p.vel, dt);
        this.clampPlayerToStadium(p);
        continue;
      }

      if (p.role === 'GK') {
        this.updateGoalkeeperAI(p, dt);
      } else if (p === this.controlledPlayer) {
        this.updateHumanPlayer(p, dt);
      } else if (this.onlineRole === 'host' && p === this.remoteControlled) {
        this.updateRemotePlayer(p, dt);
      } else {
        this.updateOutfieldAI(p, pressRoleOf(p), dt);
      }

      this.clampPlayerToStadium(p);
      this.checkBallPickup(p);
    }

    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (a.sentOff) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (b.sentOff) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        const minD = PLAYER_RADIUS * 2;
        if (d2 > 0.0001 && d2 < minD * minD) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.pos.x -= nx * push;
          a.pos.z -= nz * push;
          b.pos.x += nx * push;
          b.pos.z += nz * push;
        }
      }
    }
  }

  private updateHumanPlayer(p: PlayerEntity, dt: number): void {
    const move = this.getHumanMoveDir();
    const sprinting =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualInput.sprint) &&
      p.stamina > 6;

    const mag = Math.hypot(move.x, move.z);
    if (p.skillTimer > 0) {
      // Agile roulette glide
      if (mag > 0.1) {
        const targetFacing = Math.atan2(move.x, move.z);
        p.facing = this.dampAngle(p.facing, targetFacing, 9, dt);
      }
      const speed = p.baseSpeed * 1.32;
      p.vel.x = Math.sin(p.facing) * speed;
      p.vel.z = Math.cos(p.facing) * speed;
    } else if (mag > 0.03) {
      const hasBallFactor =
        this.ballOwner === p ? (this.chargingShot ? 0.68 : 0.91) : 1.0;
      const sprintBoost = sprinting ? 1.32 : 1.0;
      const staminaScale = 0.8 + (p.stamina / 100) * 0.2;
      const speed = p.baseSpeed * sprintBoost * hasBallFactor * staminaScale;

      p.vel.x = THREE.MathUtils.damp(p.vel.x, move.x * speed, 19, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, move.z * speed, 19, dt);

      const targetFacing = Math.atan2(move.x, move.z);
      p.facing = this.dampAngle(p.facing, targetFacing, 24, dt);

      if (sprinting) {
        p.stamina = Math.max(0, p.stamina - dt * 16);
      } else {
        p.stamina = Math.min(100, p.stamina + dt * 5.5);
      }
    } else {
      p.vel.x = THREE.MathUtils.damp(p.vel.x, 0, 12, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, 0, 12, dt);
      p.stamina = Math.min(100, p.stamina + dt * 10);
    }

    p.pos.addScaledVector(p.vel, dt);
  }

  /** Guest-controlled away player: same movement model as updateHumanPlayer,
   *  fed by the guest's streamed input instead of local keys/joystick. */
  private updateRemotePlayer(p: PlayerEntity, dt: number): void {
    const move = this.getRemoteMoveDir();
    const sprinting =
      this.remoteInput.sprint &&
      performance.now() - this.remoteInputAt <= 1000 &&
      p.stamina > 6;
    const mag = Math.hypot(move.x, move.z);
    if (p.skillTimer > 0) {
      if (mag > 0.1) {
        p.facing = this.dampAngle(p.facing, Math.atan2(move.x, move.z), 9, dt);
      }
      const speed = p.baseSpeed * 1.32;
      p.vel.x = Math.sin(p.facing) * speed;
      p.vel.z = Math.cos(p.facing) * speed;
    } else if (mag > 0.03) {
      const hasBallFactor =
        this.ballOwner === p ? (this.remoteChargingShot ? 0.68 : 0.91) : 1.0;
      const sprintBoost = sprinting ? 1.32 : 1.0;
      const staminaScale = 0.8 + (p.stamina / 100) * 0.2;
      const speed = p.baseSpeed * sprintBoost * hasBallFactor * staminaScale;
      p.vel.x = THREE.MathUtils.damp(p.vel.x, move.x * speed, 19, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, move.z * speed, 19, dt);
      p.facing = this.dampAngle(p.facing, Math.atan2(move.x, move.z), 24, dt);
      p.stamina = sprinting
        ? Math.max(0, p.stamina - dt * 16)
        : Math.min(100, p.stamina + dt * 5.5);
    } else {
      p.vel.x = THREE.MathUtils.damp(p.vel.x, 0, 12, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, 0, 12, dt);
      p.stamina = Math.min(100, p.stamina + dt * 10);
    }
    p.pos.addScaledVector(p.vel, dt);
  }

  private updateOutfieldAI(p: PlayerEntity, pressRole: 0 | 1 | 2, dt: number): void {
    const dir = this.getAttackDir(p.team);
    const diffMult =
      p.team === 'home'
        ? 0.99
        : this.difficulty === 'hard'
          ? 1.08
          : this.difficulty === 'medium'
            ? 0.95
            : 0.82;

    if (this.ballOwner === p) {
      if (this.updateAiBallCarrier(p, dt)) return;

      // Dribble into the emptiest lane ahead, cutting back toward goal
      // in the final third instead of weaving on a fixed sine.
      const progress = p.pos.x * dir;
      const lanes = [-15, -8, -3, 0, 3, 8, 15];
      let bestLane = 0;
      let bestLaneScore = -Infinity;
      for (const laneZ of lanes) {
        const aheadX = p.pos.x + dir * 9.5;
        const clearance = Math.min(
          9,
          this.laneClearance(p.team, p.pos.x, p.pos.z, aheadX, laneZ),
        );
        const centrality = progress > 14 ? -Math.abs(laneZ) * 0.32 : -Math.abs(laneZ) * 0.1;
        const score = clearance * 1.15 + centrality - Math.abs(laneZ - p.pos.z) * 0.14;
        if (score > bestLaneScore) {
          bestLaneScore = score;
          bestLane = laneZ;
        }
      }
      this.aiDribbleZ = THREE.MathUtils.damp(this.aiDribbleZ, bestLane, 2.6, dt);
      const targetZ =
        Math.abs(p.pos.z) > 23 ? p.pos.z * 0.35 : this.aiDribbleZ;
      const dx = dir * HALF_L - p.pos.x;
      const dz = targetZ - p.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const spaceAhead = this.laneClearance(
        p.team,
        p.pos.x,
        p.pos.z,
        p.pos.x + dir * 8,
        targetZ,
      );
      const burst = spaceAhead > 5.5 ? 1.04 : spaceAhead < 2 ? 0.84 : 0.94;
      const speed = p.baseSpeed * burst * diffMult;
      p.vel.x = THREE.MathUtils.damp(p.vel.x, (dx / len) * speed, 8, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, (dz / len) * speed, 8, dt);
      p.facing = this.dampAngle(p.facing, Math.atan2(dx, dz), 11, dt);
      p.pos.addScaledVector(p.vel, dt);
      p.stamina = Math.max(12, p.stamina - dt * 1.6);
      return;
    }

    let targetX = 0;
    let targetZ = 0;
    const teamHasBall = this.ballOwner?.team === p.team;

    // Live Tactics Modifier for Home team!
    const homeTacticShift =
      p.team === 'home'
        ? this.tactic === 'attacking'
          ? dir * 9.5
          : this.tactic === 'defensive'
            ? -dir * 8.5
            : 0
        : 0;
    const homePressMult =
      p.team === 'home'
        ? this.tactic === 'attacking'
          ? 1.1
          : this.tactic === 'defensive'
            ? 0.94
            : 1.0
        : 1.0;

    const isPresser = pressRole > 0;
    if (!this.ballOwner && p === this.intendedReceiver && this.passFlightTimer > 0) {
      // Meet the pass at its intercept point instead of waiting on an anchor.
      targetX = THREE.MathUtils.clamp(
        this.ballPos.x + this.ballVel.x * 0.32,
        -HALF_L + 2,
        HALF_L - 2,
      );
      targetZ = THREE.MathUtils.clamp(
        this.ballPos.z + this.ballVel.z * 0.32,
        -HALF_W + 2,
        HALF_W - 2,
      );
    } else if (pressRole === 1 && !teamHasBall) {
      // Hunt the predicted touch, not where the ball was.
      const lead = this.ballOwner ? 0.24 : 0.34;
      const srcVel = this.ballOwner ? this.ballOwner.vel : this.ballVel;
      targetX = this.ballPos.x + srcVel.x * lead;
      targetZ = this.ballPos.z + srcVel.z * lead;

      if (
        this.ballOwner &&
        this.ballOwner.team !== p.team &&
        p.tackleCooldown <= 0
      ) {
        const ownerDist = p.pos.distanceTo(this.ballOwner.pos);
        const toOwner = Math.atan2(
          this.ballOwner.pos.x - p.pos.x,
          this.ballOwner.pos.z - p.pos.z,
        );
        let facingDiff = Math.abs(toOwner - p.facing) % (Math.PI * 2);
        if (facingDiff > Math.PI) facingDiff = Math.PI * 2 - facingDiff;
        // Decisive but bounded: a real chance each second in range and
        // facing the man, rising the longer the carrier has dwelt.
        const baseRate =
          p.team === 'home'
            ? 1.1
            : this.difficulty === 'hard'
              ? 2.1
              : this.difficulty === 'medium'
                ? 1.35
                : 0.75;
        const dwellBoost = this.possessionTime > 3 ? 1.6 : 1;
        if (
          ownerDist < 3.3 &&
          ownerDist > 1.3 &&
          facingDiff < 0.75 &&
          Math.random() < dt * baseRate * dwellBoost
        ) {
          p.facing = toOwner;
          this.performSlideTackle(p);
          return;
        }
      }
    } else if (pressRole === 2 && !teamHasBall) {
      // Cover: goal-side of the ball, shading the central passing lane.
      targetX = THREE.MathUtils.clamp(
        this.ballPos.x - dir * 4.6,
        -HALF_L + 3,
        HALF_L - 3,
      );
      targetZ = THREE.MathUtils.clamp(this.ballPos.z * 0.5, -HALF_W + 3, HALF_W - 3);
    } else {
      const ballShiftX = this.ballPos.x * 0.48;
      const ballShiftZ = this.ballPos.z * 0.34;
      const attackPush = teamHasBall ? dir * 8.5 : -dir * 5.5;

      targetX = THREE.MathUtils.clamp(
        p.homeAnchorX * dir * (HALF_L * 0.66) + ballShiftX + attackPush + homeTacticShift,
        -HALF_L + 4,
        HALF_L - 4,
      );
      targetZ = THREE.MathUtils.clamp(
        p.homeAnchorZ * (HALF_W * 0.85) + ballShiftZ,
        -HALF_W + 3,
        HALF_W - 3,
      );

      if (teamHasBall && (p.role === 'ST' || p.role === 'LW')) {
        const oppCoords = this.players
          .filter((o) => o.team !== p.team && !o.sentOff)
          .map((o) => o.pos.x * dir)
          .sort((a, b) => b - a);
        const lastDef = oppCoords[1] ?? HALF_L - 8;
        if (targetX * dir > lastDef - 1.2) {
          targetX = (lastDef - 1.2) * dir;
        }
      }
    }

    const dx = targetX - p.pos.x;
    const dz = targetZ - p.pos.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.7) {
      const urgency =
        (pressRole === 1
          ? 1.07
          : pressRole === 2
            ? 0.96
            : p === this.intendedReceiver
              ? 1.04
              : dist > 10
                ? 0.94
                : 0.72) * homePressMult;
      const speed = p.baseSpeed * urgency * diffMult * (0.85 + (p.stamina / 100) * 0.15);
      p.vel.x = THREE.MathUtils.damp(p.vel.x, (dx / dist) * speed, 8, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, (dz / dist) * speed, 8, dt);
      p.facing = this.dampAngle(p.facing, Math.atan2(dx, dz), 10, dt);
      p.pos.addScaledVector(p.vel, dt);
      // Realistic subtle stamina drain for AI outfield players so substitutions matter!
      p.stamina = Math.max(12, p.stamina - dt * (isPresser ? 3.2 : 1.1));
    } else {
      p.vel.multiplyScalar(Math.pow(0.05, dt));
      p.facing = this.dampAngle(
        p.facing,
        Math.atan2(this.ballPos.x - p.pos.x, this.ballPos.z - p.pos.z),
        8,
        dt,
      );
      p.stamina = Math.min(100, p.stamina + dt * 3.5);
    }
  }

  /**
   * Goalkeeper brain, in priority order:
   *  1. distribution (quick counter when a forward outlet is truly open,
   *     otherwise carry to the edge of the box and release calmly);
   *  2. dive recovery (never damped back toward the goal line mid-dive);
   *  3. shot reaction — read the predicted crossing point, step early,
   *     dive late; reaction window is the main difficulty lever;
   *  4. claiming loose balls — crosses, through balls and loose balls
   *     inside the box when the keeper is clearly first to them;
   *  5. positioning on the angle bisector, advancing off the line as the
   *     ball gets farther away, and rushing to close the angle on a clear
   *     1v1 (but setting for the shot when a defender is engaging).
   * The home keeper uses a fixed competent profile because difficulty
   * describes the opponent; online the host simulates both keepers with
   * this same code, so guest/host fairness is unchanged.
   */
  private updateGoalkeeperAI(gk: PlayerEntity, dt: number): void {
    const dir = this.getAttackDir(gk.team);
    const goalLineX = -dir * HALF_L;
    const depthOf = (x: number): number => (x - goalLineX) * dir;
    const xAtDepth = (depth: number): number => goalLineX + dir * depth;

    const prof =
      gk.team === 'home'
        ? { react: 9.7, advance: 1.02, rushRange: 16.5, brave: 0.05, quickScore: 8.6, hold: 1.05 }
        : this.difficulty === 'hard'
          ? { react: 10.7, advance: 1.16, rushRange: 19, brave: 0.16, quickScore: 8.2, hold: 0.9 }
          : this.difficulty === 'medium'
            ? { react: 9.0, advance: 1.0, rushRange: 16, brave: 0.02, quickScore: 9.2, hold: 1.1 }
            : { react: 7.4, advance: 0.84, rushRange: 12.5, brave: -0.18, quickScore: 10.2, hold: 1.35 };
    const rushSpeed = Math.min(gk.baseSpeed * 1.16, prof.react + 1.2);

    const moveToward = (tx: number, tz: number, maxSpeed: number, lambda = 9): void => {
      const dx = tx - gk.pos.x;
      const dz = tz - gk.pos.z;
      const d = Math.hypot(dx, dz);
      const sp = d > 0.05 ? Math.min(maxSpeed, d * 4.5) : 0;
      gk.vel.x = THREE.MathUtils.damp(gk.vel.x, d > 0.05 ? (dx / d) * sp : 0, lambda, dt);
      gk.vel.z = THREE.MathUtils.damp(gk.vel.z, d > 0.05 ? (dz / d) * sp : 0, lambda, dt);
    };
    // Integrate and clamp inside the keeper's territory. Bounds never snap
    // him back from outside them (e.g. after claiming a wide cross): the
    // effective bound is the wider of the limit and his current spot, so
    // he can always move back in but never farther out.
    const finish = (maxDepth: number, maxAbsZ: number, minDepth = 0.55): void => {
      const curDepth = depthOf(gk.pos.x);
      const lo = xAtDepth(Math.min(minDepth, curDepth));
      const hi = xAtDepth(Math.max(maxDepth, curDepth));
      gk.pos.x = THREE.MathUtils.clamp(
        gk.pos.x + gk.vel.x * dt,
        Math.min(lo, hi),
        Math.max(lo, hi),
      );
      const zBound = Math.max(maxAbsZ, Math.abs(gk.pos.z));
      gk.pos.z = THREE.MathUtils.clamp(gk.pos.z + gk.vel.z * dt, -zBound, zBound);
    };
    const faceBall = (lambda = 9): void => {
      gk.facing = this.dampAngle(
        gk.facing,
        Math.atan2(this.ballPos.x - gk.pos.x, this.ballPos.z - gk.pos.z),
        lambda,
        dt,
      );
    };

    // 1) Distribution.
    if (this.ballOwner === gk) {
      if (this.aiOwnerId !== gk.id) {
        this.aiOwnerId = gk.id;
        this.aiHoldTime = 0;
      }
      this.aiHoldTime += dt;
      const outlet = this.chooseAiPass(gk, true);
      const pressure = this.nearestOpponent(gk).dist;
      const gkDepth = depthOf(gk.pos.x);
      // A quick release only when the counter is real: a forward mate with
      // space around him, not just the least-bad pass.
      const counterOn =
        outlet !== null &&
        outlet.score >= prof.quickScore &&
        (outlet.mate.pos.x - gk.pos.x) * dir > 16 &&
        this.nearestOpponent(outlet.mate).dist >= 5.5;
      const holdCap =
        pressure < 5
          ? 0.5
          : gkDepth > PENALTY_BOX_DEPTH
            ? 0.55
            : counterOn
              ? 0.38
              : prof.hold;
      if (this.kickLockTimer <= 0 && this.aiHoldTime >= holdCap) {
        this.aiOwnerId = null;
        if (outlet) {
          const lofted =
            outlet.lofted ||
            (counterOn && outlet.mate.pos.distanceTo(gk.pos) > 17);
          this.performPass(gk, lofted, outlet.mate);
        } else {
          // Nobody to hit: clear into the emptier wide channel.
          const nearest = this.nearestOpponent(gk).opp;
          const side = nearest && nearest.pos.z > 0 ? -1 : 1;
          this.ballOwner = null;
          this.lastTouchTeam = gk.team;
          this.lastTouchPlayer = gk;
          this.intendedReceiver = null;
          this.passFlightTimer = 0;
          this.kickLockTimer = 0.35;
          this.ballVel.set(dir * 26, 10, side * 7.5);
          this.audio.playKick(0.85);
        }
        gk.vel.multiplyScalar(0.35);
        return;
      }
      // Carry toward the edge of the box while the team pushes out;
      // stay set when a counter release is coming.
      const carryDepth = Math.min(
        PENALTY_BOX_DEPTH - 2.4,
        Math.max(gkDepth, 9.5),
      );
      moveToward(xAtDepth(carryDepth), gk.pos.z * 0.55, counterOn ? 1.8 : 4.3, 6);
      gk.facing = this.dampAngle(
        gk.facing,
        dir === 1 ? Math.PI / 2 : -Math.PI / 2,
        7,
        dt,
      );
      finish(PENALTY_BOX_DEPTH - 1.2, PENALTY_BOX_HALF_W - 2);
      return;
    }

    // 2) Dive recovery: keep the dive velocity, decaying, instead of
    // damping back toward a positioning target mid-flight.
    if (gk.diveTimer > 0) {
      gk.vel.z *= Math.pow(0.22, dt);
      gk.vel.x = THREE.MathUtils.damp(gk.vel.x, 0, 6, dt);
      finish(PENALTY_BOX_DEPTH, GOAL_WIDTH * 0.8, 0.35);
      return;
    }

    const ballDepth = depthOf(this.ballPos.x);
    const velTowardGoal = -this.ballVel.x * dir;
    const loose = this.ballOwner === null;
    const isOpponentPass =
      this.passFlightTimer > 0 &&
      this.intendedReceiver !== null &&
      this.intendedReceiver.team !== gk.team;

    // Predicted crossing of the goal line, for shot reading.
    let predZAtLine = this.ballPos.z;
    let predYAtLine = this.ballPos.y;
    let timeToLine = Infinity;
    if (loose && velTowardGoal > 4) {
      timeToLine = Math.max(0, ballDepth) / velTowardGoal;
      predZAtLine = this.ballPos.z + this.ballVel.z * timeToLine;
      predYAtLine =
        this.ballPos.y +
        this.ballVel.y * timeToLine -
        0.5 * GRAVITY * timeToLine * timeToLine;
    }
    const shotLike =
      loose &&
      !isOpponentPass &&
      this.lastTouchTeam !== gk.team &&
      velTowardGoal > 13 &&
      ballDepth < 40 &&
      Math.abs(predZAtLine) < GOAL_WIDTH / 2 + 0.7 &&
      predYAtLine < GOAL_HEIGHT + 0.5;

    // 3) Shot reaction.
    if (shotLike) {
      const gkDepth = depthOf(gk.pos.x);
      const timeToPlane = Math.max(0, ballDepth - gkDepth) / velTowardGoal;
      const predZPlane = THREE.MathUtils.clamp(
        this.ballPos.z + this.ballVel.z * timeToPlane,
        -(GOAL_WIDTH / 2 + 0.4),
        GOAL_WIDTH / 2 + 0.4,
      );
      const predYPlane =
        this.ballPos.y +
        this.ballVel.y * timeToPlane -
        0.5 * GRAVITY * timeToPlane * timeToPlane;
      const dz = predZPlane - gk.pos.z;
      // Easy keepers start their dive later, so placed shots beat them.
      const reactWindow = prof.react * 0.052;
      if (
        Math.abs(dz) > 1.05 &&
        Math.abs(dz) <= 4.8 &&
        timeToPlane <= reactWindow &&
        predYPlane <= 2.8
      ) {
        gk.diveDir = dz > 0 ? 1 : -1;
        gk.diveTimer = 0.55;
        gk.vel.z = gk.diveDir * prof.react * 1.18;
        // Shot already past his plane (rushed out): dive back toward goal.
        gk.vel.x =
          ballDepth < gkDepth
            ? -dir * 3.2
            : THREE.MathUtils.damp(gk.vel.x, 0, 8, dt);
      } else if (timeToLine <= reactWindow + 0.2) {
        // Close-range shot: explosive lateral step toward the crossing.
        moveToward(gk.pos.x, predZPlane, prof.react, 14);
      } else {
        // Long-range shot: shuffle across early, stay big and set.
        moveToward(
          xAtDepth(THREE.MathUtils.clamp(gkDepth, 1.0, 3.0)),
          predZPlane * 0.92,
          prof.react * 0.62,
          8,
        );
      }
      faceBall(12);
      finish(PENALTY_BOX_DEPTH, GOAL_WIDTH / 2 + 1.4, 0.35);
      return;
    }

    // 4) Claim loose balls: crosses, through balls, loose balls in the box.
    if (loose) {
      const opponentTimeTo = (x: number, z: number): number => {
        let best = Infinity;
        for (const o of this.players) {
          if (o.team === gk.team || o.sentOff) continue;
          const t = Math.hypot(o.pos.x - x, o.pos.z - z) / (o.baseSpeed * 1.18);
          if (t < best) best = t;
        }
        return best;
      };
      const ballSpeed = this.ballVel.length();
      const distToBall = Math.hypot(
        this.ballPos.x - gk.pos.x,
        this.ballPos.z - gk.pos.z,
      );
      let claimX: number | null = null;
      let claimZ = 0;

      if (this.intendedReceiver === gk) {
        // A back-pass meant for him: come and meet it.
        claimX = xAtDepth(
          THREE.MathUtils.clamp(
            depthOf(this.ballPos.x + this.ballVel.x * 0.25),
            0.9,
            PENALTY_BOX_DEPTH,
          ),
        );
        claimZ = THREE.MathUtils.clamp(
          this.ballPos.z + this.ballVel.z * 0.25,
          -PENALTY_BOX_HALF_W,
          PENALTY_BOX_HALF_W,
        );
      } else if (
        this.lastTouchTeam !== gk.team ||
        (ballSpeed < 8 && distToBall < 7)
      ) {
        if (
          ballSpeed < 7 &&
          distToBall < prof.rushRange * 0.6 &&
          ballDepth < PENALTY_BOX_DEPTH + 9 &&
          opponentTimeTo(this.ballPos.x, this.ballPos.z) * rushSpeed >
            distToBall + 2.5
        ) {
          // Loose ball he is clearly first to: collect it.
          claimX = this.ballPos.x;
          claimZ = this.ballPos.z;
        } else if (this.ballPos.y > 1.45 || this.ballVel.y > 2.5) {
          // Aerial ball: go to the predicted landing spot inside the box
          // if he can get there before it drops and before any attacker.
          const dropTo = 1.35;
          const disc =
            this.ballVel.y * this.ballVel.y +
            2 * GRAVITY * Math.max(0, this.ballPos.y - dropTo);
          const tLand = (this.ballVel.y + Math.sqrt(disc)) / GRAVITY;
          const landX = this.ballPos.x + this.ballVel.x * tLand * 0.92;
          const landZ = this.ballPos.z + this.ballVel.z * tLand * 0.92;
          const landDepth = depthOf(landX);
          if (
            landDepth >= 0.8 &&
            landDepth <= PENALTY_BOX_DEPTH - 0.5 &&
            Math.abs(landZ) <= 13.5
          ) {
            const gkTime =
              Math.hypot(landX - gk.pos.x, landZ - gk.pos.z) / rushSpeed;
            if (
              gkTime <= tLand + 0.25 + prof.brave &&
              gkTime <= opponentTimeTo(landX, landZ) + prof.brave
            ) {
              claimX = xAtDepth(Math.max(landDepth, 1.1));
              claimZ = landZ;
            }
          }
        } else if (
          ballSpeed <= 17 ||
          (Math.abs(this.ballVel.z) > Math.abs(this.ballVel.x) && ballDepth < 9)
        ) {
          // Ground ball (through ball / driven cross / rebound): earliest
          // intercept point inside the box that he reaches first.
          for (let t = 0.08; t <= 1.35; t += 0.07) {
            const px = this.ballPos.x + this.ballVel.x * t * (1 - 0.05 * t);
            const pz = this.ballPos.z + this.ballVel.z * t * (1 - 0.05 * t);
            const py =
              this.ballPos.y +
              this.ballVel.y * t -
              0.5 * GRAVITY * t * t;
            if (py > 2.5) continue;
            const pDepth = depthOf(px);
            if (pDepth < 0.7 || pDepth > PENALTY_BOX_DEPTH + 2.2) continue;
            if (Math.abs(pz) > 15.5) continue;
            const gkDist = Math.hypot(px - gk.pos.x, pz - gk.pos.z);
            if (gkDist > rushSpeed * t + 1.15) continue;
            if (opponentTimeTo(px, pz) < t + prof.brave - 0.1) continue;
            claimX = xAtDepth(Math.max(pDepth, 0.9));
            claimZ = pz;
            break;
          }
        }
      }

      if (claimX !== null) {
        moveToward(claimX, claimZ, rushSpeed, 10);
        faceBall(10);
        finish(PENALTY_BOX_DEPTH + 2.6, PENALTY_BOX_HALF_W, 0.35);
        return;
      }
    }

    // 5) Positioning: on the bisector between the posts as seen from the
    // ball (ball-to-goal-centre line, shaded toward the near post when the
    // ball is wide and close), advancing off the line with ball distance.
    const owner = this.ballOwner;
    const oppCarrier = owner && owner.team !== gk.team ? owner : null;
    let advance = THREE.MathUtils.clamp(0.95 + ballDepth * 0.125, 1.15, 8.6);
    advance *= prof.advance;
    // Wide ball: stay nearer the line, guard the near post and the cutback.
    advance *= THREE.MathUtils.clamp(
      1 - Math.max(0, Math.abs(this.ballPos.z) - 9) * 0.014,
      0.7,
      1,
    );
    if (owner && owner.team === gk.team) {
      // Sweeper behind his own attack.
      advance += ballDepth > 42 ? 1.6 : 0.7;
    }

    let rushing = false;
    if (oppCarrier && ballDepth < prof.rushRange && Math.abs(this.ballPos.z) < 17) {
      let coverDist = Infinity;
      for (const mate of this.players) {
        if (mate.team !== gk.team || mate === gk || mate.sentOff) continue;
        const d = mate.pos.distanceTo(oppCarrier.pos);
        if (d < coverDist) coverDist = d;
      }
      const carrierTowardGoal = -oppCarrier.vel.x * dir;
      const clearRun =
        coverDist > 5.2 || (coverDist > 3.6 && carrierTowardGoal > 4);
      if (clearRun) {
        // 1v1: close the angle progressively as the carrier approaches.
        const closeAdvance =
          THREE.MathUtils.clamp(ballDepth * 0.42, 1.7, 7.6) * prof.advance;
        advance = Math.max(advance, closeAdvance);
        rushing =
          ballDepth < 11 &&
          Math.hypot(this.ballPos.x - gk.pos.x, this.ballPos.z - gk.pos.z) < 6.5;
      } else {
        // A defender is engaging: set for the shot instead of rushing out.
        advance = Math.min(advance, 3.1);
      }
    } else if (oppCarrier && ballDepth < 24 && Math.abs(this.ballPos.z) < 13) {
      // Shooting range with cover around: do not invite the lob.
      advance = Math.min(advance, 3.4);
    }
    advance = THREE.MathUtils.clamp(advance, 0.95, 10.5);

    const shade =
      1 +
      THREE.MathUtils.clamp(Math.abs(this.ballPos.z) / 26, 0, 1) *
        THREE.MathUtils.clamp((34 - ballDepth) / 22, 0, 1) *
        0.42;
    const targetZ = THREE.MathUtils.clamp(
      ((this.ballPos.z * advance) /
        (advance + Math.max(ballDepth, 2.5))) *
        shade,
      -(GOAL_WIDTH / 2 - 0.45),
      GOAL_WIDTH / 2 - 0.45,
    );

    let targetX = xAtDepth(advance);
    let targetZZ = targetZ;
    if (rushing) {
      // Committed smother: attack the ball, staying a touch goal-side.
      targetX = xAtDepth(Math.max(ballDepth - 0.35, 0.8));
      targetZZ = this.ballPos.z;
    }
    const distTarget = Math.hypot(targetX - gk.pos.x, targetZZ - gk.pos.z);
    const maxSpeed = rushing
      ? rushSpeed
      : distTarget > 7
        ? rushSpeed * 0.92
        : distTarget > 3
          ? prof.react * 0.78
          : prof.react * 0.6;
    moveToward(targetX, targetZZ, maxSpeed, rushing ? 10 : 8);
    faceBall(rushing ? 12 : 8);
    finish(
      PENALTY_BOX_DEPTH + 1.5,
      rushing ? PENALTY_BOX_HALF_W : GOAL_WIDTH / 2 + 2.6,
    );
  }

  private checkBallPickup(p: PlayerEntity): void {
    if (this.kickLockTimer > 0 && p === this.lastTouchPlayer) return;
    const pickupHeight =
      p.role === 'GK' ? (p.diveTimer > 0 ? 2.62 : 2.55) : 1.45;
    if (this.ballPos.y > pickupHeight) return;

    const gkReach =
      p.team === 'home'
        ? 1.4
        : this.difficulty === 'hard'
          ? 1.45
          : this.difficulty === 'medium'
            ? 1.35
            : 1.22;
    const pickupRadius =
      p.role === 'GK'
        ? gkReach + (p.diveTimer > 0 ? 0.42 : 0)
        : p === this.intendedReceiver
          ? 1.28
          : 0.92;
    const dist = Math.hypot(p.pos.x - this.ballPos.x, p.pos.z - this.ballPos.z);
    if (dist > pickupRadius) return;

    if (
      p.offsideFlag &&
      this.ballOwner === null &&
      this.lastTouchTeam === p.team &&
      this.lastTouchPlayer !== p
    ) {
      p.offsideFlag = false;
      const stats = p.team === 'home' ? this.homeStats : this.awayStats;
      stats.offsides++;
      this.audio.playWhistle('long');
      this.audio.playCrowdGasp();
      const playerName = this.pName(p);
      const ar = this.language === 'ar';
      this.pushEvent(
        p.team,
        'offside',
        playerName,
        ar ? `تسلل محتسب على ${playerName}` : `Offside called against ${playerName}`,
      );
      this.commentator.announce('offside', { player: playerName });
      const awarded: TeamSide = p.team === 'home' ? 'away' : 'home';
      this.setupSetPiece(
        'free_kick',
        awarded,
        p.pos.clone(),
        ar ? 'تسلل!' : 'OFFSIDE!',
        ar
          ? `تسلل على ${playerName} — ركلة حرة غير مباشرة للمنافس`
          : `Offside against ${playerName} — Indirect Free Kick`,
        'amber',
      );
      return;
    }

    for (const pl of this.players) pl.offsideFlag = false;

    if (
      p.role === 'GK' &&
      !this.ballOwner &&
      this.lastTouchTeam !== p.team &&
      this.ballVel.length() > 8.5
    ) {
      // Keeper contact with a loose opponent ball. Classify first: a pass,
      // cross or through ball is claimed/punched, a genuine on-target shot
      // is saved (held, parried wide, spilled or tipped over by power and
      // height), and a shot clearly missing the frame is left to go out.
      const dir = this.getAttackDir(p.team);
      const speed = this.ballVel.length();
      const towardGoal = -this.ballVel.x * dir;
      const ballDepth = (this.ballPos.x + dir * HALF_L) * dir;
      const tLine = towardGoal > 4 ? Math.max(0, ballDepth) / towardGoal : Infinity;
      const predZ =
        towardGoal > 4 ? this.ballPos.z + this.ballVel.z * tLine : this.ballPos.z;
      const predY =
        towardGoal > 4
          ? this.ballPos.y +
            this.ballVel.y * tLine -
            0.5 * GRAVITY * tLine * tLine
          : this.ballPos.y;
      const missingBy = Math.max(
        Math.abs(predZ) - GOAL_WIDTH / 2,
        predY - GOAL_HEIGHT,
      );
      const isPass =
        this.passFlightTimer > 0 &&
        this.intendedReceiver !== null &&
        this.intendedReceiver.team !== p.team;
      const prof =
        p.team === 'home'
          ? { catchBonus: 0.06, leaveMargin: 0.85, parry: 1.0, spill: 0.1 }
          : this.difficulty === 'hard'
            ? { catchBonus: 0.11, leaveMargin: 0.55, parry: 1.12, spill: 0.05 }
            : this.difficulty === 'medium'
              ? { catchBonus: 0, leaveMargin: 0.95, parry: 1.0, spill: 0.14 }
              : { catchBonus: -0.11, leaveMargin: 1.6, parry: 0.78, spill: 0.3 };

      // Clearly wide or over, and he has not already committed to a dive:
      // let it go for the goal kick instead of gifting a corner/rebound.
      // Weaker keepers judge this worse and intervene more often.
      if (
        !isPass &&
        towardGoal > 11 &&
        speed > 16 &&
        ballDepth > 2 &&
        ballDepth < 40 &&
        missingBy > prof.leaveMargin &&
        p.diveTimer <= 0
      ) {
        return;
      }

      const isShot =
        !isPass &&
        towardGoal > 8 &&
        speed > 11.5 &&
        ballDepth < 40 &&
        missingBy <= 0.85;
      const side =
        Math.abs(this.ballPos.z) > 0.8
          ? Math.sign(this.ballPos.z)
          : p.diveDir !== 0
            ? p.diveDir
            : this.nearestOpponent(p).opp &&
                this.nearestOpponent(p).opp!.pos.z > 0
              ? -1
              : 1;
      const height = this.ballPos.y;

      const settleTouch = (caught: boolean): void => {
        this.lastTouchTeam = p.team;
        this.lastTouchPlayer = p;
        this.intendedReceiver = null;
        this.passFlightTimer = 0;
        this.kickLockTimer = caught ? 0.45 : 0.3;
        if (caught) this.aiOwnerId = null;
      };

      if (!isShot) {
        // Cross / through ball / rebound: claim it, unless it is a driven
        // wide shot (parry it away) or a high ball in traffic (punch).
        const crowded = this.nearestOpponent(p).dist < 2.6;
        const wideDrivenShot =
          !isPass && towardGoal > 9 && speed > 21 && missingBy > 0;
        const punch =
          height > 1.7 &&
          (speed > 19 || crowded) &&
          Math.random() < (p.team === 'home' || this.difficulty !== 'easy' ? 0.5 : 0.32);
        if (wideDrivenShot || punch) {
          this.ballOwner = null;
          if (punch && !wideDrivenShot) {
            this.ballVel.set(dir * 9, 5.5, side * 11);
          } else {
            this.ballVel.set(
              dir * (6 + speed * 0.1) * prof.parry,
              4.2,
              side * (10.5 + speed * 0.13) * prof.parry,
            );
          }
          this.audio.playKick(0.7);
          settleTouch(false);
          return;
        }
        this.ballOwner = p;
        this.ballVel.set(0, 0, 0);
        p.vel.multiplyScalar(0.4);
        settleTouch(true);
        return;
      }

      // Genuine save. Holding depends on power, height and how close to
      // his body the shot arrives; full-stretch dives are harder to hold.
      const gkStats = p.team === 'home' ? this.homeStats : this.awayStats;
      gkStats.saves++;
      this.audio.playKick(0.8);
      this.audio.playCrowdGasp();
      this.audio.playApplause();
      const gkName = this.pName(p);
      const ar = this.language === 'ar';
      this.pushEvent(
        p.team,
        'save',
        gkName,
        ar ? `تصدٍ رائع من الحارس ${gkName}!` : `Superb save by ${gkName}!`,
      );
      const headline = p.diveTimer > 0 || speed >= 22 || height > 1.95;
      if (headline) {
        this.commentator.announce('save', { player: gkName });
        this.showBanner(
          ar ? 'تصدي مذهل!' : 'WHAT A SAVE!',
          ar ? `الحارس ${gkName} ينقذ المرمى` : `${gkName} denies the strike!`,
          'sky',
          1.8,
        );
      }

      let catchChance =
        speed < 17
          ? 0.92
          : speed < 21
            ? 0.72
            : speed < 25
              ? 0.45
              : speed < 29
                ? 0.24
                : 0.1;
      catchChance += dist < 0.55 ? 0.22 : dist < 0.95 ? 0.05 : -0.18;
      catchChance +=
        height >= 0.45 && height <= 1.7
          ? 0.12
          : height > 2.1
            ? -0.22
            : height < 0.45
              ? -0.08
              : 0;
      catchChance += prof.catchBonus;
      if (p.diveTimer > 0) catchChance -= 0.12;
      catchChance = THREE.MathUtils.clamp(catchChance, 0.03, 0.96);

      if (Math.random() < catchChance) {
        this.ballOwner = p;
        this.ballVel.set(0, 0, 0);
        p.vel.multiplyScalar(0.35);
        settleTouch(true);
        return;
      }

      this.ballOwner = null;
      if (height > 1.95 && speed > 18 && ballDepth <= 5.2) {
        // Tip it over the bar: up and behind, conceding the corner rather
        // than dropping a rebound in the six-yard box. The lift is solved
        // from his depth so the ball is still above the bar at the line.
        const tOver = Math.max(ballDepth, 0.6) / 6;
        const liftOver = THREE.MathUtils.clamp(
          (GOAL_HEIGHT + 0.55 - height + 0.5 * GRAVITY * tOver * tOver) / tOver,
          6.5,
          12,
        );
        this.ballVel.set(-dir * 6, liftOver, side * 2.6);
      } else if (height < 0.8 && Math.random() < prof.spill) {
        // Low shot spilled in front — the rebound chance weaker keepers give.
        this.ballVel.set(dir * 5.5, 1.3, side * 4.5);
      } else {
        // Parry wide and away from the rebound zone; quality (distance and
        // width) scales with the keeper.
        this.ballVel.set(
          dir * (6 + speed * 0.1) * prof.parry,
          height < 0.6 ? 2.4 : 4.4,
          side * (10.5 + speed * 0.13) * prof.parry,
        );
      }
      settleTouch(false);
      return;
    }

    if (this.ballOwner && this.ballOwner.team !== p.team) {
      if (this.ballOwner.skillTimer > 0) return; // Roulette protects possession!
      if (this.ballOwner.stunTimer <= 0) {
        // Standing steal attempts are time-based (not per-frame), so
        // pressure is dangerous without being an instant frame-rate steal.
        if (p.stealTimer > 0) return;
        p.stealTimer = 0.45;
        const stealChance =
          p.team === 'home'
            ? 0.3
            : this.difficulty === 'hard'
              ? 0.38
              : this.difficulty === 'medium'
                ? 0.29
                : 0.19;
        if (Math.random() > stealChance) return;
      }
      this.ballOwner.stunTimer = 0.35;
      if (p.team === 'home') this.vibrate(16);
    }

    if (!this.ballOwner || this.ballOwner.team !== p.team) {
      const firstTouch = p === this.intendedReceiver && this.ballVel.length() > 16;
      if (p.role === 'GK') this.aiOwnerId = null;
      this.ballOwner = p;
      this.lastTouchTeam = p.team;
      this.lastTouchPlayer = p;
      this.intendedReceiver = null;
      this.passFlightTimer = 0;
      if (firstTouch) p.kickTimer = Math.max(p.kickTimer, 0.14);
      if (p.team === 'home' && p.role !== 'GK') {
        this.controlledPlayer = p;
      }
      if (this.onlineRole === 'host' && p.team === 'away' && p.role !== 'GK') {
        this.remoteControlled = p;
      }
    }
  }

  private updateBallPhysics(dt: number, inCelebration: boolean): void {
    const rainy = this.weather === 'rain';
    const snowy = this.weather === 'snow';
    if (this.ballOwner && !inCelebration) {
      const offset = 0.64;
      const targetX = this.ballOwner.pos.x + Math.sin(this.ballOwner.facing) * offset;
      const targetZ = this.ballOwner.pos.z + Math.cos(this.ballOwner.facing) * offset;
      this.ballPos.x = THREE.MathUtils.damp(this.ballPos.x, targetX, 22, dt);
      this.ballPos.z = THREE.MathUtils.damp(this.ballPos.z, targetZ, 22, dt);
      this.ballPos.y = BALL_RADIUS;
      this.ballVel.copy(this.ballOwner.vel);

      const speed = this.ballOwner.vel.length();
      this.ballMesh.rotation.x += speed * dt * 2.1;
    } else {
      this.ballVel.y -= GRAVITY * dt;

      if (this.ballPos.y > BALL_RADIUS + 0.1) {
        this.ballVel.x += -this.ballVel.z * this.ballSpin.y * 0.028 * dt;
        this.ballVel.z += this.ballVel.x * this.ballSpin.y * 0.028 * dt;
      }

      this.ballPos.addScaledVector(this.ballVel, dt);

      if (this.ballPos.y <= BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        if (Math.abs(this.ballVel.y) > 1.8) {
          this.ballVel.y = -this.ballVel.y * (rainy ? 0.61 : snowy ? 0.48 : 0.56);
          const skip = rainy ? 0.94 : snowy ? 0.8 : 0.88;
          this.ballVel.x *= skip;
          this.ballVel.z *= skip;
        } else {
          this.ballVel.y = 0;
          // Wet rain turf has slicker rolling physics!
          const drag = Math.pow(rainy ? 0.48 : 0.32, dt);
          this.ballVel.x *= drag;
          this.ballVel.z *= drag;
          this.ballSpin.multiplyScalar(Math.pow(0.25, dt));
        }
      } else {
        const airDrag = Math.pow(0.84, dt);
        this.ballVel.x *= airDrag;
        this.ballVel.z *= airDrag;
      }

      this.ballMesh.rotation.z -= this.ballVel.x * dt * 2.4;
      this.ballMesh.rotation.x += this.ballVel.z * dt * 2.4;

      this.resolveGoalpostCollisions();

      if (!inCelebration) {
        this.checkGoalsAndBoundaries();
      } else {
        this.ballPos.x = THREE.MathUtils.clamp(
          this.ballPos.x,
          -HALF_L - GOAL_DEPTH + 0.35,
          HALF_L + GOAL_DEPTH - 0.35,
        );
        this.ballPos.z = THREE.MathUtils.clamp(
          this.ballPos.z,
          -GOAL_WIDTH / 2 + 0.35,
          GOAL_WIDTH / 2 - 0.35,
        );
      }
    }

    this.ballMesh.position.copy(this.ballPos);
    this.updateBallTrail(dt);

    const heightScale = Math.max(0.4, 1 - this.ballPos.y * 0.06);
    this.ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
    this.ballShadow.scale.set(heightScale, heightScale, 1);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.16,
      0.56 - this.ballPos.y * 0.05,
    );
  }

  private resolveGoalpostCollisions(): void {
    const halfG = GOAL_WIDTH / 2;
    const postRadius = 0.14 + BALL_RADIUS;

    ([-1, 1] as const).forEach((side) => {
      const gx = side * HALF_L;
      ([-halfG, halfG] as const).forEach((pz) => {
        if (this.ballPos.y < GOAL_HEIGHT + BALL_RADIUS) {
          const dx = this.ballPos.x - gx;
          const dz = this.ballPos.z - pz;
          const d = Math.hypot(dx, dz);
          if (d < postRadius && d > 0.001) {
            const nx = dx / d;
            const nz = dz / d;
            this.ballPos.x = gx + nx * postRadius;
            this.ballPos.z = pz + nz * postRadius;
            const dot = this.ballVel.x * nx + this.ballVel.z * nz;
            if (dot < 0) {
              this.ballVel.x -= 1.75 * dot * nx;
              this.ballVel.z -= 1.75 * dot * nz;
              this.audio.playPostHit();
              this.audio.playCrowdGasp();
              this.commentator.announce('post');
            }
          }
        }
      });

      if (Math.abs(this.ballPos.z) <= halfG) {
        const dx = this.ballPos.x - gx;
        const dy = this.ballPos.y - GOAL_HEIGHT;
        const d = Math.hypot(dx, dy);
        if (d < postRadius && d > 0.001) {
          const nx = dx / d;
          const ny = dy / d;
          this.ballPos.x = gx + nx * postRadius;
          this.ballPos.y = GOAL_HEIGHT + ny * postRadius;
          const dot = this.ballVel.x * nx + this.ballVel.y * ny;
          if (dot < 0) {
            this.ballVel.x -= 1.72 * dot * nx;
            this.ballVel.y -= 1.72 * dot * ny;
            this.audio.playPostHit();
            this.audio.playCrowdGasp();
            this.commentator.announce('post');
          }
        }
      }
    });
  }

  private checkGoalsAndBoundaries(): void {
    const halfG = GOAL_WIDTH / 2 - 0.14;
    const ar = this.language === 'ar';

    if (
      Math.abs(this.ballPos.x) > HALF_L + BALL_RADIUS * 0.65 &&
      Math.abs(this.ballPos.z) < halfG &&
      this.ballPos.y < GOAL_HEIGHT - 0.1
    ) {
      const ballInRightGoal = this.ballPos.x > 0;
      const scoringTeam: TeamSide =
        this.getAttackDir('home') === (ballInRightGoal ? 1 : -1) ? 'home' : 'away';

      this.handleGoalScored(scoringTeam, ballInRightGoal);
      return;
    }

    if (Math.abs(this.ballPos.z) > HALF_W + 0.4) {
      const awarded: TeamSide = this.lastTouchTeam === 'home' ? 'away' : 'home';
      const spot = new THREE.Vector3(
        THREE.MathUtils.clamp(this.ballPos.x, -HALF_L + 1.5, HALF_L - 1.5),
        0,
        this.ballPos.z > 0 ? HALF_W : -HALF_W,
      );
      const awardedName = this.cName(awarded);
      this.audio.playWhistle('short');
      this.commentator.announce('throw_in', { team: awardedName });
      this.setupSetPiece(
        'throw_in',
        awarded,
        spot,
        ar ? 'رمية تماس' : 'Throw-In',
        ar ? `لصالح ${awardedName}` : `Awarded to ${awardedName}`,
        'sky',
      );
      return;
    }

    if (Math.abs(this.ballPos.x) > HALF_L + 0.45) {
      const crossedRight = this.ballPos.x > 0;
      const defendingTeam: TeamSide =
        this.getAttackDir('home') === (crossedRight ? -1 : 1) ? 'home' : 'away';
      const attackingTeam: TeamSide = defendingTeam === 'home' ? 'away' : 'home';

      this.audio.playWhistle('short');

      if (this.lastTouchTeam === defendingTeam) {
        const atkStats = attackingTeam === 'home' ? this.homeStats : this.awayStats;
        atkStats.corners++;
        const atkName = this.cName(attackingTeam);
        this.pushEvent(
          attackingTeam,
          'corner',
          atkName,
          ar ? 'ركلة ركنية خطيرة' : `Corner kick for ${atkName}`,
        );
        const cornerSpot = new THREE.Vector3(
          crossedRight ? HALF_L - 0.55 : -HALF_L + 0.55,
          0,
          this.ballPos.z >= 0 ? HALF_W - 0.55 : -HALF_W + 0.55,
        );
        this.audio.playApplause();
        this.commentator.announce('corner', { team: atkName });
        this.setupSetPiece(
          'corner_kick',
          attackingTeam,
          cornerSpot,
          ar ? 'ركلة ركنية!' : 'Corner Kick!',
          ar ? `لصالح ${atkName}` : `Awarded to ${atkName}`,
          'amber',
        );
      } else {
        const defName = this.cName(defendingTeam);
        if (Math.abs(this.ballPos.z) < 9.5) {
          this.audio.playCrowdGasp();
          this.commentator.announce('shot_wide', {
            player: this.lastTouchPlayer ? this.pName(this.lastTouchPlayer) : undefined,
          });
        } else {
          this.commentator.announce('goal_kick', { team: defName });
        }
        const gkSpot = new THREE.Vector3(
          crossedRight ? HALF_L - 5.2 : -HALF_L + 5.2,
          0,
          this.ballPos.z >= 0 ? 3.5 : -3.5,
        );
        this.setupSetPiece(
          'goal_kick',
          defendingTeam,
          gkSpot,
          ar ? 'ركلة مرمى' : 'Goal Kick',
          ar ? `لصالح ${defName}` : `Awarded to ${defName}`,
          'sky',
        );
      }
    }
  }

  private handleGoalScored(scoringTeam: TeamSide, inRightGoal: boolean): void {
    this.phase = 'goal_celebration';
    this.phaseTimer = 3.4;
    this.replayGoalX = inRightGoal ? HALF_L : -HALF_L;
    this.ballOwner = null;
    this.intendedReceiver = null;
    this.passFlightTimer = 0;
    this.celebrationTeam = scoringTeam;
    this.celebrationScorer =
      this.lastTouchPlayer && this.lastTouchPlayer.team === scoringTeam
        ? this.lastTouchPlayer
        : (this.players.find(
            (pl) => pl.team === scoringTeam && pl.role === 'ST' && !pl.sentOff,
          ) ?? null);
    this.celebrationSecondBurstDone = false;
    // Rotate celebration styles goal by goal: jump, knee-slide, spin, dance.
    this.celebrationStyle = ((this.homeStats.goals + this.awayStats.goals) % 4) as 0 | 1 | 2 | 3;
    this.lastTouchTeam = scoringTeam;
    this.resetPossessionTracking();
    this.celebrationTeam = scoringTeam;

    if (inRightGoal) this.rightNetRipple = 1.35;
    else this.leftNetRipple = 1.35;

    this.ballVel.multiplyScalar(0.24);

    const stats = scoringTeam === 'home' ? this.homeStats : this.awayStats;
    stats.goals++;

    const ar = this.language === 'ar';
    const fallbackMember =
      scoringTeam === 'home' ? this.homeClub.roster[6] : this.awayClub.roster[6];
    const scorerName =
      this.lastTouchPlayer && this.lastTouchPlayer.team === scoringTeam
        ? this.pName(this.lastTouchPlayer)
        : ar
          ? fallbackMember.name
          : fallbackMember.nameEn;
    const clubName = this.cName(scoringTeam);

    this.pushEvent(
      scoringTeam,
      'goal',
      scorerName,
      ar ? `هدف رائع بتوقيع ${scorerName}!` : `Brilliant goal scored by ${scorerName}!`,
    );
    this.crowdExcitement = 1.0;

    this.audio.playNetSwish();
    this.audio.playWhistle('long');
    this.audio.playGoalRoar(scoringTeam === 'home');
    this.audio.playApplause();
    this.burstConfetti(this.replayGoalX * 0.94, 0, scoringTeam, 170);
    if (this.celebrationScorer) {
      this.burstConfetti(
        this.celebrationScorer.pos.x,
        this.celebrationScorer.pos.z,
        scoringTeam,
        110,
      );
    }
    this.kickShake = Math.max(this.kickShake, 0.12);
    this.fovKick = Math.max(this.fovKick, 2.6);
    this.vibrate(scoringTeam === 'home' ? [45, 60, 45, 60, 90] : 35);
    this.commentator.announce('goal', { player: scorerName, team: clubName });

    this.showBanner(
      ar ? 'هدف!! جوووول!' : 'GOOOAL!!',
      ar ? `${scorerName} يسجل لصالح ${clubName}` : `${scorerName} scores for ${clubName}`,
      scoringTeam === 'home' ? 'emerald' : 'rose',
      3.2,
    );
    this.emitHud();
  }

  /**
   * Scorer sprints to the corner, teammates mob him, the conceding side
   * trudges back toward halfway. Runs on real positions so the rigs'
   * stride/celebration animation matches the movement.
   */
  private updateGoalCelebration(dt: number): void {
    const scorer = this.celebrationScorer;
    const team = this.celebrationTeam ?? this.lastTouchTeam;
    const goalSide = this.replayGoalX > 0 ? 1 : -1;
    if (
      !this.celebrationSecondBurstDone &&
      this.phaseTimer < 2.05 &&
      scorer
    ) {
      this.celebrationSecondBurstDone = true;
      this.burstConfetti(scorer.pos.x, scorer.pos.z, team, 130);
      this.audio.playApplause();
    }

    let mateIdx = 0;
    for (const p of this.players) {
      if (p.sentOff) continue;
      p.kickTimer = Math.max(0, p.kickTimer - dt);
      let tx: number;
      let tz: number;
      let speed: number;
      if (p === scorer) {
        tx = goalSide * (HALF_L - 3.2);
        tz = (scorer.pos.z >= 0 ? 1 : -1) * (HALF_W - 4.5);
        speed = 7.6;
      } else if (p.team === team && p.role !== 'GK' && scorer) {
        const ring = 1.7 + (mateIdx % 3) * 0.9;
        const ang = mateIdx * 1.25;
        mateIdx++;
        tx = scorer.pos.x + Math.cos(ang) * ring;
        tz = scorer.pos.z + Math.sin(ang) * ring;
        speed = 7.0;
      } else if (p.team === team) {
        tx = p.pos.x * 0.55;
        tz = p.pos.z * 0.5;
        speed = 4.2;
      } else {
        // Conceding side: slow walk back, no celebration pose.
        tx = p.homeAnchorX * this.getAttackDir(p.team) * HALF_L * 0.42;
        tz = p.homeAnchorZ * HALF_W * 0.7;
        speed = 3.1;
      }
      const dx = tx - p.pos.x;
      const dz = tz - p.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.1) {
        p.vel.x = THREE.MathUtils.damp(p.vel.x, (dx / dist) * speed, 6, dt);
        p.vel.z = THREE.MathUtils.damp(p.vel.z, (dz / dist) * speed, 6, dt);
        p.facing = this.dampAngle(p.facing, Math.atan2(dx, dz), 9, dt);
      } else {
        p.vel.multiplyScalar(Math.pow(0.02, dt));
        if (p.team === team) {
          p.facing = this.dampAngle(
            p.facing,
            Math.atan2(-goalSide, p.pos.z >= 0 ? -0.6 : 0.6),
            6,
            dt,
          );
        }
      }
      p.pos.addScaledVector(p.vel, dt);
      this.clampPlayerToStadium(p);
    }
  }

  private updateReferee(dt: number): void {
    const targetX = THREE.MathUtils.clamp(this.ballPos.x * 0.72, -HALF_L + 10, HALF_L - 10);
    const targetZ = THREE.MathUtils.clamp(
      this.ballPos.z + (this.ballPos.z > 0 ? -11 : 11),
      -HALF_W + 4,
      HALF_W - 4,
    );
    const dx = targetX - this.referee.pos.x;
    const dz = targetZ - this.referee.pos.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 1.2) {
      const speed = Math.min(8.5, dist * 1.4);
      this.referee.vel.x = THREE.MathUtils.damp(this.referee.vel.x, (dx / dist) * speed, 6, dt);
      this.referee.vel.z = THREE.MathUtils.damp(this.referee.vel.z, (dz / dist) * speed, 6, dt);
      this.referee.pos.addScaledVector(this.referee.vel, dt);
    } else {
      this.referee.vel.multiplyScalar(Math.pow(0.05, dt));
    }

    this.referee.facing = this.dampAngle(
      this.referee.facing,
      Math.atan2(this.ballPos.x - this.referee.pos.x, this.ballPos.z - this.referee.pos.z),
      8,
      dt,
    );
  }

  private updateAllCharacterRigs(dt: number): void {
    for (const p of this.players) {
      if (p.sentOff) {
        p.rig.root.visible = false;
        continue;
      }

      const speed = Math.hypot(p.vel.x, p.vel.z);
      p.stridePhase += dt * (2.5 + speed * 1.22);

      p.rig.root.position.copy(p.pos);
      p.rig.root.rotation.y = p.facing;

      const celebrating =
        this.phase === 'goal_celebration' &&
        p.team === (this.celebrationTeam ?? this.lastTouchTeam);
      const throwInPose = this.phase === 'throw_in' && p === this.setPieceTaker;

      animateCharacterRig(p.rig, {
        speed,
        phase: p.stridePhase,
        kickTimer: p.kickTimer,
        tackleTimer: p.tackleTimer,
        skillTimer: p.skillTimer,
        diveDir: p.diveDir,
        diveTimer: p.diveTimer,
        celebrating,
        celebrationStyle:
          p === this.celebrationScorer
            ? this.celebrationStyle
            : (((this.celebrationStyle + p.number) % 4) as 0 | 1 | 2 | 3),
        throwInPose,
        elapsed: this.elapsed,
      });

      if (p.rig.indicatorRing && p.rig.powerArc) {
        const isControlled = p === this.controlledPlayer && this.phase !== 'menu';
        p.rig.indicatorRing.visible = isControlled;
        p.rig.powerArc.visible = isControlled && this.chargingShot && this.shotPower > 0.05;
        if (p.rig.powerArc.visible) {
          const s = 0.8 + this.shotPower * 0.45;
          p.rig.powerArc.scale.set(s, s, 1);
          const col = this.shotPower > 0.85 ? '#ef4444' : this.shotPower > 0.55 ? '#f59e0b' : '#22c55e';
          (p.rig.powerArc.material as THREE.MeshBasicMaterial).color.set(col);
        }
      }
    }

    const refSpeed = Math.hypot(this.referee.vel.x, this.referee.vel.z);
    this.referee.stridePhase += dt * (2.2 + refSpeed * 1.15);
    this.referee.rig.root.position.copy(this.referee.pos);
    this.referee.rig.root.rotation.y = this.referee.facing;
    animateCharacterRig(this.referee.rig, {
      speed: refSpeed,
      phase: this.referee.stridePhase,
      kickTimer: 0,
      tackleTimer: 0,
      diveDir: 0,
      diveTimer: 0,
      celebrating: false,
      throwInPose: false,
      showCardColor: this.referee.cardColor,
      elapsed: this.elapsed,
    });
    this.updateAimArrow();
  }

  /**
   * Feet-level direction arrow for the human: cyan toward the pass target
   * it will actually pick; while charging, it swings to the goal, lengthens
   * and turns green->amber->red with shot power.
   */
  private updateAimArrow(): void {
    const p = this.controlledPlayer;
    const show =
      p !== null &&
      !p.sentOff &&
      this.phase === 'playing' &&
      this.ballOwner === p &&
      !this.isPaused;
    this.aimArrow.visible = show;
    if (!show || !p) return;

    let tx: number;
    let tz: number;
    let length: number;
    if (this.chargingShot) {
      const dir = this.getAttackDir(p.team);
      const m = this.getHumanMoveDir();
      const gk = this.players.find(
        (pl) => pl.team !== p.team && pl.role === 'GK' && !pl.sentOff,
      );
      const aimZ =
        Math.abs(m.z) > 0.15
          ? THREE.MathUtils.clamp(m.z * GOAL_WIDTH * 0.56, -GOAL_WIDTH * 0.52, GOAL_WIDTH * 0.52)
          : (gk && gk.pos.z > 0 ? -1 : 1) * GOAL_WIDTH * 0.34;
      tx = dir * HALF_L;
      tz = aimZ;
      length = 4.5 + this.shotPower * 9.5;
      this.aimArrowMat.color.set(
        this.shotPower > 0.85 ? '#ef4444' : this.shotPower > 0.55 ? '#f59e0b' : '#22c55e',
      );
      this.aimArrowMat.opacity = 0.95;
    } else {
      const target = this.findBestPassTarget(p, this.getPassAim(p));
      if (target) {
        tx = target.pos.x;
        tz = target.pos.z;
        length = THREE.MathUtils.clamp(p.pos.distanceTo(target.pos) * 0.55, 3.2, 8.5);
      } else {
        const aim = this.getPassAim(p);
        tx = p.pos.x + aim.x * 10;
        tz = p.pos.z + aim.z * 10;
        length = 5;
      }
      this.aimArrowMat.color.set('#22d3ee');
      this.aimArrowMat.opacity = 0.8 + Math.sin(this.elapsed * 6) * 0.15;
    }

    const dx = tx - p.pos.x;
    const dz = tz - p.pos.z;
    this.aimArrow.position.set(p.pos.x, 0.06, p.pos.z);
    this.aimArrow.rotation.y = Math.atan2(dx, dz);
    this.aimShaft.scale.set(1, 1, length);
    this.aimHead.position.set(0, 0, length + 0.55);
    const headScale = this.chargingShot ? 1 + this.shotPower * 0.5 : 1;
    this.aimHead.scale.set(headScale, 1, headScale);
  }

  private clampPlayerToStadium(p: PlayerEntity): void {
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, -HALF_L - 1.5, HALF_L + 1.5);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, -HALF_W - 1.5, HALF_W + 1.5);
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private updateMenuShowcaseCamera(dt: number): void {
    const angle = this.elapsed * 0.14;
    _camDesiredPos.set(Math.sin(angle) * 56, 28 + Math.sin(angle * 2) * 3, Math.cos(angle) * 44);
    _camDesiredLook.set(0, 1.5, 0);
    this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-3 * dt));
    _camCurrentLook.lerp(_camDesiredLook, 1 - Math.exp(-4 * dt));
    this.camera.lookAt(_camCurrentLook);
  }

  private updateCamera(dt: number): void {
    if (this.phase === 'goal_celebration' && this.celebrationScorer) {
      const scorer = this.celebrationScorer;
      const goalSide = this.replayGoalX > 0 ? 1 : -1;
      _camDesiredPos.set(
        scorer.pos.x - goalSide * 12.5,
        6.2,
        scorer.pos.z + (scorer.pos.z >= 0 ? -10.5 : 10.5),
      );
      _camDesiredLook.set(scorer.pos.x, 1.25, scorer.pos.z);
    } else if (this.phase === 'penalty_shootout') {
      _camDesiredPos.set(HALF_L - 21.5, 5.4, 2.2);
      _camDesiredLook.set(HALF_L, 1.4, 0);
    } else if (this.phase === 'penalty_kick' && this.setPieceTaker) {
      const dir = this.getAttackDir(this.setPieceTaker.team);
      _camDesiredPos.set(this.setPieceSpot.x - dir * 13.5, 6.2, this.setPieceSpot.z + 2.5);
      _camDesiredLook.set(dir * HALF_L, 1.4, 0);
    } else if (this.cameraMode === 'broadcast') {
      const portrait = this.camera.aspect < 1;
      const bx = THREE.MathUtils.clamp(this.ballPos.x * 0.68, -28, 28);
      const bz = THREE.MathUtils.clamp(this.ballPos.z * 0.32, -8, 8);
      // Portrait: closer, lower broadcast angle so footballers are big and readable
      _camDesiredPos.set(bx, portrait ? 19.5 : 27.5, (portrait ? 31 : 42.5) + bz);
      _camDesiredLook.set(this.ballPos.x * 0.85, 0.5, this.ballPos.z * 0.52);
    } else if (this.cameraMode === 'action') {
      const portrait = this.camera.aspect < 1;
      const bx = THREE.MathUtils.clamp(this.ballPos.x * 0.85, -36, 36);
      const bz = THREE.MathUtils.clamp(this.ballPos.z * 0.5, -14, 14);
      _camDesiredPos.set(bx, portrait ? 13 : 16.5, (portrait ? 20 : 25.5) + bz);
      _camDesiredLook.set(this.ballPos.x, 0.8, this.ballPos.z * 0.72);
    } else if (this.cameraMode === 'tactical') {
      _camDesiredPos.set(this.ballPos.x * 0.3, 46, 32);
      _camDesiredLook.set(this.ballPos.x * 0.45, 0, this.ballPos.z * 0.25);
    } else {
      const dir = this.getAttackDir(this.controlledPlayer?.team ?? 'home');
      const focus = this.controlledPlayer ? this.controlledPlayer.pos : this.ballPos;
      _camDesiredPos.set(focus.x - dir * 18, 12.5, focus.z * 0.65);
      _camDesiredLook.set(focus.x + dir * 14, 1.2, this.ballPos.z * 0.5);
    }

    const posAlpha = 1 - Math.exp(-4.6 * dt);
    const lookAlpha = 1 - Math.exp(-6.5 * dt);
    this.camera.position.lerp(_camDesiredPos, posAlpha);
    _camCurrentLook.lerp(_camDesiredLook, lookAlpha);
    this.camera.lookAt(_camCurrentLook);
    this.applyCameraKick(dt);
  }

  private emitHud(): void {
    const radar: RadarDot[] =
      this.onlineRole === 'guest' && this.replicaRadar
        ? this.replicaRadar
        : this.players.map((p) => ({
            id: p.id,
            x: p.pos.x / HALF_L,
            z: p.pos.z / HALF_W,
            team: p.team,
            controlled: p === this.controlledPlayer,
            sentOff: p.sentOff,
          }));
    if (!(this.onlineRole === 'guest' && this.replicaRadar)) {
      radar.push({
        id: 'ball',
        x: this.ballPos.x / HALF_L,
        z: this.ballPos.z / HALF_W,
        team: 'ball',
      });
    }

    const activeHomePlayers: ActivePlayerSummary[] = this.players
      .filter((p) => p.team === 'home')
      .map((p) => ({
        id: p.id,
        name: p.name,
        nameEn: p.nameEn,
        number: p.number,
        role: p.role,
        stamina: Math.round(p.stamina),
        sentOff: p.sentOff,
      }));

    const skillCooldown =
      this.onlineRole === 'guest'
        ? this.replicaGuestSkillCooldown
        : this.controlledPlayer
          ? Math.min(1, Math.max(0, this.controlledPlayer.skillCooldown / 2.6))
          : 0;

    this.onHudUpdate({
      language: this.language,
      phase: this.phase,
      half: this.half,
      matchMinutes: this.getCurrentMatchMinute(),
      stoppageMinutes: this.stoppageMinutes,
      isPaused: this.isPaused,
      homeClub: this.homeClub,
      awayClub: this.awayClub,
      homeStats: { ...this.homeStats },
      awayStats: { ...this.awayStats },
      controlledPlayerName: this.controlledPlayer ? this.pName(this.controlledPlayer) : '',
      controlledPlayerNumber: this.controlledPlayer?.number || 0,
      controlledPlayerStamina: Math.round(this.controlledPlayer?.stamina ?? 100),
      shotPower: this.shotPower,
      skillCooldown,
      tactic: this.tactic,
      formation: this.formation,
      weather: this.weather,
      stadiumTheme: this.stadiumTheme,
      isReplay: this.phase === 'goal_replay',
      isKnockout: this.isKnockout,
      subsRemaining: this.subsRemaining,
      activeHomePlayers,
      homeBench: this.homeBench.map((b) => ({ ...b })),
      shootout: this.shootout ? { ...this.shootout } : null,
      bannerTitle: this.bannerTitle,
      bannerSubtitle: this.bannerSubtitle,
      bannerAccent: this.bannerAccent,
      commentaryText: this.commentaryText,
      setPieceTeam: this.setPieceTeam,
      events: this.events.slice(0, 10),
      radar,
      cameraMode: this.cameraMode,
      lighting: this.lighting,
      crowdExcitement: this.crowdExcitement,
      webglLost: this.contextLost,
    });
  }

  private afterDraw(cb: () => void): void {
    if (this.contextLost) {
      this.frameId = window.setTimeout(cb, 120);
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || gl.isContextLost?.()) {
      this.frameId = window.setTimeout(cb, 120);
      return;
    }
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed || this.contextLost) {
        try {
          gl.deleteSync(sync);
        } catch {
          // Context lost
        }
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      // Catch up to real time in fixed substeps: a single clamped dt made
      // the whole match (and its clock) run in slow motion whenever the
      // frame rate dipped on a phone.
      const frameDt = Math.min(0.5, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      const steps = Math.max(1, Math.ceil(frameDt / (1 / 60)));
      const dt = frameDt / steps;
      for (let i = 0; i < steps; i++) this.updateSimulation(dt);
      if (!this.contextLost) {
        try {
          this.renderer.render(this.scene, this.camera);
        } catch {
          this.contextLost = true;
          this.emitHud();
        }
      }

      this.hudEmitAccum += frameDt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.contextRecoveryTimer !== null) {
      window.clearTimeout(this.contextRecoveryTimer);
      this.contextRecoveryTimer = null;
    }

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener(
        'webglcontextlost',
        this.handleContextLost,
      );
      this.renderer.domElement.removeEventListener(
        'webglcontextrestored',
        this.handleContextRestored,
      );
    }

    this.audio.dispose();
    this.commentator.dispose();
    this.stadium.dispose();

    for (const p of this.players) {
      this.scene.remove(p.rig.root);
      disposeCharacterRig(p.rig, this.shadowTexture);
    }
    this.players = [];

    if (this.referee) {
      this.scene.remove(this.referee.rig.root);
      disposeCharacterRig(this.referee.rig, this.shadowTexture);
    }

    if (this.ballMesh) {
      this.scene.remove(this.ballMesh);
      this.ballMesh.geometry.dispose();
      const mat = this.ballMesh.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    if (this.ballShadow) {
      this.scene.remove(this.ballShadow);
      this.ballShadow.geometry.dispose();
      (this.ballShadow.material as THREE.Material).dispose();
    }

    this.scene.remove(this.aimArrow, this.ballTrail, this.confetti);
    this.aimShaft.geometry.dispose();
    this.aimHead.geometry.dispose();
    this.aimArrowMat.dispose();
    this.ballTrail.geometry.dispose();
    this.ballTrailMat.dispose();
    this.confetti.geometry.dispose();
    this.confettiMat.dispose();

    this.shadowTexture.dispose();

    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
      this.scene.environment = null;
    }

    this.renderer.dispose();
  }
}
