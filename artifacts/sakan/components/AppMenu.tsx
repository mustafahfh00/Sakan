/**
 * THE HAMBURGER MENU — everything that isn't one of the three main tabs, in small groups:
 *
 *   Account         My profile · Roommate profile (students) · My listings · Post a listing
 *   Services        Messages · Homes picked for you · AI housing assistant
 *   Support         Send feedback · Blocked people
 *   Administration  Admin dashboard (admins only)
 *   Log out
 *
 * Guests see Log in / Create account at the top and only what they can use (the AI assistant
 * preview, and "Post a listing", which asks them to sign up first).
 * It slides in over the current screen, so that screen (and any search) stays exactly as it was.
 * Picking an item closes the menu and opens the screen on top, with a Back button.
 */
import { Feather } from '@expo/vector-icons';
import { router, usePathname, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openAuth } from '@/components/AuthGate';
import { initials } from '@/components/RoommateCard';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { useRentalCounts } from '@/hooks/useRentalCounts';
import { useUnreadCount } from '@/hooks/useUnreadCount';
import { confirmAction } from '@/utils/dialogs';

type Icon = React.ComponentProps<typeof Feather>['name'];
type Item = { key: string; icon: Icon; label: string; onPress: () => void; badge?: number; danger?: boolean };

export function AppMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { token, user, signOut } = useAuth();
  const unread = useUnreadCount();
  const rentalCount = useRentalCounts();
  const pathname = usePathname();
  // When an item opens another screen, close at once so the menu doesn't fade over it.
  const [instant, setInstant] = useState(false);

  const go = (href: Href) => () => {
    setInstant(true);
    onClose();
    router.push(href);
  };
  // After signing in, come back to the screen the menu was opened from (or carry on to `continueTo`).
  const auth = (mode: 'login' | 'register', reason?: string, continueTo?: string) => () => {
    setInstant(true);
    onClose();
    openAuth(mode, { reason, returnTo: pathname, continueTo });
  };
  const logOut = () => {
    onClose();
    confirmAction({
      title: t('common.signOut'),
      message: t('profile.signOutConfirm'),
      confirmLabel: t('common.signOut'),
      cancelLabel: t('common.cancel'),
      destructive: true,
      // You stay in the app as a guest, back on Home.
      onConfirm: () => void signOut().then(() => router.navigate('/(tabs)')),
    });
  };

  const groups: { key: string; title: string; items: Item[] }[] = token
    ? [
        {
          key: 'account',
          title: t('menu.account'),
          items: [
            { key: 'profile', icon: 'user', label: t('menu.profile'), onPress: go('/profile') },
            ...(user?.role === 'student'
              ? [{ key: 'roommate-profile', icon: 'users' as const, label: t('menu.roommateProfile'), onPress: go('/roommates/profile') }]
              : []),
            { key: 'my-listings', icon: 'home', label: t('menu.myListings'), onPress: go('/my-listings') },
            { key: 'post-listing', icon: 'plus-square', label: t('menu.postListing'), onPress: go('/listings/new') },
          ],
        },
        {
          key: 'services',
          title: t('menu.services'),
          items: [
            { key: 'messages', icon: 'message-circle', label: t('menu.messages'), onPress: go('/messages'), badge: unread },
            { key: 'verification', icon: 'shield', label: t('menu.verification'), onPress: go('/verification') },
            { key: 'saved', icon: 'bookmark', label: t('plat.saved'), onPress: go('/saved') },
            { key: 'availability', icon: 'calendar', label: t('plat.avail.menu'), onPress: go('/availability') },
            { key: 'rentals', icon: 'key', label: t('menu.rentals'), onPress: go('/rentals'), badge: rentalCount },
            { key: 'recommend', icon: 'star', label: t('menu.recommend'), onPress: go('/recommend') },
            { key: 'assistant', icon: 'zap', label: t('menu.assistant'), onPress: go('/assistant') },
          ],
        },
        {
          key: 'support',
          title: t('menu.support'),
          items: [
            { key: 'feedback', icon: 'message-square', label: t('menu.feedback'), onPress: go('/feedback') },
            { key: 'blocked', icon: 'slash', label: t('menu.blocked'), onPress: go('/blocked') },
          ],
        },
        ...(user?.role === 'admin'
          ? [{ key: 'admin', title: t('menu.administration'), items: [{ key: 'admin', icon: 'shield' as const, label: t('menu.admin'), onPress: go('/admin') }] }]
          : []),
      ]
    : [
        {
          key: 'services',
          title: t('menu.services'),
          items: [
            { key: 'recommend', icon: 'star', label: t('menu.recommend'), onPress: auth('register', t('gate.reason.recommend'), '/recommend') },
            { key: 'assistant', icon: 'zap', label: t('menu.assistant'), onPress: go('/assistant') },
            { key: 'post-listing', icon: 'plus-square', label: t('menu.postListing'), onPress: auth('register', t('gate.reason.postListing')) },
          ],
        },
      ];

  return (
    <Modal visible={visible} transparent animationType={instant ? 'none' : 'fade'} onRequestClose={onClose} onShow={() => setInstant(false)}>
      <View style={styles.overlay}>
        <Pressable testID="menu-backdrop" accessibilityLabel={t('menu.close')} style={styles.backdrop} onPress={onClose} />
        <View testID="app-menu" style={[styles.panel, { backgroundColor: colors.background, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.panelTop}>
            <Text style={[styles.menuTitle, { color: colors.foreground }]}>{t('menu.title')}</Text>
            <Pressable testID="menu-close" accessibilityRole="button" accessibilityLabel={t('menu.close')} onPress={onClose} hitSlop={10}
              style={[styles.close, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="x" size={18} color={colors.foreground} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {token && user ? (
              <View style={[styles.who, { backgroundColor: colors.primary }]}>
                <View style={[styles.avatar, { backgroundColor: colors.accent }]}>
                  <Text style={[styles.avatarText, { color: colors.accentForeground }]}>{initials(user.fullName)}</Text>
                </View>
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={[styles.whoName, { color: colors.primaryForeground }]}>{user.fullName}</Text>
                  <Text numberOfLines={1} style={[styles.whoSub, { color: colors.primaryForeground }]}>{t(`roles.${user.role}`)} · {user.email}</Text>
                </View>
              </View>
            ) : (
              <View testID="menu-guest" style={[styles.guest, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.guestTitle, { color: colors.foreground }]}>{t('menu.guestTitle')}</Text>
                <Text style={[styles.guestBody, { color: colors.mutedForeground }]}>{t('menu.guestBody')}</Text>
                <View style={styles.guestButtons}>
                  <Pressable testID="menu-register" accessibilityRole="button" onPress={auth('register')}
                    style={[styles.guestButton, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.guestButtonText, { color: colors.primaryForeground }]}>{t('menu.register')}</Text>
                  </Pressable>
                  <Pressable testID="menu-login" accessibilityRole="button" onPress={auth('login')}
                    style={[styles.guestButton, styles.guestOutline, { borderColor: colors.primary }]}>
                    <Text style={[styles.guestButtonText, { color: colors.primary }]}>{t('menu.login')}</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {groups.map((group) => (
              <View key={group.key} style={styles.group}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>{group.title}</Text>
                <View style={[styles.groupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  {group.items.map((item, index) => (
                    <Pressable key={item.key} testID={`menu-${item.key}`} accessibilityRole="button" onPress={item.onPress}
                      style={({ pressed }) => [
                        styles.item,
                        index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                        pressed && { backgroundColor: colors.secondary },
                      ]}>
                      <Feather name={item.icon} size={18} color={colors.primary} />
                      <Text style={[styles.itemLabel, { color: colors.cardForeground }]}>{item.label}</Text>
                      {item.badge ? (
                        <View style={[styles.itemBadge, { backgroundColor: colors.destructive }]}>
                          <Text style={styles.itemBadgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                        </View>
                      ) : null}
                      <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}

            {token ? (
              <Pressable testID="menu-logout" accessibilityRole="button" onPress={logOut}
                style={[styles.logout, { borderColor: colors.border }]}>
                <Feather name="log-out" size={17} color={colors.destructive} />
                <Text style={[styles.itemLabel, { color: colors.destructive }]}>{t('common.signOut')}</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, flexDirection: 'row' },
  backdrop: { flex: 1, backgroundColor: '#0007' },
  panel: { width: '84%', maxWidth: 340, paddingHorizontal: 16, borderTopLeftRadius: 24, borderBottomLeftRadius: 24 },
  panelTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginBottom: 12 },
  menuTitle: { fontFamily: 'Inter_700Bold', fontSize: 20, letterSpacing: -0.4 },
  close: { width: 38, height: 38, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  content: { gap: 16, paddingBottom: 12 },
  flex: { flex: 1 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14 },
  avatar: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  whoName: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  whoSub: { fontFamily: 'Inter_400Regular', fontSize: 11.5, opacity: 0.85, marginTop: 2 },
  guest: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 8 },
  guestTitle: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  guestBody: { fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18 },
  guestButtons: { flexDirection: 'row', gap: 8, marginTop: 4 },
  guestButton: { flex: 1, minHeight: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  guestOutline: { borderWidth: 1.5 },
  guestButtonText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  group: { gap: 7 },
  groupTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase', paddingHorizontal: 4 },
  groupCard: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 50 },
  itemLabel: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  itemBadge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  itemBadgeText: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 10.5 },
  logout: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 50 },
});
