// App shell: menus, settings, lobby and wiring the game controllers to the table.
import { APP_VERSION } from './version.js';
import { CARD_BACKS, cardBackById } from './cardbacks.js';
import { THEMES, themeById, applyTheme } from './themes.js';
import { faceHtml } from './cards.js';
import { createTable, avatarEl } from './table.js';
import { createSolo, loadSoloSave, clearSoloSave, BOTS } from './solo.js';
import { createRoom, joinRoom, createOnline, presentPlayers, playerId, savedRoom, forgetRoom, MAX_PLAYERS } from './online.js';
import { unlockAudio, play, soundOn, setSound, hapticsOn, setHaptics } from './audio.js';
import { getProfile, rankFor, ACHIEVEMENTS } from './profile.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => el.classList.toggle('hidden', !on);

// ---------------------------------------------------------------- preferences
const PREF_KEY = 'kings_prefs';
const prefs = {
  bots: 2, difficulty: 'medium', layout: 'rows4', timer: 0, speed: 'quick', hints: true,
  theme: localStorage.getItem('kings_theme') || 'classic',
  cardBack: localStorage.getItem('kings_cardback') || 'crown',
};
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY))); } catch { /* first run */ }
const savePrefs = () => localStorage.setItem(PREF_KEY, JSON.stringify(prefs));

function applyLook(theme = prefs.theme, back = prefs.cardBack) {
  applyTheme(theme);
  document.documentElement.style.setProperty('--back', `url("${new URL(cardBackById(back).file, location.href)}")`);
}

// ---------------------------------------------------------------- screens
let current = 'screen-home';
const history_ = [];
let session = null;

function go(id, { remember = true } = {}) {
  if (id === current) return;
  if (remember) history_.push(current);
  for (const el of document.querySelectorAll('.screen')) show(el, el.id === id);
  current = id;
  if (id === 'screen-home') { history_.length = 0; renderHome(); }
  if (id === 'screen-settings') renderSettings();
  if (id === 'screen-setup') renderSetup();
  if (id === 'screen-honours') renderHonours();
  if (id === 'screen-game') table.fit();
}
const back = () => go(history_.pop() || 'screen-home', { remember: false });

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  show(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show(el, false), 3200);
}

/** A small modal. `actions` is [label, className, handler]. */
function modal(title, text, actions) {
  $('modal-title').textContent = title;
  $('modal-text').textContent = text;
  $('modal-actions').replaceChildren(...actions.map(([label, cls, fn]) => {
    const b = document.createElement('button');
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.onclick = () => { show($('modal'), false); fn?.(); };
    return b;
  }));
  show($('modal'));
}

function segmented(container, options, value, onPick, disabled = false) {
  container.replaceChildren(...options.map(([val, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = label;
    b.className = val === value ? 'on' : '';
    b.disabled = disabled;
    b.onclick = () => onPick(val);
    return b;
  }));
}

function swatches(container, selected, onPick) {
  container.replaceChildren(...THEMES.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `swatch ${t.id === selected ? 'on' : ''}`;
    b.title = `${t.name} — ${t.desc}`;
    b.setAttribute('aria-label', t.name);
    b.style.background = `linear-gradient(135deg, ${t.felt1} 45%, ${t.gold} 46%, ${t.goldDark})`;
    b.onclick = () => onPick(t.id);
    return b;
  }));
}

function backPicker(container, selected, onPick) {
  container.replaceChildren(...CARD_BACKS.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `back-option ${c.id === selected ? 'on' : ''}`;
    b.setAttribute('aria-label', c.name);
    b.style.backgroundImage = `url("${c.file}")`;
    b.onclick = () => onPick(c.id);
    return b;
  }));
}

const LAYOUTS = [['rows3', '6 cards<small>Quick</small>'], ['rows4', '8 cards<small>Classic</small>'], ['rows5', '10 cards<small>Long</small>']];
const TIMERS = [[0, 'Off'], [30, '30s'], [45, '45s']];

