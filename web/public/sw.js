// Uncover service worker: offline shell, offline capture queue, evening push.
// Same origin as the app and the API, so Cloudflare Access covers it with the same cookie.
/* global importScripts, UncoverOutbox, clients */
importScripts("/sw-outbox.js");

// Written by `npm run build:web` (scripts/sw-version.ts): a hash of the SHELL files. Do not edit by hand.
// When the shell changes, the version changes and "activate" removes the old caches.
var VERSION = "uncover-781e4854332f";
var SHELL_CACHE = VERSION + "-shell";
var ASSET_CACHE = VERSION + "-assets";
var SHELL = ["/", "/offline", "/manifest.webmanifest", "/app.css", "/js/app.js", "/js/pwa.js", "/sw-outbox.js", "/icons/icon-192.png", "/apple-touch-icon.png", "/breathe", "/js/breathe.js"];
var EVENING_URL = "/evening?mic=1";
var NAV_TIMEOUT_MS = 4000;

var store = UncoverOutbox.idbStore();

self.addEventListener("install", function (event) {
  // Cache each shell file on its own: one failure (for example an Access sign-in redirect) must not stop the install.
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(function (cache) {
        return Promise.all(
          SHELL.map(function (url) {
            return fetch(url, { credentials: "same-origin", redirect: "manual" })
              .then(function (res) {
                if (res.ok && res.type === "basic") return cache.put(url, res);
              })
              .catch(function () {});
          }),
        );
      })
      .then(function () {
        return self.skipWaiting();
      }),
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) {
              return k.indexOf("uncover-") === 0 && k.indexOf(VERSION + "-") !== 0;
            })
            .map(function (k) {
              return caches.delete(k);
            }),
        );
      })
      .then(function () {
        return self.clients.claim();
      })
      .then(flushOutbox),
  );
});

function b64urlToBytes(s) {
  var b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  var bin = atob(b64);
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameOrigin(url) {
  return new URL(url, self.location.origin).origin === self.location.origin;
}

function timeout(ms) {
  return new Promise(function (_, reject) {
    setTimeout(function () {
      reject(new Error("timeout"));
    }, ms);
  });
}

/** Pages: network first (4 s), then the cached page, then the cached app shell, then the offline page. */
function handleNavigation(request) {
  var network = fetch(request);
  return Promise.race([network, timeout(NAV_TIMEOUT_MS)])
    .then(function (res) {
      // An Access sign-in redirect goes straight to the browser and is never cached.
      if (res.ok && res.type === "basic" && !res.redirected) {
        var copy = res.clone();
        var key = new URL(request.url).pathname;
        caches.open(SHELL_CACHE).then(function (c) {
          c.put(key, copy);
        });
      }
      return res;
    })
    .catch(function () {
      var path = new URL(request.url).pathname;
      return caches.open(SHELL_CACHE).then(function (c) {
        return c.match(path).then(function (hit) {
          return hit || c.match("/").then(function (shell) {
            return shell || c.match("/offline");
          });
        });
      }).then(function (hit) {
        // Still nothing cached: wait for the slow network after all.
        return hit || network;
      });
    });
}

/**
 * Static files. Images and fonts: cache first. Scripts, styles and the rest: network first, so a new deploy
 * shows on the next open, with the cached copy when offline.
 */
function handleAsset(request) {
  return caches.open(ASSET_CACHE).then(function (cache) {
    var fromNetwork = fetch(request).then(function (res) {
      if (res.ok && res.type === "basic") cache.put(request, res.clone());
      return res;
    });
    var cacheFirst = request.destination === "image" || request.destination === "font";
    if (cacheFirst) {
      return cache.match(request).then(function (hit) {
        if (hit) {
          fromNetwork.catch(function () {});
          return hit;
        }
        return fromNetwork;
      });
    }
    return fromNetwork.catch(function () {
      return cache.match(request).then(function (hit) {
        return hit || caches.match(request, { ignoreSearch: true }).then(function (h) {
          return h || Response.error();
        });
      });
    });
  });
}

function queuedResponse(reason) {
  return new Response(JSON.stringify({ ok: true, queued: true, reason: reason }), {
    status: 202,
    headers: { "content-type": "application/json; charset=utf-8", "x-uncover-queued": "1" },
  });
}

/** Writes marked for the outbox: try the network; if it fails or Access wants a sign-in, keep it on the phone. */
function handleQueuedWrite(request) {
  var headers = {};
  request.headers.forEach(function (v, k) {
    headers[k] = v;
  });
  return request
    .clone()
    .text()
    .then(function (body) {
      var item = UncoverOutbox.makeItem(request.url, request.method, headers, body);
      var send = new Request(request.url, { method: request.method, headers: item.headers, body: item.body, credentials: "same-origin", redirect: "manual" });
      return fetch(send)
        .then(function (res) {
          if (res.type === "opaqueredirect" || res.status === 401 || res.status >= 500) {
            return store.put(item).then(function () {
              notifyClients();
              return queuedResponse(res.status === 401 || res.type === "opaqueredirect" ? "signin" : "server");
            });
          }
          return res;
        })
        .catch(function () {
          return store.put(item).then(function () {
            notifyClients();
            return queuedResponse("offline");
          });
        });
    });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (!sameOrigin(req.url)) return;
  var url = new URL(req.url);

  if (req.method !== "GET") {
    if (url.pathname.indexOf("/api/") === 0 && req.headers.get(UncoverOutbox.QUEUE_HEADER) === "1") {
      event.respondWith(handleQueuedWrite(req));
    }
    return;
  }
  if (req.mode === "navigate") {
    event.respondWith(handleNavigation(req));
    return;
  }
  // API reads are never cached: they can hold private data.
  if (url.pathname.indexOf("/api/") === 0 || url.pathname === "/health" || url.pathname === "/sw.js") return;
  event.respondWith(handleAsset(req));
});

