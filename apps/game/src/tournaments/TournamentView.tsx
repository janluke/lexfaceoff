/**
 * Read-only views of a tournament, shared by the same-device and the online screens:
 * standings table, knockout bracket and round robin schedule, behind a two-tab switch.
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Trophy } from 'lucide-react-native';
import {
  roundCount, standings as computeStandings, type StandingRow, type Tournament, type TournamentMatch,
} from '@lexfaceoff/game-core';
import { Card, Label, Monogram, Muted, Segmented } from '../components/ui';
import { colors, fonts, radius, space } from '../theme';
import { playSound } from '../sound';

/** Rough length of one same-device duel (two 60 s clocks, pauses, hand-over). */
export const LOCAL_MATCH_MINUTES = 3;
/** From this many same-device matches the round robin warning appears (about an hour). */
export const LONG_LOCAL_MATCHES = 20;

/** "2 ore e 15 minuti". */
export function formatDuration(t: TFunction, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return t('tournaments.minutes', { count: m });
  if (!m) return t('tournaments.hours', { count: h });
  return t('tournaments.hoursMinutes', { h: t('tournaments.hours', { count: h }), m: t('tournaments.minutes', { count: m }) });
}

/** "Giornata 3" or "Semifinali". */
export function roundLabel(t: TFunction, tour: Tournament, round: number): string {
  if (tour.format === 'round-robin') return t('tournaments.round.day', { n: round + 1 });
  const fromEnd = roundCount('knockout', tour.entrants.length) - 1 - round;
  return t(`tournaments.round.${['final', 'semi', 'quarter', 'eighth'][fromEnd] ?? 'eighth'}`);
}

export const nameOf = (tour: Tournament, id: string | null) => tour.entrants.find((e) => e.id === id)?.name ?? '';

type View_ = 'standings' | 'bracket' | 'matches';

export function TournamentView({ tournament, meId, highlight, onPick }: {
  tournament: Tournament;
  /** Online: the signed-in player, marked "tu". */
  meId?: string;
  /** Matches to stress (the next one on a shared device, yours online). */
  highlight?: ReadonlySet<string>;
  /** Round robin on a shared device: play any match still to play, in any order. */
  onPick?: (m: TournamentMatch) => void;
}) {
  const { t } = useTranslation();
  const ko = tournament.format === 'knockout';
  const [view, setView] = useState<View_>(ko ? 'bracket' : 'standings');
  return (
    <View style={{ gap: space.md }}>
      <Segmented<View_>
        value={view}
        onChange={setView}
        options={ko
          ? [{ value: 'bracket', label: t('tournaments.tabs.bracket') }, { value: 'standings', label: t('tournaments.tabs.standings') }]
          : [{ value: 'standings', label: t('tournaments.tabs.standings') }, { value: 'matches', label: t('tournaments.tabs.matches') }]}
      />
      {view === 'standings' && <Standings tournament={tournament} meId={meId} />}
      {view === 'bracket' && <Bracket tournament={tournament} meId={meId} highlight={highlight} />}
      {view === 'matches' && <Schedule tournament={tournament} meId={meId} highlight={highlight} onPick={onPick} />}
    </View>
  );
}

// ---------- Standings ----------

