import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { StadiumAudioEngine } from './audio';
import { MatchCommentator } from './commentator';
import { getClubName } from './i18n';
import {
  animateCharacterRig,
  ArticulatedCharacterRig,
  buildCharacterRig,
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
  CameraMode,
  ClubKit,
  CLUBS,
  createEmptyTeamStats,
  DifficultyLevel,
  GameHudSnapshot,
  Language,
  MatchEvent,
  MatchPhase,
  PlayerRole,
  RadarDot,
  StadiumLighting,
  TeamMatchStats,
  TeamSide,
} from './types';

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
  homeAnchorX: number; // Normalized anchor when attacking +X (-1..1)
  homeAnchorZ: number; // Normalized Z anchor (-1..1)
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  facing: number; // Radians (0 = +Z, Math.PI/2 = +X)
  stamina: number; // 0..100
  stridePhase: number;
  kickTimer: number;
  tackleTimer: number;
  tackleCooldown: number;
  diveTimer: number;
  diveDir: number;
  stunTimer: number;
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

export interface VirtualInputState {
  moveX: number; // -1..1
  moveZ: number; // -1..1
  sprint: boolean;
}

const FORMATION_ANCHORS: Record<PlayerRole, { x: number; z: number }> = {
  GK: { x: -0.94, z: 0 },
  LB: { x: -0.58, z: -0.44 },
  RB: { x: -0.58, z: 0.44 },
  CM: { x: -0.22, z: -0.18 },
  CAM: { x: 0.08, z: 0.2 },
  LW: { x: 0.4, z: -0.46 },
  ST: { x: 0.52, z: 0.14 },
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

export class FootballEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: GameHudSnapshot) => void;
  private onMatchComplete: (
    homeClub: ClubKit,
    awayClub: ClubKit,
    homeStats: TeamMatchStats,
    awayStats: TeamMatchStats,
    difficulty: DifficultyLevel,
  ) => void;

  public readonly audio = new StadiumAudioEngine();
  public readonly commentator: MatchCommentator;

  private language: Language = 'ar';
  private commentaryText: string | null = null;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private stadium!: StadiumRig;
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
  private halfRealSeconds = 180; // 3 mins per half default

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
    ) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onMatchComplete = onMatchComplete;
    this.commentator = new MatchCommentator((text) => {
      this.commentaryText = text;
      this.emitHud();
    });

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Procedural Studio Environment Map for crisp metallic goalposts & leather sheen
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.5, 420);
    this.camera.position.set(0, 29, 44);
    this.camera.lookAt(0, 0, 0);

    this.shadowTexture = createContactShadowTexture();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Build Stadium, Ball, Referee, and Default Clubs
    this.stadium = buildStadium(
      this.scene,
      this.homeClub.primaryColor,
      this.awayClub.primaryColor,
      maxAniso,
      this.isSoftwareGl,
    );
    this.buildBall(maxAniso);
    this.buildReferee(maxAniso);
    this.rebuildTeams(this.homeClub, this.awayClub);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event Listeners
    this.handleResize = this.handleResize.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handleContextLost = this.handleContextLost.bind(this);

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.emitHud();
    this.startLoop();
  }

  private handleContextLost(e: Event): void {
    e.preventDefault();
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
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

  private rebuildTeams(home: ClubKit, away: ClubKit): void {
    // Clean up existing player meshes
    for (const p of this.players) {
      this.scene.remove(p.rig.root);
    }
    this.players = [];

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const spawnClub = (club: ClubKit, team: TeamSide) => {
      club.roster.forEach((member, idx) => {
        const isGK = member.role === 'GK';
        const anchor = FORMATION_ANCHORS[member.role];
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
          id: `${team}-${member.role}-${member.number}`,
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
          diveTimer: 0,
          diveDir: 0,
          stunTimer: 0,
          yellowCards: 0,
          sentOff: false,
          offsideFlag: false,
          rig,
        });
      });
    };

    spawnClub(home, 'home');
    spawnClub(away, 'away');
    this.positionForKickoff('home');
  }

  /** Direction of attack along X (+1 = attacking right goal, -1 = attacking left goal) */
  private getAttackDir(team: TeamSide): 1 | -1 {
    if (this.half === 1) return team === 'home' ? 1 : -1;
    return team === 'home' ? -1 : 1;
  }

  public startNewMatch(
    homeClub: ClubKit,
    awayClub: ClubKit,
    difficulty: DifficultyLevel,
    halfMinutes: 2 | 3 | 5,
  ): void {
    this.audio.unlock();
    this.homeClub = homeClub;
    this.awayClub = awayClub;
    this.difficulty = difficulty;
    this.halfRealSeconds = halfMinutes * 60;

    // Rebuild stadium crowd colors & player kits
    this.scene.remove(this.stadium.group);
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.stadium = buildStadium(
      this.scene,
      homeClub.primaryColor,
      awayClub.primaryColor,
      maxAniso,
      this.isSoftwareGl,
    );
    this.stadium.applyLighting(this.lighting);
    this.rebuildTeams(homeClub, awayClub);

    this.half = 1;
    this.halfElapsedReal = 0;
    this.stoppageMinutes = 2;
    this.homeStats = createEmptyTeamStats();
    this.awayStats = createEmptyTeamStats();
    this.events = [];
    this.isPaused = false;
    this.matchRecorded = false;

    this.audio.setLiveMatch(true);
    const homeName = getClubName(homeClub, this.language);
    const awayName = getClubName(awayClub, this.language);
    this.startKickoff(
      'home',
      this.language === 'ar' ? 'بداية الشوط الأول' : 'First Half Kick-Off',
      this.language === 'ar' ? `${homeName} ضد ${awayName}` : `${homeName} vs ${awayName}`,
    );
    this.commentator.announce('kickoff', { homeTeam: homeName, awayTeam: awayName });
  }

  public setLanguage(lang: Language): void {
    this.language = lang;
    this.commentator.setLanguage(lang);
    this.emitHud();
  }

  private pName(p: PlayerEntity): string {
    return this.language === 'ar' ? p.name : p.nameEn;
  }

  private cName(team: TeamSide): string {
    return getClubName(team === 'home' ? this.homeClub : this.awayClub, this.language);
  }

  public returnToMenu(): void {
    this.phase = 'menu';
    this.isPaused = false;
    this.audio.setLiveMatch(false);
    this.commentator.stopSpeech();
    this.commentaryText = null;
    this.bannerTitle = null;
    this.bannerSubtitle = null;
    this.positionForKickoff('home');
    this.emitHud();
  }

  public startSecondHalf(): void {
    if (this.phase !== 'halftime') return;
    this.audio.unlock();
    this.half = 2;
    this.halfElapsedReal = 0;
    this.stoppageMinutes = 3;
    // Recover half-time stamina!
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
    if (this.phase === 'menu' || this.phase === 'halftime' || this.phase === 'fulltime') return;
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

  public triggerPassOrSwitch(): void {
    this.audio.unlock();
    if (this.isPaused) return;
    if (this.handleSetPieceAction('pass')) return;
    if (this.phase !== 'playing') return;

    if (this.ballOwner && this.ballOwner.team === 'home') {
      this.performPass(this.ballOwner, false);
    } else {
      this.switchControlledPlayer();
    }
  }

  public triggerLobOrTackle(): void {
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
    this.audio.unlock();
    if (this.isPaused) return;
    if (this.phase === 'playing' || this.isHumanSetPiece()) {
      this.chargingShot = true;
      this.shotPower = 0.25;
    }
  }

  public triggerShootRelease(): void {
    if (!this.chargingShot) return;
    this.chargingShot = false;
    const power = Math.max(0.45, this.shotPower);
    this.shotPower = 0;

    if (this.handleSetPieceAction('shoot', power)) return;
    if (this.phase !== 'playing') return;

    if (this.ballOwner && this.ballOwner.team === 'home') {
      this.performShot(this.ballOwner, power);
    } else if (this.controlledPlayer) {
      // Quick standing tackle / block lunge if user taps Shoot while defending
      const dist = this.controlledPlayer.pos.distanceTo(this.ballPos);
      if (dist < 2.2) {
        this.performShot(this.controlledPlayer, power * 0.85);
      }
    }
  }

  public switchControlledPlayer(): void {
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

  private startKickoff(kickingTeam: TeamSide, title: string, subtitle: string): void {
    this.phase = 'kickoff';
    this.phaseTimer = 1.65;
    this.setPieceTeam = kickingTeam;
    this.positionForKickoff(kickingTeam);
    this.showBanner(title, subtitle, 'emerald', 2.4);
    this.audio.playWhistle('short');
    this.audio.playApplause();
    this.emitHud();
  }

  private positionForKickoff(kickingTeam: TeamSide): void {
    this.ballPos.set(0, BALL_RADIUS, 0);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.ballOwner = null;
    this.kickLockTimer = 0;

    for (const p of this.players) {
      p.vel.set(0, 0, 0);
      p.tackleTimer = 0;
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
      // Every player strictly inside their own half at kick-off (FIFA Law 8)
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

    // Controlled player starts as striker
    const homeST =
      this.players.find((p) => p.team === 'home' && !p.sentOff && p.role === 'ST') ||
      this.players.find((p) => p.team === 'home' && !p.sentOff && p.role !== 'GK') ||
      null;
    this.controlledPlayer = homeST;

    this.referee.pos.set(0, 0, -11);
    this.referee.facing = 0;
  }

  private showBanner(
    title: string,
    subtitle: string,
    accent: 'emerald' | 'amber' | 'rose' | 'sky',
    duration = 2.6,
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

  // ===================== FIFA RULES & SET PIECES =====================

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
    this.setPieceAutoTimer = awardedTo === 'away' ? 1.35 : 5.5;
    this.ballOwner = null;
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.chargingShot = false;
    this.shotPower = 0;

    // Pick taker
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
      // FIFA Law 14: Ball on 11m penalty spot, GK on goal line, everyone else outside penalty box!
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
          // Wait outside the 18-yard box arc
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

      // Position teammates & defenders with minimum distance (9.15m FIFA rule for free kicks/corners)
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
          if (p.team === awardedTo) {
            // Attackers flood the penalty box for header/volley
            const idx = this.players.indexOf(p);
            p.pos.set(
              dir * (HALF_L - 8.5 - (idx % 3) * 3.8),
              0,
              ((idx % 5) - 2) * 4.4,
            );
          } else {
            // Defenders mark tightly inside box
            const idx = this.players.indexOf(p);
            p.pos.set(
              dir * (HALF_L - 6.8 - (idx % 3) * 3.2),
              0,
              ((idx % 5) - 2) * 3.8,
            );
          }
        } else if (type === 'free_kick' && p.team !== awardedTo && wallCount < 2) {
          // 2-player defensive wall 9m toward defended goal
          const toGoalX = dir * HALF_L - spot.x;
          const toGoalZ = -spot.z;
          const len = Math.hypot(toGoalX, toGoalZ) || 1;
          const nx = toGoalX / len;
          const nz = toGoalZ / len;
          const perpX = -nz;
          const perpZ = nx;
          const offsetSide = wallCount === 0 ? -0.55 : 0.55;
          p.pos.set(
            THREE.MathUtils.clamp(spot.x + nx * 8.6 + perpX * offsetSide, -HALF_L + 3, HALF_L - 3),
            0,
            THREE.MathUtils.clamp(spot.z + nz * 8.6 + perpZ * offsetSide, -HALF_W + 2, HALF_W - 2),
          );
          p.facing = Math.atan2(-nx, -nz);
          wallCount++;
        } else {
          // Ensure opponents stay at least 7.5m away from free kick / goal kick spot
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
      // Aim using directional input (or smart AI corner)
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
      // Overhead throw toward nearest open teammate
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
      // Whipped curling cross into the 6-yard / penalty box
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
      // Booming clearance downfield
      const targetZ = (Math.random() - 0.5) * 22;
      const speed = 24 + power * 5;
      this.ballPos.y = BALL_RADIUS + 0.05;
      this.ballVel.set(dir * speed * 0.95, 10.5, (targetZ / 30) * speed * 0.35);
      this.audio.playKick(0.92);
    } else {
      // Free kick (pass, lob, or direct shot on goal!)
      const distToGoal = Math.abs(dir * HALF_L - this.ballPos.x);
      if (kind === 'shoot' || (taker.team === 'away' && distToGoal < 30)) {
        const aimZ =
          taker.team === 'home'
            ? this.getHumanMoveDir().z * (GOAL_WIDTH * 0.38)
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

    // In 'behind' camera mode, rotate input so Up always pushes toward opponent goal
    if (this.cameraMode === 'behind') {
      const dir = this.getAttackDir('home');
      // Forward (-iz) goes along attackDir X; Right (+ix) goes along +Z * dir
      return {
        x: -iz * dir,
        z: ix * dir,
      };
    }

    return { x: ix, z: iz };
  }

  private getAimVector(p: PlayerEntity): THREE.Vector3 {
    if (p.team === 'home' && p === this.controlledPlayer) {
      const m = this.getHumanMoveDir();
      if (Math.hypot(m.x, m.z) > 0.15) {
        return _v2.set(m.x, 0, m.z).normalize();
      }
    }
    return _v2.set(Math.sin(p.facing), 0, Math.cos(p.facing)).normalize();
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
      if (dot < 0.15) continue;

      const score = dot * 3.0 - dist * 0.032 + (mate.role === 'GK' ? -0.9 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  /**
   * Evaluates FIFA Law 11 (Offside) at the exact moment a teammate plays the ball.
   * Marks teammates who are in the opponent's half, ahead of the ball, and ahead of
   * the second-to-last defender (usually the last outfield defender).
   */
  private evaluateOffsideOnPass(passer: PlayerEntity): void {
    const dir = this.getAttackDir(passer.team);
    const opponents = this.players.filter((p) => p.team !== passer.team && !p.sentOff);
    if (opponents.length < 2) return;

    // Sort opponents by closeness to their own goal (highest x * dir first)
    const oppCoords = opponents.map((o) => o.pos.x * dir).sort((a, b) => b - a);
    const secondLastDefCoord = oppCoords[1]; // GK is usually [0], last defender is [1]
    const ballCoord = this.ballPos.x * dir;
    const offsideLine = Math.max(0, ballCoord, secondLastDefCoord);

    for (const mate of this.players) {
      if (mate.team !== passer.team || mate === passer || mate.sentOff) {
        mate.offsideFlag = false;
        continue;
      }
      const mateCoord = mate.pos.x * dir;
      // Add generous 0.45m margin so offsides feel fair and clear
      mate.offsideFlag = mateCoord > offsideLine + 0.45;
    }
  }

  private performPass(passer: PlayerEntity, lofted: boolean): void {
    const aim = this.getAimVector(passer);
    const target = this.findBestPassTarget(passer, aim);

    // Evaluate FIFA offside positions at exact moment of pass
    this.evaluateOffsideOnPass(passer);

    let dx = aim.x;
    let dz = aim.z;
    let speed = lofted ? 18.5 : 19.5;

    if (target) {
      // Lead the pass slightly ahead of running teammate
      const leadX = target.pos.x + target.vel.x * 0.25;
      const leadZ = target.pos.z + target.vel.z * 0.25;
      const dist = Math.hypot(leadX - passer.pos.x, leadZ - passer.pos.z) || 1;
      dx = (leadX - passer.pos.x) / dist;
      dz = (leadZ - passer.pos.z) / dist;
      speed = THREE.MathUtils.clamp(dist * (lofted ? 0.88 : 1.05) + 5.5, 13.5, 27);
      passer.facing = Math.atan2(dx, dz);

      // Auto-switch human control smoothly to receiving teammate!
      if (passer.team === 'home' && target.role !== 'GK') {
        this.controlledPlayer = target;
      }
    }

    this.ballOwner = null;
    this.lastTouchTeam = passer.team;
    this.lastTouchPlayer = passer;
    this.kickLockTimer = 0.24;
    passer.kickTimer = 0.26;

    this.ballPos.set(
      passer.pos.x + dx * 0.72,
      BALL_RADIUS + 0.04,
      passer.pos.z + dz * 0.72,
    );
    this.ballVel.set(dx * speed, lofted ? 8.8 : 0.75, dz * speed);
    this.ballSpin.set(-dz * 3, 0, dx * 3);

    const stats = passer.team === 'home' ? this.homeStats : this.awayStats;
    stats.passesCompleted++;
    this.audio.playKick(lofted ? 0.75 : 0.56);
    if (Math.random() < 0.28) {
      this.commentator.announce('pass_play', { player: this.pName(passer) });
    }
  }

  private performShot(shooter: PlayerEntity, power: number): void {
    const dir = this.getAttackDir(shooter.team);
    const goalX = dir * HALF_L;

    // Clear offside flags on shot unless rebound (keep simple & authentic)
    this.evaluateOffsideOnPass(shooter);

    // Blend player aim with goal direction for gratifying, realistic shot placement
    let aimZ = 0;
    if (shooter.team === 'home') {
      const m = this.getHumanMoveDir();
      aimZ = THREE.MathUtils.clamp(m.z * (GOAL_WIDTH * 0.56), -GOAL_WIDTH * 0.52, GOAL_WIDTH * 0.52);
    } else {
      const accuracyJitter = this.difficulty === 'hard' ? 0.34 : this.difficulty === 'medium' ? 0.48 : 0.65;
      aimZ = (Math.random() - 0.5) * GOAL_WIDTH * (0.75 + accuracyJitter * 0.4);
    }

    const dx = goalX - shooter.pos.x;
    const dz = aimZ - shooter.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;

    // Slight realism inaccuracy if over-powered or low stamina
    const staminaPenalty = shooter.stamina < 25 ? 0.07 : 0.02;
    const skillFactor = (100 - shooter.shooting) * 0.002;
    const spread = (Math.random() - 0.5) * (staminaPenalty + skillFactor + (power > 0.92 ? 0.09 : 0));

    const finalDx = nx - nz * spread;
    const finalDz = nz + nx * spread;
    const speed = 22 + power * 15.5;
    const lift = 1.6 + power * 6.2;

    this.ballOwner = null;
    this.lastTouchTeam = shooter.team;
    this.lastTouchPlayer = shooter;
    this.kickLockTimer = 0.28;
    shooter.kickTimer = 0.28;
    shooter.facing = Math.atan2(finalDx, finalDz);

    this.ballPos.set(
      shooter.pos.x + finalDx * 0.75,
      BALL_RADIUS + 0.06,
      shooter.pos.z + finalDz * 0.75,
    );
    this.ballVel.set(finalDx * speed, lift, finalDz * speed);
    this.ballSpin.set(-finalDz * 6, (aimZ > 0 ? -1 : 1) * 5.5, finalDx * 6);

    const onTarget = Math.abs(aimZ) < GOAL_WIDTH * 0.52 && lift < 7.2;
    this.recordShot(shooter.team, onTarget);
    this.audio.playKick(0.85 + power * 0.15);

    // Crowd anticipates a big chance!
    if (dist < 28) {
      this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.35);
      this.commentator.announce('danger', { player: this.pName(shooter) });
    }
  }

  private performSlideTackle(tackler: PlayerEntity): void {
    if (tackler.tackleTimer > 0 || tackler.tackleCooldown > 0 || tackler.sentOff) return;
    tackler.tackleTimer = 0.42;
    tackler.tackleCooldown = 1.25;
    const lungeSpeed = 14.5;
    tackler.vel.set(Math.sin(tackler.facing) * lungeSpeed, 0, Math.cos(tackler.facing) * lungeSpeed);
  }

  /**
   * Checks slide tackle collision with the ball vs. opponent legs for FIFA Foul/Card/Penalty rules!
   */
  private checkTackleCollisions(tackler: PlayerEntity): void {
    if (tackler.tackleTimer <= 0 || this.phase !== 'playing') return;

    // 1. Clean tackle on ball?
    const ballDist = Math.hypot(
      tackler.pos.x - this.ballPos.x,
      tackler.pos.z - this.ballPos.z,
    );
    if (ballDist < 1.25 && this.ballPos.y < 0.9) {
      if (this.ballOwner && this.ballOwner.team !== tackler.team) {
        this.ballOwner.stunTimer = 0.55;
      }
      this.ballOwner = null;
      this.lastTouchTeam = tackler.team;
      this.lastTouchPlayer = tackler;
      this.kickLockTimer = 0.22;
      this.ballVel.set(
        Math.sin(tackler.facing) * 13.5,
        1.4,
        Math.cos(tackler.facing) * 13.5,
      );
      this.audio.playKick(0.65);
      tackler.tackleTimer = 0.05; // End lunge cleanly
      return;
    }

    // 2. Did tackler clip the ball carrier's legs without getting the ball? -> FOUL!
    if (this.ballOwner && this.ballOwner.team !== tackler.team) {
      const victim = this.ballOwner;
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

    // Determine if foul occurred inside the fouler's own penalty box -> PENALTY KICK!
    const foulerDefendGoalX = -this.getAttackDir(fouler.team) * HALF_L;
    const inPenaltyBox =
      Math.abs(victim.pos.x - foulerDefendGoalX) < PENALTY_BOX_DEPTH &&
      Math.abs(victim.pos.z) < PENALTY_BOX_HALF_W;

    // Determine discipline (Yellow / Red card)
    const fromBehind =
      Math.cos(fouler.facing - victim.facing) > 0.45; // Moving same direction from behind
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
            : `Yellow card shown to ${foulerName} for a reckless tackle`,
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

    // Referee blows whistle & raises card if issued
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
        cardIssued === 'red'
          ? ar
            ? `طرد ${foulerName} وركلة جزاء من نقطة 11 متر`
            : `${foulerName} sent off — 11m Penalty Kick!`
          : cardIssued === 'yellow'
            ? ar
              ? `بطاقة صفراء لـ ${foulerName} وركلة جزاء`
              : `Yellow card for ${foulerName} & Penalty Kick`
            : ar
              ? `عرقلة داخل منطقة الجزاء ضد ${victimName}`
              : `Foul inside the box on ${victimName}`,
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

  // ===================== MAIN SIMULATION STEP =====================

  private updateSimulation(dt: number): void {
    this.elapsed += dt;
    this.leftNetRipple = Math.max(0, this.leftNetRipple - dt * 1.4);
    this.rightNetRipple = Math.max(0, this.rightNetRipple - dt * 1.4);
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

    // Update animated stadium elements (crowd bounce, LED boards, corner flags, nets)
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

    if (this.isPaused) {
      return;
    }

    // Shot power bar charge
    if (this.chargingShot) {
      this.shotPower = Math.min(1, this.shotPower + dt * 1.25);
    }

    // Handle Match Clock during live play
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
          this.showBanner(
            this.language === 'ar' ? 'صافرة النهاية!' : 'Full-Time!',
            this.language === 'ar' ? 'انتهت المباراة' : 'Match Complete',
            'emerald',
            10,
          );
          this.commentator.announce('fulltime', {
            homeGoals: this.homeStats.goals,
            awayGoals: this.awayStats.goals,
          });
          if (!this.matchRecorded) {
            this.matchRecorded = true;
            this.onMatchComplete(
              this.homeClub,
              this.awayClub,
              { ...this.homeStats },
              { ...this.awayStats },
              this.difficulty,
            );
          }
          this.emitHud();
          return;
        }
      }
    }

    // Handle phase countdown timers
    if (this.phase === 'kickoff') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        // Kicking team striker immediately gets first touch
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
      this.updateBallPhysics(dt, true);
      this.updateCamera(dt);
      this.updateAllCharacterRigs(dt);
      if (this.phaseTimer <= 0) {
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
      // Keep ball positioned cleanly at set-piece spot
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

    // ===================== LIVE OPEN PLAY =====================
    this.kickLockTimer = Math.max(0, this.kickLockTimer - dt);

    // Possession stat tracking
    if (this.ballOwner) {
      if (this.ballOwner.team === 'home') this.homeStats.possessionTicks++;
      else this.awayStats.possessionTicks++;
    }

    // Dynamic crowd excitement when ball is deep in attacking third
    const dangerRatio = Math.max(0, (Math.abs(this.ballPos.x) - 24) / (HALF_L - 24));
    if (dangerRatio > 0.25) {
      this.crowdExcitement = Math.max(this.crowdExcitement, 0.35 + dangerRatio * 0.45);
    }

    this.updatePlayers(dt);
    this.updateReferee(dt);
    this.updateBallPhysics(dt, false);
    this.updateCamera(dt);
    this.updateAllCharacterRigs(dt);
  }

  private updatePlayers(dt: number): void {
    // Ensure controlled player is always valid and active
    if (!this.controlledPlayer || this.controlledPlayer.sentOff) {
      this.switchControlledPlayer();
    }

    // Auto-select closest Home outfield player when defending and ball moves far away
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

    // Identify single closest AI presser per team so players don't clump like magnets
    const findPresser = (team: TeamSide): PlayerEntity | null => {
      let best: PlayerEntity | null = null;
      let bestD = Infinity;
      for (const p of this.players) {
        if (p.team !== team || p.sentOff || p.role === 'GK') continue;
        if (team === 'home' && p === this.controlledPlayer) continue;
        const d = p.pos.distanceToSquared(this.ballPos);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    };
    const awayPresser = findPresser('away');
    const homePresser = findPresser('home');

    for (const p of this.players) {
      if (p.sentOff) continue;

      p.kickTimer = Math.max(0, p.kickTimer - dt);
      p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      p.diveTimer = Math.max(0, p.diveTimer - dt);
      p.stunTimer = Math.max(0, p.stunTimer - dt);

      if (p.tackleTimer > 0) {
        p.tackleTimer -= dt;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(Math.pow(0.08, dt));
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
      } else {
        const isPresser = p === awayPresser || p === homePresser;
        this.updateOutfieldAI(p, isPresser, dt);
      }

      this.clampPlayerToStadium(p);
      this.checkBallPickup(p);
    }

    // Soft player-to-player separation so 3D characters never clip inside each other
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
    if (mag > 0.08) {
      const hasBallFactor = this.ballOwner === p ? 0.91 : 1.0;
      const sprintBoost = sprinting ? 1.32 : 1.0;
      const staminaScale = 0.8 + (p.stamina / 100) * 0.2;
      const speed = p.baseSpeed * sprintBoost * hasBallFactor * staminaScale;

      p.vel.x = THREE.MathUtils.damp(p.vel.x, move.x * speed, 12, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, move.z * speed, 12, dt);

      const targetFacing = Math.atan2(move.x, move.z);
      p.facing = this.dampAngle(p.facing, targetFacing, 15, dt);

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

  private updateOutfieldAI(p: PlayerEntity, isPresser: boolean, dt: number): void {
    const dir = this.getAttackDir(p.team);
    const diffMult =
      p.team === 'home'
        ? 0.98
        : this.difficulty === 'hard'
          ? 1.08
          : this.difficulty === 'medium'
            ? 0.95
            : 0.82;

    // If this AI player currently owns the ball -> dribble, pass, or shoot!
    if (this.ballOwner === p) {
      const goalX = dir * HALF_L;
      const distToGoal = Math.hypot(goalX - p.pos.x, -p.pos.z);

      // Shoot if in good scoring range
      if (distToGoal < 23 && Math.abs(p.pos.z) < 16 && Math.random() < dt * (2.2 * diffMult)) {
        this.performShot(p, 0.58 + Math.random() * 0.32);
        return;
      }

      // Check pressure from nearest opponent
      let nearestOppDist = Infinity;
      for (const opp of this.players) {
        if (opp.team === p.team || opp.sentOff) continue;
        const d = opp.pos.distanceTo(p.pos);
        if (d < nearestOppDist) nearestOppDist = d;
      }

      if (nearestOppDist < 4.5 && Math.random() < dt * 2.8) {
        const aim = _v3.set(dir, 0, (Math.random() - 0.5) * 1.2).normalize();
        const mate = this.findBestPassTarget(p, aim);
        if (mate) {
          this.performPass(p, Math.random() < 0.25);
          return;
        }
      }

      // Dribble aggressively toward goal with subtle weaving
      const weaveZ = Math.sin(this.elapsed * 2.1 + p.number) * 5.5;
      const dx = goalX - p.pos.x;
      const dz = weaveZ - p.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const speed = p.baseSpeed * 0.88 * diffMult;
      p.vel.x = THREE.MathUtils.damp(p.vel.x, (dx / len) * speed, 8, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, (dz / len) * speed, 8, dt);
      p.facing = this.dampAngle(p.facing, Math.atan2(dx, dz), 10, dt);
      p.pos.addScaledVector(p.vel, dt);
      return;
    }

    // Off-ball tactical positioning
    let targetX = 0;
    let targetZ = 0;
    const teamHasBall = this.ballOwner?.team === p.team;

    if (isPresser && !teamHasBall) {
      // Press the ball / ball carrier!
      targetX = this.ballPos.x;
      targetZ = this.ballPos.z;

      // Occasional AI slide tackle when defending on medium/hard
      if (
        p.team === 'away' &&
        this.ballOwner &&
        this.ballOwner.team === 'home' &&
        p.pos.distanceTo(this.ballOwner.pos) < 3.4 &&
        p.pos.distanceTo(this.ballOwner.pos) > 1.35 &&
        Math.random() < dt * (this.difficulty === 'hard' ? 1.15 : this.difficulty === 'medium' ? 0.55 : 0.2)
      ) {
        p.facing = Math.atan2(
          this.ballOwner.pos.x - p.pos.x,
          this.ballOwner.pos.z - p.pos.z,
        );
        this.performSlideTackle(p);
        return;
      }
    } else {
      // Dynamic formation shift based on ball position
      const ballShiftX = this.ballPos.x * 0.48;
      const ballShiftZ = this.ballPos.z * 0.34;
      const attackPush = teamHasBall ? dir * 8.5 : -dir * 5.5;

      targetX = THREE.MathUtils.clamp(
        p.homeAnchorX * dir * (HALF_L * 0.66) + ballShiftX + attackPush,
        -HALF_L + 4,
        HALF_L - 4,
      );
      targetZ = THREE.MathUtils.clamp(
        p.homeAnchorZ * (HALF_W * 0.85) + ballShiftZ,
        -HALF_W + 3,
        HALF_W - 3,
      );

      // Smart strikers try to stay onside when team has ball!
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
      const urgency = isPresser ? 1.05 : dist > 10 ? 0.94 : 0.72;
      const speed = p.baseSpeed * urgency * diffMult;
      p.vel.x = THREE.MathUtils.damp(p.vel.x, (dx / dist) * speed, 8, dt);
      p.vel.z = THREE.MathUtils.damp(p.vel.z, (dz / dist) * speed, 8, dt);
      p.facing = this.dampAngle(p.facing, Math.atan2(dx, dz), 10, dt);
      p.pos.addScaledVector(p.vel, dt);
    } else {
      p.vel.multiplyScalar(Math.pow(0.05, dt));
      // Watch the ball when holding formation
      p.facing = this.dampAngle(
        p.facing,
        Math.atan2(this.ballPos.x - p.pos.x, this.ballPos.z - p.pos.z),
        8,
        dt,
      );
    }
    p.stamina = Math.min(100, p.stamina + dt * 4);
  }

  private updateGoalkeeperAI(gk: PlayerEntity, dt: number): void {
    const dir = this.getAttackDir(gk.team);
    const goalX = -dir * (HALF_L - 1.7);

    // If GK catches/controls the ball -> distribute downfield quickly!
    if (this.ballOwner === gk) {
      if (this.kickLockTimer <= 0) {
        const aim = _v3.set(dir, 0, (Math.random() - 0.5) * 0.9).normalize();
        const mate = this.findBestPassTarget(gk, aim);
        if (mate) {
          this.performPass(gk, true);
        } else {
          this.ballOwner = null;
          this.kickLockTimer = 0.35;
          this.ballVel.set(dir * 25, 9.5, (Math.random() - 0.5) * 10);
          this.audio.playKick(0.85);
        }
      }
      return;
    }

    // Track shot trajectory laterally across goal mouth
    const targetZ = THREE.MathUtils.clamp(
      this.ballPos.z * 0.62,
      -GOAL_WIDTH * 0.44,
      GOAL_WIDTH * 0.44,
    );
    const incomingShot =
      this.ballVel.x * -dir > 10 && Math.abs(this.ballPos.x - goalX) < 22;

    if (incomingShot && gk.diveTimer <= 0) {
      // Predict Z where ball crosses goal line
      const timeToLine = Math.abs((goalX - this.ballPos.x) / (this.ballVel.x || 1));
      const predZ = THREE.MathUtils.clamp(
        this.ballPos.z + this.ballVel.z * timeToLine,
        -GOAL_WIDTH * 0.48,
        GOAL_WIDTH * 0.48,
      );
      const dz = predZ - gk.pos.z;
      const gkReact =
        gk.team === 'home'
          ? 9.8
          : this.difficulty === 'hard'
            ? 10.6
            : this.difficulty === 'medium'
              ? 8.8
              : 7.2;

      if (Math.abs(dz) > 1.2 && Math.abs(dz) < 4.5 && timeToLine < 0.52) {
        gk.diveDir = dz > 0 ? 1 : -1;
        gk.diveTimer = 0.55;
        gk.vel.z = gk.diveDir * gkReact * 1.15;
      } else {
        gk.vel.z = THREE.MathUtils.clamp(dz * 5.2, -gkReact, gkReact);
      }
    } else {
      gk.vel.x = THREE.MathUtils.damp(gk.vel.x, (goalX - gk.pos.x) * 4.2, 8, dt);
      gk.vel.z = THREE.MathUtils.damp(gk.vel.z, (targetZ - gk.pos.z) * 5.5, 8, dt);
    }

    gk.pos.x = THREE.MathUtils.clamp(gk.pos.x + gk.vel.x * dt, -HALF_L + 0.7, HALF_L - 0.7);
    gk.pos.z = THREE.MathUtils.clamp(gk.pos.z + gk.vel.z * dt, -GOAL_WIDTH * 0.65, GOAL_WIDTH * 0.65);
    gk.facing = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
  }

  private checkBallPickup(p: PlayerEntity): void {
    if (this.kickLockTimer > 0 && p === this.lastTouchPlayer) return;
    const pickupHeight = p.role === 'GK' ? 2.55 : 1.45;
    if (this.ballPos.y > pickupHeight) return;

    const pickupRadius = p.role === 'GK' ? (p.diveTimer > 0 ? 1.75 : 1.35) : 0.92;
    const dist = Math.hypot(p.pos.x - this.ballPos.x, p.pos.z - this.ballPos.z);
    if (dist > pickupRadius) return;

    // Check FIFA Offside! If an attacker flagged offside receives a teammate's pass -> OFFSIDE!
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

    // Clear all offside flags once a legal touch happens
    for (const pl of this.players) pl.offsideFlag = false;

    // Goalkeeper save deflection if fast shot!
    if (p.role === 'GK' && this.ballVel.length() > 15 && this.lastTouchTeam !== p.team) {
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
      this.commentator.announce('save', { player: gkName });
      this.showBanner(
        ar ? 'تصدي مذهل!' : 'WHAT A SAVE!',
        ar ? `الحارس ${gkName} ينقذ المرمى` : `${gkName} denies the strike!`,
        'sky',
        1.8,
      );

      // Parry or catch
      if (Math.random() < 0.55) {
        this.ballOwner = p;
        this.kickLockTimer = 0.45;
      } else {
        const parryDir = this.getAttackDir(p.team);
        this.ballOwner = null;
        this.kickLockTimer = 0.28;
        this.ballVel.set(parryDir * 11.5, 4.5, (Math.random() > 0.5 ? 1 : -1) * 9.5);
      }
      this.lastTouchTeam = p.team;
      this.lastTouchPlayer = p;
      return;
    }

    // Stealing from opponent?
    if (this.ballOwner && this.ballOwner.team !== p.team) {
      if (this.ballOwner.stunTimer <= 0 && Math.random() > 0.14) return;
      this.ballOwner.stunTimer = 0.35;
    }

    if (!this.ballOwner || this.ballOwner.team !== p.team) {
      this.ballOwner = p;
      this.lastTouchTeam = p.team;
      this.lastTouchPlayer = p;
      if (p.team === 'home' && p.role !== 'GK') {
        this.controlledPlayer = p;
      }
    }
  }

  private updateBallPhysics(dt: number, inCelebration: boolean): void {
    if (this.ballOwner && !inCelebration) {
      // Smoothly dribble ball right in front of the owner's boots
      const offset = 0.64;
      const targetX = this.ballOwner.pos.x + Math.sin(this.ballOwner.facing) * offset;
      const targetZ = this.ballOwner.pos.z + Math.cos(this.ballOwner.facing) * offset;
      this.ballPos.x = THREE.MathUtils.damp(this.ballPos.x, targetX, 22, dt);
      this.ballPos.z = THREE.MathUtils.damp(this.ballPos.z, targetZ, 22, dt);
      this.ballPos.y = BALL_RADIUS;
      this.ballVel.copy(this.ballOwner.vel);

      // Roll ball naturally with dribble movement
      const speed = this.ballOwner.vel.length();
      this.ballMesh.rotation.x += speed * dt * 2.1;
    } else {
      // Free flight & grass rolling physics (gravity, Magnus curve, bounce, turf friction)
      this.ballVel.y -= GRAVITY * dt;

      // Subtle Magnus curve from spin when airborne
      if (this.ballPos.y > BALL_RADIUS + 0.1) {
        this.ballVel.x += -this.ballVel.z * this.ballSpin.y * 0.028 * dt;
        this.ballVel.z += this.ballVel.x * this.ballSpin.y * 0.028 * dt;
      }

      this.ballPos.addScaledVector(this.ballVel, dt);

      // Grass bounce & rolling friction
      if (this.ballPos.y <= BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        if (Math.abs(this.ballVel.y) > 1.8) {
          this.ballVel.y = -this.ballVel.y * 0.56;
          this.ballVel.x *= 0.88;
          this.ballVel.z *= 0.88;
        } else {
          this.ballVel.y = 0;
          const drag = Math.pow(0.32, dt);
          this.ballVel.x *= drag;
          this.ballVel.z *= drag;
          this.ballSpin.multiplyScalar(Math.pow(0.25, dt));
        }
      } else {
        // Air drag
        const airDrag = Math.pow(0.84, dt);
        this.ballVel.x *= airDrag;
        this.ballVel.z *= airDrag;
      }

      // Spin visual rotation
      this.ballMesh.rotation.z -= this.ballVel.x * dt * 2.4;
      this.ballMesh.rotation.x += this.ballVel.z * dt * 2.4;

      // Goalposts & Crossbar collisions
      this.resolveGoalpostCollisions();

      if (!inCelebration) {
        this.checkGoalsAndBoundaries();
      } else {
        // Keep ball inside goal net during goal celebration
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

    // Ball shadow scales and fades realistically with height!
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
      // Left & right vertical goal posts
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
              this.showBanner(
                this.language === 'ar' ? 'في القائم!' : 'OFF THE POST!',
                this.language === 'ar'
                  ? 'تسديدة ترتد من القائم المعدني'
                  : 'The strike rattles the upright!',
                'amber',
                1.6,
              );
            }
          }
        }
      });

      // Crossbar collision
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
            this.showBanner(
              this.language === 'ar' ? 'في العارضة!' : 'OFF THE CROSSBAR!',
              this.language === 'ar' ? 'يا لها من فرصة محققة!' : 'Inches away from glory!',
              'amber',
              1.6,
            );
          }
        }
      }
    });
  }

  private checkGoalsAndBoundaries(): void {
    const halfG = GOAL_WIDTH / 2 - 0.14;
    const ar = this.language === 'ar';

    // 1. Check Goals!
    if (
      Math.abs(this.ballPos.x) > HALF_L + BALL_RADIUS * 0.65 &&
      Math.abs(this.ballPos.z) < halfG &&
      this.ballPos.y < GOAL_HEIGHT - 0.1
    ) {
      const ballInRightGoal = this.ballPos.x > 0;
      // Which team attacks the goal the ball entered?
      const scoringTeam: TeamSide =
        this.getAttackDir('home') === (ballInRightGoal ? 1 : -1) ? 'home' : 'away';

      this.handleGoalScored(scoringTeam, ballInRightGoal);
      return;
    }

    // 2. Check Sidelines -> THROW-IN (FIFA Law 15)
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

    // 3. Check Goal Lines outside Goal -> CORNER KICK (Law 17) or GOAL KICK (Law 16)
    if (Math.abs(this.ballPos.x) > HALF_L + 0.45) {
      const crossedRight = this.ballPos.x > 0;
      const defendingTeam: TeamSide =
        this.getAttackDir('home') === (crossedRight ? -1 : 1) ? 'home' : 'away';
      const attackingTeam: TeamSide = defendingTeam === 'home' ? 'away' : 'home';

      this.audio.playWhistle('short');

      if (this.lastTouchTeam === defendingTeam) {
        // Defender touched last -> CORNER KICK for attacking team!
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
        // Attacker touched last -> GOAL KICK for defending team!
        const defName = this.cName(defendingTeam);
        if (Math.abs(this.ballPos.z) < 9.5) {
          this.audio.playCrowdGasp(); // Close miss!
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
    this.phaseTimer = 3.2;
    this.ballOwner = null;
    this.lastTouchTeam = scoringTeam;

    if (inRightGoal) this.rightNetRipple = 1.0;
    else this.leftNetRipple = 1.0;

    // Dampen ball speed inside the net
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
    this.commentator.announce('goal', { player: scorerName, team: clubName });

    this.showBanner(
      ar ? 'هدف!! جوووول!' : 'GOOOAL!!',
      ar ? `${scorerName} يسجل لصالح ${clubName}` : `${scorerName} scores for ${clubName}`,
      scoringTeam === 'home' ? 'emerald' : 'rose',
      3.1,
    );
    this.emitHud();
  }

  private updateReferee(dt: number): void {
    // Referee intelligently follows play at a diagonal 12m distance without blocking passes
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
        this.phase === 'goal_celebration' && p.team === this.lastTouchTeam;
      const throwInPose = this.phase === 'throw_in' && p === this.setPieceTaker;

      animateCharacterRig(p.rig, {
        speed,
        phase: p.stridePhase,
        kickTimer: p.kickTimer,
        tackleTimer: p.tackleTimer,
        diveDir: p.diveDir,
        diveTimer: p.diveTimer,
        celebrating,
        throwInPose,
        elapsed: this.elapsed,
      });

      // Selection indicator ring + shot power ring on controlled human player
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

    // Update Referee 3D character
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

  // ===================== SMOOTH CAMERA CHOREOGRAPHY =====================

  private updateMenuShowcaseCamera(dt: number): void {
    const angle = this.elapsed * 0.14;
    _camDesiredPos.set(Math.sin(angle) * 56, 28 + Math.sin(angle * 2) * 3, Math.cos(angle) * 44);
    _camDesiredLook.set(0, 1.5, 0);
    this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-3 * dt));
    _camCurrentLook.lerp(_camDesiredLook, 1 - Math.exp(-4 * dt));
    this.camera.lookAt(_camCurrentLook);
  }

  private updateCamera(dt: number): void {
    if (this.phase === 'penalty_kick' && this.setPieceTaker) {
      // Dramatic behind-the-taker penalty kick broadcast angle!
      const dir = this.getAttackDir(this.setPieceTaker.team);
      _camDesiredPos.set(this.setPieceSpot.x - dir * 13.5, 6.2, this.setPieceSpot.z + 2.5);
      _camDesiredLook.set(dir * HALF_L, 1.4, 0);
    } else if (this.cameraMode === 'broadcast') {
      const bx = THREE.MathUtils.clamp(this.ballPos.x * 0.68, -28, 28);
      const bz = THREE.MathUtils.clamp(this.ballPos.z * 0.32, -8, 8);
      _camDesiredPos.set(bx, 27.5, 42.5 + bz);
      _camDesiredLook.set(this.ballPos.x * 0.85, 0.5, this.ballPos.z * 0.52);
    } else if (this.cameraMode === 'action') {
      const bx = THREE.MathUtils.clamp(this.ballPos.x * 0.85, -36, 36);
      const bz = THREE.MathUtils.clamp(this.ballPos.z * 0.5, -14, 14);
      _camDesiredPos.set(bx, 16.5, 25.5 + bz);
      _camDesiredLook.set(this.ballPos.x, 0.8, this.ballPos.z * 0.72);
    } else if (this.cameraMode === 'tactical') {
      _camDesiredPos.set(this.ballPos.x * 0.3, 46, 32);
      _camDesiredLook.set(this.ballPos.x * 0.45, 0, this.ballPos.z * 0.25);
    } else {
      // Behind-player attacking camera
      const dir = this.getAttackDir('home');
      const focus = this.controlledPlayer ? this.controlledPlayer.pos : this.ballPos;
      _camDesiredPos.set(focus.x - dir * 18, 12.5, focus.z * 0.65);
      _camDesiredLook.set(
        focus.x + dir * 14,
        1.2,
        this.ballPos.z * 0.5,
      );
    }

    const posAlpha = 1 - Math.exp(-4.6 * dt);
    const lookAlpha = 1 - Math.exp(-6.5 * dt);
    this.camera.position.lerp(_camDesiredPos, posAlpha);
    _camCurrentLook.lerp(_camDesiredLook, lookAlpha);
    this.camera.lookAt(_camCurrentLook);
  }

  // ===================== HUD SNAPSHOT & RENDER LOOP =====================

  private emitHud(): void {
    const radar: RadarDot[] = this.players.map((p) => ({
      id: p.id,
      x: p.pos.x / HALF_L,
      z: p.pos.z / HALF_W,
      team: p.team,
      controlled: p === this.controlledPlayer,
      sentOff: p.sentOff,
    }));
    radar.push({
      id: 'ball',
      x: this.ballPos.x / HALF_L,
      z: this.ballPos.z / HALF_W,
      team: 'ball',
    });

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
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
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
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      this.updateSimulation(dt);
      this.renderer.render(this.scene, this.camera);

      this.hudEmitAccum += dt;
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

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.audio.dispose();
    this.commentator.dispose();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
    this.renderer.dispose();
  }
}