// ---------------------------------------------------------------- home
function renderHome() {
  const p = getProfile();
  const rank = rankFor(p.xp);
  $('home-rank').textContent = rank.name;
  $('home-xp').style.width = `${Math.round(rank.progress * 100)}%`;
  const saved = loadSoloSave();
  show($('btn-continue'), !!saved);
  if (saved) $('continue-sub').textContent = `Round ${saved.game.round} · ${saved.settings.difficulty}`;
  $('btn-quick').className = `btn ${saved ? 'btn-glass' : 'btn-gold'}`;
  $('quick-sub').textContent = `${prefs.bots} ${prefs.bots > 1 ? 'opponents' : 'opponent'} · ${prefs.difficulty}${p.streak > 1 ? ` · ${p.streak} win streak` : ''}`;
}

// ---------------------------------------------------------------- solo
const DIFFICULTY_COPY = {
  easy: ['Village', 'Plays on a whim. Good for learning.'],
  medium: ['Nobility', 'Remembers the discards. A fair fight.'],
  hard: ['Royal Court', 'Counts every card on the table.'],
};

function renderSetup() {
  $('opt-difficulty').replaceChildren(...Object.entries(DIFFICULTY_COPY).map(([id, [title, desc]]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `choice ${prefs.difficulty === id ? 'on' : ''}`;
    b.innerHTML = `<span class="faces"></span><strong>${title}</strong><small>${desc}</small><em>${id}</em>`;
    b.querySelector('.faces').append(...BOTS[id].map(avatarEl));
    b.onclick = () => { prefs.difficulty = id; savePrefs(); renderSetup(); };
    return b;
  }));
  const pick = (key) => (v) => { prefs[key] = v; savePrefs(); renderSetup(); };
  segmented($('opt-bots'), [[1, '1'], [2, '2'], [3, '3']], prefs.bots, pick('bots'));
  segmented($('opt-layout'), LAYOUTS, prefs.layout, pick('layout'));
  segmented($('opt-timer'), TIMERS, prefs.timer, pick('timer'));
}

const table = createTable({
  onMove: (move) => session?.send(move),
  onNextRound: () => session?.nextRound(),
  onRematch: () => session?.rematch(),
  onHome: () => { if (session?.mode === 'solo') session.quit(); leaveGame(); },
  getSpeed: () => prefs.speed,
  getHints: () => prefs.hints,
});
setInterval(() => { if (current === 'screen-game') table.tickClock(); }, 250);

function endSession() {
  session?.stop();
  session = null;
  table.reset();
}

function startSolo(resume) {
  endSession();
  applyLook();
  show($('reactions'), false);
  go('screen-game', { remember: false });
  session = createSolo({
    settings: { bots: prefs.bots, difficulty: prefs.difficulty, layout: prefs.layout, timer: prefs.timer },
    resume, table, onError: toast,
    getSpeed: () => prefs.speed,
    getCardBack: () => prefs.cardBack,
  });
  session.start();
}

function newSolo() {
  if (!loadSoloSave()) { startSolo(); return; }
  modal('Start a new game?', 'Your unfinished game will be lost.', [
    ['Start new game', 'btn-gold', () => { clearSoloSave(); startSolo(); }],
    ['Cancel', 'btn-link'],
  ]);
}
$('btn-quick').onclick = newSolo;
$('btn-start-solo').onclick = newSolo;
$('btn-continue').onclick = () => startSolo(loadSoloSave());

// ---------------------------------------------------------------- online
let busy = false;
let lobbyCount = 0;

async function withBusy(button, work) {
  if (busy) return;
  busy = true;
  button.classList.add('loading');
  try { await work(); } catch (err) { console.error(err); toast(err.message || 'Something went wrong'); }
  button.classList.remove('loading');
  busy = false;
}

