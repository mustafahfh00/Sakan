// One thing to show on the map: a listing (pin or shaded area) or a university.
export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  title?: string;
  /** Approximate locations are drawn as a shaded area instead of a pin. */
  approximate?: boolean;
  kind?: 'listing' | 'university';
};

// Sulaimani city centre, used when there is nothing to show.
const DEFAULT_CENTER = [35.5617, 45.4329];

/**
 * A self-contained Leaflet page (the proposal's mapping choice): OpenStreetMap
 * tiles, no API key. Marker taps are posted back as {type: 'marker', id}.
 *
 * The map gets a starting view BEFORE anything is added, and the area to show is worked out from the
 * plain coordinates. (Measuring the shaded circles before the map had a view crashed Leaflet with
 * "layerPointToLatLng", which left the map grey with no tiles.) It also re-measures itself whenever its
 * box changes size, e.g. when it appears after switching from list to map.
 */
export function buildLeafletHtml(markers: MapMarker[], colors: { primary: string; accent: string }): string {
  // Escape "<" so a listing title can never close the <script> tag.
  const data = JSON.stringify(markers).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#map{height:100%;margin:0;background:#eef1f3}</style>
</head><body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var markers = ${data};
// A view first (Sulaimani), so the map always has tiles and the layers below can be measured.
var map = L.map('map', { zoomControl: true }).setView(${JSON.stringify(DEFAULT_CENTER)}, 13);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);
function send(id) {
  var message = JSON.stringify({ type: 'marker', id: id });
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(message);
  else if (window.parent) window.parent.postMessage(message, '*');
}
var layers = markers.map(function (m) {
  var color = m.kind === 'university' ? '${colors.accent}' : '${colors.primary}';
  var layer = m.approximate
    ? L.circle([m.lat, m.lng], { radius: 300, color: color, weight: 1, fillOpacity: 0.18 })
    : L.circleMarker([m.lat, m.lng], { radius: 9, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 });
  if (m.title) {
    var label = document.createElement('span');
    label.textContent = m.title; // text, never HTML
    layer.bindTooltip(label);
  }
  layer.on('click', function () { send(m.id); });
  return layer.addTo(map);
});
// Show every pin: one pin → zoom in on it; several → fit them all (from the coordinates themselves).
function fit() {
  if (markers.length === 1) map.setView([markers[0].lat, markers[0].lng], 15);
  else if (markers.length > 1) {
    var bounds = L.latLngBounds(markers.map(function (m) { return [m.lat, m.lng]; }));
    map.fitBounds(bounds.pad(0.15), { maxZoom: 16 });
  }
}
fit();
// If the map's box changes size (shown after being hidden, phone rotated...), redraw and re-fit once
// it has a real size, so it never stays grey.
var sized = false;
if (window.ResizeObserver) {
  new ResizeObserver(function () {
    var box = document.getElementById('map');
    if (!box.clientWidth || !box.clientHeight) return;
    map.invalidateSize();
    if (!sized) { sized = true; fit(); }
  }).observe(document.getElementById('map'));
}
</script></body></html>`;
}
