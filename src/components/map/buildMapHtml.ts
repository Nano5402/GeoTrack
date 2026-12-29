import { LEAFLET_CSS, LEAFLET_JS } from '@/lib/leaflet-inline';
import type { LatLng, MapMarker, MapPolyline } from '@/lib/types';

type TileConfig = {
  tileUrl: string;
  referenceUrl?: string;
  fallbackUrl?: string;
  subdomains?: string;
  attribution: string;
  fallbackAttribution?: string;
  maxZoom: number;
  maxNativeZoom?: number;
  darkFilter: boolean;
  fallbackDarkFilter?: boolean;
  tileClass?: string;
};

const ESRI_WORLD_STREET_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
const ESRI_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Source: Esri, HERE, Garmin, &copy; OpenStreetMap contributors';
const OSM_DE_TILE_URL = 'https://tile.openstreetmap.de/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; OpenStreetMap contributors';

function getTileConfig(): TileConfig {
  const cartoKey = process.env.EXPO_PUBLIC_MAP_KEY?.trim();
  if (cartoKey) {
    return {
      tileUrl: `https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`,
      subdomains: 'abcd',
      fallbackUrl: ESRI_WORLD_STREET_URL,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      fallbackAttribution: ESRI_ATTRIBUTION,
      maxZoom: 20,
      darkFilter: false,
      fallbackDarkFilter: true,
    };
  }
  // Esri World Street Map en tema oscuro de navegación: 100 % libre de API key,
  // nítido hasta zoom nativo 19 (escalado a 20) con todas las calles locales,
  // nombres y sentidos viales legibles. Respaldo automático a OpenStreetMap.
  return {
    tileUrl: ESRI_WORLD_STREET_URL,
    fallbackUrl: OSM_DE_TILE_URL,
    attribution: ESRI_ATTRIBUTION,
    fallbackAttribution: OSM_ATTRIBUTION,
    maxZoom: 20,
    maxNativeZoom: 19,
    darkFilter: false,
    fallbackDarkFilter: true,
    tileClass: 'esri-street-dark',
  };
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildMapHtml({
  center,
  markers,
  polylines,
  interactive,
}: {
  center: LatLng;
  markers: MapMarker[];
  polylines?: MapPolyline[];
  interactive: boolean;
}): string {
  const tiles = getTileConfig();
  const data = {
    center: { lat: center.latitude, lng: center.longitude },
    markers: markers.map((marker) => ({
      id: marker.id,
      lat: marker.latitude,
      lng: marker.longitude,
      label: marker.label ?? '',
      color: marker.color ?? '#2DF0B5',
      selected: Boolean(marker.selected),
      kind: marker.kind ?? 'pin',
      image: marker.image ?? '',
      pulse: Boolean(marker.pulse),
    })),
    polylines: (polylines ?? [])
      .filter((line) => Array.isArray(line.points) && line.points.length >= 2)
      .map((line) => ({
        id: line.id ?? '',
        points: line.points.map((point) => ({
          lat: point.latitude,
          lng: point.longitude,
        })),
        color: line.color ?? '#2DF0B5',
        weight: line.weight ?? 4,
        opacity: typeof line.opacity === 'number' ? line.opacity : 0.85,
        casing: Boolean(line.casing),
        snapped: Boolean(line.snapped),
      })),
    tileUrl: tiles.tileUrl,
    referenceUrl: tiles.referenceUrl ?? '',
    fallbackUrl: tiles.fallbackUrl ?? '',
    subdomains: tiles.subdomains ?? 'abc',
    attribution: tiles.attribution,
    fallbackAttribution: tiles.fallbackAttribution ?? '&copy; OpenStreetMap contributors',
    maxZoom: tiles.maxZoom,
    maxNativeZoom: tiles.maxNativeZoom ?? 0,
    darkFilter: tiles.darkFilter,
    fallbackDarkFilter: Boolean(tiles.fallbackDarkFilter),
    tileClass: tiles.tileClass ?? '',
    interactive,
  };

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<style>${LEAFLET_CSS}</style>
<style>
  html, body, #map { height: 100%; margin: 0; background: #060d1a; overflow: hidden; }
  #map { position: absolute; inset: 0; }
  html, body { -webkit-user-select: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  #status {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    z-index: 900; max-width: 86%; text-align: center; pointer-events: none;
    color: #8EA3BF; font: 600 11px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    padding: 6px 10px; border-radius: 10px; background: rgba(6, 13, 26, 0.78);
  }
  .leaflet-container { background: #060d1a; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .leaflet-control-attribution {
    background: rgba(6, 13, 26, 0.72) !important;
    color: #5E7592 !important;
    font-size: 9px !important;
    padding: 2px 6px !important;
    border-radius: 0 6px 0 0;
  }
  .leaflet-control-attribution a { color: #8EA3BF !important; }
  .osm-dark .leaflet-tile {
    filter: invert(1) hue-rotate(180deg) brightness(0.88) contrast(0.92) saturate(0.75);
  }
  /* Convierte el mapa vial claro de Esri (crema/blanco/naranja) en azul noche y pizarra sin pedir API key. */
  .esri-street-dark {
    filter: invert(1) saturate(0.55) brightness(0.95) contrast(0.9);
  }
  .leaflet-bar { border: none !important; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45); }
  .leaflet-control-zoom a {
    width: 34px !important; height: 34px !important; line-height: 34px !important;
    background: rgba(6, 13, 26, 0.92) !important;
    color: #C9D8EA !important;
    border-color: rgba(125, 211, 252, 0.22) !important;
    font-size: 18px !important;
  }
  .leaflet-control-zoom a:hover { background: #102036 !important; color: #F4F9FF !important; }
  .leaflet-control-zoom-in { border-radius: 10px 10px 0 0 !important; }
  .leaflet-control-zoom-out { border-radius: 0 0 10px 10px !important; }

  /* Ruta estilo navegación: borde oscuro + halo + línea principal + flechas de sentido */
  .ronda-route-glow { filter: drop-shadow(0 0 4px rgba(45, 240, 181, 0.45)); }
  .ronda-route-casing { filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.55)); }
  .ronda-route-core { pointer-events: none; }
  .ronda-dir-icon { background: transparent; border: none; pointer-events: none; }
  .ronda-dir-arrow {
    width: 14px; height: 14px;
    display: flex; align-items: center; justify-content: center;
    pointer-events: none;
  }

  .ronda-marker-icon { background: transparent; border: none; }
  .ronda-pin {
    position: absolute; left: 50%; top: 50%;
    transform: translate(-50%, -50%);
    display: flex; align-items: center; gap: 5px;
    padding: 4px 8px 4px 4px;
    border-radius: 999px;
    background: rgba(6, 13, 26, 0.93);
    border: 1.5px solid rgba(241, 245, 249, 0.24);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
    color: #F4F9FF;
    font: 700 11px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    white-space: nowrap;
    cursor: pointer;
  }
  .ronda-pin.selected {
    border-color: #FFFFFF;
    box-shadow: 0 0 0 3px rgba(45, 240, 181, 0.38), 0 6px 18px rgba(0, 0, 0, 0.55);
  }
  .ronda-dot {
    width: 14px; height: 14px; border-radius: 7px; flex: none;
    background: var(--pin-color, #2DF0B5);
    box-shadow: 0 0 0 2px rgba(6, 13, 26, 0.95);
  }
  .ronda-pin.no-label { padding: 4px; gap: 0; border-color: rgba(45, 240, 181, 0.5); }
  .ronda-pin.no-label .ronda-dot { width: 16px; height: 16px; border-radius: 8px; }

  /* Inicio de recorrido */
  .ronda-endpoint {
    position: absolute; left: 50%; top: 50%;
    transform: translate(-50%, -50%);
    display: flex; align-items: center; justify-content: center;
    border-radius: 50%;
    border: 3px solid #050c18;
    box-sizing: border-box;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.55);
    cursor: pointer;
  }
  .ronda-endpoint.start {
    width: 26px; height: 26px;
    background: #2DF0B5;
    box-shadow: 0 0 0 2px rgba(45, 240, 181, 0.4), 0 4px 12px rgba(0, 0, 0, 0.55);
  }
  .ronda-endpoint.start .ronda-start-dot {
    width: 8px; height: 8px; border-radius: 4px; background: #032018;
  }
  .ronda-endpoint.end {
    width: 30px; height: 30px;
    background: #38D9FF;
    box-shadow: 0 0 0 2px rgba(56, 217, 255, 0.42), 0 4px 14px rgba(0, 0, 0, 0.55);
  }
  .ronda-endpoint.end svg { display: block; }
  .ronda-endpoint.live::after {
    content: '';
    position: absolute;
    inset: -8px;
    border-radius: 50%;
    border: 2px solid rgba(56, 217, 255, 0.55);
    animation: ronda-pulse 2.1s ease-out infinite;
    pointer-events: none;
  }
  .ronda-endpoint.start.live::after { border-color: rgba(45, 240, 181, 0.55); }
  @keyframes ronda-pulse {
    0% { transform: scale(0.55); opacity: 0.9; }
    70% { transform: scale(1.45); opacity: 0; }
    100% { transform: scale(1.45); opacity: 0; }
  }

  /* Parada con foto: miniatura circular */
  .ronda-photo {
    position: absolute; left: 50%; top: 50%;
    transform: translate(-50%, -50%);
    width: 38px; height: 38px;
    border-radius: 50%;
    border: 2.5px solid #F4F9FF;
    background: #14263E;
    overflow: hidden;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.6), 0 0 0 3px rgba(255, 200, 87, 0.32);
    cursor: pointer;
    transition: transform 0.15s ease, box-shadow 0.15s ease;
  }
  .ronda-photo:hover {
    transform: translate(-50%, -50%) scale(1.08);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.65), 0 0 0 3px rgba(255, 200, 87, 0.6);
  }
  .ronda-photo.selected {
    box-shadow: 0 0 0 3px #2DF0B5, 0 6px 18px rgba(0, 0, 0, 0.65);
  }
  .ronda-photo img {
    width: 100%; height: 100%; object-fit: cover; display: block;
  }
  .ronda-photo-fallback {
    display: none; width: 100%; height: 100%;
    align-items: center; justify-content: center;
    color: #FFC857; background: #14263E;
  }
  .ronda-photo.no-img .ronda-photo-fallback { display: flex; }
