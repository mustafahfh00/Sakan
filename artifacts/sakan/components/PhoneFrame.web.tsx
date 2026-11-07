/**
 * PHONE FRAME (web only): Sakan is a mobile app, so on a laptop/desktop browser we show it inside a
 * phone, not stretched across a wide web page.
 *
 * How: the page draws a phone (bezel, status bar, home indicator) and loads the SAME app inside an
 * <iframe> of a real phone size (390 × 844). Inside the iframe the app sees a phone-sized window, so
 * layouts, bottom sheets and scrolling behave exactly as on a phone.
 *   - Phone browsers (narrow screens) and the app inside the iframe are not framed.
 *   - Add ?frame=0 to the address to turn the frame off.
 *   - The address bar follows the page shown inside the phone, so refreshing keeps your place.
 */
import { createElement, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

const SCREEN_WIDTH = 390;
const SCREEN_HEIGHT = 844;
const BEZEL = 12;
const STATUS_BAR = 46;
const FRAME_MIN_WINDOW_WIDTH = 700; // narrower than this = a real phone/tablet browser → no frame

function decideFrame(): boolean {
  if (typeof window === 'undefined') return false;
  const embedded = window.self !== window.top; // we ARE the app inside the phone
  const disabled = new URLSearchParams(window.location.search).get('frame') === '0';
  return !embedded && !disabled && window.innerWidth >= FRAME_MIN_WINDOW_WIDTH;
}

// Decided once when the page loads (the app must not switch between framed and unframed while running).
export const USE_PHONE_FRAME = decideFrame();

export function PhoneFrame() {
  const { width, height } = useWindowDimensions();
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [time, setTime] = useState(() => clock());
  // The app inside starts on the page the browser asked for.
  const [src] = useState(() => `${window.location.pathname}${window.location.search}${window.location.hash}`);

  // Keep the browser's address bar in step with the page inside the phone, and the clock ticking.
  useEffect(() => {
    const timer = setInterval(() => {
      setTime(clock());
      try {
        const inner = frame.current?.contentWindow?.location;
        if (inner) {
          const path = `${inner.pathname}${inner.search}${inner.hash}`;
          if (path !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
            window.history.replaceState(null, '', path);
          }
        }
      } catch {
        // Not readable (shouldn't happen: same origin). Ignore.
      }
    }, 500);
    return () => clearInterval(timer);
  }, []);

  // Shrink the phone on short windows so it always fits.
  const outerHeight = SCREEN_HEIGHT + BEZEL * 2;
  const scale = Math.min(1, (height - 40) / outerHeight, (width - 40) / (SCREEN_WIDTH + BEZEL * 2));
  const showCaption = width >= 1000;

  return (
    <View style={styles.page}>
      {showCaption ? (
        <View style={styles.caption}>
          <Text style={styles.brand}>sakan</Text>
          <Text style={styles.tagline}>Student housing & roommates in Sulaimani</Text>
          <Text style={styles.hint}>
            Sakan is a mobile app. This is the web preview, shown at a real phone size. For the full experience, open it
            in Expo Go or install the Android app.
          </Text>
        </View>
      ) : null}
      <View style={[styles.phone, { transform: [{ scale }] }]} accessibilityLabel="Sakan app on a phone">
        <View style={styles.screen}>
          <View style={styles.statusBar}>
            <Text style={styles.time}>{time}</Text>
            <View style={styles.island} />
            <View style={styles.icons}>
              <Bars />
              <Text style={styles.statusText}>5G</Text>
              <View style={styles.battery}>
                <View style={styles.batteryLevel} />
              </View>
            </View>
          </View>
          {createElement('iframe', {
            ref: frame,
            src,
            title: 'Sakan',
            style: { border: 0, width: SCREEN_WIDTH, height: SCREEN_HEIGHT - STATUS_BAR, display: 'block', background: '#F5F4EF' },
            allow: 'geolocation; clipboard-write',
          })}
          <View pointerEvents="none" style={styles.homeIndicator} />
        </View>
      </View>
    </View>
  );
}

// The signal strength bars in the status bar.
function Bars() {
  return (
    <View style={styles.bars}>
      {[5, 7, 9, 11].map((h) => (
        <View key={h} style={[styles.bar, { height: h }]} />
      ))}
    </View>
  );
}

function clock(): string {
  return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    minHeight: '100vh' as unknown as number,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 64,
    backgroundColor: '#E8E5DA',
    backgroundImage: 'radial-gradient(circle at 30% 20%, #F5F4EF 0%, #E3DFD2 55%, #D8D3C3 100%)',
  } as object,
  caption: { maxWidth: 300, gap: 10 },
  brand: { fontFamily: 'Inter_700Bold, system-ui, sans-serif', fontSize: 40, fontWeight: '700', letterSpacing: -1.5, color: '#163B60' },
  tagline: { fontFamily: 'system-ui, sans-serif', fontSize: 18, fontWeight: '600', color: '#18344F', lineHeight: 25 },
  hint: { fontFamily: 'system-ui, sans-serif', fontSize: 14, color: '#667786', lineHeight: 21 },
  phone: {
    width: SCREEN_WIDTH + BEZEL * 2,
    height: SCREEN_HEIGHT + BEZEL * 2,
    padding: BEZEL,
    borderRadius: 58,
    backgroundColor: '#14171C',
    boxShadow: '0 30px 80px rgba(22,59,96,0.35), inset 0 0 0 2px #3A3F47',
  } as object,
  screen: { width: SCREEN_WIDTH, height: SCREEN_HEIGHT, borderRadius: 46, overflow: 'hidden', backgroundColor: '#F5F4EF' },
  statusBar: {
    height: STATUS_BAR,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 30,
    paddingTop: 6,
    backgroundColor: '#F5F4EF',
  },
  time: { fontFamily: 'system-ui, sans-serif', fontSize: 15, fontWeight: '600', color: '#18344F', width: 60 },
  island: { width: 118, height: 32, borderRadius: 18, backgroundColor: '#000' },
  icons: { flexDirection: 'row', alignItems: 'center', gap: 5, width: 60, justifyContent: 'flex-end' },
  statusText: { fontFamily: 'system-ui, sans-serif', fontSize: 11, fontWeight: '700', color: '#18344F' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 1.5 },
  bar: { width: 3, borderRadius: 1, backgroundColor: '#18344F' },
  battery: { width: 24, height: 11, borderRadius: 3, borderWidth: 1.2, borderColor: '#18344F', padding: 1 },
  batteryLevel: { flex: 1, width: '80%', borderRadius: 1.5, backgroundColor: '#18344F' },
  homeIndicator: { position: 'absolute', bottom: 8, left: (SCREEN_WIDTH - 134) / 2, width: 134, height: 5, borderRadius: 3, backgroundColor: '#18344F' },
});
