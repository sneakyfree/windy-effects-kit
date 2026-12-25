/*
 * The bridge into a pack (served by the packs origin, put in front of every pack page by pack-origin.mjs).
 * It gives the page window.windyEffect.port, exactly as Windy Word's stage does, and hands the other end to the
 * player. After that this file does nothing: the port is the only road.
 */
(function () {
  'use strict';
  var channel = new MessageChannel();
  Object.defineProperty(window, 'windyEffect', { value: Object.freeze({ port: channel.port1 }), enumerable: true });
  // Not every browser knows the CSP word that switches WebRTC off, so its doors are closed here as well.
  ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport'].forEach(function (name) {
    try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }); } catch (_) { /* absent */ }
  });
  if (window.parent !== window) window.parent.postMessage({ type: 'windy-stage-port' }, '*', [channel.port2]);
}());
