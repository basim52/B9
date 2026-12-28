/**
 * Online vs a friend — room code, no accounts, no paid backend.
 *
 * Transport: PeerJS (WebRTC data channel) loaded dynamically from a CDN so
 * the solo game bundle is unchanged and nothing is fetched until the player
 * actually opens the online panel. PeerJS's free public broker is used only
 * for signalling (introducing the two browsers); the match traffic itself
 * flows peer-to-peer over the data channel.
 *
 * Model: HOST-AUTHORITATIVE.
 *   - The host runs the real FootballEngine simulation and controls `home`.
 *   - The guest controls `away`: it sends only its input (joystick/buttons),
 *     the host applies that input to the away team's controlled player, and
 *     the host streams snapshots back (~20 Hz). The guest engine is a visual
 *     replica — it renders/interpolates snapshots, it never simulates, so
 *     the two screens cannot drift apart or disagree about the score.
 *
 * ICE: Google/Cloudflare STUN plus the public OpenRelay TURN servers as a
 * fallback for strict NATs. That TURN is a free public demo service: it is
 * rate-limited and NOT guaranteed — on some networks (symmetric NAT /
 * carrier-grade NAT with UDP blocked) a connection can still fail, and a
 * production launch should replace it with a TURN server we control.
 */
import type {
  DifficultyLevel,
  FormationId,
  Language,
  MatchEvent,
  MatchPhase,
  PenaltyShootoutState,
  RadarDot,
  StadiumTheme,
  TacticMode,
  TeamMatchStats,
  TeamSide,
  WeatherType,
} from './types';
import { isFormationId } from './types';

// ---------------------------------------------------------------------------
// Protocol
// ---------------------------------------------------------------------------

export const ONLINE_PROTOCOL_VERSION = 1;

/** Guest -> host, streamed on change + heartbeat (~30 Hz max). */
export interface GuestInput {
  moveX: number; // -1..1, screen/world X (same convention as VirtualInputState)
  moveZ: number; // -1..1
  sprint: boolean;
  seq: number;
}

/** Guest -> host, discrete button events (edge-triggered, not streamed). */
export type GuestAction =
  | 'pass' // pass, or switch player when defending (mirrors triggerPassOrSwitch)
  | 'lob' // lobbed pass, or slide tackle when defending
  | 'shootStart' // begin charging a shot
  | 'shootRelease' // release the charged shot
  | 'skill'
  | 'switch'
  | 'pause' // request host toggles pause
  | 'secondHalf' // request host starts the second half
  | 'skipReplay';

export interface OnlineMatchConfig {
  homeClubId: string;
  awayClubId: string;
  difficulty: DifficultyLevel;
  halfMinutes: 2 | 3 | 5;
  weather: WeatherType;
  stadiumTheme: StadiumTheme;
}

export interface OnlinePlayerState {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  stamina: number;
  sentOff: boolean;
  kickTimer: number;
  tackleTimer: number;
  skillTimer: number;
  skillCooldown: number;
  diveDir: number;
  diveTimer: number;
}

/** Host -> guest authoritative state (~20 Hz). Score/minute/radar/commentary
 *  are included explicitly so the guest HUD never has to guess. */
export interface OnlineSnapshot {
  seq: number;
  phase: MatchPhase;
  half: 1 | 2;
  matchMinutes: number;
  stoppageMinutes: number;
  isPaused: boolean;
  homeStats: TeamMatchStats;
  awayStats: TeamMatchStats;
  bannerTitle: string | null;
  bannerSubtitle: string | null;
  bannerAccent: 'emerald' | 'amber' | 'rose' | 'sky';
  commentaryText: string | null;
  setPieceTeam: TeamSide | null;
  events: MatchEvent[];
  radar: RadarDot[];
  crowdExcitement: number;
  tactic: TacticMode;
  formation: FormationId;
  weather: WeatherType;
  stadiumTheme: StadiumTheme;
  subsRemaining: number;
  shootout: PenaltyShootoutState | null;
  /** Player the host is controlling (home) and the one the guest controls (away). */
  controlledHomeId: string | null;
  controlledAwayId: string | null;
  /** Guest's own shot charge / skill cooldown, for the guest HUD + power arc. */
  guestShotPower: number;
  guestSkillCooldown: number; // 0..1
  ball: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    ownerId: string | null;
  };
  players: OnlinePlayerState[];
  referee: { x: number; z: number; vx: number; vz: number; facing: number };
}

