import React, { useState } from 'react';
import { CalendarDays, Check, Coins, Play, Sparkles, Target, Trophy } from 'lucide-react';
import { getClubName, UI_TEXT } from '../game/i18n';
import {
  claimWeeklyMission,
  computeStandings,
  ensureDailyChallenge,
  ensureWeeklyMissions,
  getLeagueClubKit,
  getLeagueOpponentId,
  getNextLeagueFixture,
  resetLeagueWithClub,
  startNextLeagueSeason,
  WEEKLY_MISSIONS,
} from '../game/retention';
import { CareerProfile, Language, LeagueDivision, LeagueFixture } from '../game/types';

interface LeaguePanelProps {
  profile: CareerProfile;
  lang: Language;
  onUpdateProfile: (next: CareerProfile) => void;
  onPlayLeagueMatch: (fixture: LeagueFixture) => void;
  onPlayDailyChallenge: () => void;
}

export const LeaguePanel: React.FC<LeaguePanelProps> = ({
  profile,
  lang,
  onUpdateProfile,
  onPlayLeagueMatch,
  onPlayDailyChallenge,
}) => {
  const t = UI_TEXT[lang];
  const league = profile.league;
  const [viewDivision, setViewDivision] = useState<LeagueDivision>(league.division);
  const daily = ensureDailyChallenge(profile.dailyChallenge, profile.selectedClubId);
  const weekly = ensureWeeklyMissions(profile.weeklyMissions);
  const nextFixture = getNextLeagueFixture(league);
  const standings = computeStandings(league, viewDivision);
  const myStandings = computeStandings(league, league.division);
  const myPosition = myStandings.findIndex((r) => r.clubId === league.playerClubId) + 1;
  const anyPlayed = league.fixtures.some((f) => f.played);

  const clubLabel = (id: string) => {
    if (id === league.playerClubId && profile.customClub.enabled) {
      return lang === 'ar' ? profile.customClub.name : profile.customClub.nameEn;
    }
    return getClubName(getLeagueClubKit(id), lang);
  };

  const dailyKindLabel = {
    win: t.dailyKindWin,
    score2: t.dailyKindScore2,
    score3: t.dailyKindScore3,
    cleanSheetWin: t.dailyKindCleanSheetWin,
    drawOrWin: t.dailyKindDrawOrWin,
  }[daily.kind];

  const missionLabel = (id: string) =>
    ({
      play3: t.missionPlay3,
      win2: t.missionWin2,
      score5: t.missionScore5,
      cleanSheet1: t.missionCleanSheet1,
    })[id] || id;

  const outcomeLabel =
    league.lastOutcome === 'champion'
      ? t.outcomeChampion
      : league.lastOutcome === 'promoted'
        ? t.outcomePromoted
        : league.lastOutcome === 'relegated'
          ? t.outcomeRelegated
          : t.outcomeStayed;

  const todayLabel = new Date(`${daily.dateKey}T12:00:00`).toLocaleDateString(
    lang === 'ar' ? 'ar-SA' : 'en-US',
    { weekday: 'long', day: 'numeric', month: 'long' },
  );

  const handleClaim = (missionId: string) => {
    const { state, coins } = claimWeeklyMission(profile.weeklyMissions, missionId);
    if (coins <= 0) return;
    onUpdateProfile({ ...profile, weeklyMissions: state, coins: profile.coins + coins });
  };

  return (
    <div className="space-y-5">
      {/* Daily challenge */}
      <section className="rounded-xl border border-sky-400/35 bg-sky-950/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
              <CalendarDays className="h-5 w-5 text-sky-400" />
              <span>{t.dailyTitle}</span>
              <span className="text-xs font-semibold text-sky-300">{todayLabel}</span>
            </h3>
            {daily.completed ? (
              <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-emerald-300">
                <Check className="h-4 w-4" /> {t.dailyDone}
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-200">
                <strong className="text-white">{dailyKindLabel}</strong> {t.dailyVs}{' '}
                <strong className="text-white">{clubLabel(daily.opponentId)}</strong>
                {' · '}
                {daily.difficulty === 'easy' ? t.easy : daily.difficulty === 'hard' ? t.hard : t.medium}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center gap-1 rounded-md bg-amber-950/60 px-2.5 py-1.5 text-xs font-bold text-amber-300">
              <Coins className="h-3.5 w-3.5" /> {t.dailyReward}: +{daily.rewardCoins}
            </span>
            {!daily.completed && (
              <button
                type="button"
                onClick={onPlayDailyChallenge}
                className="flex items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-sky-500"
              >
                <Play className="h-4 w-4" /> {t.dailyPlay}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* League header + next match */}
      <section className="rounded-xl border border-emerald-400/30 bg-emerald-950/25 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-extrabold text-white">
              <Trophy className="h-5 w-5 text-amber-400" />
              <span>
                {t.leagueTitle} · {t.seasonWord} {league.season} ·{' '}
                {league.division === 1 ? t.division1 : t.division2}
              </span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">{t.leagueSub}</p>
            <p className="mt-1 text-xs font-bold text-emerald-300">
              {clubLabel(league.playerClubId)} · {t.yourPosition}: {myPosition}/8
              {nextFixture && (
                <>
                  {' · '}
                  {t.roundWord} {nextFixture.round}/7 {t.dailyVs}{' '}
                  {clubLabel(getLeagueOpponentId(league, nextFixture))}
                </>
              )}
            </p>
          </div>
          {league.finished ? (
            <div className="text-center">
              <div className="text-sm font-extrabold text-amber-300">{t.leagueFinished}</div>
              <div className="mt-0.5 max-w-xs text-xs font-semibold text-slate-200">
                {outcomeLabel} ({t.finalPosition}: {league.finalPosition}/8)
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile({ ...profile, league: startNextLeagueSeason(league) })
                }
                className="mt-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-500"
              >
                {t.nextSeasonCta}
              </button>
            </div>
          ) : (
            nextFixture && (
              <button
                type="button"
                onClick={() => onPlayLeagueMatch(nextFixture)}
                className="flex items-center gap-2 rounded-lg bg-emerald-500 px-6 py-3 text-base font-extrabold text-white shadow-lg hover:bg-emerald-400"
              >
                <Play className="h-5 w-5" /> {t.playLeagueMatch}
              </button>
            )
          )}
        </div>
        {!anyPlayed && profile.selectedClubId !== league.playerClubId && (
          <button
            type="button"
            onClick={() =>
              onUpdateProfile({
                ...profile,
                league: resetLeagueWithClub(league, profile.selectedClubId),
              })
            }
            className="mt-3 rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
          >
            {t.switchLeagueClub} ({clubLabel(profile.selectedClubId)})
          </button>
        )}
      </section>

      {/* Standings */}
      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex gap-1 rounded-lg bg-black/40 p-1">
            {([1, 2] as LeagueDivision[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setViewDivision(d)}
                className={`rounded-md px-3 py-1.5 text-xs font-bold ${
                  viewDivision === d ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {d === 1 ? t.division1 : t.division2}
                {d === league.division ? ' ★' : ''}
              </button>
            ))}
          </div>
          <div className="flex gap-3 text-[11px] font-semibold text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> {t.promotionZone}
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> {t.relegationZone}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto menu-scroll-x rounded-xl border border-white/10">
          <table className="w-full table-fixed text-xs sm:text-sm">
            <colgroup>
              <col className="w-[7%]" /><col className="w-[38%]" />
              <col className="w-[8%]" /><col className="w-[8%]" /><col className="w-[8%]" />
              <col className="w-[8%]" /><col className="w-[10%]" /><col className="w-[13%]" />
            </colgroup>
            <thead>
              <tr className="bg-black/45 text-[11px] text-slate-400">
                <th className="px-1.5 py-2 text-start font-bold sm:px-2.5">#</th>
                <th className="px-1.5 py-2 text-start font-bold sm:px-2.5">{t.colClub}</th>
                <th className="px-1 py-2 font-bold sm:px-2">{t.colPlayed}</th>
                <th className="px-1 py-2 font-bold sm:px-2">{t.colWon}</th>
                <th className="px-1 py-2 font-bold sm:px-2">{t.colDrawn}</th>
                <th className="px-1 py-2 font-bold sm:px-2">{t.colLost}</th>
                <th className="px-1 py-2 font-bold sm:px-2">{t.colGoalDiff}</th>
                <th className="px-0.5 py-2 font-bold text-amber-300 sm:px-2.5">{t.colPoints}</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row, idx) => {
                const isPlayer = row.clubId === league.playerClubId;
                const zone =
                  viewDivision === 2 && idx < 2
                    ? 'border-s-4 border-s-emerald-500'
                    : viewDivision === 1 && idx >= 6
                      ? 'border-s-4 border-s-rose-500'
                      : 'border-s-4 border-s-transparent';
                return (
                  <tr
                    key={row.clubId}
                    className={`${zone} ${isPlayer ? 'bg-emerald-950/60 font-bold text-white' : idx % 2 ? 'bg-white/[0.03] text-slate-200' : 'text-slate-200'}`}
                  >
                    <td className="font-scoreboard px-1.5 py-2 sm:px-2.5">{idx + 1}</td>
                    <td className="px-1.5 py-2 sm:px-2.5">
                      <span className="flex items-center gap-2">
                        <span
                          className="hidden h-3 w-5 shrink-0 rounded-sm border border-white/20 sm:block"
                          style={{ backgroundColor: getLeagueClubKit(row.clubId).primaryColor }}
                        />
                        <span className="truncate text-[11px] sm:text-sm">{clubLabel(row.clubId)}</span>
                        {isPlayer && <span className="text-emerald-400">★</span>}
                      </span>
                    </td>
                    <td className="font-scoreboard px-1 py-2 text-center sm:px-2">{row.played}</td>
                    <td className="font-scoreboard px-1 py-2 text-center sm:px-2">{row.won}</td>
                    <td className="font-scoreboard px-1 py-2 text-center sm:px-2">{row.drawn}</td>
                    <td className="font-scoreboard px-1 py-2 text-center sm:px-2">{row.lost}</td>
                    <td className="font-scoreboard px-1 py-2 text-center sm:px-2">
                      {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                    </td>
                    <td className="font-scoreboard px-1.5 py-2 text-center font-extrabold text-amber-300 sm:px-2.5">
                      {row.points}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Player fixtures + weekly missions */}
      <div className="grid gap-5 md:grid-cols-2">
        <section>
          <h4 className="mb-2 text-sm font-extrabold text-white">{t.fixturesTitle}</h4>
          <div className="space-y-1.5">
            {league.fixtures
              .filter((f) => f.isPlayerMatch)
              .sort((a, b) => a.round - b.round)
              .map((f) => (
                <div
                  key={f.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    nextFixture?.id === f.id
                      ? 'border-emerald-400/60 bg-emerald-950/50'
                      : 'border-white/10 bg-black/30'
                  }`}
                >
                  <span className="shrink-0 font-bold text-slate-400">
                    {t.roundWord} {f.round}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-center font-semibold text-slate-100">
                    {clubLabel(f.homeId)} × {clubLabel(f.awayId)}
                  </span>
                  <span className="font-scoreboard shrink-0 font-extrabold text-white">
                    {f.played ? `${f.homeGoals} - ${f.awayGoals}` : '—'}
                  </span>
                </div>
              ))}
          </div>
        </section>

        <section>
          <h4 className="flex items-center gap-2 text-sm font-extrabold text-white">
            <Target className="h-4 w-4 text-fuchsia-400" /> {t.weeklyTitle}
          </h4>
          <p className="mb-2 mt-0.5 text-[11px] text-slate-400">{t.weeklySub}</p>
          <div className="space-y-2">
            {WEEKLY_MISSIONS.map((m) => {
              const progress = weekly.progress[m.id] || 0;
              const claimed = Boolean(weekly.claimed[m.id]);
              const done = progress >= m.target;
              return (
                <div
                  key={m.id}
                  className="rounded-lg border border-white/10 bg-black/30 px-3 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-100">{missionLabel(m.id)}</span>
                    <span className="font-scoreboard font-bold text-slate-300">
                      {progress}/{m.target}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${done ? 'bg-emerald-400' : 'bg-fuchsia-500'}`}
                      style={{ width: `${Math.min(100, (progress / m.target) * 100)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1 text-[11px] font-bold text-amber-300">
                      <Coins className="h-3 w-3" /> +{m.rewardCoins}
                    </span>
                    {claimed ? (
                      <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                        <Check className="h-3.5 w-3.5" /> {t.claimedReward}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!done}
                        onClick={() => handleClaim(m.id)}
                        className={`flex items-center gap-1 rounded-md px-3 py-1 text-[11px] font-extrabold ${
                          done
                            ? 'bg-amber-500 text-black hover:bg-amber-400'
                            : 'cursor-not-allowed bg-white/5 text-slate-500'
                        }`}
                      >
                        <Sparkles className="h-3 w-3" /> {t.claimReward}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
