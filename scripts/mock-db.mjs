// A tiny in-memory stand-in for the Firebase Realtime Database, used only by the
// dev server (--mock). Like the real one it drops null, {} and [] on write.
let tree = {};
const listeners = new Set();

const prune = (v) => {
  if (v === null || typeof v !== 'object') return v === undefined ? null : v;
  const out = Array.isArray(v) ? [] : {};
  let n = 0;
  for (const [k, child] of Object.entries(v)) {
    const p = prune(child);
    if (p !== null) { out[k] = p; n++; }
  }
  return n ? out : null;
};
const read = (path) => path.split('/').filter(Boolean).reduce((node, k) => node?.[k], tree) ?? null;
function write(path, value) {
  const keys = path.split('/').filter(Boolean);
  const last = keys.pop();
  let node = tree;
  for (const k of keys) node = node[k] ||= {};
  if (value === null) delete node[last]; else node[last] = value;
  tree = prune(tree) || {};
}
const broadcast = () => { for (const res of listeners) res.write(`data: ${JSON.stringify(tree)}\n\n`); };

const CLIENT = {
  app: 'export const initializeApp = () => ({});',
  database: `
let tree = {}, ready;
const subs = new Set();
const first = new Promise((r) => { ready = r; });
const read = (p) => p.split('/').filter(Boolean).reduce((n, k) => n?.[k], tree) ?? null;
const snap = (p) => ({ val: () => (p === '.info/connected' ? true : p === '.info/serverTimeOffset' ? 0 : structuredClone(read(p))), exists: () => read(p) !== null });
new EventSource('/__mock/stream').onmessage = (e) => {
  tree = JSON.parse(e.data); ready();
  for (const s of subs) s.fire();
};
const send = (op) => fetch('/__mock/op', { method: 'POST', body: JSON.stringify(op) });
export const getDatabase = () => ({});
export const ref = (db, path) => path;
export const get = async (p) => { await first; return snap(p); };
export const set = (p, value) => send({ type: 'set', path: p, value });
export const update = (p, value) => send({ type: 'update', path: p, value });
export function onValue(p, cb) {
  let prev;
  const sub = { fire() { const s = JSON.stringify(snap(p).val()); if (s !== prev) { prev = s; cb(snap(p)); } } };
  subs.add(sub);
  first.then(() => sub.fire());
  return () => subs.delete(sub);
}
export async function runTransaction(p, fn) {
  await first;
  for (let i = 0; i < 8; i++) {
    const before = read(p);
    const next = fn(structuredClone(before));
    if (next === undefined) return { committed: false };
    const res = await (await send({ type: 'cas', path: p, before, value: next })).json();
    if (res.ok) return { committed: true };
    await new Promise((r) => setTimeout(r, 80));
  }
  return { committed: false };
}
export const onDisconnect = () => ({ set: async () => {}, cancel: async () => {} });
`,
};

export function handle(req, res) {
  if (!req.url.startsWith('/__mock/')) return false;
  const name = req.url.slice('/__mock/'.length).replace('.js', '');
  if (CLIENT[name]) {
    res.writeHead(200, { 'content-type': 'text/javascript' }).end(CLIENT[name]);
  } else if (name === 'stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    res.write(`data: ${JSON.stringify(tree)}\n\n`);
    listeners.add(res);
    req.on('close', () => listeners.delete(res));
  } else {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const { type, path, value, before } = JSON.parse(body);
      let ok = true;
      if (type === 'set') write(path, prune(value));
      else if (type === 'update') for (const [k, v] of Object.entries(value)) write(`${path}/${k}`, prune(v));
      else if (JSON.stringify(read(path)) === JSON.stringify(before)) write(path, prune(value));
      else ok = false;
      broadcast();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok }));
    });
  }
  return true;
}