export type OnlineMessage =
  | { type: 'hello'; version: number; role: 'host' | 'guest' }
  | { type: 'start'; config: OnlineMatchConfig }
  | { type: 'input'; input: GuestInput }
  | { type: 'action'; action: GuestAction }
  | { type: 'snapshot'; snapshot: OnlineSnapshot }
  | { type: 'toMenu' }
  | { type: 'bye' }
  | { type: 'ping'; t: number }
  | { type: 'pong'; t: number };

export type OnlineStatus =
  | 'idle'
  | 'loading' // fetching PeerJS from CDN
  | 'creating' // host: registering the room code with the broker
  | 'waiting' // host: room open, waiting for the friend
  | 'joining' // guest: connecting to the room
  | 'connected'
  | 'disconnected'
  | 'error';

export type OnlineErrorKind =
  | 'load-failed'
  | 'invalid-code'
  | 'room-not-found'
  | 'code-taken'
  | 'timeout'
  | 'peer-left'
  | 'network';

export function onlineStatusText(
  status: OnlineStatus,
  lang: Language,
  errorKind?: OnlineErrorKind | null,
): string {
  const ar = lang === 'ar';
  if (status === 'error') {
    switch (errorKind) {
      case 'load-failed':
        return ar
          ? 'تعذّر تحميل مكتبة الاتصال — تحقق من الإنترنت وحاول مجدداً'
          : 'Could not load the connection library — check your internet and retry';
      case 'invalid-code':
        return ar ? 'الرمز يجب أن يكون 5 أحرف/أرقام' : 'The code must be 5 letters/digits';
      case 'room-not-found':
        return ar
          ? 'لا توجد غرفة بهذا الرمز — تأكد أن صديقك أنشأ الغرفة والرمز صحيح'
          : 'No room with that code — make sure your friend created it and the code is right';
      case 'timeout':
        return ar
          ? 'انتهت مهلة الاتصال — الشبكة قد تمنع الاتصال المباشر، جرّب شبكة أخرى'
          : 'Connection timed out — this network may block direct connections, try another network';
      case 'peer-left':
        return ar ? 'غادر صديقك الغرفة' : 'Your friend left the room';
      default:
        return ar ? 'حدث خطأ في الاتصال' : 'Connection error';
    }
  }
  switch (status) {
    case 'loading':
      return ar ? 'جاري تجهيز الاتصال…' : 'Preparing connection…';
    case 'creating':
      return ar ? 'جاري إنشاء الغرفة…' : 'Creating room…';
    case 'waiting':
      return ar ? 'الغرفة جاهزة — بانتظار صديقك يدخل الرمز' : 'Room ready — waiting for your friend to enter the code';
    case 'joining':
      return ar ? 'جاري الانضمام إلى الغرفة…' : 'Joining room…';
    case 'connected':
      return ar ? 'متصل ✓' : 'Connected ✓';
    case 'disconnected':
      return ar ? 'انقطع الاتصال' : 'Disconnected';
    default:
      return ar ? 'غير متصل' : 'Not connected';
  }
}

// ---------------------------------------------------------------------------
// Room codes
// ---------------------------------------------------------------------------

// No 0/O, 1/I/L — codes are read aloud / typed from a screenshot.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
const PEER_ID_PREFIX = 'b9heroes-';

