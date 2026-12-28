// "It's your turn" alerts for when Kings is in the background. These come from the
// open app itself: there is no server pushing to a closed one.
const KEY = 'kings_notify';
const TITLE = 'Kings';

export const notifySupported = () => 'Notification' in window;
export const notifyOn = () => notifySupported() && localStorage.getItem(KEY) === 'on' && Notification.permission === 'granted';

export async function setNotify(on) {
  if (on && notifySupported() && Notification.permission !== 'granted') await Notification.requestPermission();
  localStorage.setItem(KEY, on ? 'on' : 'off');
  return notifyOn();
}

let lastKey = '';
export async function turnAlert(key, body) {
  if (!document.hidden || key === lastKey) return;
  lastKey = key;
  document.title = '● Your turn · Kings';
  if (!notifyOn()) return;
  const options = { body, tag: 'kings-turn', renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification('Your turn', options);
    else new Notification('Your turn', options);
  } catch (err) { console.error(err); }
}

export function clearAlert() {
  lastKey = '';
  document.title = TITLE;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = TITLE; });
