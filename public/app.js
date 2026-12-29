// App shell: menus, settings, lobby and wiring the game controllers to the table.
import { APP_VERSION } from './version.js';
import { CARD_BACKS, cardBackById } from './cardbacks.js';
import { THEMES, themeById, applyTheme } from './themes.js';
import { faceHtml } from './cards.js';
import { createTable, avatarEl } from './table.js';
import { createSolo, loadSoloSave, clearSoloSave, loadDailySave, characterNamed, BOTS } from './solo.js';
import { MODES, modeOf, LADDER, DAILY_ROUNDS, today, dailyNumber, dailyResults, dailyStreak, shareText } from './modes.js';
import { AVATARS, EFFECTS, effectById, avatarIcon, isUnlocked, lockText, openRewards, nextRewards } from './unlocks.js';
import { savedClubs, forgetClub, createClub, joinClub, watchClub, setClubRoom, standings, champion, headToHead } from './club.js';
import { notifySupported, notifyOn, setNotify, turnAlert, clearAlert } from './notify.js';
import { createRoom, joinRoom, createOnline, presentPlayers, nameOf, playerId, savedRoom, forgetRoom, backend, MAX_PLAYERS, ALL_DAY } from './online.js';
import { unlockAudio, play, soundOn, setSound, hapticsOn, setHaptics } from './audio.js';
import { getProfile, rankFor, ACHIEVEMENTS } from './profile.js';

const $ = (id) => document.getElementById(id);
const launchSearch = location.search; // read before boot tidies the address
const show = (el, on = true) => el.classList.toggle('hidden', !on);

// ---------------------------------------------------------------- preferences
const PREF_KEY = 'kings_prefs';
const prefs = {
  bots: 2, difficulty: 'medium', layout: 'rows4', timer: 0, speed: 'quick', hints: true,
  mode: 'classic', avatar: 'guest', effect: 'gold',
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
  if (id !== 'screen-club') stopWatchingClub();
  if (id === 'screen-home') { history_.length = 0; renderHome(); applyLook(); }
  if (id === 'screen-friends') renderClubList();
  if (id === 'screen-daily') renderDaily();
  if (id === 'screen-court') renderCourt();
  if (id === 'screen-settings') renderSettings();
  if (id === 'screen-setup') renderSetup();
  if (id === 'screen-honours') renderHonours();
  if (id === 'screen-game') table.fit();
  if (id === 'screen-home' || id === 'screen-lobby') setTimeout(applyUpdate);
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

/** A small modal. `actions` is [label, className, handler]. Passing `input` adds a text box. */
function modal(title, text, actions, input) {
  const field = $('modal-input');
  show(field, !!input);
  field.value = input?.value || '';
  field.onkeydown = (e) => { if (e.key === 'Enter' && input) { show($('modal'), false); input.onEnter(); } };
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
  if (input) { field.focus(); field.select(); }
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

// Rewards not yet earned are shown, with how to get them.
function gate(button, item, pick) {
  const open = isUnlocked(item);
  button.classList.toggle('locked', !open);
  if (!open) button.title = lockText(item);
  button.onclick = () => (open ? pick() : toast(`Locked: ${lockText(item)}`));
}

function swatches(container, selected, onPick) {
  container.replaceChildren(...THEMES.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `swatch ${t.id === selected ? 'on' : ''}`;
    b.title = `${t.name} — ${t.desc}`;
    b.setAttribute('aria-label', t.name);
    b.style.background = `linear-gradient(135deg, ${t.felt1} 45%, ${t.gold} 46%, ${t.goldDark})`;
    gate(b, t, () => onPick(t.id));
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
    gate(b, c, () => onPick(c.id));
    return b;
  }));
}

const LAYOUTS = [['rows3', '6 cards<small>Quick</small>'], ['rows4', '8 cards<small>Classic</small>'], ['rows5', '10 cards<small>Long</small>']];
const TIMERS = [[0, 'Off'], [30, '30s'], [45, '45s']];
const ONLINE_TIMERS = [[0, 'Off'], [15, '15s'], [30, '30s'], [45, '45s'], [ALL_DAY, 'All day']];
const MODE_OPTIONS = Object.entries(MODES).map(([id, m]) => [id, m.name]);