export function generateRoomCode(): string {
  let code = '';
  const buf = new Uint32Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(buf);
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(code: string): boolean {
  return (
    code.length === ROOM_CODE_LENGTH &&
    [...code].every((c) => CODE_ALPHABET.includes(c))
  );
}

function peerIdForCode(code: string): string {
  return PEER_ID_PREFIX + code.toLowerCase();
}

// ---------------------------------------------------------------------------
// ICE servers (STUN + public TURN fallback)
// ---------------------------------------------------------------------------

export const ONLINE_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  // Public OpenRelay TURN (free demo credentials). Best-effort only.
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

// ---------------------------------------------------------------------------
// Dynamic PeerJS load (CDN, only when online is opened)
// ---------------------------------------------------------------------------

const PEERJS_CDN_URLS = [
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
];

interface PeerDataConnectionLike {
  open: boolean;
  peer: string;
  send(data: unknown): void;
  close(): void;
  on(event: 'open' | 'data' | 'close' | 'error', cb: (arg?: unknown) => void): void;
}

interface PeerLike {
  id: string | null;
  destroyed: boolean;
  connect(id: string, options?: Record<string, unknown>): PeerDataConnectionLike;
  reconnect(): void;
  destroy(): void;
  on(
    event: 'open' | 'connection' | 'error' | 'disconnected' | 'close',
    cb: (arg?: unknown) => void,
  ): void;
}

type PeerConstructor = new (
  id?: string,
  options?: Record<string, unknown>,
) => PeerLike;

let peerJsLoadPromise: Promise<PeerConstructor> | null = null;

function loadPeerJs(): Promise<PeerConstructor> {
  const existing = (window as unknown as { Peer?: PeerConstructor }).Peer;
  if (existing) return Promise.resolve(existing);
  if (peerJsLoadPromise) return peerJsLoadPromise;

  peerJsLoadPromise = (async () => {
    let lastError: unknown = null;
    for (const url of PEERJS_CDN_URLS) {
      try {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = url;
          script.async = true;
          const timer = window.setTimeout(() => reject(new Error('cdn-timeout')), 12000);
          script.onload = () => {
            window.clearTimeout(timer);
            resolve();
          };
          script.onerror = () => {
            window.clearTimeout(timer);
            reject(new Error('cdn-error'));
          };
          document.head.appendChild(script);
        });
        const ctor = (window as unknown as { Peer?: PeerConstructor }).Peer;
        if (ctor) return ctor;
        lastError = new Error('peer-global-missing');
      } catch (err) {
        lastError = err;
      }
    }
    peerJsLoadPromise = null; // allow a later retry
    throw lastError ?? new Error('load-failed');
  })();
  return peerJsLoadPromise;
}

function createPeer(PeerCtor: PeerConstructor, id?: string): PeerLike {
  const options: Record<string, unknown> = {
    debug: 0,
    config: { iceServers: ONLINE_ICE_SERVERS },
  };
  return id ? new PeerCtor(id, options) : new PeerCtor(undefined, options);
}

// ---------------------------------------------------------------------------
// Incoming-message validation (the other browser is not trusted blindly:
// clamp every number, whitelist every enum, cap every string/array)
// ---------------------------------------------------------------------------

const PHASES: MatchPhase[] = [
  'menu', 'kickoff', 'playing', 'goal_celebration', 'goal_replay', 'throw_in',
  'corner_kick', 'goal_kick', 'free_kick', 'penalty_kick', 'penalty_shootout',
  'offside', 'halftime', 'fulltime',
];
const ACTIONS: GuestAction[] = [
  'pass', 'lob', 'shootStart', 'shootRelease', 'skill', 'switch',
  'pause', 'secondHalf', 'skipReplay',
];

function num(v: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}
function str(v: unknown, maxLen: number): string | null {
  return typeof v === 'string' ? v.slice(0, maxLen) : null;
}
function stats(v: unknown): TeamMatchStats {
  const o = (v ?? {}) as Record<string, unknown>;
  const f = (k: string) => Math.round(num(o[k], 0, 100000));
  return {
    goals: f('goals'), shots: f('shots'), shotsOnTarget: f('shotsOnTarget'),
    possessionTicks: f('possessionTicks'), passesCompleted: f('passesCompleted'),
    corners: f('corners'), fouls: f('fouls'), offsides: f('offsides'),
    yellowCards: f('yellowCards'), redCards: f('redCards'), saves: f('saves'),
  };
}

