import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getGetRescheduleSlotsQueryKey,
  getGetViewingSlotsQueryKey,
  useApplyToListing,
  useCreateOffer,
  useGetRescheduleSlots,
  useGetViewingSlots,
  useRequestViewing,
  useRequestViewingReschedule,
  type Application,
  type ListingDetail,
  type Offer,
  type SlotList,
  type Viewing,
} from '@workspace/api-client-react';
import { ChipMultiSelect, ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ErrorText, Hint, Info, Label, Sheet, SwitchRow } from '@/components/RentalUI';
import { useColors } from '@/hooks/useColors';
import { addDays, dateTimeLabel, dayKey, dayLabel, timeLabel, todayKey } from '@/utils/baghdad';
import { notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { BILLS, formatRent } from '@/utils/listings';
import { formatDate, invalidateRentalQueries } from '@/utils/rentals';

/**
 * Bottom sheets of the rental journey:
 *   ViewingSheet    (student)  pick one of the times the owner really offers, matched with the student's own schedule
 *   RescheduleSheet (either)   propose a new time for a confirmed viewing; the other person must accept it
 *   ApplySheet      (student)  a structured application: fill in, REVIEW, then send (no money, no commitment)
 *   OfferSheet      (owner)    send the rental terms; changing them later creates a new version
 */

// ---------------------------------------------------------------- slot picker (used by booking and rescheduling)
function SlotPicker({ slots, value, onChange }: { slots: SlotList; value: string | null; onChange: (startsAt: string) => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const slot of slots.slots) {
      const key = dayKey(slot.startsAt);
      map.set(key, [...(map.get(key) ?? []), slot.startsAt]);
    }
    return map;
  }, [slots.slots]);
  const days = [...byDay.keys()].slice(0, 12);
  const selectedDay = value ? dayKey(value) : null;
  const [browsing, setBrowsing] = useState<string | null>(null);
  const day = browsing ?? selectedDay ?? days[0] ?? null;

  if (!slots.ownerHasAvailability) return <Hint text={t('plat.book.noHours')} />;
  if (!days.length) return <Hint text={t('plat.book.noSlots')} />;
  return (
    <View style={{ gap: 12 }}>
      <Hint text={slots.studentScheduleUsed ? t('plat.book.matched') : t('plat.book.addSchedule')} />
      {!slots.studentScheduleUsed ? (
        <Pressable testID="open-availability" onPress={() => router.push('/availability')}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>{t('plat.book.setSchedule')}</Text>
        </Pressable>
      ) : null}
      <Label text={t('rental.viewing.day')} />
      <ChipSelect testID="slot-day" options={days.map((d) => ({ value: d, label: dayLabel(d) }))} value={day} onChange={(v) => v && setBrowsing(v)} />
      <Label text={t('rental.viewing.time')} />
      <ChipSelect
        testID="slot-time"
        options={(day ? byDay.get(day) ?? [] : []).map((iso) => ({ value: iso, label: timeLabel(iso) }))}
        value={value}
        onChange={(v) => v && onChange(v)}
      />
      <Hint text={t('plat.book.length', { minutes: slots.slotMinutes })} />
    </View>
  );
}