// ---------------------------------------------------------------- home
function renderHome() {
  const p = getProfile();
  const rank = rankFor(p.xp);
  $('home-rank').textContent = rank.name;
  $('home-xp').style.width = `${Math.round(rank.progress * 100)}%`;
  const saved = loadSoloSave();
  show($('btn-continue'), !!saved);
  if (saved) {
    const where = saved.settings.kind === 'ladder' ? LADDER[saved.settings.rung].title : saved.settings.difficulty;
    $('continue-sub').textContent = `Round ${saved.game.round} · ${where}`;
  }
  $('btn-quick').className = `btn ${saved ? 'btn-glass' : 'btn-gold'}`;
  $('quick-sub').textContent = `${prefs.mode === 'classic' ? '' : `${modeOf(prefs.mode).name} · `}${prefs.bots} ${prefs.bots > 1 ? 'opponents' : 'opponent'} · ${prefs.difficulty}${p.streak > 1 ? ` · ${p.streak} win streak` : ''}`;
  const date = today();
  const done = dailyResults()[date];
  const streak = dailyStreak(date);
  $('daily-sub').textContent = done ? (done.forfeit ? 'Back tomorrow' : `${done.total} points today`) : streak ? `🔥 ${streak} · play today` : 'New cards today';
  $('court-sub').textContent = p.rung >= LADDER.length ? 'Conquered' : `Rung ${p.rung + 1} of ${LADDER.length}`;
  show($('btn-rejoin'), !!savedRoom() && !!localStorage.getItem('kings_name'));
  $('rejoin-sub').textContent = `Room ${savedRoom()}`;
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
  const mode = modeOf(prefs.mode);
  segmented($('opt-mode'), MODE_OPTIONS, prefs.mode, pick('mode'));
  $('mode-blurb').textContent = mode.blurb;
  segmented($('opt-bots'), [[1, '1'], [2, '2'], [3, '3']], prefs.bots, pick('bots'));
  segmented($('opt-layout'), LAYOUTS, mode.layout || prefs.layout, pick('layout'), !!mode.layout);
  segmented($('opt-timer'), mode.timer ? [[mode.timer, `${mode.timer}s`]] : TIMERS, mode.timer || prefs.timer, pick('timer'), !!mode.timer);
}

const table = createTable({
  onMove: (move) => session?.send(move),
  onNextRound: () => session?.nextRound(),
  onRematch: () => session?.rematch(),
  onHome: () => {
    // Leaving a Daily Deal between rounds keeps it for later.
    if (session?.mode === 'solo' && session.kind !== 'daily') session.quit();
    leaveGame();
  },
  getSpeed: () => prefs.speed,
  getHints: () => prefs.hints,
  getEffect: () => effectById(prefs.effect).colors,
  onBanked: () => announceRewards(),
});

let rewards = openRewards();
function announceRewards() {
  const now = openRewards();
  const fresh = [...now].filter((r) => !rewards.has(r));
  rewards = now;
  if (fresh.length) toast(`🎁 Unlocked ${fresh.join(' · ')}`);
}
setInterval(() => { if (current === 'screen-game') table.tickClock(); }, 250);

function endSession() {
  clearAlert();
  session?.stop();
  session = null;
  table.reset();
}

// What "Play now" and "Deal the cards" start.
function quickSettings() {
  const mode = modeOf(prefs.mode);
  return {
    kind: 'quick', mode: prefs.mode, bots: prefs.bots, difficulty: prefs.difficulty,
    layout: mode.layout || prefs.layout, timer: mode.timer || prefs.timer,
  };
}
const rungSettings = (rung) => ({
  kind: 'ladder', rung, mode: 'classic', bots: LADDER[rung].foes.length,
  difficulty: LADDER[rung].difficulty, layout: LADDER[rung].layout, timer: 0,
});
const dailySettings = () => ({ kind: 'daily', date: today(), mode: 'classic', bots: 3, difficulty: 'medium', layout: 'rows4', timer: 0 });