function parseSnapshot(raw: unknown): OnlineSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (!PHASES.includes(s.phase as MatchPhase)) return null;
  const ball = (s.ball ?? {}) as Record<string, unknown>;
  const ref = (s.referee ?? {}) as Record<string, unknown>;
  const playersRaw = Array.isArray(s.players) ? s.players.slice(0, 22) : [];
  const players: OnlinePlayerState[] = [];
  for (const pr of playersRaw) {
    const p = (pr ?? {}) as Record<string, unknown>;
    const id = str(p.id, 40);
    if (!id) continue;
    players.push({
      id,
      x: num(p.x, -80, 80), z: num(p.z, -60, 60),
      vx: num(p.vx, -30, 30), vz: num(p.vz, -30, 30),
      facing: num(p.facing, -Math.PI * 2, Math.PI * 2),
      stamina: num(p.stamina, 0, 100, 100),
      sentOff: p.sentOff === true,
      kickTimer: num(p.kickTimer, 0, 2), tackleTimer: num(p.tackleTimer, 0, 2),
      skillTimer: num(p.skillTimer, 0, 2), skillCooldown: num(p.skillCooldown, 0, 5),
      diveDir: num(p.diveDir, -1, 1), diveTimer: num(p.diveTimer, 0, 2),
    });
  }
  const radarRaw = Array.isArray(s.radar) ? s.radar.slice(0, 24) : [];
  const radar: RadarDot[] = [];
  for (const rr of radarRaw) {
    const r = (rr ?? {}) as Record<string, unknown>;
    const id = str(r.id, 40);
    if (!id) continue;
    radar.push({
      id,
      x: num(r.x, -1.2, 1.2), z: num(r.z, -1.2, 1.2),
      team: r.team === 'away' || r.team === 'ball' || r.team === 'ref' ? r.team : 'home',
      controlled: r.controlled === true,
      sentOff: r.sentOff === true,
    });
  }
  const eventsRaw = Array.isArray(s.events) ? s.events.slice(0, 10) : [];
  const events: MatchEvent[] = [];
  for (const er of eventsRaw) {
    const e = (er ?? {}) as Record<string, unknown>;
    const description = str(e.description, 160);
    if (!description) continue;
    events.push({
      id: str(e.id, 60) ?? `ev-${events.length}`,
      minute: Math.round(num(e.minute, 0, 130)),
      team: e.team === 'away' ? 'away' : 'home',
      type: (['goal', 'yellow_card', 'red_card', 'offside', 'penalty', 'foul',
        'corner', 'save', 'sub'] as const).includes(e.type as MatchEvent['type'])
        ? (e.type as MatchEvent['type'])
        : 'goal',
      playerName: str(e.playerName, 60) ?? '',
      description,
    });
  }
  return {
    seq: Math.round(num(s.seq, 0, Number.MAX_SAFE_INTEGER)),
    phase: s.phase as MatchPhase,
    half: s.half === 2 ? 2 : 1,
    matchMinutes: Math.round(num(s.matchMinutes, 0, 130)),
    stoppageMinutes: Math.round(num(s.stoppageMinutes, 0, 15, 2)),
    isPaused: s.isPaused === true,
    homeStats: stats(s.homeStats),
    awayStats: stats(s.awayStats),
    bannerTitle: str(s.bannerTitle, 120),
    bannerSubtitle: str(s.bannerSubtitle, 200),
    bannerAccent: (['emerald', 'amber', 'rose', 'sky'] as const).includes(
      s.bannerAccent as OnlineSnapshot['bannerAccent'],
    )
      ? (s.bannerAccent as OnlineSnapshot['bannerAccent'])
      : 'emerald',
    commentaryText: str(s.commentaryText, 300),
    setPieceTeam: s.setPieceTeam === 'home' || s.setPieceTeam === 'away'
      ? s.setPieceTeam
      : null,
    events,
    radar,
    crowdExcitement: num(s.crowdExcitement, 0, 1, 0.2),
    tactic: s.tactic === 'attacking' || s.tactic === 'defensive' ? s.tactic : 'balanced',
    formation: isFormationId(s.formation) ? s.formation : '2-2-2',
    weather: s.weather === 'rain' ? 'rain' : 'clear',
    stadiumTheme: s.stadiumTheme === 'desert' || s.stadiumTheme === 'classic'
      ? s.stadiumTheme
      : 'european',
    subsRemaining: Math.round(num(s.subsRemaining, 0, 5, 3)),
    shootout: null, // online friendly matches never reach a shootout
    controlledHomeId: str(s.controlledHomeId, 40),
    controlledAwayId: str(s.controlledAwayId, 40),
    guestShotPower: num(s.guestShotPower, 0, 1),
    guestSkillCooldown: num(s.guestSkillCooldown, 0, 1),
    ball: {
      x: num(ball.x, -80, 80), y: num(ball.y, 0, 30), z: num(ball.z, -60, 60),
      vx: num(ball.vx, -60, 60), vy: num(ball.vy, -40, 40), vz: num(ball.vz, -60, 60),
      ownerId: str(ball.ownerId, 40),
    },
    players,
    referee: {
      x: num(ref.x, -80, 80), z: num(ref.z, -60, 60),
      vx: num(ref.vx, -30, 30), vz: num(ref.vz, -30, 30),
      facing: num(ref.facing, -Math.PI * 2, Math.PI * 2),
    },
  };
}

