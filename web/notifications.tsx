import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { api, errorText, post } from './api';
import { Feedback } from './ui';

type Overview = { key: string; devices: number };
const slot = 'makerhub-notifications';
const remembered = () => { try { return localStorage.getItem(slot); } catch { return null; } };
const remember = (username: string | null) => { try { if (username) localStorage.setItem(slot,username); else localStorage.removeItem(slot); } catch { /* The switch still works for this visit. */ } };
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// An iPhone or iPad only offers notifications to a site opened from its home screen.
const appleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const fromBase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),letter => letter.charCodeAt(0));

async function currentSubscription() {
  const registration = supported() ? await navigator.serviceWorker.getRegistration('/') : undefined;
  return registration?.pushManager.getSubscription() ?? null;
}

/** Signing in again gives this browser a new session, so the server needs to hear that its notifications belong to it. */
export function useNotificationSync(username: string,enabled: boolean,refresh: () => Promise<void>) {
  useEffect(() => {
    if (!enabled || remembered() !== username) return;
    let current = true;
    void (async () => {
      const subscription = await currentSubscription();
      if (current && subscription && Notification.permission === 'granted') await post('notifications',subscription.toJSON());
    })().catch(() => undefined);
    return () => { current = false; };
  },[username,enabled]);
  useEffect(() => {
    if (!enabled || !('serviceWorker' in navigator)) return;
    // The news is newer than the lists on screen, so they are loaded again.
    const follow = (event: MessageEvent<{ open?: string }>) => { if (event.data?.open?.startsWith('#')) { location.hash = event.data.open;void refresh(); } };
    navigator.serviceWorker.addEventListener('message',follow);
    return () => navigator.serviceWorker.removeEventListener('message',follow);
  },[enabled,refresh]);
}

async function turnOn(key: string,username: string) {
  if (await Notification.requestPermission() !== 'granted') return null;
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  // A subscription made for an older key is refused by the browser, so it is replaced.
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly:true,applicationServerKey:fromBase64(key) });
  const saved = await post<Overview>('notifications',subscription.toJSON());
  remember(username);
  return saved;
}

export function NotificationSettings({ username }: { username: string }) {
  const [overview,setOverview] = useState<Overview>();
  const [endpoint,setEndpoint] = useState<string>();
  const [blocked,setBlocked] = useState(() => supported() && Notification.permission === 'denied');
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<{ error?: string; message?: string }>({});
  useEffect(() => {
    let current = true;
    Promise.all([api<Overview>('notifications'),currentSubscription().catch(() => null)]).then(([next,subscription]) => {
      if (!current) return;
      setOverview(next);
      if (subscription && remembered() === username && Notification.permission === 'granted') setEndpoint(subscription.endpoint);
    }).catch(error => { if (current) setResult({ error:errorText(error) }); });
    return () => { current = false; };
  },[username]);
  async function run(task: () => Promise<string | undefined>) {
    setBusy(true);setResult({});
    try { setResult({ message:await task() }); }
    catch (error) { setResult({ error:errorText(error) }); }
    finally { setBusy(false); }
  }
  const others = (overview?.devices ?? 0) - (endpoint ? 1 : 0);
  return <section className="panel inset notification-settings" aria-labelledby="notifications-heading">
    <h2 id="notifications-heading"><BellRing size={19} />Notifications on this device</h2>
    <p>Hear about a new print request, a friend’s reply or an accepted price, even when MakerHub is closed.</p>
    <Feedback error={result.error}>{result.message}</Feedback>
    {!overview && !result.error && <p className="loading" role="status">Checking this device…</p>}
    {overview && (!supported() ? appleTouch()
      ? <div><p><strong>Add MakerHub to your home screen first.</strong></p>
        <ol><li>Open MakerHub in Safari and choose <strong>Share</strong>.</li><li>Choose <strong>Add to Home Screen</strong>.</li><li>Open MakerHub from its new icon, sign in, and come back to this page.</li></ol></div>
      : <p>This browser cannot show notifications from websites.</p>
      : blocked ? <p>Notifications from MakerHub are blocked on this device. Allow them in your browser’s settings for this site, then reload this page.</p>
        : endpoint ? <div className="inline-actions">
          <button className="button" disabled={busy} onClick={() => void run(async () => {
            await post('notifications/test',{ endpoint });
            return 'Sent. If it does not pop up, look in your notification list. A Focus or Do Not Disturb mode keeps it quiet, and so does recording or sharing the screen.';
          })}>Send a test</button>
          <button className="button" disabled={busy} onClick={() => void run(async () => {
            setOverview(await api<Overview>('notifications',{ method:'DELETE',data:{ endpoint } }));
            setEndpoint(undefined);remember(null);
            await (await currentSubscription())?.unsubscribe();
            return 'Notifications are off on this device.';
          })}>Turn off</button></div>
          : <button className="button primary" disabled={busy} onClick={() => void run(async () => {
            const saved = await turnOn(overview.key,username);
            if (!saved) { setBlocked(Notification.permission === 'denied');return undefined; }
            setOverview(saved);
            setEndpoint((await currentSubscription())?.endpoint);
            return 'Notifications are on for this device.';
          })}>Turn on notifications</button>)}
    {others > 0 && <p className="muted-text">Also on for {others} other {others === 1 ? 'device' : 'devices'}. Signing out of a device turns it off there.</p>}
    <p className="muted-text">They show who it is from and the name of the request. Message text and prices are left out, because others may see your lock screen.</p>
  </section>;
}
