/* 초등 중국어 한자 — 오프라인 캐시 서비스 워커
   index.html 이 http(s) 로 열렸을 때만 등록된다 (file:// 로 바로 열면 등록하지 않음). */

var CACHE = 'hanzi-3000-v7';

var ASSETS = [
  './',
  './index.html',
  './app.js',
  './cloud.js',
  './hanzi-data.js',
  './manifest.webmanifest',
  './icons/icon-192.png?v=3',
  './icons/icon-512.png?v=3',
  './icons/icon-512-maskable.png?v=3',
  './icons/apple-touch-icon.png?v=3'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(ASSETS.map(function (url) {
        return new Request(url, { cache: 'reload' });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  /* 화면 이동은 네트워크 우선, 끊기면 캐시된 index.html */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put('./index.html', copy); });
        }
        return response;
      }).catch(function () {
        return caches.match('./index.html').then(function (hit) {
          return hit || caches.match('./');
        });
      })
    );
    return;
  }

  /* 나머지 파일은 캐시 우선 + 뒤에서 조용히 갱신 */
  event.respondWith(
    caches.match(request).then(function (hit) {
      if (hit) {
        fetch(request).then(function (response) {
          if (response && response.ok && response.type === 'basic') {
            caches.open(CACHE).then(function (cache) { cache.put(request, response); });
          }
        }).catch(function () {});
        return hit;
      }
      return fetch(request).then(function (response) {
        if (response && response.ok && response.type === 'basic') {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      });
    })
  );
});
