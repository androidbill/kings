// Online rooms on the Firebase Realtime Database. Firebase is loaded on demand so
// that solo play works with no connection at all.
import { firebaseConfig } from './firebase-config.js';
import { WORD_CODES } from './wordcodes.js';
import { newGame, applyMove, startNextRound, currentPlayer, decksFor } from './rules.js';
import { pickBotMove } from './bot.js';

const FB_APP = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
const FB_DB = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
export const MAX_PLAYERS = 8;

let backendPromise = null;
let serverOffset = 0;
const serverNow = () => Date.now() + serverOffset;

function backend() {
  backendPromise ||= Promise.all([import(FB_APP), import(FB_DB)]).then(([appMod, fb]) => {
    const db = fb.getDatabase(appMod.initializeApp(firebaseConfig));
    fb.onValue(fb.ref(db, '.info/serverTimeOffset'), (s) => { serverOffset = s.val() || 0; });
    return { ...fb, db, at: (...path) => fb.ref(db, path.join('/')) };
  }).catch((err) => {
    backendPromise = null;
    console.error(err);
    throw new Error('Couldn’t reach the game server. Check your connection.');
  });
  return backendPromise;
}

export function playerId() {
  let id = localStorage.getItem('kings_pid');
  if (!id || id === 'you') {
    id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem('kings_pid', id);
  }
  return id;
}

export const savedRoom = () => localStorage.getItem('kings_room');
export const forgetRoom = () => localStorage.removeItem('kings_room');

// Firebase drops null, {} and [] on write, so put the engine's shape back.
function normalizeGame(game) {
  if (!game) return game;
  return {
    ...game,
    revealed: game.revealed || {},
    holding: game.holding || null,
    lastTurnRemaining: game.lastTurnRemaining || [],
    caller: game.caller || null,
    lastRoundScores: game.lastRoundScores || null,
    burnPile: game.burnPile || [],
    drawPile: game.drawPile || [],
  };
}

const present = (room, pid) => !!room.players?.[pid] && !room.players[pid].left;
export const presentPlayers = (room) => (room.order || []).filter((pid) => present(room, pid));
// The host, or whoever is next in line if the host has gone, so a table can never
// get stuck waiting on someone who left.
export function actingHost(room) {
  return present(room, room.hostId) ? room.hostId : presentPlayers(room)[0];
}

export async function createRoom(name, settings) {
  const fb = await backend();
  const me = playerId();
  let code = null;
  for (let tries = 0; tries < 30 && !code; tries++) {
    const candidate = WORD_CODES[Math.floor(Math.random() * WORD_CODES.length)];
    const snap = await fb.get(fb.at('rooms', candidate));
    if (!snap.exists() || Date.now() - (snap.val().createdAt || 0) > 24 * 3600e3) code = candidate;
  }
  if (!code) throw new Error('No free room codes right now. Try again.');
  await fb.set(fb.at('rooms', code), {
    createdAt: Date.now(), hostId: me, status: 'lobby', settings,
    players: { [me]: { name, joinedAt: Date.now() } }, order: [me],
  });
  return code;
}

export async function joinRoom(rawCode, name) {
  const fb = await backend();
  const me = playerId();
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z]{2,8}$/.test(code)) throw new Error('That doesn’t look like a room code.');
  const snap = await fb.get(fb.at('rooms', code));
  if (!snap.exists()) throw new Error('No room with that code.');
  const room = snap.val();
  const already = (room.order || []).includes(me);
  if (room.status !== 'lobby' && !already) throw new Error('That game has already started.');
  if (!already && presentPlayers(room).length >= MAX_PLAYERS) throw new Error('That room is full.');
  await fb.update(fb.at('rooms', code, 'players', me), { name, joinedAt: Date.now(), left: false });
  await fb.runTransaction(fb.at('rooms', code, 'order'), (order) => {
    const next = order || [];
    if (!next.includes(me)) next.push(me);
    return next;
  });
  return code;
}