function notifyClients() {
  return store.all().then(function (items) {
    return self.clients.matchAll({ type: "window" }).then(function (list) {
      list.forEach(function (c) {
        c.postMessage({ type: "outbox", pending: items.length });
      });
    });
  });
}

function flushOutbox() {
  return UncoverOutbox.flush(store, fetch)
    .then(notifyClients)
    .catch(function () {});
}

self.addEventListener("sync", function (event) {
  if (event.tag === "uncover-outbox") event.waitUntil(flushOutbox());
});

self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "flush") event.waitUntil(flushOutbox());
});

// ---- Evening push -------------------------------------------------------

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  var url = typeof data.url === "string" && sameOrigin(data.url) ? data.url : EVENING_URL;
  // iOS requires a visible notification for every push.
  event.waitUntil(
    self.registration.showNotification(data.title || "Evening review", {
      body: data.body || "Rose, thorn, bud, biggest win. One voice note. Go.",
      tag: data.tag || "uncover-evening",
      icon: "/icons/icon-192.png",
      data: { url: url, kind: data.kind || "evening" },
    }),
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || EVENING_URL;
  if (!sameOrigin(target)) target = EVENING_URL;
  var abs = new URL(target, self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      var open = list.find(function (c) {
        return sameOrigin(c.url);
      });
      if (open) {
        // Bring the open app forward and send it to the evening review. If navigate() is not available,
        // the page (js/pwa.js) gets an "open" message and goes there itself.
        return open.focus().then(function (c) {
          var w = c || open;
          if (typeof w.navigate === "function") {
            return w.navigate(abs).catch(function () {
              w.postMessage({ type: "open", url: target });
            });
          }
          w.postMessage({ type: "open", url: target });
        });
      }
      return clients.openWindow(abs);
    }),
  );
});

// The browser can rotate a subscription. Subscribe again with the same server key and tell the server.
self.addEventListener("pushsubscriptionchange", function (event) {
  event.waitUntil(
    fetch("/api/push/config", { credentials: "same-origin" })
      .then(function (r) {
        return r.json();
      })
      .then(function (cfg) {
        if (!cfg.public_key) return;
        return self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(cfg.public_key) }).then(function (sub) {
          return fetch("/api/push/subscribe", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(sub.toJSON()),
          });
        });
      })
      .catch(function () {}),
  );
});