// The button under a finished game, where "Play again" isn't the right next step.
function overAction(config, game) {
  if (config.kind === 'daily') return { label: 'Share result', run: () => shareDaily(config.date) };
  if (config.kind !== 'ladder') return null;
  if (game.winner !== 'you') return { label: 'Try again', run: () => startSolo(null, rungSettings(config.rung)) };
  if (config.rung + 1 < LADDER.length) return { label: 'Next challenger', run: () => startSolo(null, rungSettings(config.rung + 1)) };
  return { label: 'Behold your court', run: () => { leaveGame(); go('screen-court'); } };
}

function startSolo(resume, settings = quickSettings()) {
  endSession();
  const config = resume?.settings || settings;
  applyLook(config.kind === 'ladder' ? LADDER[config.rung].theme : prefs.theme);
  show($('reactions'), false);
  go('screen-game', { remember: false });
  session = createSolo({
    settings, resume, table, onError: toast, overAction,
    getSpeed: () => prefs.speed,
    getCardBack: () => prefs.cardBack,
    getIcon: () => avatarIcon(prefs.avatar),
  });
  session.start();
}

// Starting over throws away an unfinished game, so ask first.
function offerNewGame(settings) {
  if (!loadSoloSave()) { startSolo(null, settings); return; }
  modal('Start a new game?', 'Your unfinished game will be lost.', [
    ['Start new game', 'btn-gold', () => { clearSoloSave(); startSolo(null, settings); }],
    ['Cancel', 'btn-link'],
  ]);
}
$('btn-quick').onclick = () => offerNewGame(quickSettings());
$('btn-start-solo').onclick = () => offerNewGame(quickSettings());
$('btn-continue').onclick = () => startSolo(loadSoloSave());

// ---------------------------------------------------------------- daily deal
async function shareOut(text, copied) {
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast(copied); }
  } catch { /* share sheet closed */ }
}
function shareDaily(date) {
  const result = dailyResults()[date];
  if (result && !result.forfeit) shareOut(shareText(date, result, `${location.origin}${location.pathname}`), 'Result copied');
}

function renderDaily() {
  const date = today();
  const all = dailyResults();
  const result = all[date];
  const saved = loadDailySave(date);
  const past = Object.keys(all).filter((d) => !all[d].forfeit).sort().reverse().slice(0, 7);
  const best = past.length ? Math.min(...Object.values(all).filter((r) => !r.forfeit).map((r) => r.total)) : null;
  $('daily').innerHTML = `
    <div class="rank-card"><div class="rank-crown">📅</div><h3>Deal #${dailyNumber(date)}</h3>
      <p class="muted">${DAILY_ROUNDS} rounds, same cards for everyone. Lowest total wins. One try.</p>
      ${result ? `<p class="daily-score">${result.forfeit ? 'Abandoned' : `${result.marks.join('')}<strong>${result.total}</strong><span>points · finished ${result.place} of ${result.players}</span>`}</p>` : ''}
    </div>
    <div class="stats">
      <div class="stat"><strong>${dailyStreak(date)}</strong><span>Day streak</span></div>
      <div class="stat"><strong>${best ?? '–'}</strong><span>Best score</span></div>
      <div class="stat"><strong>${Object.values(all).filter((r) => !r.forfeit).length}</strong><span>Played</span></div>
    </div>
    <button id="daily-go" class="btn btn-gold"></button>
    <ul class="history">${past.map((d) => `<li><span>#${dailyNumber(d)}</span><span>${all[d].marks.join('')}</span><b>${all[d].total}</b></li>`).join('')}</ul>`;
  const button = $('daily-go');
  if (result) {
    button.textContent = result.forfeit ? 'New deal tomorrow' : 'Share result';
    button.disabled = !!result.forfeit;
    button.onclick = () => shareDaily(date);
  } else {
    button.textContent = saved ? 'Resume today’s deal' : 'Play today’s deal';
    button.onclick = () => startSolo(saved, dailySettings());
  }
}