</style>
</head>
<body>
<div id="map"></div>
<div id="status">Cargando mapa…</div>
<script>${LEAFLET_JS}</script>
<script>
(function () {
  var data = ${safeJson(data)};

  var map = L.map('map', {
    zoomControl: false,
    attributionControl: false,
    dragging: data.interactive,
    touchZoom: data.interactive,
    scrollWheelZoom: data.interactive,
    doubleClickZoom: data.interactive,
    boxZoom: data.interactive,
    keyboard: data.interactive,
    tap: data.interactive,
    zoomSnap: 0.25
  });

  L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map);
  if (data.attribution) map.attributionControl.addAttribution(data.attribution);
  if (data.interactive) L.control.zoom({ position: 'bottomright' }).addTo(map);

  var statusEl = document.getElementById('status');
  var tileLoaded = false;
  var tileErrors = 0;
  var usingFallback = false;

  var referenceLayer = null;

  function addTiles(url, options) {
    var layerOptions = { maxZoom: options.maxZoom };
    if (options.maxNativeZoom) layerOptions.maxNativeZoom = options.maxNativeZoom;
    if (options.subdomains) layerOptions.subdomains = options.subdomains;
    if (options.tileClass) layerOptions.className = options.tileClass;
    var layer = L.tileLayer(url, layerOptions).addTo(map);
    if (options.referenceUrl) {
      referenceLayer = L.tileLayer(options.referenceUrl, layerOptions).addTo(map);
    }
    layer.on('tileload', function () {
      if (tileLoaded) return;
      tileLoaded = true;
      statusEl.style.display = 'none';
    });
    layer.on('tileerror', function () {
      if (tileLoaded || usingFallback || !data.fallbackUrl) return;
      tileErrors += 1;
      if (tileErrors < 4) return;
      usingFallback = true;
      map.removeLayer(layer);
      if (referenceLayer) {
        map.removeLayer(referenceLayer);
        referenceLayer = null;
      }
      if (data.fallbackDarkFilter) {
        map.getPane('tilePane').classList.add('osm-dark');
      }
      if (map.attributionControl && data.attribution) {
        map.attributionControl.removeAttribution(data.attribution);
        map.attributionControl.addAttribution(data.fallbackAttribution);
      }
      addTiles(data.fallbackUrl, {
        maxZoom: data.maxZoom,
        maxNativeZoom: 19,
        subdomains: 'abc'
      });
    });
    return layer;
  }

  if (data.darkFilter) {
    map.getPane('tilePane').classList.add('osm-dark');
  }
  addTiles(data.tileUrl, {
    maxZoom: data.maxZoom,
    maxNativeZoom: data.maxNativeZoom,
    subdomains: data.subdomains,
    referenceUrl: data.referenceUrl,
    tileClass: data.tileClass
  });

  setTimeout(function () {
    if (!tileLoaded) {
      statusEl.textContent =
        'No se pudo cargar el mapa · ' +
        data.center.lat.toFixed(5) + ', ' + data.center.lng.toFixed(5);
    }
  }, 9000);

  function emit(type, payload) {
    var message = Object.assign({ type: type }, payload || {});
    var text = JSON.stringify(message);
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(text);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, '*');
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  var markerLayer = L.layerGroup().addTo(map);
  var routeLayer = L.layerGroup().addTo(map);
  var allMarkers = [];
  var allPolylines = [];
  var hasFitted = false;
  var userHasInteracted = false;
  var suppressInteraction = false;
  var lastBoundsKey = '';

  map.on('dragstart', function () {
    if (!suppressInteraction) userHasInteracted = true;
  });
  map.on('zoomstart', function () {
    if (!suppressInteraction) userHasInteracted = true;
  });

  function withProgrammatic(fn, delay) {
    suppressInteraction = true;
    try { fn(); } finally {
      setTimeout(function () { suppressInteraction = false; }, delay || 70);
    }
  }

  function routeBoundsList() {
    var coords = [];
    allMarkers.forEach(function (m) { coords.push([m.latitude, m.longitude]); });
    allPolylines.forEach(function (line) {
      line.points.forEach(function (point) { coords.push(point); });
    });
    return coords;
  }

  function boundsKey(coords) {
    if (!coords.length) return '';
    var minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (var i = 0; i < coords.length; i++) {
      var lat = coords[i][0], lng = coords[i][1];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
    return [minLat, minLng, maxLat, maxLng]
      .map(function (v) { return v.toFixed(5); })
      .join(',');
  }

  function fitAll() {
    var coords = routeBoundsList();
    if (!coords.length) {
      withProgrammatic(function () {
        map.setView([data.center.lat, data.center.lng], data.interactive ? 13 : 14, { animate: false });
      });
      return;
    }
    var bounds = L.latLngBounds(coords);
    if (!bounds.isValid()) return;
    var sw = bounds.getSouthWest();
    var ne = bounds.getNorthEast();
    if (Math.abs(sw.lat - ne.lat) < 0.000001 && Math.abs(sw.lng - ne.lng) < 0.000001) {
      withProgrammatic(function () {
        map.setView([sw.lat, sw.lng], 17, { animate: false });
      });
      return;
    }
    withProgrammatic(function () {
      map.fitBounds(bounds, {
        paddingTopLeft: [34, 56],
        paddingBottomRight: [58, 90],
        maxZoom: 17.5,
        animate: false
      });
    }, 120);
  }

  function maybeFit(force) {
    var coords = routeBoundsList();
    if (!coords.length) {
      if (!hasFitted) {
        withProgrammatic(function () {
          map.setView([data.center.lat, data.center.lng], data.interactive ? 13 : 14, { animate: false });
        });
      }
      return;
    }
    var key = boundsKey(coords);
    if (!force && userHasInteracted && hasFitted) return;
    if (!force && key === lastBoundsKey && hasFitted) return;
    lastBoundsKey = key;
    hasFitted = true;
    fitAll();
  }

  function focusMarker(id) {
    var found = null;
    for (var i = 0; i < allMarkers.length; i++) {
      if (String(allMarkers[i].id) === String(id)) {
        found = allMarkers[i];
        break;
      }
    }
    if (!found) return;
    withProgrammatic(function () {
      map.setView([found.latitude, found.longitude], Math.max(map.getZoom(), 16), {
        animate: true,
        duration: 0.35
      });
    }, 450);
  }

  function markerHtml(marker) {
    var color = /^#[0-9a-fA-F]{3,8}$/.test(marker.color) ? marker.color : '#2DF0B5';

    if (marker.kind === 'start') {
      return '<div class="ronda-endpoint start' + (marker.pulse ? ' live' : '') + '" style="--pin-color:' + color + '">' +
        '<span class="ronda-start-dot"></span></div>';
    }
    if (marker.kind === 'end') {
      return '<div class="ronda-endpoint end' + (marker.pulse ? ' live' : '') + '" style="--pin-color:' + color + '">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="#032018" aria-hidden="true">' +
        '<path d="M5 3v18h2.4v-7h10.1l-1.9-3.8 1.9-4.2H7.4V3H5zm2.4 5h7.3l-1.2 2.7 1.1 2.3H7.4V8z"/></svg>' +
        '</div>';
    }
    if (marker.kind === 'photo') {
      var cameraIcon =
        '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
        '<path d="M9 4 7.2 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.2L15 4H9zm3 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z"/></svg>';
      var safeImage = /^(https?:|data:image\/|file:|blob:|content:)/i.test(marker.image || '')
        ? marker.image
        : '';
      var img = safeImage
        ? '<img src="' + escapeHtml(safeImage) + '" alt="" onerror="this.style.display=\\'none\\';this.parentNode.classList.add(\\'no-img\\');" />'
        : '';
      var cls = 'ronda-photo' + (safeImage ? '' : ' no-img') + (marker.selected ? ' selected' : '');
      return '<div class="' + cls + '">' + img +
        '<span class="ronda-photo-fallback">' + cameraIcon + '</span></div>';
    }

    var hasLabel = marker.label.length > 0;
    var pinClass = 'ronda-pin' + (hasLabel ? '' : ' no-label') + (marker.selected ? ' selected' : '');
    return '<div class="' + pinClass + '" style="--pin-color:' + color + '">' +
      '<span class="ronda-dot"></span>' +
      (hasLabel ? '<span>' + escapeHtml(marker.label) + '</span>' : '') +
      '</div>';
  }

  function applyMarkers(list) {
    var incoming = Array.isArray(list) ? list : [];
    allMarkers = [];
    markerLayer.clearLayers();

    incoming.forEach(function (item) {
      if (!item) return;
      var lat = Number(item.latitude !== undefined ? item.latitude : item.lat);
      var lng = Number(item.longitude !== undefined ? item.longitude : item.lng);
      if (!isFinite(lat) || !isFinite(lng)) return;

      var marker = {
        id: item.id,
        latitude: lat,
        longitude: lng,
        label: item.label || '',
        color: item.color || '#2DF0B5',
        selected: Boolean(item.selected),
        kind: item.kind || 'pin',
        image: item.image || '',
        pulse: Boolean(item.pulse),
      };
      allMarkers.push(marker);

      var size = marker.kind === 'photo' ? 38 : marker.kind === 'end' ? 30 : marker.kind === 'start' ? 26 : 20;
      var anchor = marker.kind === 'start' || marker.kind === 'end' || marker.kind === 'photo'
        ? [Math.round(size / 2), Math.round(size / 2)]
        : [10, 10];
      var zOffset = marker.kind === 'end' ? 900 : marker.kind === 'start' ? 850 : marker.kind === 'photo' ? 600 : 0;

      var leafletMarker = L.marker([lat, lng], {
        icon: L.divIcon({
          className: 'ronda-marker-icon',
          html: markerHtml(marker),
          iconSize: [size, size],
          iconAnchor: anchor
        }),
        riseOnHover: true,
        zIndexOffset: zOffset + (marker.selected ? 700 : 0),
        keyboard: false
      });

      leafletMarker.on('click', function () {
        emit('marker', { id: String(marker.id) });
      });
      leafletMarker.addTo(markerLayer);
    });
  }

  // Redondea ligeramente las esquinas (máx. ~5 m desde cada vértice) solo
  // cuando el trazo no viene ya ajustado a calles, para nunca cortar manzanas
  // en diagonal en tramos largos.
  function approxMeters(a, b) {
    var dLat = (b[0] - a[0]) * 111132;
    var dLng = (b[1] - a[1]) * 111320 * Math.cos(((a[0] + b[0]) * 0.5 * Math.PI) / 180);
    return Math.sqrt(dLat * dLat + dLng * dLng);
  }

  function smoothRouteLine(points) {
    if (!points || points.length < 3) return points;
    var out = [points[0]];
    for (var i = 1; i < points.length - 1; i++) {
      var prev = points[i - 1];
      var curr = points[i];
      var next = points[i + 1];
      var lenIn = approxMeters(prev, curr);
      var lenOut = approxMeters(curr, next);
      if (lenIn < 12 || lenOut < 12) {
        out.push(curr);
        continue;
      }
      var tIn = Math.min(0.18, 5 / lenIn);
      var tOut = Math.min(0.18, 5 / lenOut);
      out.push([
        curr[0] * (1 - tIn) + prev[0] * tIn,
        curr[1] * (1 - tIn) + prev[1] * tIn
      ]);
      out.push([
        curr[0] * (1 - tOut) + next[0] * tOut,
        curr[1] * (1 - tOut) + next[1] * tOut
      ]);
    }
    out.push(points[points.length - 1]);
    return out;
  }

  function applyPolylines(list) {
    var incoming = Array.isArray(list) ? list : [];
    allPolylines = [];
    routeLayer.clearLayers();

    incoming.forEach(function (item) {
      if (!item || !Array.isArray(item.points) || item.points.length < 2) return;
      var latlngs = [];
      item.points.forEach(function (point) {
        if (!point) return;
        var lat = Number(point.latitude !== undefined ? point.latitude : point.lat);
        var lng = Number(point.longitude !== undefined ? point.longitude : point.lng);
        if (isFinite(lat) && isFinite(lng)) latlngs.push([lat, lng]);
      });
      if (latlngs.length < 2) return;
      allPolylines.push({ points: latlngs });
      var line = item.casing && !item.snapped ? smoothRouteLine(latlngs) : latlngs;
      var color = /^#[0-9a-fA-F]{3,8}$/.test(String(item.color || '')) ? item.color : '#2DF0B5';
      var rawWeight = Number(item.weight);
      var weight = isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 4;
      var rawOpacity = Number(item.opacity);
      var opacity = isFinite(rawOpacity) && rawOpacity >= 0 && rawOpacity <= 1 ? rawOpacity : 0.85;
      var base = {
        lineJoin: 'round',
        lineCap: 'round',
        smoothFactor: 1,
        interactive: false
      };

      if (item.casing) {
        L.polyline(line, Object.assign({}, base, {
          color: '#030914',
          weight: weight + 4.5,
          opacity: 0.86,
          className: 'ronda-route-casing'
        })).addTo(routeLayer);
        L.polyline(line, Object.assign({}, base, {
          color: color,
          weight: weight + 2.5,
          opacity: 0.24,
          className: 'ronda-route-glow'
        })).addTo(routeLayer);
        L.polyline(line, Object.assign({}, base, {
          color: color,
          weight: weight,
          opacity: opacity,
          className: 'ronda-route-glow'
        })).addTo(routeLayer);
        L.polyline(line, Object.assign({}, base, {
          color: '#FFFFFF',
          weight: Math.max(1.1, weight * 0.26),
          opacity: 0.34,
          className: 'ronda-route-core'
        })).addTo(routeLayer);

        // Flechas sutiles de dirección a lo largo de la ruta (estilo Uber/Rappi)
        var segLengths = [];
        var totalLen = 0;
        for (var s = 1; s < line.length; s++) {
          var len = approxMeters(line[s - 1], line[s]);
          segLengths.push(len);
          totalLen += len;
        }
        if (totalLen >= 180) {
          var endBuffer = Math.min(75, totalLen * 0.2);
          var usable = totalLen - endBuffer * 2;
          if (usable > 40) {
            var stepMeters = Math.max(240, usable / 6);
            var arrowCount = Math.min(6, Math.max(1, Math.floor(usable / stepMeters)));
            var spacing = usable / (arrowCount + 1);
            for (var k = 1; k <= arrowCount; k++) {
              var targetDist = endBuffer + spacing * k;
              var accDist = 0;
              for (var seg = 0; seg < segLengths.length; seg++) {
                var segLen = segLengths[seg];
                if (accDist + segLen >= targetDist && segLen >= 6) {
                  var frac = (targetDist - accDist) / segLen;
                  var pA = line[seg];
                  var pB = line[seg + 1];
                  var mLat = pA[0] + (pB[0] - pA[0]) * frac;
                  var mLng = pA[1] + (pB[1] - pA[1]) * frac;
                  var dx = (pB[1] - pA[1]) * Math.cos(((pA[0] + pB[0]) * 0.5 * Math.PI) / 180);
                  var dy = pB[0] - pA[0];
                  var bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
                  var arrowHtml =
                    '<div class="ronda-dir-arrow" style="transform:rotate(' + bearing.toFixed(1) + 'deg)">' +
                    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">' +
                    '<path d="M2.6 7.8L6 3.8L9.4 7.8" stroke="#03131D" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>' +
                    '<path d="M2.6 7.8L6 3.8L9.4 7.8" stroke="#F8FAFC" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>' +
                    '</svg></div>';
                  L.marker([mLat, mLng], {
                    icon: L.divIcon({
                      className: 'ronda-dir-icon',
                      html: arrowHtml,
                      iconSize: [14, 14],
                      iconAnchor: [7, 7]
                    }),
                    interactive: false,
                    keyboard: false,
                    zIndexOffset: 220
                  }).addTo(routeLayer);
                  break;
                }
                accDist += segLen;
              }
            }
          }
        }
      } else {
        L.polyline(line, Object.assign({}, base, {
          color: color,
          weight: weight,
          opacity: opacity
        })).addTo(routeLayer);
      }
    });
  }

  function setMarkers(list, options) {
    applyMarkers(list);
    if (options && options.polylines) applyPolylines(options.polylines);
    maybeFit(Boolean(options && options.fit));
    if (options && options.focusId) focusMarker(options.focusId);
  }

  function setPolylines(list, options) {
    applyPolylines(list);
    maybeFit(Boolean(options && options.fit));
  }

  window.rondaSetMarkers = function (list, options) {
    setMarkers(list, options);
  };
  window.rondaSetPolylines = function (list, options) {
    setPolylines(list, options);
  };
  window.rondaSetRoute = function (markersList, polylinesList) {
    applyPolylines(polylinesList || []);
    applyMarkers(markersList || []);
    maybeFit(false);
  };
  window.rondaFitAll = function () {
    maybeFit(true);
    fitAll();
  };
  window.rondaFocusMarker = function (id) {
    focusMarker(id);
  };

  window.addEventListener('message', function (event) {
    var message = event.data;
    if (typeof message === 'string') {
      try { message = JSON.parse(message); } catch (error) { return; }
    }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'setMarkers') {
      applyMarkers(message.markers || []);
      if (message.polylines) applyPolylines(message.polylines);
      maybeFit(Boolean(message.options && message.options.fit));
      if (message.options && message.options.focusId) focusMarker(message.options.focusId);
    } else if (message.type === 'setPolylines') {
      applyPolylines(message.polylines || []);
      maybeFit(Boolean(message.options && message.options.fit));
    } else if (message.type === 'setRoute') {
      applyPolylines(message.polylines || []);
      applyMarkers(message.markers || []);
      maybeFit(false);
    } else if (message.type === 'fitAll') {
      maybeFit(true);
      fitAll();
    } else if (message.type === 'focusMarker') {
      focusMarker(message.id);
    }
  });

  applyPolylines(data.polylines || []);
  applyMarkers(data.markers || []);
  maybeFit(true);
  emit('ready', {});

  setTimeout(function () {
    map.invalidateSize();
    if (!userHasInteracted) {
      if (routeBoundsList().length > 0) fitAll();
      else {
        withProgrammatic(function () {
          map.setView([data.center.lat, data.center.lng], data.interactive ? 13 : 14, { animate: false });
        });
      }
    }
  }, 350);

  window.addEventListener('resize', function () {
    map.invalidateSize();
  });
})();
</script>
</body>
</html>`;
}
