// Native bridge for the iOS/Android apps. Bundled by tools/build-www.mjs into www/native.js
// (the website never loads it). app.js only talks to window.BarnNative.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { FirebaseMessaging } from '@capacitor-firebase/messaging';

const SCHEME = 'org.thejesusbarn.app';
const isNative = Capacitor.isNativePlatform();
let registered = null;          // resolves once Firebase has registered this phone
let onRoute = () => {};

async function ensureRegistered() {
  if (Capacitor.getPlatform() === 'android') {
    await FirebaseMessaging.createChannel({ id: 'barn', name: 'Barn updates', description: 'Gatherings, needs and news', importance: 4, visibility: 1 }).catch(() => {});
  }
  if (!registered) {
    registered = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Could not reach the notification service. Try again in a minute.')), 20000);
      FirebaseMessaging.addListener('registered', () => { clearTimeout(t); resolve(); });
      FirebaseMessaging.register().catch(e => { clearTimeout(t); reject(e); });
    }).catch(e => { registered = null; throw e; });
  }
  return registered;
}

window.BarnNative = {
  isNative,
  platform: Capacitor.getPlatform(),       // 'ios' | 'android'
  authRedirect: `${SCHEME}://auth`,

  // Web pages (privacy policy, website, Google/Apple sign-in) open in an in-app browser sheet.
  openUrl: url => Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#0A0A0A' }),

  // Google/Apple send the member back to org.thejesusbarn.app://auth?code=…
  onAuthReturn(cb) {
    const handle = url => { if (url && url.startsWith(`${SCHEME}://auth`)) { Browser.close().catch(() => {}); cb(url); } };
    App.addListener('appUrlOpen', e => handle(e.url));
    App.getLaunchUrl().then(r => handle(r?.url)).catch(() => {});
  },

  push: {
    // 'granted' | 'denied' | 'prompt'
    async status() {
      const r = await FirebaseMessaging.checkPermissions();
      return r.receive === 'granted' ? 'granted' : r.receive === 'denied' ? 'denied' : 'prompt';
    },
    async enable() {
      const r = await FirebaseMessaging.requestPermissions();
      if (r.receive !== 'granted') return false;
      await ensureRegistered();
      return true;
    },
    // Call at every start while notifications are on: re-registers and re-applies topics.
    async sync(topics) {
      if ((await this.status()) !== 'granted') return false;
      await ensureRegistered();
      for (const [topic, on] of Object.entries(topics)) {
        await (on ? FirebaseMessaging.subscribeToTopic({ topic }) : FirebaseMessaging.unsubscribeFromTopic({ topic })).catch(() => {});
      }
      return true;
    },
    onTap(cb) { onRoute = cb; },
  },
};

if (isNative) {
  // Tapping a notification opens the screen it points to (data.route, e.g. "#/events")
  FirebaseMessaging.addListener('notificationActionPerformed', e => {
    const route = e?.notification?.data?.route;
    if (typeof route === 'string' && route.startsWith('#/')) onRoute(route);
  });
  // Android back button: close a sheet / go back, and leave the app from Home
  App.addListener('backButton', ({ canGoBack }) => {
    if (document.querySelector('.scrim')) { document.dispatchEvent(new CustomEvent('barn:back')); return; }
    if (canGoBack && !/^#\/?(home)?$/.test(location.hash)) history.back(); else App.minimizeApp();
  });
}