// ---------------------------------------------------------------- viewing
export function ViewingSheet({ listing, visible, onClose }: { listing: ListingDetail; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const slots = useGetViewingSlots(listing.id, { query: { queryKey: getGetViewingSlotsQueryKey(listing.id), enabled: visible } });
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<'in_person' | 'video'>('in_person');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const request = useRequestViewing();

  const send = async () => {
    if (!picked) return setError(t('plat.book.pickTime'));
    setError(null);
    try {
      const viewing = await request.mutateAsync({ data: { listingId: listing.id, scheduledAt: picked, mode, note: note.trim() || undefined } });
      await invalidateRentalQueries(queryClient);
      onClose();
      notify(viewing.status === 'confirmed' ? t('plat.book.confirmed', { when: dateTimeLabel(viewing.scheduledAt) }) : t('rental.viewing.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
      setPicked(null);
      void queryClient.invalidateQueries({ queryKey: getGetViewingSlotsQueryKey(listing.id) });
    }
  };

  return (
    <Sheet visible={visible} title={t('rental.viewing.title')} onClose={onClose}>
      {slots.isLoading ? <Hint text={t('common.loading')} /> : null}
      {slots.isError ? <ErrorText text={getErrorMessage(slots.error, t('common.somethingWentWrong'))} /> : null}
      {slots.data ? <SlotPicker slots={slots.data} value={picked} onChange={setPicked} /> : null}
      {slots.data?.ownerHasAvailability ? (
        <>
          <Label text={t('rental.viewing.how')} />
          <ChipSelect options={[{ value: 'in_person' as const, label: t('rental.mode.in_person') }, { value: 'video' as const, label: t('rental.mode.video') }]} value={mode} onChange={(v) => v && setMode(v)} />
          <FormField testID="viewing-note" label={t('rental.viewing.note')} value={note} onChangeText={setNote} maxLength={500} />
          <Hint text={slots.data.autoConfirm ? t('plat.book.autoOn') : t('plat.book.autoOff')} />
        </>
      ) : null}
      {error ? <ErrorText text={error} /> : null}
      {slots.data?.ownerHasAvailability ? (
        <PrimaryButton testID="send-viewing" title={slots.data.autoConfirm ? t('plat.book.bookNow') : t('rental.viewing.send')} icon="calendar" disabled={!picked} loading={request.isPending} onPress={() => void send()} />
      ) : null}
    </Sheet>
  );
}

export function RescheduleSheet({ viewing, visible, onClose }: { viewing: Viewing; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const slots = useGetRescheduleSlots(viewing.id, { query: { queryKey: getGetRescheduleSlotsQueryKey(viewing.id), enabled: visible } });
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRequestViewingReschedule();
  const send = async () => {
    if (!picked) return;
    setError(null);
    try {
      await request.mutateAsync({ viewingId: viewing.id, data: { scheduledAt: picked } });
      await invalidateRentalQueries(queryClient);
      onClose();
      notify(t('plat.resched.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };
  return (
    <Sheet visible={visible} title={t('plat.resched.title')} onClose={onClose}>
      <Info icon="calendar" text={t('plat.resched.current', { when: dateTimeLabel(viewing.scheduledAt) })} />
      <Hint text={t('plat.resched.hint')} />
      {slots.data ? <SlotPicker slots={slots.data} value={picked} onChange={setPicked} /> : null}
      {error ? <ErrorText text={error} /> : null}
      <PrimaryButton testID="send-reschedule" title={t('plat.resched.send')} icon="clock" disabled={!picked} loading={request.isPending} onPress={() => void send()} />
    </Sheet>
  );
}

// ---------------------------------------------------------------- dates without typing
function dateOptions(from: string) {
  const start = from > todayKey() ? from : todayKey();
  return [0, 7, 14, 30, 60].map((n) => addDays(start, n));
}

function DateChips({ value, onChange, from, testID }: { value: string; onChange: (v: string) => void; from: string; testID: string }) {
  const { t } = useTranslation();
  const options = dateOptions(from);
  const [custom, setCustom] = useState(!options.includes(value));
  return (
    <View style={{ gap: 8 }}>
      <ChipSelect
        testID={testID}
        options={[...options.map((d) => ({ value: d, label: dayLabel(d) })), { value: 'other', label: t('plat.otherDate') }]}
        value={custom ? 'other' : value}
        onChange={(v) => {
          if (v === 'other') setCustom(true);
          else if (v) {
            setCustom(false);
            onChange(v);
          }
        }}
      />
      {custom ? <FormField testID={`${testID}-custom`} label={t('plat.dateFormat')} value={value} onChangeText={onChange} autoCapitalize="none" maxLength={10} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- application (fill in -> review -> send)
export function ApplySheet({ listing, visible, onClose }: { listing: ListingDetail; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const minMonths = listing.minRentalMonths ?? 1;
  const monthChoices = [3, 6, 9, 12].filter((m) => m >= minMonths);
  const [moveIn, setMoveIn] = useState(listing.availableFrom > todayKey() ? listing.availableFrom : todayKey());
  const [months, setMonths] = useState(monthChoices[0] ?? minMonths);
  const [people, setPeople] = useState(1);
  const [budget, setBudget] = useState(String(listing.rentAmount));
  const [roommates, setRoommates] = useState(false);
  const [requirements, setRequirements] = useState('');
  const [message, setMessage] = useState('');
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const apply = useApplyToListing();

  const next = () => {
    setError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(moveIn)) return setError(t('rental.apply.badDate'));
    if (moveIn < todayKey()) return setError(t('plat.apply.pastDate'));
    if (budget && !/^\d+$/.test(budget)) return setError(t('plat.apply.badBudget'));
    setReview(true);
  };

  const send = async () => {
    setError(null);
    try {
      await apply.mutateAsync({
        data: {
          listingId: listing.id, moveInDate: moveIn, leaseMonths: months, occupants: people,
          budgetMonthly: budget ? Number(budget) : undefined, livingWithRoommates: roommates,
          requirements: requirements.trim() || undefined, message: message.trim() || undefined,
        },
      });
      await invalidateRentalQueries(queryClient);
      setReview(false);
      onClose();
      notify(t('rental.apply.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
      setReview(false);
    }
  };

  return (
    <Sheet visible={visible} title={review ? t('plat.apply.reviewTitle') : t('rental.apply.title')} onClose={() => { setReview(false); onClose(); }}>
      {review ? (
        <>
          <Info icon="home" text={listing.title} strong />
          <Info icon="calendar" text={t('rental.apply.summary', { date: formatDate(moveIn), months, people })} />
          {budget ? <Info icon="credit-card" text={t('plat.apply.budgetLine', { amount: formatRent(Number(budget), listing.currency) })} /> : null}
          <Info icon="users" text={roommates ? t('plat.apply.withRoommates') : t('plat.apply.alone')} />
          {requirements ? <Info icon="list" text={requirements} /> : null}
          {message ? <Info icon="message-square" text={message} /> : null}
          <Hint text={t('plat.apply.noCommitment')} />
          {error ? <ErrorText text={error} /> : null}
          <PrimaryButton testID="send-application" title={t('rental.apply.send')} icon="send" loading={apply.isPending} onPress={() => void send()} />
          <PrimaryButton testID="edit-application" title={t('plat.apply.edit')} icon="edit-2" onPress={() => setReview(false)} />
        </>
      ) : (
        <>
          <Label text={t('rental.apply.moveIn')} />
          <DateChips testID="apply-move-in" value={moveIn} onChange={setMoveIn} from={listing.availableFrom} />
          <Label text={t('rental.apply.months')} />
          <ChipSelect testID="apply-months" options={(monthChoices.length ? monthChoices : [minMonths]).map((value) => ({ value, label: t('rental.apply.monthsOption', { count: value }) }))} value={months} onChange={(v) => v && setMonths(v)} />
          {listing.minRentalMonths ? <Hint text={t('plat.apply.minStay', { count: listing.minRentalMonths })} /> : null}
          <Label text={t('rental.apply.occupants')} />
          <ChipSelect testID="apply-people" options={Array.from({ length: Math.min(listing.maxOccupants, 6) }, (_, i) => ({ value: i + 1, label: String(i + 1) }))} value={people} onChange={(v) => v && setPeople(v)} />
          <FormField testID="apply-budget" label={t('plat.apply.budget', { currency: listing.currency })} value={budget} onChangeText={setBudget} keyboardType="number-pad" maxLength={12} />
          <SwitchRow testID="apply-roommates" label={t('plat.apply.roommates')} value={roommates} onChange={setRoommates} />
          <FormField testID="apply-requirements" label={t('plat.apply.requirements')} value={requirements} onChangeText={setRequirements} maxLength={500} />
          <FormField testID="apply-message" label={t('rental.apply.message')} value={message} onChangeText={setMessage} multiline maxLength={1000} />
          <Hint text={t('plat.apply.reuse')} />
          {error ? <ErrorText text={error} /> : null}
          <PrimaryButton testID="review-application" title={t('plat.apply.review')} icon="eye" onPress={next} />
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- offer (owner)
export function OfferSheet({ application, previous, visible, onClose }: { application: Application; previous?: Offer; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const base = previous ?? null;
  const [rent, setRent] = useState(String(base?.rentAmount ?? application.listing.rentAmount));
  const [currency, setCurrency] = useState<'IQD' | 'USD'>((base?.currency ?? application.listing.currency) as 'IQD' | 'USD');
  const [deposit, setDeposit] = useState(String(base?.depositAmount ?? 0));
  const [start, setStart] = useState(base?.startDate ?? application.moveInDate);
  const [months, setMonths] = useState(String(base?.leaseMonths ?? application.leaseMonths));
  const [utilities, setUtilities] = useState<string[]>(base?.includedUtilities ?? []);
  const [occupants, setOccupants] = useState(base?.occupants ?? application.occupants);
  const [frequency, setFrequency] = useState<'monthly' | 'quarterly'>(base?.paymentFrequency ?? 'monthly');
  const [rules, setRules] = useState(base?.rules ?? '');
  const [conditions, setConditions] = useState(base?.conditions ?? '');
  const [validDays, setValidDays] = useState(7);
  const [error, setError] = useState<string | null>(null);
  const create = useCreateOffer();

  const send = async () => {
    setError(null);
    if (!/^\d+$/.test(rent) || Number(rent) < 1) return setError(t('plat.offer.badRent'));
    if (!/^\d+$/.test(deposit)) return setError(t('plat.offer.badDeposit'));
    if (!/^\d+$/.test(months) || Number(months) < 1 || Number(months) > 60) return setError(t('plat.offer.badMonths'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return setError(t('rental.apply.badDate'));
    try {
      await create.mutateAsync({
        applicationId: application.id,
        data: {
          rentAmount: Number(rent), currency, depositAmount: Number(deposit), startDate: start, leaseMonths: Number(months),
          includedUtilities: utilities, additionalCharges: base?.additionalCharges ?? [], occupants, paymentFrequency: frequency,
          rentDueDay: base ? 1 : 1, rules: rules.trim() || undefined, conditions: conditions.trim() || undefined, validDays,
        },
      });
      await invalidateRentalQueries(queryClient);
      onClose();
      notify(t('plat.offer.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <Sheet visible={visible} title={previous ? t('plat.offer.reviseTitle') : t('plat.offer.title')} onClose={onClose}>
      <Hint text={previous ? t('plat.offer.reviseHint') : t('plat.offer.hint')} />
      <FormField testID="offer-rent" label={t('plat.offer.rent')} value={rent} onChangeText={setRent} keyboardType="number-pad" maxLength={12} />
      <ChipSelect options={[{ value: 'IQD' as const, label: 'IQD' }, { value: 'USD' as const, label: 'USD' }]} value={currency} onChange={(v) => v && setCurrency(v)} />
      <FormField testID="offer-deposit" label={t('plat.offer.deposit')} value={deposit} onChangeText={setDeposit} keyboardType="number-pad" maxLength={12} />
      <Label text={t('plat.offer.start')} />
      <DateChips testID="offer-start" value={start} onChange={setStart} from={application.moveInDate} />
      <FormField testID="offer-months" label={t('plat.offer.months')} value={months} onChangeText={setMonths} keyboardType="number-pad" maxLength={2} />
      <Label text={t('plat.offer.utilities')} />
      <ChipMultiSelect testID="offer-utilities" options={BILLS.map((b) => ({ value: b as string, label: t(`listings.bill.${b}`) }))} values={utilities} onChange={setUtilities} />
      <Label text={t('plat.offer.occupants')} />
      <ChipSelect options={Array.from({ length: Math.min(application.listing ? 6 : 6, 6) }, (_, i) => ({ value: i + 1, label: String(i + 1) }))} value={occupants} onChange={(v) => v && setOccupants(v)} />
      <Label text={t('plat.offer.frequency')} />
      <ChipSelect testID="offer-frequency" options={[{ value: 'monthly' as const, label: t('plat.offer.monthly') }, { value: 'quarterly' as const, label: t('plat.offer.quarterly') }]} value={frequency} onChange={(v) => v && setFrequency(v)} />
      <FormField testID="offer-rules" label={t('plat.offer.rules')} value={rules} onChangeText={setRules} multiline maxLength={2000} />
      <FormField testID="offer-conditions" label={t('plat.offer.conditions')} value={conditions} onChangeText={setConditions} multiline maxLength={2000} />
      <Label text={t('plat.offer.validFor')} />
      <ChipSelect testID="offer-valid" options={[3, 7, 14].map((v) => ({ value: v, label: `${v} ${t('plat.days')}` }))} value={validDays} onChange={(v) => v && setValidDays(v)} />
      {error ? <ErrorText text={error} /> : null}
      <PrimaryButton testID="send-offer" title={t('plat.offer.send')} icon="send" loading={create.isPending} onPress={() => void send()} />
    </Sheet>
  );
}

export const _unused = StyleSheet.create({});
