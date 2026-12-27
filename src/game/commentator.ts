import { Language } from './types';

export type CommentaryEventKind =
  | 'kickoff'
  | 'second_half'
  | 'goal'
  | 'save'
  | 'post'
  | 'offside'
  | 'foul'
  | 'yellow_card'
  | 'red_card'
  | 'penalty'
  | 'corner'
  | 'throw_in'
  | 'goal_kick'
  | 'free_kick'
  | 'halftime'
  | 'fulltime'
  | 'danger'
  | 'pass_play'
  | 'shot_wide';

export interface CommentaryContext {
  player?: string;
  team?: string;
  homeTeam?: string;
  awayTeam?: string;
  homeGoals?: number;
  awayGoals?: number;
}

const HIGH_PRIORITY = new Set<CommentaryEventKind>([
  'goal',
  'penalty',
  'red_card',
  'halftime',
  'fulltime',
  'kickoff',
  'second_half',
]);

const MEDIUM_PRIORITY = new Set<CommentaryEventKind>([
  'save',
  'post',
  'offside',
  'yellow_card',
  'corner',
  'free_kick',
]);

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Bilingual Live Football Broadcaster (Arabic & English).
 * Uses the browser's native Web Speech API (`speechSynthesis`) for real spoken commentary
 * while emitting live caption text for the broadcast HUD ticker.
 */
export class MatchCommentator {
  private language: Language = 'ar';
  private enabled = true;
  private muted = false;
  private volume = 0.85;
  private lastSpokenAt = 0;
  private voices: SpeechSynthesisVoice[] = [];
  private onCaptionChange?: (text: string | null) => void;
  private captionClearTimer: number | null = null;

