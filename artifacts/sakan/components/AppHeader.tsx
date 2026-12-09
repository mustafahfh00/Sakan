/**
 * THE HEADER OF THE THREE MAIN TABS (Home · Find Apartment · Find Roommate):
 *
 *   [logo] sakan / screen title                 [💬 2]  [☰]
 *
 *   🔔 Notifications → the in-app notification list (new requests, offers, confirmations...).
 *   💬 Messages shortcut → the conversations screen. Shows the unread count from the existing
 *      GET /api/me/unread-count (signed in only). Guests get a friendly "create an account" sheet.
 *   ☰ Menu → everything else (components/AppMenu.tsx). Opening it keeps the current screen as it is.
 */
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppMenu } from '@/components/AppMenu';
import { useAuthPrompt } from '@/components/AuthGate';
import { useColors } from '@/hooks/useColors';
import { useNotificationCount } from '@/hooks/useNotificationCount';
import { useUnreadCount } from '@/hooks/useUnreadCount';

/** `title` = the screen name; without it the Sakan brand is shown (Home). */
export function AppHeader({ title }: { title?: string }) {
  const { t } = useTranslation();
  const colors = useColors();
  const auth = useAuthPrompt();
  const unread = useUnreadCount();
  const alerts = useNotificationCount();
  const [menuOpen, setMenuOpen] = useState(false);
  const badge = unread > 99 ? '99+' : String(unread);

  return (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Image source={require('../assets/images/icon_2.png')} style={styles.logo} accessibilityLabel="Sakan" />
        <Text accessibilityRole="header" numberOfLines={1} style={[title ? styles.title : styles.brand, { color: colors.foreground }]}>
          {title ?? 'sakan'}
        </Text>
      </View>
      <Pressable
        testID="header-notifications"
        accessibilityRole="button"
        accessibilityLabel={alerts ? t('plat.bellUnread', { count: alerts }) : t('plat.bell')}
        onPress={() => auth.require(t('gate.reason.account'), () => router.push('/notifications'))}
        hitSlop={6}
        style={[styles.iconButton, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <Feather name="bell" size={19} color={colors.primary} />
        {alerts > 0 ? (
          <View testID="header-alerts" style={[styles.badge, { backgroundColor: colors.destructive, borderColor: colors.background }]}>
            <Text style={styles.badgeText}>{alerts > 99 ? '99+' : String(alerts)}</Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable
        testID="header-messages"
        accessibilityRole="button"
        accessibilityLabel={unread ? t('header.messagesUnread', { count: unread }) : t('header.messages')}
        onPress={() => auth.require(t('gate.reason.chat'), () => router.push('/messages'))}
        hitSlop={6}
        style={[styles.iconButton, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <Feather name="message-circle" size={19} color={colors.primary} />
        {unread > 0 ? (
          <View testID="header-unread" style={[styles.badge, { backgroundColor: colors.destructive, borderColor: colors.background }]}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable
        testID="header-menu"
        accessibilityRole="button"
        accessibilityLabel={t('menu.open')}
        onPress={() => setMenuOpen(true)}
        hitSlop={6}
        style={[styles.iconButton, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <Feather name="menu" size={19} color={colors.primary} />
      </Pressable>
      <AppMenu visible={menuOpen} onClose={() => setMenuOpen(false)} />
      {auth.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  titleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 34, height: 34, borderRadius: 10 },
  brand: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.6, flexShrink: 1 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 19, letterSpacing: -0.4, flexShrink: 1 },
  iconButton: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', top: -5, right: -5, minWidth: 19, height: 19, borderRadius: 10, borderWidth: 2,
    paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 9.5 },
});
