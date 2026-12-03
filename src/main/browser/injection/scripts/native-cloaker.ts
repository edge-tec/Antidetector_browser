// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Native Function Cloaker Script Builder
// Transparently cloaks modified functions and getters to return
// "function () { [native code] }" in Function.prototype.toString
// and Function.prototype.toSource to defeat Botguard / anti-bot inspection.
// ──────────────────────────────────────────────────────────────────

export function buildNativeCloakerScript(): string {
  return `
// ═══ Native Function Cloaking Engine (Zero Window Global Footprint) ═══
var __cloakFunction = function(f) { return f; };
var __cloakGetter = function(f) { return f; };
(function() {
  'use strict';

  var loc = (typeof window !== 'undefined' ? window.location : null) || {};
  var rawH = (loc.hostname || '').toLowerCase();
  var h = rawH.split(':')[0];
  var isTrustedAuthHost = (
    h === 'x.com' || h.endsWith('.x.com') ||
    h === 'twitter.com' || h.endsWith('.twitter.com') ||
    h === 'google.com' || h.endsWith('.google.com') ||
    h === 'facebook.com' || h.endsWith('.facebook.com') ||
    h === 'instagram.com' || h.endsWith('.instagram.com') ||
    h === 'linkedin.com' || h.endsWith('.linkedin.com') ||
    h === 'github.com' || h.endsWith('.github.com') ||
    h === 'apple.com' || h.endsWith('.apple.com')
  );

  if (isTrustedAuthHost) {
    return;
  }

  var nativeToString = Function.prototype.toString;
  var cloakedFunctions = new WeakMap();

  function makeNativeString(name) {
    return 'function ' + (name || '') + '() { [native code] }';
  }

  function makeNativeGetterString(name) {
    return 'function get ' + (name || '') + '() { [native code] }';
  }

  function toString() {
    if (this === toString) {
      return 'function toString() { [native code] }';
    }
    if (cloakedFunctions.has(this)) {
      return cloakedFunctions.get(this);
    }
    return nativeToString.call(this);
  }

  try {
    Object.defineProperty(Function.prototype, 'toString', {
      value: toString,
      writable: true,
      configurable: true,
      enumerable: false
    });
    cloakedFunctions.set(toString, 'function toString() { [native code] }');
  } catch (e) {}

  // Closure-scoped helpers ONLY (never attached to window to defeat Object.getOwnPropertyNames(window) scans)
  __cloakFunction = function(fn, name) {
    if (typeof fn === 'function') {
      cloakedFunctions.set(fn, makeNativeString(name || fn.name));
    }
    return fn;
  };

  __cloakGetter = function(fn, name) {
    if (typeof fn === 'function') {
      cloakedFunctions.set(fn, makeNativeGetterString(name || fn.name));
    }
    return fn;
  };
})();
`
}
