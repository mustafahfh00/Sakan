import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  getGetMyAvailabilityQueryKey,
  useAddAvailabilityException,
  useDeleteAvailabilityException,
  useGetMyAvailability,
  useReplaceMyAvailability,
  useUpdateViewingSettings,
  type AvailabilityRuleIn,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { ChipSelect } from '@/components/ChipSelect';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Action, Card, ErrorText, Hint, Label, SectionTitle, SwitchRow } from '@/components/RentalUI';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { addDays, dayLabel, todayKey } from '@/utils/baghdad';
import { notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';

/**
 * MY AVAILABILITY (everything is in Baghdad time).
 *   Owners   → the weekly hours when they can show a home, how long a visit lasts, a buffer between visits,
 *              whether bookings need approval, and dates they are away.
 *   Students → optional: class times / busy times (so suggested viewing times fit around them) and,
 *              if they want, the only times they are free. Owners NEVER see this schedule.
 */
type Rule = AvailabilityRuleIn;
// The Iraqi week starts on Saturday.
const WEEK = [5, 6, 0, 1, 2, 3, 4];
const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIMES = Array.from({ length: 35 }, (_, i) => {
  const minutes = 6 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

function AvailabilityScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isOwner = user?.role === 'owner';
  const query = useGetMyAvailability({ query: { queryKey: getGetMyAvailabilityQueryKey() } });
  const replace = useReplaceMyAvailability();
  const saveSettings = useUpdateViewingSettings();
  const addException = useAddAvailabilityException();
  const removeException = useDeleteAvailabilityException();

  const [rules, setRules] = useState<Rule[] | null>(null);
  const [settings, setSettings] = useState({ slotMinutes: 30, bufferMinutes: 0, autoConfirm: false, minNoticeHours: 2, horizonDays: 21 });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Copy what the server has into local state once, so edits stay local until "Save".
  useEffect(() => {
    if (query.data && rules === null) {
      setRules(query.data.rules.map((r) => ({ kind: r.kind, weekday: r.weekday, startTime: r.startTime, endTime: r.endTime, label: r.label ?? undefined })));
      setSettings(query.data.settings);
    }
  }, [query.data, rules]);

  const save = async () => {
    setError(null);
    setSaved(false);
    try {
      await replace.mutateAsync({ data: { rules: rules ?? [] } });
      if (isOwner) await saveSettings.mutateAsync({ data: settings });
      await queryClient.invalidateQueries({ queryKey: getGetMyAvailabilityQueryKey() });
      setSaved(true);
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  const days = Array.from({ length: 14 }, (_, i) => addDays(todayKey(), i));

  if (query.isLoading || rules === null) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;

  return (
    <>
      <Stack.Screen options={{ title: isOwner ? t('plat.avail.ownerTitle') : t('plat.avail.studentTitle') }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Hint text={isOwner ? t('plat.avail.ownerHint') : t('plat.avail.studentHint')} />
        <Hint text={t('plat.avail.timezone')} />

        {WEEK.map((weekday) => (
          <DayCard
            key={weekday}
            weekday={weekday}
            isOwner={isOwner}
            rules={rules.filter((r) => r.weekday === weekday)}
            onAdd={(rule) => { setSaved(false); setRules([...rules, rule]); }}
            onRemove={(rule) => { setSaved(false); setRules(rules.filter((r) => r !== rule)); }}
          />
        ))}

        {isOwner ? (
          <Card>
            <SectionTitle text={t('plat.avail.settings')} />
            <Label text={t('plat.avail.slot')} />
            <ChipSelect testID="slot" options={[15, 30, 45, 60, 90].map((v) => ({ value: v, label: `${v} ${t('plat.min')}` }))} value={settings.slotMinutes} onChange={(v) => v && setSettings({ ...settings, slotMinutes: v })} />
            <Label text={t('plat.avail.buffer')} />
            <ChipSelect testID="buffer" options={[0, 10, 15, 30].map((v) => ({ value: v, label: v ? `${v} ${t('plat.min')}` : t('plat.none') }))} value={settings.bufferMinutes} onChange={(v) => v !== null && setSettings({ ...settings, bufferMinutes: v })} />
            <Label text={t('plat.avail.notice')} />
            <ChipSelect testID="notice" options={[1, 2, 6, 12, 24].map((v) => ({ value: v, label: `${v} h` }))} value={settings.minNoticeHours} onChange={(v) => v && setSettings({ ...settings, minNoticeHours: v })} />
            <Label text={t('plat.avail.horizon')} />
            <ChipSelect testID="horizon" options={[7, 14, 21, 30].map((v) => ({ value: v, label: `${v} ${t('plat.days')}` }))} value={settings.horizonDays} onChange={(v) => v && setSettings({ ...settings, horizonDays: v })} />
            <SwitchRow testID="auto-confirm" label={t('plat.avail.autoConfirm')} value={settings.autoConfirm} onChange={(v) => setSettings({ ...settings, autoConfirm: v })} />
            <Hint text={settings.autoConfirm ? t('plat.avail.autoOn') : t('plat.avail.autoOff')} />
          </Card>
        ) : null}

        {error ? <ErrorText text={error} /> : null}
        {saved ? <Text testID="avail-saved" style={[styles.saved, { color: '#2F7D5B' }]}>{t('plat.avail.saved')}</Text> : null}
        <PrimaryButton testID="save-availability" title={t('plat.avail.save')} icon="check" loading={replace.isPending || saveSettings.isPending} onPress={() => void save()} />

        <Card>
          <SectionTitle text={t('plat.avail.blocked')} />
          <Hint text={isOwner ? t('plat.avail.blockedOwner') : t('plat.avail.blockedStudent')} />
          <View style={styles.chips}>
            {days.map((day) => (
              <Pressable
                key={day}
                testID={`block-${day}`}
                disabled={addException.isPending}
                onPress={() =>
                  void addException.mutateAsync({ data: { day } }).then(() => queryClient.invalidateQueries({ queryKey: getGetMyAvailabilityQueryKey() })).catch((e) => notify(getErrorMessage(e, t('common.somethingWentWrong'))))
                }
                style={[styles.dayChip, { borderColor: colors.border, backgroundColor: colors.background }]}
              >
                <Text style={[styles.dayChipText, { color: colors.cardForeground }]}>{dayLabel(day)}</Text>
              </Pressable>
            ))}
          </View>
          {query.data?.exceptions.map((e) => (
            <View key={e.id} style={styles.exception}>
              <Feather name="slash" size={14} color={colors.mutedForeground} />
              <Text style={[styles.ruleText, { color: colors.cardForeground }]}>{dayLabel(e.day)}{e.startTime ? ` ${e.startTime}–${e.endTime}` : ` · ${t('plat.avail.wholeDay')}`}</Text>
              <Action tone="danger" label={t('plat.remove')} onPress={() => void removeException.mutateAsync({ exceptionId: e.id }).then(() => queryClient.invalidateQueries({ queryKey: getGetMyAvailabilityQueryKey() }))} />
            </View>
          ))}
        </Card>
      </ScrollView>
    </>
  );
}

function DayCard({ weekday, isOwner, rules, onAdd, onRemove }: { weekday: number; isOwner: boolean; rules: Rule[]; onAdd: (rule: Rule) => void; onRemove: (rule: Rule) => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState('14:00');
  const [end, setEnd] = useState('17:00');
  const [kind, setKind] = useState<'busy' | 'available'>(isOwner ? 'available' : 'busy');
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const add = () => {
    if (start >= end) return setProblem(t('plat.avail.endAfterStart'));
    setProblem(null);
    onAdd({ kind, weekday, startTime: start, endTime: end, label: label.trim() || undefined });
    setOpen(false);
    setLabel('');
  };

  return (
    <Card testID={`day-${weekday}`}>
      <View style={styles.dayHeader}>
        <Text style={[styles.dayName, { color: colors.cardForeground }]}>{NAMES[weekday]}</Text>
        <Action testID={`add-${weekday}`} tone="plain" label={open ? t('common.cancel') : t('plat.avail.addTime')} onPress={() => setOpen(!open)} />
      </View>
      {rules.length === 0 && !open ? <Text style={[styles.none, { color: colors.mutedForeground }]}>{isOwner ? t('plat.avail.notAvailable') : t('plat.avail.noClasses')}</Text> : null}
      {rules.map((rule, i) => (
        <View key={`${rule.startTime}-${i}`} style={styles.rule}>
          <Feather name={rule.kind === 'busy' ? 'book' : 'check-circle'} size={14} color={rule.kind === 'busy' ? colors.destructive : '#2F7D5B'} />
          <Text style={[styles.ruleText, { color: colors.cardForeground }]}>
            {rule.startTime}–{rule.endTime}{rule.label ? ` · ${rule.label}` : ''}{!isOwner ? ` · ${rule.kind === 'busy' ? t('plat.avail.busy') : t('plat.avail.free')}` : ''}
          </Text>
          <Pressable accessibilityLabel={t('plat.remove')} hitSlop={8} onPress={() => onRemove(rule)}>
            <Feather name="trash-2" size={16} color={colors.destructive} />
          </Pressable>
        </View>
      ))}
      {open ? (
        <View style={{ gap: 10 }}>
          {!isOwner ? (
            <ChipSelect options={[{ value: 'busy' as const, label: t('plat.avail.busy') }, { value: 'available' as const, label: t('plat.avail.freeOnly') }]} value={kind} onChange={(v) => v && setKind(v)} />
          ) : null}
          <Label text={t('plat.avail.from')} />
          <TimeScroller testID="start" value={start} onChange={setStart} />
          <Label text={t('plat.avail.to')} />
          <TimeScroller testID="end" value={end} onChange={setEnd} />
          {!isOwner && kind === 'busy' ? (
            <ClassName value={label} onChange={setLabel} />
          ) : null}
          {problem ? <ErrorText text={problem} /> : null}
          <Action testID={`confirm-add-${weekday}`} label={t('plat.avail.addTime')} onPress={add} />
        </View>
      ) : null}
    </Card>
  );
}

function ClassName({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  return (
    <TextInput
      testID="class-label"
      value={value}
      onChangeText={onChange}
      maxLength={80}
      placeholder={t('plat.avail.classPlaceholder')}
      placeholderTextColor={colors.mutedForeground}
      style={[styles.input, { borderColor: colors.border, color: colors.cardForeground, backgroundColor: colors.background }]}
    />
  );
}

function TimeScroller({ value, onChange, testID }: { value: string; onChange: (v: string) => void; testID: string }) {
  const colors = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {TIMES.map((time) => (
        <Pressable
          key={time}
          testID={`${testID}-${time}`}
          accessibilityRole="radio"
          accessibilityState={{ checked: time === value }}
          onPress={() => onChange(time)}
          style={[styles.timeChip, { backgroundColor: time === value ? colors.primary : colors.background, borderColor: time === value ? colors.primary : colors.border }]}
        >
          <Text style={[styles.timeText, { color: time === value ? colors.primaryForeground : colors.cardForeground }]}>{time}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayName: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  none: { fontFamily: 'Inter_500Medium', fontSize: 12.5 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ruleText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
  timeChip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7 },
  timeText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dayChip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 8 },
  dayChipText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  exception: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  saved: { fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, minHeight: 42, fontFamily: 'Inter_500Medium', fontSize: 14 },
});

export default function AvailabilityGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="calendar" title={t('plat.avail.ownerTitle')} reason={t('gate.reason.account')}>
      <AvailabilityScreen />
    </RequireAuth>
  );
}