export function Standings({ tournament, meId, rows: given }: { tournament: Tournament; meId?: string; rows?: StandingRow[] }) {
  const { t } = useTranslation();
  const rows = given ?? computeStandings(tournament);
  const ko = tournament.format === 'knockout';
  const rounds = roundCount('knockout', tournament.entrants.length);
  const koStatus = (r: StandingRow) => {
    if (r.reached === rounds) return t('tournaments.ko.champion');
    if (r.alive) return t('tournaments.ko.alive');
    if (r.reached === rounds - 1) return t('tournaments.ko.runnerUp');
    return t('tournaments.ko.outIn', { round: roundLabel(t, tournament, r.reached) });
  };
  const cols = ko
    ? (['wins', 'solved'] as const)
    : (['played', 'wins', 'draws', 'losses', 'solved', 'points'] as const);
  return (
    <Card style={{ paddingHorizontal: 0, paddingVertical: space.sm }}>
      <View style={[s.tr, s.thead]}>
        <Text style={[s.th, s.rank]}>{t('tournaments.col.rank')}</Text>
        <Text style={[s.th, { flex: 1 }]}>{t('tournaments.col.player')}</Text>
        {cols.map((c) => (
          <Text key={c} style={[s.th, c === 'points' || c === 'solved' ? s.wide : s.num]} accessibilityLabel={t(`tournaments.colLong.${c}`)}>
            {t(`tournaments.col.${c}`)}
          </Text>
        ))}
      </View>
      {rows.map((r) => {
        const me = r.id === meId;
        const first = r.rank === 1 && tournament.ended === 'complete';
        return (
          <View key={r.id} style={[s.tr, me && s.meRow]}
            accessibilityLabel={`${r.rank}. ${r.name}${ko ? `, ${koStatus(r)}` : `, ${t('tournaments.colLong.points')} ${r.points}`}, ${t('tournaments.colLong.solved')} ${r.solved}`}>
            <View style={s.rank}>
              {first ? <Trophy size={18} color={colors.accentText} /> : <Text style={s.rankText}>{r.rank}</Text>}
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={s.name} numberOfLines={1}>
                {r.name}{me ? <Text style={s.you}>{`  ${t('tournaments.you')}`}</Text> : null}
              </Text>
              {ko && <Text style={[s.small, !r.alive && r.reached < rounds - 1 && { color: colors.muted }]} numberOfLines={1}>{koStatus(r)}</Text>}
            </View>
            {cols.map((c) => (
              <Text key={c} style={[c === 'points' || c === 'solved' ? s.wide : s.num, s.cell, c === 'points' && s.points]}>{r[c]}</Text>
            ))}
          </View>
        );
      })}
    </Card>
  );
}

// ---------- Knockout bracket ----------

const BOX_H = 76;
const BOX_GAP = 12;