// ---------------------------------------------------------------- the court
function renderCourt() {
  const beaten = getProfile().rung;
  $('court').replaceChildren(...LADDER.map((rung, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    const state = i < beaten ? 'beaten' : i === beaten ? 'next' : 'sealed';
    b.className = `rung ${state}`;
    b.innerHTML = `<span class="rung-n">${state === 'beaten' ? '✓' : state === 'sealed' ? '🔒' : i + 1}</span>
      <span class="rung-text"><strong></strong><small></small><em></em></span><span class="faces"></span>`;
    b.querySelector('strong').textContent = rung.title;
    b.querySelector('small').textContent = `${rung.foes.join(', ')}${rung.chaos ? ' · Royal Chaos' : ''}`;
    b.querySelector('em').textContent = state === 'sealed' ? '' : rung.line;
    b.querySelector('.faces').append(...rung.foes.map((n) => avatarEl(characterNamed(n))));
    b.disabled = state === 'sealed';
    b.onclick = () => offerNewGame(rungSettings(i));
    return b;
  }).reverse());
  $('court').querySelector('.next')?.scrollIntoView({ block: 'center' });
}

// ---------------------------------------------------------------- friends' tables
let club = null;        // { code, data }
let unwatchClub = null;
let watchToken = 0;
let champId = null;     // champion of the table whose room we're in
let champOf = null;

function stopWatchingClub() {
  watchToken++;
  unwatchClub?.();
  unwatchClub = null;
  club = null;
}

function renderClubList() {
  const clubs = savedClubs();
  $('club-list').replaceChildren(...clubs.map(({ code, name }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-glass';
    b.textContent = `👑 ${name}`;
    b.onclick = () => openClub(code);
    return b;
  }));
}

async function openClub(code) {
  go('screen-club');
  stopWatchingClub();
  const token = watchToken;
  $('club-code').textContent = code;
  $('club-name').textContent = savedClubs().find((c) => c.code === code)?.name || 'Your table';
  $('club-body').innerHTML = '<p class="muted">Fetching the standings…</p>';
  $('club-play').disabled = true;
  try {
    const stop = await watchClub(code, (data) => {
      if (token !== watchToken) return;
      if (!data) { forgetClub(code); toast('That table no longer exists'); back(); return; }
      club = { code, data };
      renderClub();
    });
    if (token === watchToken) unwatchClub = stop; else stop();
  } catch (err) { $('club-body').innerHTML = ''; toast(err.message); }
}

function renderClub() {
  const { data } = club;
  const me = playerId();
  $('club-name').textContent = data.name;
  $('club-play').disabled = false;
  const rows = standings(data);
  const champ = champion(data);
  const body = $('club-body');
  const month = new Date().toLocaleString(undefined, { month: 'long' });
  body.innerHTML = `<h3>${month} season</h3><ol class="board"></ol><h3>Head to head</h3><ul class="history versus"></ul><h3>Recent games</h3><ul class="history recent"></ul>`;
  for (const row of rows) {
    const li = document.createElement('li');
    li.className = row.pid === me ? 'mine' : '';
    li.innerHTML = '<span class="board-name"></span><small></small><b></b>';
    li.prepend(avatarEl({ name: row.name, icon: row.avatar && row.avatar !== 'guest' ? avatarIcon(row.avatar) : '', champ: row.pid === champ }));
    li.querySelector('.board-name').textContent = row.name;
    li.querySelector('small').textContent = `${row.wins} won · ${row.games} played`;
    li.querySelector('b').textContent = row.points;
    body.querySelector('.board').append(li);
  }
  const line = (list, left, right) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><b></b>';
    li.querySelector('span').textContent = left;
    li.querySelector('b').textContent = right;
    list.append(li);
  };
  const versus = body.querySelector('.versus');
  for (const row of rows) {
    if (row.pid === me) continue;
    const { won, lost } = headToHead(data, me, row.pid);
    if (won || lost) line(versus, `You vs ${row.name}`, `${won} – ${lost}`);
  }
  if (!versus.children.length) line(versus, 'Finish a game together to start a rivalry', '');
  const recent = body.querySelector('.recent');
  const results = Object.values(data.results || {}).sort((a, b) => b.ts - a.ts).slice(0, 5);
  for (const r of results) {
    const winner = Object.keys(r.places).find((pid) => r.places[pid] === 1);
    line(recent, `${new Date(r.ts).toLocaleDateString()} · ${modeOf(r.mode).name}`, winner ? `${r.names[winner]} won` : 'Drawn');
  }
  if (!recent.children.length) line(recent, 'No games yet', '');
}