export function parseOnlineMessage(raw: unknown): OnlineMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'hello':
      return {
        type: 'hello',
        version: Math.round(num(m.version, 0, 99)),
        role: m.role === 'host' ? 'host' : 'guest',
      };
    case 'start': {
      const c = (m.config ?? {}) as Record<string, unknown>;
      const homeClubId = str(c.homeClubId, 60);
      const awayClubId = str(c.awayClubId, 60);
      if (!homeClubId || !awayClubId) return null;
      return {
        type: 'start',
        config: {
          homeClubId,
          awayClubId,
          difficulty: c.difficulty === 'easy' || c.difficulty === 'hard'
            ? c.difficulty
            : 'medium',
          halfMinutes: c.halfMinutes === 2 || c.halfMinutes === 5 ? c.halfMinutes : 3,
          weather: c.weather === 'rain' ? 'rain' : 'clear',
          stadiumTheme: c.stadiumTheme === 'desert' || c.stadiumTheme === 'classic'
            ? c.stadiumTheme
            : 'european',
        },
      };
    }
    case 'input': {
      const i = (m.input ?? {}) as Record<string, unknown>;
      return {
        type: 'input',
        input: {
          moveX: num(i.moveX, -1, 1),
          moveZ: num(i.moveZ, -1, 1),
          sprint: i.sprint === true,
          seq: Math.round(num(i.seq, 0, Number.MAX_SAFE_INTEGER)),
        },
      };
    }
    case 'action':
      return ACTIONS.includes(m.action as GuestAction)
        ? { type: 'action', action: m.action as GuestAction }
        : null;
    case 'snapshot': {
      const snapshot = parseSnapshot(m.snapshot);
      return snapshot ? { type: 'snapshot', snapshot } : null;
    }
    case 'toMenu':
      return { type: 'toMenu' };
    case 'bye':
      return { type: 'bye' };
    case 'ping':
      return { type: 'ping', t: num(m.t, 0, Number.MAX_SAFE_INTEGER) };
    case 'pong':
      return { type: 'pong', t: num(m.t, 0, Number.MAX_SAFE_INTEGER) };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export interface OnlineSessionHandlers {
  onStatus: (status: OnlineStatus, errorKind: OnlineErrorKind | null) => void;
  onMessage: (msg: OnlineMessage) => void;
  onRtt?: (rttMs: number) => void;
}

const JOIN_TIMEOUT_MS = 20000;
const HOST_OPEN_TIMEOUT_MS = 15000;
const PING_INTERVAL_MS = 2000;
const SILENCE_TIMEOUT_MS = 20000;

export class OnlineSession {
  role: 'host' | 'guest' | null = null;
  code: string | null = null;
  status: OnlineStatus = 'idle';

