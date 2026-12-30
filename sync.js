/* Sincronización de notas e imágenes entre IndexedDB y la API. */
(function () {
  'use strict';

  var META_KEY = 'nube';
  var EVERY_MS = 30000;
  var cfg = null;
  var running = false;
  var timer = null;

  function request(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function store(name, mode) { return cfg.db.transaction(name, mode || 'readonly').objectStore(name); }

  /** Contenido de una nota sin id ni rev, con las claves en orden fijo. */
  function toData(note) {
    var data = {};
    Object.keys(note).sort().forEach(function (k) { if (k !== 'id' && k !== 'rev') data[k] = note[k]; });
    return data;
  }
  function hash(note) {
    var s = JSON.stringify(toData(note));
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return s.length + ':' + (h >>> 0);
  }
  function fromRemote(id, data) {
    var now = new Date().toISOString();
    var note = Object.assign({}, data, { id: id });
    note.title = typeof note.title === 'string' ? note.title : '';
    note.content = typeof note.content === 'string' ? note.content : '';
    note.tags = Array.isArray(note.tags) ? note.tags.filter(function (t) { return typeof t === 'string'; }) : [];
    note.createdAt = typeof note.createdAt === 'string' ? note.createdAt : now;
    note.updatedAt = typeof note.updatedAt === 'string' ? note.updatedAt : now;
    note.deletedAt = typeof note.deletedAt === 'string' ? note.deletedAt : null;
    return note;
  }
  /** Nota de ejemplo que nadie ha tocado: no se sube, para no duplicarla en cada dispositivo. */
  function isPristine(note) { return note.semilla === true && note.updatedAt === note.createdAt; }

  function imageIds(note) {
    var ids = [];
    String(note.content || '').replace(/img:\/\/([a-zA-Z0-9_-]+)/g, function (m, id) { ids.push(id); });
    return ids;
  }

  /** Escribe (o borra, si note es null) solo si la nota local no cambió mientras tanto. */
  function writeIfUnchanged(id, before, note) {
    return new Promise(function (resolve, reject) {
      var tx = cfg.db.transaction('notes', 'readwrite');
      var st = tx.objectStore('notes');
      var done = false;
      st.get(id).onsuccess = function (e) {
        var now = e.target.result;
        if ((now ? now.rev : undefined) !== (before ? before.rev : undefined)) return;
        done = true;
        if (note) { note.rev = (now ? now.rev || 0 : 0) + 1; st.put(note); } else if (now) st.delete(id);
      };
      tx.oncomplete = function () { resolve(done); };
      tx.onerror = tx.onabort = function () { reject(tx.error); };
    });
  }

  /** Aplica un estado recibido del servidor. Devuelve false si hay que reintentarlo. */
  async function applyRemote(item, meta, result) {
    var id = item.id;
    var known = meta.notas[id];
    if (known && known.rev === item.rev) return true;
    var local = await request(store('notes').get(id));
    var dirty = local && !isPristine(local) && (!known || known.hash !== hash(local));

    if (item.borrada) {
      if (dirty) { meta.notas[id] = { rev: item.rev, hash: '' }; return true; } // se vuelve a subir
      if (local) {
        if (!(await writeIfUnchanged(id, local, null))) return false;
        result.changed.push(id);
      }
      delete meta.notas[id];
      return true;
    }

    var remote = fromRemote(id, item.datos);
    var remoteHash = hash(remote);
    if (local && hash(local) === remoteHash) { meta.notas[id] = { rev: item.rev, hash: remoteHash }; return true; }
    if (dirty) {
      // Editada en dos sitios: se conservan ambas versiones.
      var copy = Object.assign({}, local, {
        id: id + '_copia_' + Date.now().toString(36),
        title: (local.title || 'Sin título') + ' (copia de este dispositivo)',
        rev: 1
      });
      await request(store('notes', 'readwrite').put(copy));
      result.changed.push(copy.id);
      result.copies++;
    }
    if (!(await writeIfUnchanged(id, local, remote))) return false;
    meta.notas[id] = { rev: item.rev, hash: remoteHash };
    result.changed.push(id);
    return true;
  }

  async function failure(res) {
    var body = {};
    try { body = await res.json(); } catch (_) {}
    var error = new Error(res.status === 413 ? 'Cupo o tamaño máximo superado' : 'Error del servidor (' + res.status + ')');
    error.actual = body.actual || (body.detail && body.detail.actual) || null;
    error.status = res.status;
    return error;
  }

  async function pull(meta, result) {
    var more = true;
    while (more) {
      var res = await Auth.api('/notas?limite=200' + (meta.cursor != null ? '&desde=' + encodeURIComponent(meta.cursor) : ''));
      if (!res.ok) throw await failure(res);
      var page = await res.json();
      var complete = true;
      for (var i = 0; i < page.notas.length; i++) {
        if (!(await applyRemote(page.notas[i], meta, result))) complete = false;
      }
      if (!complete) return false;
      meta.cursor = page.cursor;
      more = page.hay_mas === true;
    }
    return true;
  }

  async function uploadImages(note, meta) {
    var ids = imageIds(note);
    for (var i = 0; i < ids.length; i++) {
      if (meta.imagenes[ids[i]]) continue;
      var img = await request(store('images').get(ids[i]));
      if (!img) continue;
      var res = await Auth.api('/imagenes/' + encodeURIComponent(ids[i]), {
        method: 'PUT', body: { dataUrl: img.dataUrl, name: img.name, createdAt: img.createdAt }
      });
      if (!res.ok) throw await failure(res);
      meta.imagenes[ids[i]] = true;
    }
  }

  /** Si la cuenta ya tiene notas, los ejemplos sin tocar de este dispositivo sobran. */
  async function dropExamples(meta, result) {
    if (!Object.keys(meta.notas).length) return;
    var notes = await request(store('notes').getAll());
    for (var i = 0; i < notes.length; i++) {
      if (isPristine(notes[i]) && !meta.notas[notes[i].id] && (await writeIfUnchanged(notes[i].id, notes[i], null))) {
        result.changed.push(notes[i].id);
      }
    }
  }

  /** Sube cambios y borrados. Un fallo en una nota no detiene las demás. */
  async function push(meta, result) {
    var notes = await request(store('notes').getAll());
    var present = {};
    var problem = null;

    async function conflictOr(error, id) {
      if (error.status === 409 && error.actual) await applyRemote(Object.assign({ id: id }, error.actual), meta, result);
      else problem = error;
    }

    for (var i = 0; i < notes.length; i++) {
      var note = notes[i];
      present[note.id] = true;
      var known = meta.notas[note.id];
      var h = hash(note);
      if (isPristine(note) || (known && known.hash === h)) continue;
      try {
        await uploadImages(note, meta);
        var res = await Auth.api('/notas/' + encodeURIComponent(note.id), {
          method: 'PUT', body: { rev: known ? known.rev : 0, datos: toData(note) }
        });
        if (!res.ok) throw await failure(res);
        meta.notas[note.id] = { rev: (await res.json()).rev, hash: h };
      } catch (error) { await conflictOr(error, note.id); }
    }

    var gone = Object.keys(meta.notas).filter(function (id) { return !present[id]; });
    for (var j = 0; j < gone.length; j++) {
      try {
        var del = await Auth.api('/notas/' + encodeURIComponent(gone[j]) + '?rev=' + meta.notas[gone[j]].rev, { method: 'DELETE' });
        if (!del.ok && del.status !== 404) throw await failure(del);
        delete meta.notas[gone[j]];
      } catch (error) { await conflictOr(error, gone[j]); }
    }
    if (problem) throw problem;
  }

  /** Descarga las imágenes que faltan y libera en el servidor las que ya nadie usa. */
  async function syncImages(meta, result) {
    var notes = await request(store('notes').getAll());
    var used = {};
    notes.forEach(function (n) { imageIds(n).forEach(function (id) { used[id] = n.id; }); });

    var ids = Object.keys(used);
    for (var i = 0; i < ids.length; i++) {
      if (await request(store('images').getKey(ids[i]))) continue;
      var res = await Auth.api('/imagenes/' + encodeURIComponent(ids[i]));
      if (res.status === 404) continue;
      if (!res.ok) throw await failure(res);
      var img = await res.json();
      if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(img.dataUrl)) continue;
      await request(store('images', 'readwrite').put({ id: ids[i], dataUrl: img.dataUrl, name: img.name, createdAt: img.createdAt }));
      meta.imagenes[ids[i]] = true;
      result.changed.push(used[ids[i]]);
    }

    var stored = Object.keys(meta.imagenes);
    for (var j = 0; j < stored.length; j++) {
      if (used[stored[j]] || (await request(store('images').getKey(stored[j])))) continue;
      var del = await Auth.api('/imagenes/' + encodeURIComponent(stored[j]), { method: 'DELETE' });
      if (del.ok) delete meta.imagenes[stored[j]];
    }
  }

  async function cycle() {
    var saved = await request(store('meta').get(META_KEY));
    var meta = (saved && saved.value) || { cursor: null, notas: {}, imagenes: {} };
    var result = { changed: [], copies: 0 };
    try {
      var complete = await pull(meta, result);
      if (complete) {
        await dropExamples(meta, result);
        await push(meta, result);
        await syncImages(meta, result);
      }
    } finally {
      await request(store('meta', 'readwrite').put({ key: META_KEY, value: meta }));
      if (result.changed.length) await cfg.onChange(result);
    }
  }

  async function now() {
    if (!cfg || running || cfg.isBusy()) return false;
    if (!navigator.onLine) { cfg.onStatus('Sin conexión'); return false; }
    running = true;
    var ok = false;
    try {
      cfg.onStatus('Sincronizando…');
      // Una sola pestaña sincroniza a la vez.
      if (navigator.locks) await navigator.locks.request('apuntes-nube', cycle);
      else await cycle();
      cfg.onStatus('Sincronizado');
      ok = true;
    } catch (error) {
      cfg.onStatus(error.status ? error.message : 'Sin conexión con el servidor');
    }
    running = false;
    return ok;
  }

  function schedule(ms) {
    if (!cfg) return;
    clearTimeout(timer);
    timer = setTimeout(now, ms == null ? 3000 : ms);
  }

  function start(options) {
    cfg = options;
    window.addEventListener('online', function () { schedule(0); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') schedule(0); });
    setInterval(function () { if (document.visibilityState === 'visible') now(); }, EVERY_MS);
    schedule(0);
  }

  window.Sync = { start: start, schedule: schedule, now: now };
})();