export function Bracket({ tournament, meId, highlight }: { tournament: Tournament; meId?: string; highlight?: ReadonlySet<string> }) {
  const { t } = useTranslation();
  const rounds = roundCount('knockout', tournament.entrants.length);
  const first = tournament.matches.filter((m) => m.round === 0).length;
  const height = first * (BOX_H + BOX_GAP);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: space.md, paddingBottom: space.sm }}>
      {Array.from({ length: rounds }, (_, r) => (
        <View key={r} style={{ width: 196, gap: space.sm }}>
          <Label style={{ marginTop: 0 }}>{roundLabel(t, tournament, r)}</Label>
          <View style={{ height, justifyContent: 'space-around' }}>
            {tournament.matches.filter((m) => m.round === r).sort((x, y) => x.slot - y.slot).map((m) => (
              <BracketBox key={m.id} t={t} tournament={tournament} m={m} meId={meId} highlighted={!!highlight?.has(m.id)} />
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function BracketBox({ t, tournament, m, meId, highlighted }: {
  t: TFunction; tournament: Tournament; m: TournamentMatch; meId?: string; highlighted: boolean;
}) {
  const side = (k: 'a' | 'b') => {
    const id = m[k];
    const won = !!m.result && m.result.winner === id && !!id;
    const lost = !!m.result && !!id && m.result.winner !== id;
    const score = m.result?.[k];
    const label = id ? nameOf(tournament, id) : m.bye ? t('tournaments.bye') : t('tournaments.tbd');
    return (
      <View style={s.boxRow}>
        <Text numberOfLines={1} style={[s.boxName, !id && s.placeholder, lost && { color: colors.muted }, won && { fontFamily: fonts.display }]}>
          {label}{id && id === meId ? ` (${t('tournaments.you')})` : ''}
        </Text>
        {!!m.result && !m.bye && !!id && (
          <Text style={[s.boxScore, won && { color: colors.text }]}>{score ? score.solved : '–'}</Text>
        )}
      </View>
    );
  };
  return (
    <View style={[s.box, highlighted && s.boxHi, m.bye && { opacity: 0.6 }]}>
      {side('a')}
      <View style={s.boxLine} />
      {side('b')}
    </View>
  );
}

// ---------- Round robin schedule ----------

export function Schedule({ tournament, meId, highlight, onPick }: {
  tournament: Tournament; meId?: string; highlight?: ReadonlySet<string>; onPick?: (m: TournamentMatch) => void;
}) {
  const { t } = useTranslation();
  const rounds = roundCount('round-robin', tournament.entrants.length);
  return (
    <View style={{ gap: space.md }}>
      {Array.from({ length: rounds }, (_, r) => {
        const ms = tournament.matches.filter((m) => m.round === r).sort((x, y) => x.slot - y.slot);
        const busy = new Set(ms.flatMap((m) => [m.a, m.b]));
        const resting = tournament.entrants.filter((e) => !busy.has(e.id)).map((e) => e.name);
        return (
          <View key={r} style={{ gap: space.sm }}>
            <Label style={{ marginTop: 0 }}>{roundLabel(t, tournament, r)}</Label>
            <Card style={{ paddingVertical: space.xs }}>
              {ms.map((m, i) => (
                <Pressable key={m.id} disabled={!onPick || !!m.result || !!tournament.ended} onPress={() => { playSound('click'); onPick?.(m); }}
                  accessibilityRole={onPick && !m.result ? 'button' : undefined}
                  accessibilityLabel={`${nameOf(tournament, m.a)} – ${nameOf(tournament, m.b)}`}
                  style={[s.fixture, i > 0 && s.fixtureLine, highlight?.has(m.id) && s.fixtureHi]}>
                  <FixtureSide name={nameOf(tournament, m.a)} me={m.a === meId} won={m.result?.winner === m.a} lost={!!m.result?.winner && m.result.winner !== m.a} />
                  <Text style={s.fixtureScore}>
                    {m.result
                      ? m.result.a || m.result.b ? `${m.result.a?.solved ?? '–'} – ${m.result.b?.solved ?? '–'}` : t('tournaments.noShow')
                      : onPick && !tournament.ended ? t('tournaments.play') : t('tournaments.toPlay')}
                  </Text>
                  <FixtureSide right name={nameOf(tournament, m.b)} me={m.b === meId} won={m.result?.winner === m.b} lost={!!m.result?.winner && m.result.winner !== m.b} />
                </Pressable>
              ))}
              {resting.length > 0 && <Muted style={{ fontSize: 13, paddingVertical: space.sm }}>{t('tournaments.rests', { names: resting.join(', ') })}</Muted>}
            </Card>
          </View>
        );
      })}
    </View>
  );
}

function FixtureSide({ name, me, won, lost, right }: { name: string; me: boolean; won: boolean; lost: boolean; right?: boolean }) {
  return (
    <View style={[s.fixtureSide, right && { flexDirection: 'row-reverse' }]}>
      <Monogram name={name} size={28} color={me ? colors.accentText : colors.soft} />
      <Text numberOfLines={1} style={[s.fixtureName, right && { textAlign: 'right' }, won && { fontFamily: fonts.display }, lost && { color: colors.muted }]}>
        {name}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  tr: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 48 },
  thead: { minHeight: 32, borderBottomWidth: 1, borderBottomColor: colors.line },
  th: { color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 12, letterSpacing: 0.4 },
  rank: { width: 32, alignItems: 'center' },
  rankText: { color: colors.soft, fontFamily: fonts.display, fontSize: 15, textAlign: 'center' },
  num: { width: 24, textAlign: 'center' },
  wide: { width: 48, textAlign: 'center' },
  cell: { color: colors.soft, fontFamily: fonts.displaySemi, fontSize: 15 },
  points: { color: colors.text, fontFamily: fonts.display },
  name: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 15 },
  you: { color: colors.accentText, fontFamily: fonts.bodyMedium, fontSize: 13 },
  small: { color: colors.soft, fontFamily: fonts.body, fontSize: 12 },
  meRow: { backgroundColor: colors.accentTint },
  box: { height: BOX_H, borderRadius: radius.md, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.md, justifyContent: 'center' },
  boxHi: { borderColor: colors.accentLine, borderWidth: 2, backgroundColor: colors.accentTint },
  boxRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 30 },
  boxName: { flex: 1, color: colors.text, fontFamily: fonts.bodySemi, fontSize: 14 },
  boxScore: { color: colors.muted, fontFamily: fonts.display, fontSize: 15, minWidth: 20, textAlign: 'right' },
  boxLine: { height: 1, backgroundColor: colors.line },
  placeholder: { color: colors.muted, fontFamily: fonts.body, fontStyle: 'italic' },
  fixture: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, marginHorizontal: -space.sm, paddingHorizontal: space.sm, borderRadius: radius.sm },
  fixtureLine: { borderTopWidth: 1, borderTopColor: colors.line },
  fixtureHi: { backgroundColor: colors.accentTint },
  fixtureSide: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 0 },
  fixtureName: { flex: 1, color: colors.text, fontFamily: fonts.bodySemi, fontSize: 14 },
  fixtureScore: { color: colors.soft, fontFamily: fonts.displaySemi, fontSize: 14, minWidth: 64, textAlign: 'center' },
});
