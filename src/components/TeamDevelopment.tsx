import React, { useState } from 'react';
import {
  Activity,
  Check,
  Coins,
  Crosshair,
  Hand,
  Shield,
  Sparkles,
  Star,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { getClubName, getPlayerName, getRoleLabel } from '../game/i18n';
import { buyPlayerStar } from '../game/storage';
import {
  buildEffectiveHomeClub,
  CareerProfile,
  ClubKit,
  deriveBaseStars,
  deriveSpecialSkill,
  getPlayerStars,
  Language,
  MAX_PLAYER_STARS,
  nextStarCost,
  playerStarKey,
  RosterMember,
  SPECIAL_SKILLS,
  SpecialSkill,
} from '../game/types';

/**
 * Team development: every roster/bench player shows his derived special
 * skill (سرعة/قناص/صانع/جدار/سدّ/محرك) and star level, and the manager
 * buys the next star with coins. The purchase goes through
 * buyPlayerStar (storage.ts) + onUpdateProfile, so it persists in the
 * career save, and buildEffectiveHomeClub turns stars above the base
 * level into real attribute bonuses in matches.
 */

const SKILL_ICONS: Record<SpecialSkill, React.ReactNode> = {
  speedster: <Zap className="h-3.5 w-3.5" />,
  sniper: <Crosshair className="h-3.5 w-3.5" />,
  playmaker: <Sparkles className="h-3.5 w-3.5" />,
  wall: <Shield className="h-3.5 w-3.5" />,
  guardian: <Hand className="h-3.5 w-3.5" />,
  engine: <Activity className="h-3.5 w-3.5" />,
};

const SKILL_COLORS: Record<SpecialSkill, string> = {
  speedster: 'border-emerald-400/40 bg-emerald-950/60 text-emerald-300',
  sniper: 'border-rose-400/40 bg-rose-950/60 text-rose-300',
  playmaker: 'border-sky-400/40 bg-sky-950/60 text-sky-300',
  wall: 'border-slate-300/40 bg-slate-800/80 text-slate-200',
  guardian: 'border-amber-400/40 bg-amber-950/60 text-amber-300',
  engine: 'border-violet-400/40 bg-violet-950/60 text-violet-300',
};

interface TeamDevelopmentProps {
  profile: CareerProfile;
  lang: Language;
  /** Base (unboosted) club whose roster is being developed. */
  club: ClubKit;
  onUpdateProfile: (next: CareerProfile) => void;
}

export const TeamDevelopment: React.FC<TeamDevelopmentProps> = ({
  profile,
  lang,
  club,
  onUpdateProfile,
}) => {
  const ar = lang === 'ar';
  const [justUpgradedKey, setJustUpgradedKey] = useState<string | null>(null);

  const effective = buildEffectiveHomeClub(
    club,
    profile.customClub,
    profile.upgrades,
    profile.playerStars,
  );
  const totalStars = club.roster.reduce(
    (sum, m) => sum + getPlayerStars(profile.playerStars, club.id, m),
    0,
  );

  const statLabels = ar
    ? { speed: 'سرعة', shooting: 'تسديد', passing: 'تمرير' }
    : { speed: 'PAC', shooting: 'SHO', passing: 'PAS' };

  const bonusText = (skill: SpecialSkill): string => {
    const per = SPECIAL_SKILLS[skill].bonusPerStar;
    return (['speed', 'shooting', 'passing'] as const)
      .filter((k) => per[k] > 0)
      .map((k) => `+${per[k]} ${statLabels[k]}`)
      .join(' · ');
  };

  const handleBuyStar = (member: RosterMember) => {
    const result = buyPlayerStar(profile, club.id, member);
    if (!result) return; // max stars or not enough coins: nothing charged
    onUpdateProfile(result.nextProfile);
    setJustUpgradedKey(playerStarKey(club.id, member));
  };

  const renderPlayer = (member: RosterMember, effectiveMember: RosterMember | undefined) => {
    const skill = deriveSpecialSkill(member);
    const skillDef = SPECIAL_SKILLS[skill];
    const baseStars = deriveBaseStars(member);
    const stars = getPlayerStars(profile.playerStars, club.id, member);
    const extraStars = Math.max(0, stars - baseStars);
    const cost = nextStarCost(stars);
    const isMax = cost === null;
    const canAfford = !isMax && profile.coins >= cost;
    const key = playerStarKey(club.id, member);
    const shown = effectiveMember ?? member;

    return (
      <div
        key={key}
        className={`rounded-xl border bg-black/30 p-3.5 transition-colors ${
          justUpgradedKey === key ? 'border-amber-400/70' : 'border-white/10'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border font-scoreboard text-sm font-extrabold"
              style={{
                backgroundColor: effective.primaryColor,
                borderColor: effective.secondaryColor,
                color: effective.secondaryColor,
              }}
            >
              {member.number}
            </div>
            <div>
              <div className="text-sm font-extrabold leading-tight text-white">
                {getPlayerName(member, lang)}
              </div>
              <div className="text-[11px] text-slate-400">{getRoleLabel(member.role, lang)}</div>
            </div>
          </div>
          <span
            title={ar ? skillDef.desc : skillDef.descEn}
            className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${SKILL_COLORS[skill]}`}
          >
            {SKILL_ICONS[skill]}
            {ar ? skillDef.name : skillDef.nameEn}
          </span>
        </div>

        <div
          className="mt-2 flex items-center gap-0.5"
          role="img"
          aria-label={
            ar
              ? `${stars} من ${MAX_PLAYER_STARS} نجوم`
              : `${stars} of ${MAX_PLAYER_STARS} stars`
          }
        >
          {Array.from({ length: MAX_PLAYER_STARS }, (_, i) => (
            <Star
              key={i}
              className={`h-4 w-4 ${
                i < stars ? 'fill-amber-400 text-amber-400' : 'text-slate-700'
              }`}
            />
          ))}
          <span className="ms-1.5 text-[11px] text-slate-400">
            {ar ? skillDef.desc : skillDef.descEn}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
          {(['speed', 'shooting', 'passing'] as const).map((k) => {
            const starBonus = skillDef.bonusPerStar[k] * extraStars;
            return (
              <div key={k} className="rounded-md bg-white/[0.04] px-1 py-1.5">
                <div className="text-[10px] font-bold text-slate-400">{statLabels[k]}</div>
                <div className="font-scoreboard text-sm font-extrabold text-white">
                  {shown[k]}
                  {starBonus > 0 && (
                    <span className="ms-0.5 text-[10px] font-bold text-amber-300">
                      (+{starBonus})
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            {isMax
              ? ar
                ? 'نجم مكتمل'
                : 'Fully starred'
              : `${ar ? 'النجمة التالية' : 'Next star'}: ${bonusText(skill)}`}
          </span>
          <button
            type="button"
            disabled={!canAfford}
            onClick={() => handleBuyStar(member)}
            aria-label={
              ar
                ? `ترقية نجمة ${getPlayerName(member, lang)}`
                : `Upgrade ${getPlayerName(member, lang)} by one star`
            }
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
              isMax
                ? 'bg-white/10 text-amber-300'
                : canAfford
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'cursor-not-allowed bg-white/5 text-slate-500'
            }`}
          >
            {isMax ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>{ar ? 'أقصى نجوم' : 'MAX'}</span>
              </>
            ) : (
              <>
                <Star className="h-3.5 w-3.5" />
                <span>{ar ? 'ترقية نجمة' : 'Star up'}</span>
                <span className="flex items-center gap-0.5 font-scoreboard">
                  <Coins className="h-3 w-3" />
                  {cost}
                </span>
              </>
            )}
          </button>
        </div>
        {!isMax && !canAfford && (
          <div className="mt-1 text-end text-[10px] text-slate-500">
            {ar ? 'عملات غير كافية — العب مباريات لكسب المزيد' : 'Not enough coins — play matches to earn more'}
          </div>
        )}
      </div>
    );
  };

  const effectiveByKey = new Map(
    [...effective.roster, ...(effective.bench ?? [])].map((m) => [
      playerStarKey(club.id, m),
      m,
    ]),
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            <span>{ar ? 'نجوم اللاعبين ومهاراتهم الخاصة' : 'Player Stars & Special Skills'}</span>
          </h2>
          <p className="mt-0.5 max-w-xl text-xs text-slate-400">
            {ar
              ? `لكل لاعب في ${getClubName(effective, lang)} مهارة خاصة مشتقة من مركزه وأقوى صفاته. رقِّ نجومه بالعملات لرفع إحصاءاته فعلياً في المباريات.`
              : `Every ${getClubName(effective, lang)} player has a special skill derived from his role and strongest attribute. Spend coins on his stars to raise his real match attributes.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-bold text-slate-300">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              {ar ? 'تقييم الفريق' : 'Team rating'}{' '}
              <span className="font-scoreboard text-sm font-extrabold text-white">
                {effective.rating}
              </span>
              {effective.rating !== club.rating && (
                <span className="text-slate-500"> ({club.rating})</span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-950/50 px-3 py-1.5 text-sm font-extrabold text-amber-300">
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            <span className="font-scoreboard">{totalStars}</span>
            <Coins className="ms-1 h-4 w-4" />
            <span className="font-scoreboard">{profile.coins}</span>
          </div>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-400">
          {ar ? 'التشكيلة الأساسية' : 'Starting lineup'}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {club.roster.map((m) => renderPlayer(m, effectiveByKey.get(playerStarKey(club.id, m))))}
        </div>
      </div>

      {(club.bench?.length ?? 0) > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-400">
            {ar ? 'الاحتياط' : 'Bench'}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {club.bench!.map((m) =>
              renderPlayer(m, effectiveByKey.get(playerStarKey(club.id, m))),
            )}
          </div>
        </div>
      )}
    </section>
  );
};