  constructor(onCaptionChange?: (text: string | null) => void) {
    this.onCaptionChange = onCaptionChange;
    this.loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        this.loadVoices();
      });
    }
  }

  private loadVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      this.voices = window.speechSynthesis.getVoices();
    } catch {
      this.voices = [];
    }
  }

  public setLanguage(lang: Language): void {
    if (this.language !== lang) {
      this.language = lang;
      this.stopSpeech();
    }
  }

  public getLanguage(): Language {
    return this.language;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopSpeech();
      this.emitCaption(null);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopSpeech();
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  public stopSpeech(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
      }
    }
  }

  private emitCaption(text: string | null, durationMs = 4200): void {
    if (this.captionClearTimer !== null) {
      window.clearTimeout(this.captionClearTimer);
      this.captionClearTimer = null;
    }
    this.onCaptionChange?.(text);
    if (text) {
      this.captionClearTimer = window.setTimeout(() => {
        this.onCaptionChange?.(null);
        this.captionClearTimer = null;
      }, durationMs);
    }
  }

  public announce(kind: CommentaryEventKind, ctx: CommentaryContext = {}): void {
    if (!this.enabled) return;

    const now = performance.now();
    const isHigh = HIGH_PRIORITY.has(kind);
    const isMed = MEDIUM_PRIORITY.has(kind);

    // Rate-limit chatter so commentary sounds natural and broadcast-paced
    const minGap = isHigh ? 600 : isMed ? 2600 : 6500;
    if (now - this.lastSpokenAt < minGap) return;

    const line = this.buildLine(kind, ctx);
    if (!line) return;

    this.lastSpokenAt = now;
    this.emitCaption(line, isHigh ? 5200 : 3800);

    if (this.muted || this.volume <= 0.02) return;
    this.speak(line, isHigh);
  }

  private pickVoice(lang: Language): SpeechSynthesisVoice | null {
    if (this.voices.length === 0) this.loadVoices();
    const prefix = lang === 'ar' ? 'ar' : 'en';
    const matching = this.voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    if (matching.length === 0) return null;

    if (lang === 'ar') {
      return (
        matching.find((v) => /sa|eg|ae/i.test(v.lang)) ||
        matching[0]
      );
    }
    // Prefer lively British or US English broadcast voice
    return (
      matching.find((v) => /en-gb/i.test(v.lang)) ||
      matching.find((v) => /en-us/i.test(v.lang)) ||
      matching[0]
    );
  }

  private speak(text: string, dramatic: boolean): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      if (dramatic) {
        synth.cancel();
      } else if (synth.speaking) {
        return;
      }

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = this.language === 'ar' ? 'ar-SA' : 'en-GB';
      const voice = this.pickVoice(this.language);
      if (voice) utter.voice = voice;

      utter.volume = Math.min(1, this.volume);
      utter.rate = dramatic ? 1.12 : 1.04;
      utter.pitch = dramatic ? 1.14 : 1.02;

      synth.speak(utter);
    } catch {
      // Gracefully fall back to on-screen broadcast caption if speechSynthesis fails
    }
  }

  private buildLine(kind: CommentaryEventKind, ctx: CommentaryContext): string {
    const p = ctx.player || (this.language === 'ar' ? 'المهاجم' : 'the striker');
    const team = ctx.team || '';
    const home = ctx.homeTeam || '';
    const away = ctx.awayTeam || '';
    const score =
      ctx.homeGoals !== undefined && ctx.awayGoals !== undefined
        ? `${ctx.homeGoals} - ${ctx.awayGoals}`
        : '';

    if (this.language === 'ar') {
      switch (kind) {
        case 'kickoff':
          return pick([
            `بسم الله نبدأ القمة المنتظرة بين ${home} و${away}! الأجواء مشتعلة في المدرجات!`,
            `صافرة البداية تنطلق الآن! مواجهة نارية بين ${home} و${away}!`,
          ]);
        case 'second_half':
          return pick([
            'ينطلق الشوط الثاني الآن بعد تبديل الملاعب، من سيحسم المواجهة؟',
            'عودة إلى الإثارة في الشوط الثاني وسط تشجيع هائل من الجماهير!',
          ]);
        case 'goal':
          return pick([
            `جووووول! هدف عالمي يا سلام! ${p} يمزق الشباك لصالح ${team}!`,
            `الله الله الله! تسديدة لا تُصد ولا تُرد من ${p}! هدف رائع لـ ${team}!`,
            `في المرمى! جوووول! ${p} يشعل المدرجات بهدف لا يُنسى!`,
          ]);
        case 'save':
          return pick([
            `يا سلام على هذا التصدي الأسطوري! الحارس ${p} ينقذ مرماه ببراعة!`,
            `تألق خيالي من ${p}! يمنع هدفاً محققاً بأطراف أصابعه!`,
          ]);
        case 'post':
          return pick([
            'يا الله! في القائم! كادت أن تكون هدفاً خيالياً!',
            'العارضة تتدخل وتنقذ المرمى! يا لها من تسديدة صاروخية!',
          ]);
        case 'offside':
          return pick([
            `صافرة الحكم وتسلل واضح على ${p}!`,
            `الراية ترتفع، تسلل محتسب على ${p} وركلة حرة للمنافس.`,
          ]);
        case 'penalty':
          return pick([
            `ركلة جزاء! قرار حاسم من الحكم بعد عرقلة داخل منطقة الجزاء لصالح ${team}!`,
            `ضربة جزاء في لحظة نارية! الأنظار كلها تتجه نحو نقطة الـ 11 متراً!`,
          ]);
        case 'yellow_card':
          return pick([
            `بطاقة صفراء يشهرها الحكم في وجه ${p} بعد تدخل قوي!`,
            `إنذار مستحق للاعب ${p}، عليه الحذر في باقي دقائق المباراة.`,
          ]);
        case 'red_card':
          return pick([
            `بطاقة حمراء وطرد مباشر للاعب ${p}! موقف صعب للغاية على فريقه!`,
            `الحكم لا يتردد! البطاقة الحمراء تخرج بوجه ${p} ويغادر أرضية الملعب!`,
          ]);
        case 'foul':
          return pick([
            `خطأ وركلة حرة بعد تدخل من ${p}.`,
            `صافرة الحكم تحتسب مخالفة لصالح ${team}.`,
          ]);
        case 'corner':
          return pick([
            `ركلة ركنية خطيرة لصالح ${team}، الكل يصعد داخل منطقة الجزاء!`,
            `المدافع يبعدها إلى ركنية لصالح ${team}!`,
          ]);
        case 'throw_in':
          return `رمية تماس من الخط الجانبي لصالح ${team}.`;
        case 'goal_kick':
          return `الكرة تخرج خارج المرمى وركلة مرمى لصالح ${team}.`;
        case 'free_kick':
          return `ركلة حرة مباشرة لصالح ${team} وحائط الصد يستعد.`;
        case 'halftime':
          return `صافرة نهاية الشوط الأول والنتيجة ${score}، استراحة قصيرة ونعود إليكم!`;
        case 'fulltime':
          return `صافرة النهاية! تنتهي هذه الملحمة الكروية بنتيجة ${score}! يا لها من مباراة!`;
        case 'danger':
          return pick([
            `هجمة خطيرة جداً! ${p} يتوغل نحو منطقة الجزاء!`,
            `فرصة سانحة للتسديد! الجماهير تقف على أعصابها!`,
          ]);
        case 'pass_play':
          return pick([
            `تمريرة متقنة من ${p} وبناء هجومي منظم!`,
            `تبادل رائع للكرة في وسط الملعب عن طريق ${p}.`,
          ]);
        case 'shot_wide':
          return pick([
            `تسديدة قوية من ${p} تمر بجانب المرمى!`,
            `محاولة جريئة من ${p} والكرة تعلو العارضة بقليل!`,
          ]);
      }
    } else {
      switch (kind) {
        case 'kickoff':
          return pick([
            `Welcome to Champions Pitch! ${home} versus ${away} is underway under the lights!`,
            `The referee blows the whistle and we are off! ${home} against ${away}!`,
          ]);
        case 'second_half':
          return pick([
            'Second half underway! Teams have swapped ends — everything to play for!',
            'Back in action for the second half and the crowd is roaring!',
          ]);
        case 'goal':
          return pick([
            `GOOOAL! What a phenomenal strike from ${p}! ${team} sends the stadium wild!`,
            `UNBELIEVABLE FINISH! ${p} fires it into the net for ${team}!`,
            `IT'S IN! Brilliant goal by ${p}! Listen to that crowd roar!`,
          ]);
        case 'save':
          return pick([
            `SENSATIONAL SAVE! ${p} flies across the goal to keep it out!`,
            `What reflexes from ${p}! Denies a certain goal!`,
          ]);
        case 'post':
          return pick([
            'OFF THE WOODWORK! Inches away from an absolute screamer!',
            'CLANG! That rocket rattles the frame of the goal!',
          ]);
        case 'offside':
          return pick([
            `Whistle blows — offside flag is up against ${p}!`,
            `Just mistimed the run! Offside called on ${p}.`,
          ]);
        case 'penalty':
          return pick([
            `PENALTY KICK! Huge drama in the box — ${team} has a golden chance from the spot!`,
            `The referee points straight to the spot! Penalty for ${team}!`,
          ]);
        case 'yellow_card':
          return pick([
            `Yellow card shown to ${p} for that late sliding challenge!`,
            `${p} goes into the referee's book — needs to be careful now.`,
          ]);
        case 'red_card':
          return pick([
            `RED CARD! ${p} is sent off! That changes the entire match!`,
            `Marching orders for ${p}! Down to ten men now!`,
          ]);
        case 'foul':
          return pick([
            `Whistle goes for a foul by ${p}. Free kick awarded.`,
            `A bit too eager there from ${p} — free kick to ${team}.`,
          ]);
        case 'corner':
          return pick([
            `Corner kick for ${team}! Big players pushing into the box!`,
            `Deflected behind — ${team} will swing in a corner!`,
          ]);
        case 'throw_in':
          return `Ball out of play — throw-in for ${team}.`;
        case 'goal_kick':
          return `Just wide of the target — goal kick for ${team}.`;
        case 'free_kick':
          return `Free kick awarded to ${team} as the defensive wall lines up.`;
        case 'halftime':
          return `That is half-time! The score stands at ${score}. Stay tuned for the second half!`;
        case 'fulltime':
          return `FULL TIME! The final whistle blows at ${score}! What a contest!`;
        case 'danger':
          return pick([
            `Dangerous break! ${p} is driving straight toward the penalty box!`,
            `Here comes the attack — the crowd rises to its feet!`,
          ]);
        case 'pass_play':
          return pick([
            `Crisp passing move initiated by ${p}!`,
            `Lovely vision from ${p} to keep possession flowing.`,
          ]);
        case 'shot_wide':
          return pick([
            `Powerful effort from ${p} — just off target!`,
            `${p} lets fly from distance, forcing gasps from the stands!`,
          ]);
      }
    }
  }

  public dispose(): void {
    this.stopSpeech();
    if (this.captionClearTimer !== null) {
      window.clearTimeout(this.captionClearTimer);
      this.captionClearTimer = null;
    }
  }
}
