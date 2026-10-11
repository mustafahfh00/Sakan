import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useColors } from '@/hooks/useColors';
import { buildLeafletHtml, type MapMarker } from './leafletHtml';

export type { MapMarker };

type Props = {
  markers: MapMarker[];
  height: number;
  onMarkerPress?: (id: string) => void;
};

/**
 * Leaflet map in a WebView (phones). See LeafletMap.web.tsx for the browser version.
 * Expo automatically uses the ".web.tsx" file in the browser and this one on phones.
 * The map page itself is built by leafletHtml.ts; when a pin is tapped, the page sends a
 * message back and onMarkerPress(id) runs.
 */
export function LeafletMap({ markers, height, onMarkerPress }: Props) {
  const colors = useColors();
  const { primary, accent } = colors;
  // Depend on the colour values, not the colors object (a new object every render would reload the map).
  const html = useMemo(() => buildLeafletHtml(markers, { primary, accent }), [markers, primary, accent]);
  return (
    <View style={[styles.wrap, { height, borderColor: colors.border }]}>
      <WebView
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://sakan.local/' }}
        onMessage={(event) => {
          try {
            const message = JSON.parse(event.nativeEvent.data) as { type?: string; id?: string };
            if (message.type === 'marker' && message.id) onMarkerPress?.(message.id);
          } catch {
            // ignore anything that isn't ours
          }
        }}
        javaScriptEnabled
        scrollEnabled={false}
        setSupportMultipleWindows={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
});
