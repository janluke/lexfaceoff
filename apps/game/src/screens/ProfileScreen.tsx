import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Pencil, Video, VideoOff } from 'lucide-react-native';
import { AVATAR_COLORS, isAdult, normalizeUsername, type AvatarColor, type Curve } from '@lexfaceoff/game-core';
import { Body, Button, Card, IconButton, Label, Monogram, Muted, Notice, Screen, ScreenHeader, Title } from '../components/ui';
import { avatarColors, colors, fonts, radius, space } from '../theme';
import { onlineStats, updateProfile, type OnlineStats } from '../game/api';
import { useAccount } from '../account/AccountContext';
import { Avatar, avatarHex } from '../account/Avatar';
import { accountErrorText } from '../account/errors';
import { formatBirth } from '../account/birthdate';
import { UsernameField, type UsernameState } from '../account/UsernameField';
import type { Bests } from '../storage';
import { playSound } from '../sound';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

/**
 * Profilo: name, avatar (initial on a chosen colour), level, online statistics and the
 * records of solo games on this device. Signed out, it invites to create the profile.
 */
export function ProfileScreen({ bests, onBack }: { bests: Bests; onBack: () => void }) {
  const { t } = useTranslation();
  const { me, ready, requireAccount, refresh } = useAccount();
  const [stats, setStats] = useState<(OnlineStats & { rating?: number }) | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [nameState, setNameState] = useState<UsernameState>('empty');
  const canSave = !!normalizeUsername(name) && nameState !== 'taken' && nameState !== 'checking';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ready) return;
    onlineStats().then(setStats, () => setStats(null));
  }, [ready]);

  const save = async (p: { name?: string; avatarColor?: AvatarColor }) => {
    setBusy(true);
    setError('');
    try {
      await updateProfile(p);
      await refresh();
      setEditing(false);
    } catch (e) {
      setError(accountErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const records = (
    <>
      <Label>{t('profile.records')}</Label>
      <Card style={{ gap: space.sm }}>
        {CURVES.map((c) => (
          <View key={c} style={s.recordRow}>
            <Body style={{ flex: 1 }}>{t(`home.curve.${c}`)}</Body>
            <Text style={s.recordValue}>{bests[c] ? t('profile.words', { count: bests[c]!.solved }) : '—'}</Text>
          </View>
        ))}
      </Card>
      <Muted style={{ fontSize: 13 }}>{t('profile.recordsHint')}</Muted>
    </>
  );

  if (!me || !ready) {
    return (
      <Screen>
        <ScreenHeader title={t('profile.title')} onBack={onBack} />
        <Card style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xl }}>
          <Monogram name="?" color={colors.accentText} size={88} />
          <Title style={{ fontSize: 22, textAlign: 'center' }}>{t('profile.noAccountTitle')}</Title>
          <Muted style={{ textAlign: 'center' }}>{t('profile.noAccountText')}</Muted>
          <Button size="lg" variant="primary" style={{ alignSelf: 'stretch' }} onPress={() => requireAccount(() => {})}
            label={me ? t('account.sheet.completeTitle') : t('account.sheet.title')} />
        </Card>
        {records}
      </Screen>
    );
  }

  const adult = isAdult(me.birthDate);
  const avg = stats?.avgSolveMs == null ? '—' : (stats.avgSolveMs / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 });
  return (
    <Screen>
      <ScreenHeader title={t('profile.title')} onBack={onBack} />

      <View style={s.hero}>
        <Avatar me={me} size={96} />
        {editing ? (
          <View style={{ alignSelf: 'stretch', gap: space.sm }}>
            <UsernameField value={name} onChange={setName} onState={setNameState} current={me.name} autoFocus
              onSubmitEditing={() => canSave && void save({ name: normalizeUsername(name)! })} />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label={t('common.cancel')} variant="ghost" style={{ flex: 1 }} onPress={() => { setEditing(false); setError(''); }} />
              <Button label={t('common.save')} variant="primary" style={{ flex: 1 }} loading={busy} disabled={!canSave}
                onPress={() => void save({ name: normalizeUsername(name)! })} />
            </View>
          </View>
        ) : (
          <View style={s.nameRow}>
            <Title style={{ fontSize: 26 }} numberOfLines={1}>{me.name}</Title>
            <IconButton icon={Pencil} label={t('profile.editName')} size={40} onPress={() => { setName(me.name); setEditing(true); }} />
          </View>
        )}
        <Muted>{me.email}</Muted>
        {stats?.rating !== undefined && (
          <View style={s.level}><Text style={s.levelText}>{t('profile.level', { rating: stats.rating })}</Text></View>
        )}
      </View>

      {!!error && <Notice tone="error">{error}</Notice>}

      <Label>{t('profile.color')}</Label>
      <View style={s.swatches} accessibilityRole="radiogroup">
        {AVATAR_COLORS.map((key) => {
          const selected = avatarHex(me) === avatarColors[key];
          return (
            <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: selected }}
              accessibilityLabel={t(`profile.colors.${key}`)} disabled={busy}
              onPress={() => { if (selected) return; playSound('click'); void save({ avatarColor: key }); }}
              style={[s.swatch, { backgroundColor: `${avatarColors[key]}26`, borderColor: selected ? avatarColors[key] : colors.line }]}>
              {selected
                ? <Check size={22} color={avatarColors[key]} strokeWidth={3} />
                : <View style={[s.dot, { backgroundColor: avatarColors[key] }]} />}
            </Pressable>
          );
        })}
      </View>

      <Label>{t('profile.online')}</Label>
      <View style={s.stats}>
        <Stat value={stats ? String(stats.games) : '—'} label={t('profile.games')} />
        <Stat value={stats ? String(stats.solved) : '—'} label={t('profile.solved')} />
        <Stat value={avg} label={t('profile.avgSeconds')} />
      </View>

      {records}

      <Label>{t('profile.videoTitle')}</Label>
      <Card style={s.videoRow}>
        {adult ? <Video size={22} color={colors.good} /> : <VideoOff size={22} color={colors.muted} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Body>{adult ? t('profile.videoOk') : t('profile.videoNo')}</Body>
          <Muted style={{ fontSize: 13 }}>{t('profile.birth', { date: formatBirth(me.birthDate!) })}</Muted>
        </View>
      </Card>
    </Screen>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <Card style={s.stat}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel} numberOfLines={2}>{label}</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '100%' },
  level: { marginTop: space.xs, paddingHorizontal: 14, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.accentTint,
    borderWidth: 1, borderColor: colors.accentLine },
  levelText: { color: colors.accentText, fontFamily: fonts.displaySemi, fontSize: 14 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 18, height: 18, borderRadius: 9 },
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: space.lg },
  statValue: { color: colors.text, fontFamily: fonts.display, fontSize: 26 },
  statLabel: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' },
  recordRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  recordValue: { color: colors.text, fontFamily: fonts.displaySemi, fontSize: 16 },
  videoRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