async function enterRoom(code) {
  endSession();
  lobbyCount = 0;
  const next = await createOnline({
    code, table, onError: toast,
    onLobby: renderLobby,
    onGame: (view) => {
      applyLook(themeById(view.theme).id, view.cardBack);
      show($('reactions'));
      go('screen-game', { remember: false });
      table.update(view);
    },
    onClosed: () => { forgetRoom(); endSession(); toast('That room has closed'); go('screen-home', { remember: false }); },
    onReaction: (pid, e) => { table.emote(pid, e); play('tap'); },
  });
  session = next;
  next.start();
}

function friendName() {
  const name = $('friend-name').value.trim();
  if (!name) { toast('Enter your name first'); $('friend-name').focus(); return null; }
  localStorage.setItem('kings_name', name);
  return name;
}

$('btn-friends').onclick = () => { $('friend-name').value = localStorage.getItem('kings_name') || ''; go('screen-friends'); };
$('btn-create').onclick = () => {
  const name = friendName();
  if (name) {
    withBusy($('btn-create'), async () => enterRoom(await createRoom(name, {
      layout: prefs.layout, turnSeconds: prefs.timer || 45, cardBack: prefs.cardBack, theme: prefs.theme,
    })));
  }
};
$('btn-join').onclick = () => {
  const code = $('friend-code').value.trim();
  if (!code) { toast('Enter the room code'); $('friend-code').focus(); return; }
  const name = friendName();
  if (name) withBusy($('btn-join'), async () => enterRoom(await joinRoom(code, name)));
};

function renderLobby({ code, room, myId, isHost }) {
  if (current !== 'screen-lobby') { table.reset(); go('screen-lobby', { remember: false }); }
  const settings = room.settings;
  applyLook(settings.theme, settings.cardBack);
  $('lobby-code').textContent = code;
  const ids = presentPlayers(room);
  if (ids.length > lobbyCount && lobbyCount) play('coin');
  lobbyCount = ids.length;
  $('lobby-players').replaceChildren(...ids.map((pid, i) => {
    const li = document.createElement('li');
    const name = room.players[pid].name || 'Player';
    li.append(avatarEl({ name, hue: (room.order.indexOf(pid) * 67 + 20) % 360 }));
    const label = document.createElement('span');
    label.textContent = pid === myId ? `${name} (you)` : name;
    li.append(label);
    if (pid === room.hostId) li.insertAdjacentHTML('beforeend', '<em>Host</em>');
    return li;
  }));
  show($('lobby-host-settings'), isHost);
  show($('lobby-wait'), !isHost);
  if (!isHost) return;
  const set = (patch) => session.setSettings(patch).catch((err) => toast(err.message));
  segmented($('lobby-layout'), LAYOUTS, settings.layout, (layout) => set({ layout }));
  segmented($('lobby-timer'), TIMERS, settings.turnSeconds ?? 30, (turnSeconds) => set({ turnSeconds }));
  swatches($('lobby-themes'), settings.theme, (theme) => set({ theme }));
  backPicker($('lobby-backs'), settings.cardBack, (cardBack) => set({ cardBack }));
  $('btn-begin').disabled = ids.length < 2;
  $('btn-begin').textContent = ids.length < 2 ? 'Waiting for players…' : `Deal ${ids.length} players in (max ${MAX_PLAYERS})`;
}
$('btn-begin').onclick = () => withBusy($('btn-begin'), () => session.begin());

