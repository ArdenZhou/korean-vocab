/* 韩语课本复习 —— Service Worker
 * 应用壳：网络优先，离线回退缓存；教材音频：缓存优先（按课下载写入）。
 */
var SHELL_CACHE = "app-shell-v2";
var AUDIO_CACHE = "book-audio-v1";
var DICT_CACHE = "krdict-v1";
var SHELL = [
  "./",
  "index.html",
  "book.css",
  "book_data.js",
  "book.js",
  "krdict.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== SHELL_CACHE && k !== AUDIO_CACHE && k !== DICT_CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 教材音频：缓存优先（下载过的课离线可播）
  if (url.pathname.indexOf("/book_audio/") >= 0) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then(function (cache) {
        return cache.match(req).then(function (hit) {
          return hit || fetch(req);
        });
      })
    );
    return;
  }

  // 本地词典索引：先读缓存，后台更新；首次请求后离线可查。
  if (url.pathname.indexOf("/krdict_index.json") >= 0) {
    event.respondWith(
      caches.open(DICT_CACHE).then(function (cache) {
        return cache.match(req).then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }

  // 页面导航：网络优先，离线回退 index.html
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(SHELL_CACHE).then(function (c) { c.put("index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match("index.html");
      })
    );
    return;
  }

  // 应用壳资源：网络优先，成功就更新缓存；失败用缓存
  if (/\.(js|css|webmanifest|png|svg)$/.test(url.pathname)) {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(SHELL_CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req);
      })
    );
  }
});