  private handlers: OnlineSessionHandlers;
  private peer: PeerLike | null = null;
  private conn: PeerDataConnectionLike | null = null;
  private pingTimer: number | null = null;
  private lastHeardAt = 0;
  private closedByUs = false;
  private generation = 0; // invalidates stale async work after close()/retry

  constructor(handlers: OnlineSessionHandlers) {
    this.handlers = handlers;
  }

  private setStatus(status: OnlineStatus, errorKind: OnlineErrorKind | null = null): void {
    this.status = status;
    this.handlers.onStatus(status, errorKind);
  }

  get connected(): boolean {
    return this.status === 'connected' && Boolean(this.conn?.open);
  }

  send(msg: OnlineMessage): boolean {
    if (!this.conn?.open) return false;
    try {
      this.conn.send(msg);
      return true;
    } catch {
      return false;
    }
  }

  /** Host: open a room and return its 5-char code (retries on code collision). */
  async hostRoom(): Promise<string> {
    this.close(true);
    const gen = ++this.generation;
    this.role = 'host';
    this.setStatus('loading');
    let PeerCtor: PeerConstructor;
    try {
      PeerCtor = await loadPeerJs();
    } catch {
      if (gen === this.generation) this.setStatus('error', 'load-failed');
      throw new Error('load-failed');
    }
    if (gen !== this.generation) throw new Error('cancelled');

    for (let attempt = 0; attempt < 6; attempt++) {
      const code = generateRoomCode();
      this.setStatus('creating');
      try {
        await this.openHostPeer(PeerCtor, code, gen);
        if (gen !== this.generation) throw new Error('cancelled');
        this.code = code;
        this.setStatus('waiting');
        return code;
      } catch (err) {
        if (gen !== this.generation) throw err;
        if ((err as Error).message === 'unavailable-id') continue; // code taken: new code
        this.setStatus(
          'error',
          (err as Error).message === 'timeout' ? 'timeout' : 'network',
        );
        throw err;
      }
    }
    this.setStatus('error', 'code-taken');
    throw new Error('code-taken');
  }