const myMember = () => ({ name: localStorage.getItem('kings_name'), avatar: prefs.avatar });
const roomSettings = () => {
  const mode = modeOf(prefs.mode);
  return {
    mode: prefs.mode, layout: mode.layout || prefs.layout, turnSeconds: mode.timer || prefs.timer || 45,
    cardBack: prefs.cardBack, theme: prefs.theme,
  };
};

$('btn-club-create').onclick = () => {
  const name = friendName();
  const title = $('club-new').value.trim();
  if (!name) return;
  if (!title) { toast('Give your table a name'); $('club-new').focus(); return; }
  withBusy($('btn-club-create'), async () => { openClub(await createClub(title, myMember())); $('club-new').value = ''; });
};
$('btn-club-join').onclick = () => {
  const code = $('club-join').value.trim();
  if (!code) { toast('Enter the table code'); $('club-join').focus(); return; }
  if (friendName()) withBusy($('btn-club-join'), async () => openClub(await joinClub(code, myMember())));
};

// Join the table's open room, or open a new one if nobody is playing.
$('club-play').onclick = () => withBusy($('club-play'), async () => {
  const { code, data } = club;
  const name = localStorage.getItem('kings_name');
  if (data.room) {
    const fb = await backend();
    const room = (await fb.get(fb.at('rooms', data.room))).val();
    if (room?.club === code) {
      const here = presentPlayers(room).length > 0;
      const unfinished = room.status === 'active' && room.game && room.game.phase !== 'gameOver';
      const mine = (room.order || []).includes(playerId());
      if ((mine && (here || unfinished)) || (room.status === 'lobby' && here)) {
        await enterRoom(await joinRoom(data.room, name, { avatar: prefs.avatar }));
        return;
      }
      if (unfinished && here) { toast('A game is already under way at this table'); return; }
    }
  }
  const room = await createRoom(name, roomSettings(), { avatar: prefs.avatar, club: code });
  await setClubRoom(code, room);
  await enterRoom(room);
});
$('club-invite').onclick = () => {
  const url = `${location.origin}${location.pathname}?table=${club?.code}`;
  shareOut(`Join our Kings table “${club?.data.name}”: ${url}`, 'Invite link copied');
};
$('club-leave').onclick = () => { if (club) forgetClub(club.code); back(); renderClubList(); };

// The reigning champion wears the crown at the table.
async function followChampion(code) {
  if (champOf === code) return;
  champOf = code;
  champId = null;
  if (!code) return;
  try {
    const stop = await watchClub(code, (data) => {
      if (champOf !== code) { stop?.(); return; }
      champId = data ? champion(data) : null;
    });
  } catch (err) { console.error(err); }
}

// ---------------------------------------------------------------- online
function renamePlayer({ pid, name }) {
  const save = () => session?.rename(pid, $('modal-input').value).catch((err) => toast(err.message));
  modal(`Rename ${name}`, 'Leave it empty to go back to their own name.', [['Save', 'btn-gold', save], ['Cancel', 'btn-link']], { value: name, onEnter: save });
}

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
      followChampion(view.club);
      if (view.club && view.names[champId]) view.names[champId].champ = true;
      table.update(view);
      const g = view.game;
      if ((g.phase === 'play' || g.phase === 'lastTurn') && g.order[g.turnIndex] === view.myId) {
        turnAlert(`${view.code}:${g.gid}:${g.round}:${g.turnStartedAt}`, `It’s your move in room ${view.code}.`);
      } else clearAlert();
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
$('btn-rejoin').onclick = () => withBusy($('btn-rejoin'), async () => {
  try { await enterRoom(await joinRoom(savedRoom(), localStorage.getItem('kings_name'), { avatar: prefs.avatar })); }
  catch (err) { forgetRoom(); renderHome(); throw err; }
});
$('btn-create').onclick = () => {
  const name = friendName();
  if (name) {
    withBusy($('btn-create'), async () => enterRoom(await createRoom(name, {
      ...roomSettings(),
    }, { avatar: prefs.avatar })));
  }
};
$('btn-join').onclick = () => {
  const code = $('friend-code').value.trim();
  if (!code) { toast('Enter the room code'); $('friend-code').focus(); return; }
  const name = friendName();
  if (name) withBusy($('btn-join'), async () => enterRoom(await joinRoom(code, name, { avatar: prefs.avatar })));
};

