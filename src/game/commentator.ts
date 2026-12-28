import { Language } from './types';

export type CommentaryEventKind =
  | 'kickoff'
  | 'second_half'
  | 'goal'
  | 'replay'
  | 'skill'
  | 'substitution'
  | 'tactic'
  | 'rain'
  | 'fog'
  | 'snow'
  | 'crowd_surge'
  | 'shootout_start'
  | 'shootout_goal'
  | 'shootout_miss'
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
  playerIn?: string;
  team?: string;
  homeTeam?: string;
  awayTeam?: string;
  homeGoals?: number;
  awayGoals?: number;
  tacticLabel?: string;
}

const HIGH_PRIORITY = new Set<CommentaryEventKind>([
  'goal',
  'penalty',
  'red_card',
  'halftime',
  'fulltime',
  'kickoff',
  'second_half',
  'shootout_start',
  'shootout_goal',
  'shootout_miss',
  'substitution',
]);

const MEDIUM_PRIORITY = new Set<CommentaryEventKind>([
  'save',
  'post',
  'offside',
  'yellow_card',
  'corner',
  'free_kick',
  'skill',
  'replay',
  'tactic',
  'rain',
  'fog',
  'snow',
  'danger',
  'shot_wide',
  'crowd_surge',
]);

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class MatchCommentator {
  private language: Language = 'ar';
  private enabled = true;
  private muted = false;
  private volume = 0.85;
  private lastSpokenAt = 0;
  private lastLineByKind = new Map<CommentaryEventKind, string>();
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
        // Ignore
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
    const minGap = isHigh ? 400 : isMed ? 1750 : 4600;
    if (now - this.lastSpokenAt < minGap) return;

    // Never repeat the exact same line twice in a row for one event kind.
    let line = this.buildLine(kind, ctx);
    for (let i = 0; i < 3 && line && line === this.lastLineByKind.get(kind); i++) {
      line = this.buildLine(kind, ctx);
    }
    if (!line) return;
    this.lastLineByKind.set(kind, line);

    this.lastSpokenAt = now;
    this.emitCaption(line, isHigh ? 5400 : 4000);

    if (this.muted || this.volume <= 0.02) return;
    this.speak(line, isHigh, kind);
  }

  private pickVoice(lang: Language): SpeechSynthesisVoice | null {
    if (this.voices.length === 0) this.loadVoices();
    const prefix = lang === 'ar' ? 'ar' : 'en';
    const matching = this.voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    if (matching.length === 0) return null;

    if (lang === 'ar') {
      return matching.find((v) => /sa|eg|ae/i.test(v.lang)) || matching[0];
    }
    return (
      matching.find((v) => /en-gb/i.test(v.lang)) ||
      matching.find((v) => /en-us/i.test(v.lang)) ||
      matching[0]
    );
  }

  private speak(text: string, dramatic: boolean, kind?: CommentaryEventKind): void {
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
      // Peak moments (goal / shootout) get a faster, higher delivery;
      // set-pieces stay measured so the voice never sounds frantic.
      const peak =
        kind === 'goal' || kind === 'shootout_goal' || kind === 'shootout_miss';
      utter.rate = peak ? 1.2 : dramatic ? 1.13 : 1.05;
      utter.pitch = peak ? 1.22 : dramatic ? 1.15 : 1.03;
      synth.speak(utter);
    } catch {
      // Fallback to caption bar
    }
  }

  private buildLine(kind: CommentaryEventKind, ctx: CommentaryContext): string {
    const p = ctx.player || (this.language === 'ar' ? 'المهاجم' : 'the striker');
    const pIn = ctx.playerIn || '';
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
            `أهلاً بكم في ملعب الأبطال! ${home} في مواجهة ${away} والجماهير تهتف من أول ثانية!`,
            `كل العيون على المستطيل الأخضر! ${home} ضد ${away}، من يفرض كلمته الليلة؟`,
          ]);
        case 'second_half':
          return 'ينطلق الشوط الثاني الآن بعد تبديل الملاعب، من سيحسم المواجهة؟';
        case 'goal':
          return pick([
            `جووووول! هدف عالمي يا سلام! ${p} يمزق الشباك لصالح ${team}!`,
            `الله الله الله! تسديدة لا تُصد ولا تُرد من ${p}! هدف رائع لـ ${team}!`,
            `في المرمى! جوووول! ${p} يشعل المدرجات بهدف لا يُنسى!`,
            `جووووووول! ${p} يكتب اسمه بحروف من ذهب! المدرجات تنفجر فرحاً مع ${team}!`,
            `يا سلام يا سلام! إنهاء ولا أروع من ${p}! هذا هو كلام الكبار في المباريات الكبيرة!`,
            `هدف! هدف! هدف! ${p} لا يرحم أمام المرمى، و${team} يحتفل مع جماهيره!`,
          ]);
        case 'replay':
          return 'نشاهد الآن الإعادة البطيئة لهذا الهدف الرائع من زاوية قريبة!';
        case 'skill':
          return pick([
            `يا سلام على المهارة! ${p} يراوغ بدوران 360 درجة مذهل!`,
            `مهارة فردية عالمية من ${p} يتلاعب بالدفاع!`,
          ]);
        case 'substitution':
          return `تبديل تكتيكي الآن: يدخل ${pIn} بدلاً من ${p} لتنشيط الصفوف!`;
        case 'tactic':
          return `تغيير تكتيكي من المدرب: الفريق يتحول إلى أسلوب ${ctx.tacticLabel || 'جديد'}!`;
        case 'rain':
          return 'الأمطار تهطل على أرضية الملعب الآن! الكرة ستكون أسرع على العشب المبلل!';
        case 'fog':
          return pick([
            'ضباب كثيف يغطي الملعب! الرؤية صعبة والكرات الطويلة أصبحت مغامرة!',
            'الضباب يبتلع المدرجات البعيدة! أجواء غامضة تليق بمباراة كبيرة!',
          ]);
        case 'snow':
          return pick([
            'الثلج يتساقط على الملعب! أجواء شتوية ساحرة والكرة تنزلق على العشب البارد!',
            'ندف الثلج ترقص فوق المستطيل الأخضر! ليلة لا تُنسى في ملعب الأبطال!',
          ]);
        case 'crowd_surge':
          return pick([
            'الجماهير تنهض كلها على أقدامها! المدرجات تهتز من الحماس!',
            'اسمعوا هذا الصوت! جماهير لا تهدأ وتدفع فريقها نحو المرمى!',
          ]);
        case 'shootout_start':
          return 'لحظة الحقيقة! ركلات الترجيح الحاسمة لتحديد الفائز، أعصاب من حديد في الملعب!';
        case 'shootout_goal':
          return `في الشباك! ${p} يسجل ركلة الترجيح بهدوء الكبار!`;
        case 'shootout_miss':
          return `ضاعت! تصدي رائع أو كرة خارج المرمى في ركلات الترجيح! يا لها من إثارة!`;
        case 'save':
          return pick([
            `يا سلام على هذا التصدي الأسطوري! الحارس ${p} ينقذ مرماه ببراعة!`,
            `مستحيييل! ${p} يطير ويبعد الكرة من الزاوية! تصدي يُدرّس في مدارس الحراسة!`,
            `الحارس ${p} يقول لا! جدار بشري أمام تسديدة كانت في طريقها للشباك!`,
          ]);
        case 'post':
          return 'يا الله! في القائم! كادت أن تكون هدفاً خيالياً!';
        case 'offside':
          return `صافرة الحكم وتسلل واضح على ${p}!`;
        case 'penalty':
          return `ركلة جزاء! قرار حاسم من الحكم لصالح ${team}!`;
        case 'yellow_card':
          return `بطاقة صفراء يشهرها الحكم في وجه ${p} بعد تدخل قوي!`;
        case 'red_card':
          return `بطاقة حمراء وطرد مباشر للاعب ${p}! موقف صعب على فريقه!`;
        case 'foul':
          return `خطأ وركلة حرة بعد تدخل من ${p}.`;
        case 'corner':
          return `ركلة ركنية خطيرة لصالح ${team}، الكل يصعد داخل منطقة الجزاء!`;
        case 'throw_in':
          return `رمية تماس من الخط الجانبي لصالح ${team}.`;
        case 'goal_kick':
          return `الكرة تخرج خارج المرمى وركلة مرمى لصالح ${team}.`;
        case 'free_kick':
          return `ركلة حرة مباشرة لصالح ${team} وحائط الصد يستعد.`;
        case 'halftime':
          return `صافرة نهاية الشوط الأول والنتيجة ${score}، استراحة قصيرة ونعود إليكم!`;
        case 'fulltime':
          return pick([
            `صافرة النهاية! تنتهي هذه الملحمة الكروية بنتيجة ${score}!`,
            `انتهت المعركة الكروية! النتيجة النهائية ${score}، شكراً للفريقين على هذه المتعة!`,
          ]);
        case 'danger':
          return pick([
            `هجمة خطيرة جداً! ${p} يتوغل نحو منطقة الجزاء!`,
            `انتباه! ${p} ينطلق كالسهم والمساحة مفتوحة أمامه! الخطر يقترب!`,
            `هجمة مرتدة خاطفة بقيادة ${p}! الدفاع في ورطة حقيقية!`,
          ]);
        case 'pass_play':
          return `تمريرة متقنة من ${p} وبناء هجومي منظم!`;
        case 'shot_wide':
          return `تسديدة قوية من ${p} تمر بجانب المرمى!`;
      }
    } else {
      switch (kind) {
        case 'kickoff':
          return pick([
            `Welcome to Champions Pitch! ${home} versus ${away} is underway!`,
            `The whistle blows and we are off! ${home} against ${away}!`,
          ]);
        case 'second_half':
          return 'Second half underway! Teams have swapped ends — everything to play for!';
        case 'goal':
          return pick([
            `GOOOAL! What a phenomenal strike from ${p}! ${team} sends the stadium wild!`,
            `UNBELIEVABLE FINISH! ${p} fires it into the net for ${team}!`,
            `GOOOOAL! ${p} has done it! The stands are absolutely bouncing for ${team}!`,
            `Clinical! Ruthless! ${p} buries it and ${team} celebrates with the fans!`,
          ]);
        case 'replay':
          return 'Let us enjoy that magnificent goal again in cinematic slow motion!';
        case 'skill':
          return pick([
            `OUTRAGEOUS SKILL! ${p} pulls off a silky 360 roulette spin!`,
            `Pure magic from ${p} — leaves the defender for dead!`,
          ]);
        case 'substitution':
          return `Fresh legs coming on! ${pIn} replaces ${p}!`;
        case 'tactic':
          return `Tactical switch from the touchline — shifting to ${ctx.tacticLabel || 'new'} shape!`;
        case 'rain':
          return 'Rain is pouring down on the turf now — expect slick, zipping passes!';
        case 'fog':
          return pick([
            'Thick fog is rolling over the pitch — long balls are a gamble now!',
            'The far stands have vanished into the mist! Eerie, electric atmosphere!',
          ]);
        case 'snow':
          return pick([
            'Snow is falling on the stadium! A magical winter night of football!',
            'Snowflakes dancing over the pitch — the ball will skid on this cold turf!',
          ]);
        case 'crowd_surge':
          return pick([
            'The whole stadium is on its feet! Listen to that roar!',
            'The fans are driving their team forward — incredible noise!',
          ]);
        case 'shootout_start':
          return 'A penalty shootout will decide it! Maximum tension inside the stadium!';
        case 'shootout_goal':
          return `COOL AS ICE! ${p} buries the spot-kick into the net!`;
        case 'shootout_miss':
          return 'SAVED OR MISSED! Massive drama in this penalty shootout!';
        case 'save':
          return pick([
            `SENSATIONAL SAVE! ${p} flies across the goal to keep it out!`,
            `HOW HAS HE KEPT THAT OUT?! ${p} with a save for the ages!`,
            `Denied by ${p}! A wall in goal when it mattered most!`,
          ]);
        case 'post':
          return 'OFF THE WOODWORK! Inches away from an absolute screamer!';
        case 'offside':
          return `Whistle blows — offside flag is up against ${p}!`;
        case 'penalty':
          return `PENALTY KICK! Huge drama in the box — ${team} has a chance from the spot!`;
        case 'yellow_card':
          return `Yellow card shown to ${p} for that late challenge!`;
        case 'red_card':
          return `RED CARD! ${p} is sent off! That changes the match!`;
        case 'foul':
          return `Whistle goes for a foul by ${p}. Free kick awarded.`;
        case 'corner':
          return `Corner kick for ${team}! Big players pushing into the box!`;
        case 'throw_in':
          return `Ball out of play — throw-in for ${team}.`;
        case 'goal_kick':
          return `Just wide of the target — goal kick for ${team}.`;
        case 'free_kick':
          return `Free kick awarded to ${team} as the defensive wall lines up.`;
        case 'halftime':
          return `Half-time! The score stands at ${score}.`;
        case 'fulltime':
          return `FULL TIME! The final whistle blows at ${score}!`;
        case 'danger':
          return pick([
            `Dangerous break! ${p} is driving straight toward the penalty box!`,
            `Here they come! ${p} is flying forward and the defence is scrambling!`,
            `Counter-attack! ${p} has acres of space — this could be huge!`,
          ]);
        case 'pass_play':
          return `Crisp passing move initiated by ${p}!`;
        case 'shot_wide':
          return `Powerful effort from ${p} — just off target!`;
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