  private openHostPeer(PeerCtor: PeerConstructor, code: string, gen: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const peer = createPeer(PeerCtor, peerIdForCode(code));
      this.peer = peer;
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try { peer.destroy(); } catch { /* already gone */ }
        reject(new Error('timeout'));
      }, HOST_OPEN_TIMEOUT_MS);

      peer.on('open', () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      });
      peer.on('connection', (arg) => {
        const conn = arg as PeerDataConnectionLike;
        if (gen !== this.generation) { try { conn.close(); } catch { /* noop */ } return; }
        if (this.conn?.open) {
          // Room is 1v1: politely refuse a third player.
          try { conn.close(); } catch { /* noop */ }
          return;
        }
        this.attachConnection(conn, gen);
      });
      peer.on('error', (arg) => {
        const type = (arg as { type?: string })?.type ?? '';
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          try { peer.destroy(); } catch { /* noop */ }
          reject(new Error(type === 'unavailable-id' ? 'unavailable-id' : type || 'network'));
          return;
        }
        // After open: signalling hiccups don't kill an established data channel.
        if (type === 'network' || type === 'server-error' || type === 'socket-error') {
          if (!this.conn?.open && gen === this.generation) {
            this.setStatus('error', 'network');
          }
        }
      });
      peer.on('disconnected', () => {
        // Lost the broker (not the friend). Re-register so the code stays joinable.
        if (gen === this.generation && !peer.destroyed && !this.closedByUs) {
          try { peer.reconnect(); } catch { /* noop */ }
        }
      });
    });
  }

  /** Guest: join the room with the friend's code. Resolves once connected. */
  async joinRoom(rawCode: string): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      this.setStatus('error', 'invalid-code');
      throw new Error('invalid-code');
    }
    this.close(true);
    const gen = ++this.generation;
    this.role = 'guest';
    this.code = code;
    this.setStatus('loading');
    let PeerCtor: PeerConstructor;
    try {
      PeerCtor = await loadPeerJs();
    } catch {
      if (gen === this.generation) this.setStatus('error', 'load-failed');
      throw new Error('load-failed');
    }
    if (gen !== this.generation) throw new Error('cancelled');
    this.setStatus('joining');

    await new Promise<void>((resolve, reject) => {
      const peer = createPeer(PeerCtor);
      this.peer = peer;
      let settled = false;
      const fail = (kind: OnlineErrorKind) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (gen === this.generation) this.setStatus('error', kind);
        try { peer.destroy(); } catch { /* noop */ }
        reject(new Error(kind));
      };
      const timer = window.setTimeout(() => fail('timeout'), JOIN_TIMEOUT_MS);

      peer.on('open', () => {
        if (gen !== this.generation) return;
        const conn = peer.connect(peerIdForCode(code), {
          reliable: true,
          serialization: 'json',
        });
        this.attachConnection(conn, gen, () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve();
        });
      });
      peer.on('error', (arg) => {
        const type = (arg as { type?: string })?.type ?? '';
        if (!settled) {
          fail(type === 'peer-unavailable' ? 'room-not-found' : 'network');
        } else if (!this.conn?.open && gen === this.generation && !this.closedByUs) {
          this.setStatus('error', 'network');
        }
      });
      peer.on('disconnected', () => {
        if (gen === this.generation && !peer.destroyed && !this.closedByUs) {
          try { peer.reconnect(); } catch { /* noop */ }
        }
      });
    });
  }

  private attachConnection(
    conn: PeerDataConnectionLike,
    gen: number,
    onOpen?: () => void,
  ): void {
    this.conn = conn;
    conn.on('open', () => {
      if (gen !== this.generation) return;
      this.lastHeardAt = performance.now();
      this.setStatus('connected');
      this.send({
        type: 'hello',
        version: ONLINE_PROTOCOL_VERSION,
        role: this.role ?? 'guest',
      });
      this.startPing(gen);
      onOpen?.();
    });
    conn.on('data', (raw) => {
      if (gen !== this.generation) return;
      const msg = parseOnlineMessage(raw);
      if (!msg) return;
      this.lastHeardAt = performance.now();
      if (msg.type === 'ping') {
        this.send({ type: 'pong', t: msg.t });
        return;
      }
      if (msg.type === 'pong') {
        this.handlers.onRtt?.(Math.max(0, Math.round(performance.now() - msg.t)));
        return;
      }
      if (msg.type === 'bye') {
        this.handlers.onMessage(msg);
        this.teardown('error', 'peer-left');
        return;
      }
      this.handlers.onMessage(msg);
    });
    conn.on('close', () => {
      if (gen !== this.generation || this.closedByUs) return;
      this.teardown('disconnected', null);
    });
    conn.on('error', () => {
      if (gen !== this.generation || this.closedByUs) return;
      if (!conn.open) this.teardown('error', 'network');
    });
  }

  private startPing(gen: number): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (gen !== this.generation || !this.conn?.open) return;
      if (performance.now() - this.lastHeardAt > SILENCE_TIMEOUT_MS) {
        this.teardown('disconnected', null);
        return;
      }
      this.send({ type: 'ping', t: performance.now() });
    }, PING_INTERVAL_MS);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private teardown(status: OnlineStatus, errorKind: OnlineErrorKind | null): void {
    this.stopPing();
    try { this.conn?.close(); } catch { /* noop */ }
    try { this.peer?.destroy(); } catch { /* noop */ }
    this.conn = null;
    this.peer = null;
    this.setStatus(status, errorKind);
  }

  /** Leave the room. `silent` suppresses the status callback (internal reset). */
  close(silent = false): void {
    this.generation++;
    this.closedByUs = true;
    if (this.conn?.open) this.send({ type: 'bye' });
    this.stopPing();
    try { this.conn?.close(); } catch { /* noop */ }
    try { this.peer?.destroy(); } catch { /* noop */ }
    this.conn = null;
    this.peer = null;
    this.role = null;
    this.code = null;
    this.closedByUs = false;
    if (!silent) this.setStatus('idle');
    else this.status = 'idle';
  }
}
