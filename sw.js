/* 코인선물 조건검색기 service worker — /coin-scanner/ 전용
   바다 비서실(office.html) 서비스워커와는 scope가 완전히 분리되어 있어요.
   (scope: /coin-scanner/ · 캐시: coin-scanner-v14)
   앱 셸만 캐시하고, 새 내용은 항상 네트워크에서 먼저 받습니다. */
var CACHE = 'coin-scanner-v14';
var SHELL = [
  './', './index.html', './scanner-engine.js', './manifest.json',
  './icon-192.png', './icon-512.png', './apple-icon.png'
];

self.addEventListener('install', function (e) {
  /* 한 파일이 없어도 설치는 끝나도록 파일별로 캐시해요. */
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (url) {
        return fetch(url, { cache: 'reload' }).then(function (res) {
          if (res && res.ok) { return c.put(url, res); }
        }).catch(function () { /* 없는 파일은 건너뜀 */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        /* 검색기 캐시(coin-scanner-*)만 정리하고 다른 앱 캐시는 건드리지 않아요. */
        return (k === CACHE || k.indexOf('coin-scanner-') !== 0) ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') { return; }
  var u = new URL(req.url);
  /* Gate.io 시세 등 바깥 도메인은 그대로 통과시킵니다. */
  if (u.origin !== self.location.origin) { return; }
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) { return hit; }
        if (req.mode === 'navigate') { return caches.match('./index.html'); }
        return undefined;
      });
    })
  );
});
