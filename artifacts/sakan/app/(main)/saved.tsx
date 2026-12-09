import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getGetFavoritesQueryKey, useGetFavorites, useUnsaveListing } from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { Action, Card, Hint, Info } from '@/components/RentalUI';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { formatRent } from '@/utils/listings';

/** SAVED HOMES: tick 2 or 3 homes and compare them side by side. */
function SavedScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const q = useGetFavorites({ query: { queryKey: getGetFavoritesQueryKey() } });
  const unsave = useUnsaveListing();
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? p : [...p, id]));
  return (
    <>
      <Stack.Screen options={{ title: t('plat.saved') }} />
      <ScrollView contentContainerStyle={styles.content}>
        {q.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
        {q.data?.length ? <Hint text={t('plat.compare.hint')} /> : <Text style={[styles.empty, { color: colors.mutedForeground }]}>{t('plat.noSaved')}</Text>}
        {q.data?.map((l) => (
          <Card key={l.id} testID={`saved-${l.id}`}>
            <Pressable onPress={() => router.push(`/listings/${l.id}`)} style={{ gap: 6 }}>
              <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={2}>{l.title}</Text>
              <Info icon="credit-card" text={`${formatRent(l.rentAmount, l.currency)} ${t('listings.perMonth')}`} />
              <Info icon="map-pin" text={l.neighborhood.nameEn} />
            </Pressable>
            <View style={styles.actions}>
              <Pressable testID={`pick-${l.id}`} accessibilityRole="checkbox" accessibilityState={{ checked: picked.includes(l.id) }} onPress={() => toggle(l.id)} style={styles.pick}>
                <Feather name={picked.includes(l.id) ? 'check-square' : 'square'} size={20} color={colors.primary} />
                <Text style={{ color: colors.cardForeground, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>{t('plat.compare.pick')}</Text>
              </Pressable>
              <Action tone="danger" label={t('plat.remove')} onPress={() => void unsave.mutateAsync({ listingId: l.id }).then(() => queryClient.invalidateQueries({ queryKey: getGetFavoritesQueryKey() }))} />
            </View>
          </Card>
        ))}
        {picked.length >= 2 ? <PrimaryButton testID="compare-go" title={t('plat.compare.go', { count: picked.length })} icon="columns" onPress={() => router.push(`/compare?ids=${picked.join(',')}`)} /> : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', marginTop: 30 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

export default function SavedGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="bookmark" title={t('plat.saved')} reason={t('gate.reason.account')}>
      <SavedScreen />
    </RequireAuth>
  );
}
