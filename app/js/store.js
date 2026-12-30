// MakerProof: everything is kept in IndexedDB on this device. Nothing is uploaded.
const NAME = 'makerproof', VERSION = 1;
let opened;

function open() {
  return opened ||= new Promise((ok, no) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('pieces', { keyPath: 'id' });
      d.createObjectStore('steps', { keyPath: 'id' }).createIndex('piece', 'pieceId');
      d.createObjectStore('files', { keyPath: 'id' });
      d.createObjectStore('meta', { keyPath: 'k' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('blocked'));
  });
}

async function run(stores, mode, work) {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode);
    let out;
    t.oncomplete = () => ok(out && 'result' in out ? out.result : out);
    t.onerror = () => no(t.error);
    t.onabort = () => no(t.error || new Error('aborted'));
    out = work(t);
  });
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

export const get = (s, k) => run([s], 'readonly', t => t.objectStore(s).get(k));
export const all = s => run([s], 'readonly', t => t.objectStore(s).getAll());
export const put = (s, v) => run([s], 'readwrite', t => { t.objectStore(s).put(v); });
export const stepsOf = id => run(['steps'], 'readonly', t => t.objectStore('steps').index('piece').getAll(id))
  .then(a => a.sort((x, y) => (x.n || 0) - (y.n || 0)));

export const meta = async (k, fallback) => { const r = await get('meta', k); return r ? r.v : fallback; };
export const setMeta = (k, v) => put('meta', { k, v });

// A piece, one new step and its file are written together, or not at all.
export const addStep = (piece, step, file) => run(['pieces', 'steps', 'files'], 'readwrite', t => {
  t.objectStore('files').put(file);
  t.objectStore('steps').put(step);
  t.objectStore('pieces').put(piece);
});

export const saveStep = (piece, step) => run(['pieces', 'steps'], 'readwrite', t => {
  t.objectStore('steps').put(step);
  t.objectStore('pieces').put(piece);
});

export const dropStep = (piece, step) => run(['pieces', 'steps', 'files'], 'readwrite', t => {
  t.objectStore('files').delete(step.fileId);
  t.objectStore('steps').delete(step.id);
  t.objectStore('pieces').put(piece);
});

export const dropPiece = (piece, steps) => run(['pieces', 'steps', 'files'], 'readwrite', t => {
  for (const s of steps) { t.objectStore('files').delete(s.fileId); t.objectStore('steps').delete(s.id); }
  t.objectStore('pieces').delete(piece.id);
});

export const wipe = () => run(['pieces', 'steps', 'files', 'meta'], 'readwrite', t => {
  for (const s of ['pieces', 'steps', 'files', 'meta']) t.objectStore(s).clear();
});

export async function room() {
  if (!navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { usage, quota };
}

export async function askToKeep() {
  try {
    if (navigator.storage?.persisted && await navigator.storage.persisted()) return true;
    return navigator.storage?.persist ? await navigator.storage.persist() : false;
  } catch { return false; }
}