export async function createOnline({ code, table, onLobby, onGame, onClosed, onReaction, onError }) {
  const fb = await backend();
  const myId = playerId();
  let room = null, alive = true, autoBusy = false, clock = 0;
  const unsubs = [];
  const seenReactions = new Map();
  const mePath = ['rooms', code, 'players', myId];
  const roomRef = fb.at('rooms', code);
  const gameRef = fb.at('rooms', code, 'game');
  const isLive = (game) => game && (game.phase === 'play' || game.phase === 'lastTurn');

  function names() {
    const out = {};
    (room.order || []).forEach((pid, i) => {
      const p = room.players?.[pid];
      out[pid] = { name: p?.name || 'Player', hue: (i * 67 + 20) % 360, left: !!p?.left };
    });
    return out;
  }

  function view() {
    const game = room.game;
    const turnSeconds = room.settings?.turnSeconds ?? 30;
    return {
      mode: 'online', myId, code, game, order: game.order, names: names(),
      cardBack: room.settings?.cardBack, theme: room.settings?.theme, canAdvance: actingHost(room) === myId, turnSeconds,
      remaining: () => (turnSeconds && isLive(game) && game.turnStartedAt
        ? game.turnStartedAt + turnSeconds * 1000 - serverNow() : null),
    };
  }

  function emit() {
    if (room.status === 'active' && room.game) onGame(view());
    else onLobby({ code, room, myId, isHost: actingHost(room) === myId });
  }

  // Apply a move inside a transaction. `build` sees the freshest game, so an
  // automatic move can never be computed from stale state.
  async function transact(pid, build) {
    let failure = null;
    await fb.runTransaction(gameRef, (raw) => {
      if (!raw) return raw;
      try {
        const game = normalizeGame(raw);
        const move = build(game);
        if (!move) return undefined;
        const next = applyMove(game, pid, move);
        failure = null;
        if (currentPlayer(next) !== pid) next.turnStartedAt = serverNow();
        return next;
      } catch (err) { failure = err.message; return undefined; }
    });
    if (failure && pid === myId) onError(failure);
  }

  async function tick() {
    const game = room?.game;
    if (!alive || autoBusy || room?.status !== 'active' || !isLive(game)) return;
    const pid = currentPlayer(game);
    const left = !present(room, pid);
    const host = actingHost(room) === myId;
    const elapsed = serverNow() - (game.turnStartedAt || serverNow());
    const limit = (room.settings?.turnSeconds ?? 30) * 1000;
    const due = (left && host && elapsed > 2000)
      || (limit && pid === myId && elapsed >= limit)
      || (limit && pid !== myId && host && elapsed >= limit + 5000);
    if (!due) return;
    autoBusy = true;
    try {
      await transact(pid, (g) => (currentPlayer(g) === pid && isLive(g) ? pickBotMove(g, pid, 'medium') : null));
    } catch (err) { console.error('auto-play failed', err); }
    autoBusy = false;
  }

  function freshGame(order) {
    const { layout } = room.settings;
    const game = newGame({
      playerIds: order, layout, deckCount: decksFor(order.length, layout),
      seed: Math.floor(Math.random() * 2147483646) + 1,
    });
    game.turnStartedAt = serverNow();
    return game;
  }

  function subscribe() {
    localStorage.setItem('kings_room', code);
    // Runs on every (re)connection, so a phone that locked its screen comes back
    // into the room instead of being marked gone for good.
    unsubs.push(fb.onValue(fb.at('.info', 'connected'), (snap) => {
      if (!snap.val()) return;
      fb.onDisconnect(fb.at(...mePath, 'left')).set(true)
        .then(() => fb.update(fb.at(...mePath), { left: false }))
        .catch((err) => console.error(err));
    }));
    unsubs.push(fb.onValue(roomRef, (snap) => {
      const val = snap.val();
      if (!val?.settings) { onClosed(); return; }
      if (val.game) val.game = normalizeGame(val.game);
      const first = !room;
      room = val;
      for (const [pid, r] of Object.entries(room.reactions || {})) {
        if (seenReactions.get(pid) !== r.n) {
          seenReactions.set(pid, r.n);
          if (!first) onReaction(pid, String(r.e).slice(0, 4));
        }
      }
      emit();
    }));
    clock = setInterval(tick, 600);
  }

  function stop() {
    alive = false;
    clearInterval(clock);
    unsubs.forEach((u) => u());
  }

  return {
    mode: 'online',
    code,
    start: subscribe,
    stop,
    refresh() { if (room) emit(); },
    send(move) { transact(myId, () => move).catch((err) => onError(err.message)); },
    setSettings(patch) { return fb.update(fb.at('rooms', code, 'settings'), patch); },
    async begin() {
      const order = presentPlayers(room);
      if (order.length < 2) return;
      await fb.update(roomRef, { status: 'active', order, game: freshGame(order), hostId: myId });
    },
    async nextRound() {
      await fb.runTransaction(gameRef, (raw) => {
        if (!raw || raw.phase !== 'roundEnd') return raw;
        const next = startNextRound(normalizeGame(raw), { seed: Math.floor(Math.random() * 2147483646) + 1 });
        next.turnStartedAt = serverNow();
        return next;
      });
    },
    async rematch() {
      const order = presentPlayers(room);
      if (order.length < 2) { await fb.update(roomRef, { status: 'lobby', game: null }); return; }
      await fb.update(roomRef, { order, game: freshGame(order) });
    },
    toLobby() { return fb.update(roomRef, { status: 'lobby', game: null }); },
    react(e) {
      return fb.set(fb.at('rooms', code, 'reactions', myId), { e, n: serverNow() });
    },
    async quit() {
      stop();
      forgetRoom();
      await fb.onDisconnect(fb.at(...mePath, 'left')).cancel();
      if (room?.status === 'lobby') {
        await fb.runTransaction(fb.at('rooms', code, 'order'), (order) => (order || []).filter((p) => p !== myId));
        await fb.set(fb.at(...mePath), null);
      } else await fb.update(fb.at(...mePath), { left: true });
    },
  };
}