function renderLobby({ code, room, myId, isHost, canRename }) {
  if (current !== 'screen-lobby') { table.reset(); go('screen-lobby', { remember: false }); }
  const settings = room.settings;
  followChampion(room.club);
  applyLook(settings.theme, settings.cardBack);
  $('lobby-code').textContent = code;
  const ids = presentPlayers(room);
  if (ids.length > lobbyCount && lobbyCount) play('coin');
  lobbyCount = ids.length;
  $('lobby-players').replaceChildren(...ids.map((pid, i) => {
    const li = document.createElement('li');
    const name = nameOf(room, pid);
    const icon = room.players[pid].avatar;
    li.append(avatarEl({ name, hue: (room.order.indexOf(pid) * 67 + 20) % 360, icon: icon && icon !== 'guest' ? avatarIcon(icon) : '', champ: pid === champId }));
    const label = document.createElement('span');
    label.textContent = pid === myId ? `${name} (you)` : name;
    li.append(label);
    if (pid === room.hostId) li.insertAdjacentHTML('beforeend', '<em>Host</em>');
    if (canRename) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'rename';
      edit.textContent = '✎';
      edit.setAttribute('aria-label', `Rename ${name}`);
      edit.onclick = () => renamePlayer({ pid, name });
      li.append(edit);
    }
    return li;
  }));
  show($('lobby-host-settings'), isHost);
  show($('lobby-wait'), !isHost);
  if (!isHost) return;
  const set = (patch) => session.setSettings(patch).catch((err) => toast(err.message));
  segmented($('lobby-mode'), MODE_OPTIONS, settings.mode || 'classic', (id) => {
    const mode = modeOf(id);
    set({ mode: id, ...(mode.layout && { layout: mode.layout }), ...(mode.timer && { turnSeconds: mode.timer }) });
  });
  segmented($('lobby-layout'), LAYOUTS, settings.layout, (layout) => set({ layout }));
  segmented($('lobby-timer'), ONLINE_TIMERS, settings.turnSeconds ?? 30, (turnSeconds) => {
    set({ turnSeconds });
    if (turnSeconds === ALL_DAY && notifySupported() && !notifyOn()) toast('Turn on “Tell me when it’s my turn” in Settings');
  });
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
  clearAlert();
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
  const daily = session?.kind === 'daily';
  const actions = [['Back to the table', 'btn-gold'], ['How to play', 'btn-glass', () => go('screen-howto')], ['Settings', 'btn-glass', () => go('screen-settings')]];
  if (online) {
    actions.push(['Invite link', 'btn-glass', share]);
    if (session.canRename) {
      actions.push(['Rename a player', 'btn-glass', () => modal('Rename a player', '', [
        ...session.players().map((p) => [p.mine ? `${p.name} (you)` : p.name, 'btn-glass', () => renamePlayer(p)]),
        ['Cancel', 'btn-link'],
      ])]);
    }
    if (session.allDay) {
      actions.push(['Come back later', 'btn-glass', () => { endSession(); applyLook(); go('screen-home', { remember: false }); }]);
    }
    actions.push(['Leave game', 'btn-link', () => modal('Leave this game?', 'Your seat will be played automatically.', [
      ['Leave', 'btn-gold', leaveGame], ['Stay', 'btn-link'],
    ])]);
  } else {
    actions.push(['Save and exit', 'btn-glass', leaveGame]);
    actions.push(['Abandon game', 'btn-link', () => (daily
      ? modal('Abandon the Daily Deal?', 'You only get one try a day.', [['Abandon', 'btn-gold', () => { session?.quit(); leaveGame(); }], ['Keep playing', 'btn-link']])
      : (session?.quit(), leaveGame()))]);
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
  $('set-notify').checked = notifyOn();
  $('set-notify').disabled = !notifySupported();
  $('set-avatars').replaceChildren(...AVATARS.map((av) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pick ${av.id === prefs.avatar ? 'on' : ''}`;
    b.textContent = av.icon;
    b.setAttribute('aria-label', av.name);
    gate(b, av, () => { prefs.avatar = av.id; savePrefs(); renderSettings(); });
    return b;
  }));
  segmented($('set-effects'), EFFECTS.map((e) => [e.id, isUnlocked(e) ? e.name : `🔒 ${e.name}`]), prefs.effect, (id) => {
    const effect = effectById(id);
    if (!isUnlocked(effect)) { toast(`Locked: ${lockText(effect)}`); return; }
    prefs.effect = id;
    savePrefs();
    renderSettings();
  });
}
$('set-notify').onchange = async (e) => {
  const on = await setNotify(e.target.checked);
  if (e.target.checked && !on) toast('Your browser is blocking notifications for this site');
  e.target.checked = on;
};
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
    ${nextRewards(4).length ? `<h3>Next rewards</h3><ul class="history">${nextRewards(4).map((r) => `<li><span>🎁 ${r.kind}: ${r.name}</span><b>${lockText(r)}</b></li>`).join('')}</ul>` : ''}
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
    // The browser may still hold old copies for a few minutes: fetch them again.
    const files = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin) && !u.includes('?t='));
    await Promise.all([location.pathname, ...files].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
    for (const r of (await navigator.serviceWorker?.getRegistrations()) || []) await r.unregister();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch { /* best effort */ }
  const url = new URL(location.href);
  // An invite link must survive an update that happens as the app opens.
  if (performance.now() < 15000) {
    for (const [key, value] of new URLSearchParams(launchSearch)) url.searchParams.set(key, value);
  }
  url.searchParams.set('fresh', Date.now().toString(36));
  location.replace(url.toString());
  setTimeout(() => { location.href = url.toString(); }, 1200);
  setTimeout(() => location.reload(), 2600);
}
async function newerVersion() {
  try {
    const text = await (await fetch(`version.js?t=${Date.now()}`, { cache: 'no-store' })).text();
    const found = text.match(/APP_VERSION\s*=\s*'([^']+)'/);
    return !!found && found[1] !== APP_VERSION && found[1];
  } catch { return null; }
}

// An older app updates itself. It only waits while a game is being played, and
// then shows the banner until the player is back at the menus or in a lobby.
let pendingVersion = null;
function applyUpdate() {
  if (!pendingVersion) return;
  let tried = null;
  try { tried = JSON.parse(sessionStorage.getItem('kings_update')); } catch { /* none yet */ }
  // If reloading didn't bring the new version, don't go round in circles.
  const stuck = tried?.version === pendingVersion && Date.now() - tried.at < 10 * 60 * 1000;
  if (stuck || (session && current !== 'screen-lobby')) { show($('update-banner')); return; }
  sessionStorage.setItem('kings_update', JSON.stringify({ version: pendingVersion, at: Date.now() }));
  pendingVersion = null;
  toast('Updating to the new version…');
  hardRefresh();
}
const checkVersion = async () => {
  const newer = await newerVersion();
  if (newer) { pendingVersion = newer; applyUpdate(); }
};
checkVersion();
setInterval(checkVersion, 2 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
$('update-refresh').onclick = () => { toast('Updating…'); hardRefresh(); };
$('btn-refresh').onclick = async () => {
  const newer = await newerVersion();
  if (newer) { toast('Updating…'); hardRefresh(); }
  else toast(newer === null ? 'You appear to be offline' : 'You’re on the latest version');
};
$('version-label').textContent = $('version-tag').textContent = `v${APP_VERSION}`;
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
  const invitedTable = params.get('table')?.toUpperCase();
  const saved = savedRoom();
  const name = localStorage.getItem('kings_name');
  if (invited || invitedTable) history.replaceState(null, '', location.pathname);
  if (invitedTable) {
    $('friend-name').value = name || '';
    $('club-join').value = invitedTable;
    go('screen-friends');
    return;
  }
  if (name && saved && (!invited || invited === saved)) {
    // Rejoin the room you were in (joinRoom refuses if you're no longer part of it).
    joinRoom(saved, name, { avatar: prefs.avatar }).then(enterRoom).catch(() => { forgetRoom(); if (invited) showInvite(invited); });
  } else if (invited) showInvite(invited);

  function showInvite(code) {
    $('friend-name').value = name || '';
    $('friend-code').value = code;
    go('screen-friends');
  }
})();
