import { createElement, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { buildLeafletHtml, type MapMarker } from './leafletHtml';

export type { MapMarker };

type Props = {
  markers: MapMarker[];
  height: number;
  onMarkerPress?: (id: string) => void;
};

/** Browser version: the same Leaflet page in an iframe. */
/** The map for the WEB version: the same Leaflet page (leafletHtml.ts) inside an <iframe>. */
export function LeafletMap({ markers, height, onMarkerPress }: Props) {
  const colors = useColors();
  const { primary, accent } = colors;
  // Depend on the colour values, not the colors object (a new object every render would reload the map).
  const html = useMemo(() => buildLeafletHtml(markers, { primary, accent }), [markers, primary, accent]);
  const frame = useRef<{ contentWindow: unknown } | null>(null);

  useEffect(() => {
    const target = globalThis as unknown as {
      addEventListener: (type: string, listener: (event: { source: unknown; data: unknown }) => void) => void;
      removeEventListener: (type: string, listener: (event: { source: unknown; data: unknown }) => void) => void;
    };
    const listener = (event: { source: unknown; data: unknown }) => {
      if (!frame.current || event.source !== frame.current.contentWindow || typeof event.data !== 'string') return;
      try {
        const message = JSON.parse(event.data) as { type?: string; id?: string };
        if (message.type === 'marker' && message.id) onMarkerPress?.(message.id);
      } catch {
        // not ours
      }
    };
    target.addEventListener('message', listener);
    return () => target.removeEventListener('message', listener);
  }, [onMarkerPress]);

  return (
    <View style={[styles.wrap, { height, borderColor: colors.border }]}>
      {createElement('iframe', {
        ref: frame,
        srcDoc: html,
        title: 'Map',
        sandbox: 'allow-scripts',
        style: { border: 0, width: '100%', height: '100%' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
});
