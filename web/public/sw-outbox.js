// Offline capture queue (outbox). Classic script: the service worker loads it with importScripts,
// and the page and tests read it from globalThis.UncoverOutbox.
//
// A write that is marked with the header "x-uncover-queue: 1" and fails (no network, or the Cloudflare Access
// session ran out) is kept in IndexedDB on the phone and sent again later, in order. Nothing is lost.
(function (root) {
  "use strict";

  var DB_NAME = "uncover-outbox";
  var STORE = "requests";
  var QUEUE_HEADER = "x-uncover-queue";
  var KEY_HEADER = "x-idempotency-key";

  /** Done means "remove from the queue". 2xx is saved; 409 means the server already has it (same idempotency key). */
  function isDone(status) {
    return (status >= 200 && status < 300) || status === 409;
  }

  function newId() {
    if (root.crypto && typeof root.crypto.randomUUID === "function") return root.crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  /** Build a queue item from request parts. Only the headers the server needs are kept. */
  function makeItem(url, method, headers, body) {
    var keep = {};
    var src = headers || {};
    Object.keys(src).forEach(function (k) {
      var lk = k.toLowerCase();
      if (lk === "content-type" || lk === KEY_HEADER) keep[lk] = src[k];
    });
    var id = keep[KEY_HEADER] || newId();
    keep[KEY_HEADER] = id;
    return { id: id, url: url, method: method, headers: keep, body: body == null ? null : String(body), createdAt: new Date().toISOString(), attempts: 0 };
  }

  /** IndexedDB adapter: { all(), put(item), remove(id) }. */
  function idbStore(idb) {
    var factory = idb || root.indexedDB;
    function open() {
      return new Promise(function (resolve, reject) {
        var req = factory.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          req.result.createObjectStore(STORE, { keyPath: "id" });
        };
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    }
    function tx(mode, fn) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(STORE, mode);
          var out = fn(t.objectStore(STORE));
          t.oncomplete = function () {
            db.close();
            resolve(out && "result" in out ? out.result : undefined);
          };
          t.onerror = function () {
            db.close();
            reject(t.error);
          };
        });
      });
    }
    return {
      all: function () {
        return tx("readonly", function (s) {
          return s.getAll();
        }).then(function (rows) {
          return (rows || []).sort(function (a, b) {
            return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
          });
        });
      },
      put: function (item) {
        return tx("readwrite", function (s) {
          s.put(item);
        });
      },
      remove: function (id) {
        return tx("readwrite", function (s) {
          s.delete(id);
        });
      },
    };
  }

  /**
   * Send every queued item, oldest first. Stops at the first network error (still offline), so order is kept.
   * Returns { sent, left }.
   */
  function flush(store, fetchFn) {
    var sent = 0;
    return store.all().then(function (items) {
      var i = 0;
      function next() {
        if (i >= items.length) return { sent: sent, left: items.length - sent };
        var item = items[i++];
        return fetchFn(item.url, { method: item.method, headers: item.headers, body: item.body, credentials: "same-origin", redirect: "manual" })
          .then(function (res) {
            if (isDone(res.status)) {
              sent++;
              return store.remove(item.id).then(next);
            }
            // Access sign-in needed (redirect or 401) or a server error: keep it and stop for now.
            item.attempts = (item.attempts || 0) + 1;
            item.lastStatus = res.status;
            return store.put(item).then(function () {
              return { sent: sent, left: items.length - sent };
            });
          })
          .catch(function () {
            return { sent: sent, left: items.length - sent };
          });
      }
      return next();
    });
  }

  root.UncoverOutbox = { DB_NAME: DB_NAME, QUEUE_HEADER: QUEUE_HEADER, KEY_HEADER: KEY_HEADER, isDone: isDone, makeItem: makeItem, idbStore: idbStore, flush: flush };
})(typeof self !== "undefined" ? self : globalThis);
