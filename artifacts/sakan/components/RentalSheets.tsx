import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApplyToListing, useRequestViewing, type ListingDetail } from '@workspace/api-client-react';
import { ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { invalidateRentalQueries } from '@/utils/rentals';

/**
 * Two bottom sheets opened from a listing's page (students only):
 *   ViewingSheet → choose a day, a time and "in person / video", then send the request to the owner.
 *   ApplySheet   → move-in date, lease length, number of people and a short intro, then apply.
 * After sending, the owner gets a chat message and sees the request in "My rentals".
 */

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel="Close" style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 16 }]}>
          <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const TIMES = ['10:00', '12:00', '15:00', '17:00', '19:00'];
const MONTHS = [3, 6, 9, 12];

// The next 7 days as chips, e.g. "Mon 14".
function nextDays() {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i + 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { value, label: date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) };
  });
}

export function ViewingSheet({ listing, visible, onClose }: { listing: ListingDetail; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const days = nextDays();
  const [day, setDay] = useState(days[1].value);
  const [time, setTime] = useState('17:00');
  const [mode, setMode] = useState<'in_person' | 'video'>('in_person');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const request = useRequestViewing();

  const send = async () => {
    setError(null);
    try {
      // new Date("2026-09-01T17:00") is read in the phone's own time zone, then sent as an exact moment.
      await request.mutateAsync({
        data: { listingId: listing.id, scheduledAt: new Date(`${day}T${time}:00`).toISOString(), mode, note: note.trim() || undefined },
      });
      await invalidateRentalQueries(queryClient);
      onClose();
      notify(t('rental.viewing.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <Sheet visible={visible} title={t('rental.viewing.title')} onClose={onClose}>
      <Label text={t('rental.viewing.day')} />
      <ChipSelect options={days} value={day} onChange={(v) => v && setDay(v)} />
      <Label text={t('rental.viewing.time')} />
      <ChipSelect options={TIMES.map((value) => ({ value, label: value }))} value={time} onChange={(v) => v && setTime(v)} />
      <Label text={t('rental.viewing.how')} />
      <ChipSelect
        options={[
          { value: 'in_person' as const, label: t('rental.mode.in_person') },
          { value: 'video' as const, label: t('rental.mode.video') },
        ]}
        value={mode}
        onChange={(v) => v && setMode(v)}
      />
      <FormField testID="viewing-note" label={t('rental.viewing.note')} value={note} onChangeText={setNote} maxLength={500} />
      {error ? <ErrorText text={error} /> : null}
      <PrimaryButton testID="send-viewing" title={t('rental.viewing.send')} icon="calendar" loading={request.isPending} onPress={() => void send()} />
    </Sheet>
  );
}

export function ApplySheet({ listing, visible, onClose }: { listing: ListingDetail; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [moveIn, setMoveIn] = useState(listing.availableFrom > today ? listing.availableFrom : today);
  const [months, setMonths] = useState(6);
  const [people, setPeople] = useState(1);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const apply = useApplyToListing();

  const send = async () => {
    setError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(moveIn)) return setError(t('rental.apply.badDate'));
    try {
      await apply.mutateAsync({
        data: { listingId: listing.id, moveInDate: moveIn, leaseMonths: months, occupants: people, message: message.trim() || undefined },
      });
      await invalidateRentalQueries(queryClient);
      onClose();
      notify(t('rental.apply.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <Sheet visible={visible} title={t('rental.apply.title')} onClose={onClose}>
      <FormField testID="apply-move-in" label={t('rental.apply.moveIn')} value={moveIn} onChangeText={setMoveIn} autoCapitalize="none" maxLength={10} />
      <Label text={t('rental.apply.months')} />
      <ChipSelect options={MONTHS.map((value) => ({ value, label: t('rental.apply.monthsOption', { count: value }) }))} value={months} onChange={(v) => v && setMonths(v)} />
      <Label text={t('rental.apply.occupants')} />
      <ChipSelect
        options={Array.from({ length: Math.min(listing.maxOccupants, 6) }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
        value={people}
        onChange={(v) => v && setPeople(v)}
      />
      <FormField testID="apply-message" label={t('rental.apply.message')} value={message} onChangeText={setMessage} multiline maxLength={1000} />
      {error ? <ErrorText text={error} /> : null}
      <PrimaryButton testID="send-application" title={t('rental.apply.send')} icon="send" loading={apply.isPending} onPress={() => void send()} />
    </Sheet>
  );
}

function Label({ text }: { text: string }) {
  const colors = useColors();
  return <Text style={[styles.label, { color: colors.mutedForeground }]}>{text}</Text>;
}

function ErrorText({ text }: { text: string }) {
  const colors = useColors();
  return <Text style={[styles.error, { color: colors.destructive }]}>{text}</Text>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0008' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 14 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
});
