import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, useColorScheme, View, type ColorValue } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/contexts/AuthContext';

/**
 * THE BOTTOM TAB BAR — the three main things people come to Sakan for:
 *   Home            (index.tsx)          → browse every available home
 *   Find Apartment  (find-apartment.tsx) → the guided apartment search
 *   Find Roommate   (find-roommate.tsx)  → the guided roommate search
 * Everything else (messages, profile, my listings, AI assistant, feedback...) is in the header:
 * the Messages icon and the ☰ menu (components/AppHeader.tsx). Open to guests.
 * Two versions: NativeTabLayout (newest iPhones, "liquid glass" style) and ClassicTabLayout
 * (Android, web and older iPhones). TabLayout at the bottom picks one.
 */

// iPhone native tab bar.
function NativeTabLayout() {
  const { t } = useTranslation();
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        <NativeTabs.Trigger.Label>{t('tabs.home')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="find-apartment">
        <NativeTabs.Trigger.Icon sf={{ default: 'building.2', selected: 'building.2.fill' }} md="apartment" />
        <NativeTabs.Trigger.Label>{t('tabs.findApartment')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="find-roommate">
        <NativeTabs.Trigger.Icon sf={{ default: 'person.2', selected: 'person.2.fill' }} md="people" />
        <NativeTabs.Trigger.Label>{t('tabs.findRoommate')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

// Standard tab bar (Android / web).
function ClassicTabLayout() {
  const { t } = useTranslation();
  const colors = useColors();
  const colorScheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const isDark = colorScheme === 'dark';
  const isIOS = Platform.OS === 'ios';
  const isWeb = Platform.OS === 'web';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 11, lineHeight: 16, marginTop: 3 },
        tabBarStyle: {
          ...(isIOS ? { position: 'absolute' as const } : {}),
          backgroundColor: isIOS ? 'transparent' : colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          elevation: 0,
          // Room for the highlighted icon pill + label. Web: also for the phone's home indicator
          // (components/PhoneFrame.web.tsx).
          height: isWeb ? 92 : 72 + insets.bottom,
          paddingTop: 8,
          paddingBottom: isWeb ? 22 : Math.max(insets.bottom, 10),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView intensity={100} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          ) : isWeb ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.card }]} />
          ) : null,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.home'), tabBarIcon: ({ color, focused }) => <TabIcon name="home" color={color} focused={focused} /> }}
      />
      <Tabs.Screen
        name="find-apartment"
        options={{ title: t('tabs.findApartment'), tabBarIcon: ({ color, focused }) => <TabIcon name="search" color={color} focused={focused} /> }}
      />
      <Tabs.Screen
        name="find-roommate"
        options={{ title: t('tabs.findRoommate'), tabBarIcon: ({ color, focused }) => <TabIcon name="users" color={color} focused={focused} /> }}
      />
    </Tabs>
  );
}

// A tab icon; the selected one sits on a tinted pill so it's obvious where you are.
function TabIcon({ name, color, focused }: { name: React.ComponentProps<typeof Feather>['name']; color: ColorValue; focused: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.iconPill, focused && { backgroundColor: colors.secondary }]}>
      <Feather name={name} size={20} color={color} />
    </View>
  );
}

// Open to everyone (guests included). Wait until we know whether someone is signed in.
export default function TabLayout() {
  const { isReady } = useAuth();
  const colors = useColors();

  if (!isReady) {
    return (
      <View className="flex-1 items-center justify-center bg-sand">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (Platform.OS === 'ios' && isLiquidGlassAvailable()) {
    return <NativeTabLayout />;
  }
  return <ClassicTabLayout />;
}

const styles = StyleSheet.create({
  iconPill: { width: 52, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
