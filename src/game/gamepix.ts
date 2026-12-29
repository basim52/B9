// GamePix SDK v3 bridge (safe when the SDK is absent, e.g. on Vercel).
// The rewarded button is rendered only when the SDK is present, and it
// always carries a video icon + "Ad" label on the button itself.
type GamePixSdk = {
  lang?: () => string;
  loading?: (pct: number) => void;
  loaded?: () => void;
  lifecycle?: {
    loading?: (pct: number) => void;
    loaded?: () => void;
    gameStart?: () => void;
  };
  ads?: {
    reward?: () => Promise<{ success?: boolean }>;
    interstitial?: () => Promise<unknown>;
  };
  rewardAd?: () => Promise<{ success?: boolean }>;
  interstitialAd?: () => Promise<unknown>;
  soundOn?: () => void;
  soundOff?: () => void;
  events?: { on?: (name: string, cb: () => void) => void };
  addEventListener?: (name: string, cb: () => void) => void;
};

function sdk(): GamePixSdk | null {
  try {
    return (window as unknown as { GamePix?: GamePixSdk }).GamePix || null;
  } catch {
    return null;
  }
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

export function isGamePix(): boolean {
  return sdk() !== null;
}

let initDone = false;
let loadedDone = false;
let started = false;
let adBusy = false;
let muteHandler: ((muted: boolean) => void) | null = null;

/** Register the game's mute switch so GamePix soundOn/soundOff can drive it. */
export function gpSetMuteHandler(fn: (muted: boolean) => void): void {
  muteHandler = fn;
  declareSoundHandlers();
  // The GamePix package declares soundOn/soundOff stubs inline right after
  // the SDK script loads (before React mounts), queueing any mute call in
  // window.__gpMuted. Adopt that queued state now so an early platform
  // mute is never lost, and route later stub calls to this handler.
  try {
    const w = window as unknown as {
      __gpMuted?: boolean;
      __gpMuteCb?: ((muted: boolean) => void) | null;
    };
    w.__gpMuteCb = fn;
    if (typeof w.__gpMuted === 'boolean') fn(w.__gpMuted);
  } catch {
    /* non-browser or locked-down window: direct declaration above stands */
  }
}

function declareSoundHandlers(): void {
  const s = sdk();
  if (!s) return;
  safe(() => {
    s.soundOff = () => muteHandler?.(true);
    s.soundOn = () => muteHandler?.(false);
  });
}

export function gpInit(): void {
  if (initDone) return;
  initDone = true;
  declareSoundHandlers();
  const s = sdk();
  if (!s) return;
  safe(() => {
    if (s.lifecycle?.loading) s.lifecycle.loading(50);
    else if (s.loading) s.loading(50);
  });
}

export function gpLoaded(): void {
  const s = sdk();
  if (!s || loadedDone) return;
  loadedDone = true;
  safe(() => {
    if (s.lifecycle?.loading) s.lifecycle.loading(100);
    if (s.lifecycle?.loaded) s.lifecycle.loaded();
    else if (s.loaded) s.loaded();
  });
}

export function gpGameStart(): void {
  const s = sdk();
  if (!s || started) return;
  started = true;
  gpLoaded();
  safe(() => s.lifecycle?.gameStart?.());
}

/** Rewarded ad: resolves true only when the SDK reports success. */
export function gpRewarded(): Promise<boolean> {
  const s = sdk();
  if (!s || adBusy) return Promise.resolve(false);
  const call = s.ads?.reward || s.rewardAd;
  if (!call) return Promise.resolve(false);
  const ctx = s.ads?.reward ? s.ads : s;
  adBusy = true;
  return Promise.resolve()
    .then(() => call.call(ctx))
    .then((res) => res?.success === true)
    .catch(() => false)
    .finally(() => {
      adBusy = false;
    });
}
