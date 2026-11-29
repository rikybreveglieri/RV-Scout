/* Archivio del tablet: IndexedDB (con localStorage come riserva), file da salvare o condividere, file da aprire. */
(function (root) {
  'use strict';
  const DB_NAME = 'rv-volleyscout', STORE = 'kv';
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return dbPromise;
  }

  async function get(key, fallback) {
    const db = await open();
    if (!db) {
      try { const v = localStorage.getItem('rv:' + key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
    }
    return new Promise((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? fallback : req.result);
      req.onerror = () => resolve(fallback);
    });
  }

  async function set(key, value) {
    const db = await open();
    if (!db) { localStorage.setItem('rv:' + key, JSON.stringify(value)); return; }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function del(key) {
    const db = await open();
    if (!db) { localStorage.removeItem('rv:' + key); return; }
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Chiede al browser di non cancellare i dati quando manca spazio (iPad e Android lo concedono alle app installate).
  async function persist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* */ }
    return false;
  }

  /* Un file da portare fuori dal tablet: con Condividi (AirDrop, mail, WhatsApp, Drive…) dove c'è,
     altrimenti scaricato nella cartella Download. */
  async function saveFile(name, text, mime, preferShare) {
    const blob = new Blob([text], { type: mime || 'application/json' });
    if (preferShare && navigator.canShare) {
      try {
        const file = new File([blob], name, { type: blob.type });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name });
          return 'shared';
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'downloaded';
  }

  function pickFile(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      if (accept) input.accept = accept;
      input.onchange = () => {
        const f = input.files && input.files[0];
        if (!f) return resolve(null);
        f.text().then(text => resolve({ name: f.name, text }), () => resolve(null));
      };
      input.click();
    });
  }

  root.Store = { get, set, del, persist, saveFile, pickFile };
})(self);
