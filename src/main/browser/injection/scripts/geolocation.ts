// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Geolocation Injection Script Builder
// Overrides navigator.geolocation API
// ──────────────────────────────────────────────────────────────────

import { GeolocationFingerprint } from '../../../fingerprint/types'

export function buildGeolocationScript(geo: GeolocationFingerprint): string {
  if (geo.mode === 'block') {
    return `
// ═══ Geolocation Blocked ═══
(function() {
  navigator.geolocation.getCurrentPosition = function(success, error) {
    if (error) error({ code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1 });
  };
  navigator.geolocation.watchPosition = function(success, error) {
    if (error) error({ code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1 });
    return 0;
  };
  navigator.geolocation.clearWatch = function() {};
})();`
  }

  if (geo.mode === 'ask') {
    return '// Geolocation: Prompt (browser default)'
  }

  // Custom or IP-based — return configured coordinates
  return `
// ═══ Geolocation Override ═══
(function() {
  const GEO_POSITION = {
    coords: {
      latitude: ${geo.latitude},
      longitude: ${geo.longitude},
      accuracy: ${geo.accuracy || 50},
      altitude: ${geo.altitude === null ? 'null' : geo.altitude},
      altitudeAccuracy: ${geo.altitudeAccuracy === null ? 'null' : geo.altitudeAccuracy},
      heading: ${geo.heading === null ? 'null' : geo.heading},
      speed: ${geo.speed === null ? 'null' : geo.speed}
    },
    timestamp: Date.now()
  };

  const cloak = typeof __cloakFunction === 'function' ? __cloakFunction : function(f) { return f; };

  // Zero-footprint live geolocation update channel (no window globals exposed)
  try {
    window.addEventListener('__geo_sync_evt', function(ev) {
      try {
        if (ev && typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        const d = ev && ev.detail;
        if (!d) return;
        if (typeof d.lat === 'number') GEO_POSITION.coords.latitude = d.lat;
        if (typeof d.lon === 'number') GEO_POSITION.coords.longitude = d.lon;
        if (typeof d.acc === 'number') GEO_POSITION.coords.accuracy = d.acc;
        GEO_POSITION.timestamp = Date.now();
      } catch(e) {}
    }, true);
  } catch(e) {}

  navigator.geolocation.getCurrentPosition = cloak(function getCurrentPosition(success, error, options) {
    setTimeout(function() {
      if (typeof success === 'function') {
        success({
          coords: GEO_POSITION.coords,
          timestamp: Date.now()
        });
      }
    }, 40 + Math.random() * 80);
  }, 'getCurrentPosition');

  let watchId = 0;
  navigator.geolocation.watchPosition = cloak(function watchPosition(success, error, options) {
    const id = ++watchId;
    setTimeout(function() {
      if (typeof success === 'function') {
        success({
          coords: GEO_POSITION.coords,
          timestamp: Date.now()
        });
      }
    }, 40 + Math.random() * 80);
    return id;
  }, 'watchPosition');

  navigator.geolocation.clearWatch = cloak(function clearWatch(id) {}, 'clearWatch');
})();`
}