async function share() {
  const url = `${location.origin}${location.pathname}?room=${session.code}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Kings', text: `Join my Kings table — room ${session.code}`, url });
    else { await navigator.clipboard.writeText(url); toast('Invite link copied'); }
  } catch { /* share sheet closed */ }
}
$('btn-invite').onclick = share;

async function leaveGame() {
  const s = session;
  session = null;
  table.reset();
  if (s?.mode === 'online') await s.quit().catch((err) => console.error(err));
  else s?.stop();
  applyLook();
  go('screen-home', { remember: false });
}
$('btn-leave-lobby').onclick = leaveGame;

for (const emoji of ['👏', '😂', '😮', '😭', '🔥', '👑']) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = emoji;
  let cooling = false;
  b.onclick = () => {
    if (cooling || session?.mode !== 'online') return;
    cooling = true;
    setTimeout(() => { cooling = false; }, 1500);
    session.react(emoji).catch((err) => console.error(err));
  };
  $('reactions').appendChild(b);
}

// ---------------------------------------------------------------- in-game menu
function paintSoundButton() {
  $('btn-sound').textContent = soundOn() ? '🔊' : '🔇';
  $('set-sound').checked = soundOn();
}
$('btn-sound').onclick = () => { setSound(!soundOn()); paintSoundButton(); };

$('btn-menu').onclick = () => {
  const online = session?.mode === 'online';
  const actions = [['Back to the table', 'btn-gold'], ['How to play', 'btn-glass', () => go('screen-howto')], ['Settings', 'btn-glass', () => go('screen-settings')]];
  if (online) {
    actions.push(['Invite link', 'btn-glass', share]);
    actions.push(['Leave game', 'btn-link', () => modal('Leave this game?', 'Your seat will be played automatically.', [
      ['Leave', 'btn-gold', leaveGame], ['Stay', 'btn-link'],
    ])]);
  } else {
    actions.push(['Save and exit', 'btn-glass', leaveGame]);
    actions.push(['Abandon game', 'btn-link', () => { session?.quit(); leaveGame(); }]);
  }
  modal('Paused', online ? `Room ${session.code}` : 'Your game is saved as you play.', actions);
};

// ---------------------------------------------------------------- settings
function renderSettings() {
  swatches($('set-themes'), prefs.theme, (theme) => { prefs.theme = theme; savePrefs(); applyLook(); renderSettings(); });
  const t = themeById(prefs.theme);
  $('theme-name').textContent = `${t.name} · ${t.desc}`;
  backPicker($('set-backs'), prefs.cardBack, (cardBack) => { prefs.cardBack = cardBack; savePrefs(); applyLook(); renderSettings(); session?.mode === 'solo' && session.refresh(); });
  segmented($('set-speed'), [['relaxed', 'Relaxed'], ['quick', 'Quick'], ['instant', 'Instant']], prefs.speed, (speed) => { prefs.speed = speed; savePrefs(); renderSettings(); });
  $('set-sound').checked = soundOn();
  $('set-haptics').checked = hapticsOn();
  $('set-hints').checked = prefs.hints;
}
$('set-sound').onchange = (e) => { setSound(e.target.checked); paintSoundButton(); };
$('set-haptics').onchange = (e) => setHaptics(e.target.checked);
$('set-hints').onchange = (e) => { prefs.hints = e.target.checked; savePrefs(); session?.refresh(); };

// ---------------------------------------------------------------- honours + how to
function renderHonours() {
  const p = getProfile();
  const rank = rankFor(p.xp);
  const stat = (label, value) => `<div class="stat"><strong>${value}</strong><span>${label}</span></div>`;
  $('honours').innerHTML = `
    <div class="rank-card"><div class="rank-crown">♛</div><h3>${rank.name}</h3>
      <div class="xp-bar"><i style="width:${Math.round(rank.progress * 100)}%"></i></div>
      <p class="muted">${rank.next ? `${rank.toNext} XP to ${rank.next}` : 'The highest rank in the land'}</p></div>
    <div class="stats">${stat('Games', p.games)}${stat('Wins', p.wins)}${stat('Best streak', p.bestStreak)}${stat('Rounds', p.rounds)}${stat('Pairs', p.pairs)}${stat('Best round', p.bestRound ?? '–')}</div>
    <ul class="achievements">${ACHIEVEMENTS.map((a) => `<li class="${p.unlocked.includes(a.id) ? 'got' : ''}"><span>${p.unlocked.includes(a.id) ? '🏅' : '🔒'}</span><div><b>${a.name}</b><small>${a.desc}</small></div></li>`).join('')}</ul>`;
}

{
  const card = (rank, suit) => `<figure><div class="card up${rank === 'K' ? ' is-king' : ''}"><div class="card-inner"><div class="card-back"></div><div class="card-face">${faceHtml({ rank, suit })}</div></div></div></figure>`;
  const worth = (rank, suit, value) => card(rank, suit).replace('</figure>', `<figcaption>${value}</figcaption></figure>`);
  document.querySelector('[data-demo="values"]').innerHTML = worth('K', 'S', 0) + worth('A', 'H', 1) + worth('7', 'C', 7) + worth('Q', 'D', 10);
  document.querySelector('[data-demo="pair"]').innerHTML = `<div class="pair-demo">${card('Q', 'S')}${card('Q', 'H')}<span class="chip pair">PAIR = 0</span></div>`;
}

// ---------------------------------------------------------------- navigation
for (const el of document.querySelectorAll('[data-go]')) el.addEventListener('click', () => go(el.dataset.go));
for (const el of document.querySelectorAll('.back')) el.addEventListener('click', back);
document.addEventListener('click', (e) => { if (e.target.closest('button')) play('tap'); });
for (const type of ['pointerdown', 'pointerup', 'keydown']) document.addEventListener(type, unlockAudio, { capture: true });

// ---------------------------------------------------------------- install, update, offline
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; show($('btn-install')); });
$('btn-install').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  show($('btn-install'), false);
};

// A plain reload can silently no-op in an installed PWA, so force a genuinely new
// navigation, with fallbacks in case the first is ignored.
async function hardRefresh() {
  try {
    for (const r of (await navigator.serviceWorker?.getRegistrations()) || []) await r.unregister();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch { /* best effort */ }
  const url = new URL(location.href);
  url.searchParams.set('fresh', Date.now().toString(36));
  location.replace(url.toString());
  setTimeout(() => { location.href = url.toString(); }, 1200);
  setTimeout(() => location.reload(), 2600);
}
async function newerVersion() {
  try {
    const text = await (await fetch(`version.js?t=${Date.now()}`, { cache: 'no-store' })).text();
    const found = text.match(/APP_VERSION\s*=\s*'([^']+)'/);
    return !!found && found[1] !== APP_VERSION;
  } catch { return null; }
}
const checkVersion = async () => { if (await newerVersion()) show($('update-banner')); };
checkVersion();
setInterval(checkVersion, 2 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
$('update-refresh').onclick = () => { toast('Updating…'); hardRefresh(); };
$('btn-refresh').onclick = async () => {
  const newer = await newerVersion();
  if (newer) { toast('Updating…'); hardRefresh(); }
  else toast(newer === null ? 'You appear to be offline' : 'You’re on the latest version');
};
$('version-label').textContent = `v${APP_VERSION}`;
if ('serviceWorker' in navigator) navigator.serviceWorker.register(`sw.js?v=${APP_VERSION}`).catch(() => {});

// ---------------------------------------------------------------- boot
(function boot() {
  playerId();
  localStorage.removeItem('kings_solo_save'); // saves from the previous version
  applyLook();
  paintSoundButton();
  renderHome();
  const params = new URLSearchParams(location.search);
  const invited = params.get('room')?.toUpperCase();
  const saved = savedRoom();
  const name = localStorage.getItem('kings_name');
  if (invited) history.replaceState(null, '', location.pathname);
  if (name && saved && (!invited || invited === saved)) {
    // Rejoin the room you were in (joinRoom refuses if you're no longer part of it).
    joinRoom(saved, name).then(enterRoom).catch(() => { forgetRoom(); if (invited) showInvite(invited); });
  } else if (invited) showInvite(invited);

  function showInvite(code) {
    $('friend-name').value = name || '';
    $('friend-code').value = code;
    go('screen-friends');
  }
})();
