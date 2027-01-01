import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BellRing } from 'lucide-react';
import { api, errorText, post } from './api';
import { Feedback } from './ui';

type State = { key: string | null; devices?: number; on?: boolean };
/** Who the notifications are for. The owner and a friend can share one browser, so each keeps its own note of being on. */
type Service = {
  slot: string; id: string;
  state: () => Promise<State>; save: (subscription: PushSubscriptionJSON) => Promise<State>; remove: (endpoint: string) => Promise<State>; test: (endpoint: string) => Promise<unknown>;
};

const prefix = 'makerhub-notifications';
const read = (slot: string) => { try { return localStorage.getItem(slot); } catch { return null; } };
const write = (slot: string,value: string | null) => { try { if (value) localStorage.setItem(slot,value); else localStorage.removeItem(slot); } catch { /* The switch still works for this visit. */ } };
const usedElsewhere = (slot: string) => { try { return Object.keys(localStorage).some(name => name.startsWith(prefix) && name !== slot); } catch { return true; } };
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// An iPhone or iPad only offers notifications to a site opened from its home screen.
const appleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const fromBase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),letter => letter.charCodeAt(0));

const accountService = (username: string): Service => ({
  slot:prefix,id:username,
  state:() => api<State>('notifications'),save:subscription => post<State>('notifications',subscription),
  remove:endpoint => api<State>('notifications',{ method:'DELETE',data:{ endpoint } }),test:endpoint => post('notifications/test',{ endpoint }),
});
const guestSlot = () => prefix + '-guest:' + (new URLSearchParams(location.search).get('workspace') ?? 'personal');
const guestService = (guestKey: string): Service => {
  const send = (step: string,data: unknown = {}) => api<State>('guest/notifications' + step,{ method:'POST',guestKey,data });
  return { slot:guestSlot(),id:'on',state:() => api<State>('guest/notifications',{ guestKey }),save:subscription => send('',subscription),remove:() => send('-off'),test:() => send('-test') };
};

async function currentSubscription() {
  const registration = supported() ? await navigator.serviceWorker.getRegistration('/') : undefined;
  return registration?.pushManager.getSubscription() ?? null;
}

// The browser has one subscription for the whole site, so it only ends when neither side needs it.
async function release(slot: string) {
  write(slot,null);
  if (!usedElsewhere(slot)) await (await currentSubscription())?.unsubscribe();
}
export const releaseGuestNotifications = () => release(guestSlot()).catch(() => undefined);

/** Runs when someone chooses a notification while MakerHub is already open. */
export function useNotificationOpened(opened: (hash: string) => void) {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const follow = (event: MessageEvent<{ open?: string }>) => { if (event.data?.open?.startsWith('#')) opened(event.data.open); };
    navigator.serviceWorker.addEventListener('message',follow);
    return () => navigator.serviceWorker.removeEventListener('message',follow);
  },[opened]);
}

/** Signing in again gives this browser a new session, so the server needs to hear that its notifications belong to it. */
export function useNotificationSync(username: string,enabled: boolean,refresh: () => Promise<void>) {
  useEffect(() => {
    if (!enabled || read(prefix) !== username) return;
    let current = true;
    void (async () => {
      const subscription = await currentSubscription();
      if (current && subscription && Notification.permission === 'granted') await post('notifications',subscription.toJSON());
    })().catch(() => undefined);
    return () => { current = false; };
  },[username,enabled]);
  // The news is newer than the lists on screen, so they are loaded again.
  useNotificationOpened(useCallback(hash => { location.hash = hash;void refresh(); },[refresh]));
}

async function subscribe(key: string) {
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const wanted = fromBase64(key);
  const existing = await pushManager.getSubscription();
  const made = existing?.options.applicationServerKey;
  if (existing && made && new Uint8Array(made).join() === wanted.join()) return existing;
  // A subscription made for an older key cannot be reused.
  await existing?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly:true,applicationServerKey:wanted });
}

function useSwitch(service: Service) {
  const [state,setState] = useState<State>();
  const [endpoint,setEndpoint] = useState<string>();
  const [blocked,setBlocked] = useState(() => supported() && Notification.permission === 'denied');
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<{ error?: string; message?: string }>({});
  useEffect(() => {
    let current = true;
    Promise.all([service.state(),currentSubscription().catch(() => null)]).then(([next,subscription]) => {
      if (!current) return;
      setState(next);
      if (subscription && read(service.slot) === service.id && next.on !== false && Notification.permission === 'granted') setEndpoint(subscription.endpoint);
    }).catch(error => { if (current) setResult({ error:errorText(error) }); });
    return () => { current = false; };
  },[service]);
  async function run(task: () => Promise<string | undefined>) {
    setBusy(true);setResult({});
    try { setResult({ message:await task() }); }
    catch (error) { setResult({ error:errorText(error) }); }
    finally { setBusy(false); }
  }
  return {
    state,endpoint,blocked,busy,result,
    turnOn:() => void run(async () => {
      if (!state?.key) return undefined;
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { setBlocked(permission === 'denied');return undefined; }
      const subscription = await subscribe(state.key);
      setState(await service.save(subscription.toJSON()));
      write(service.slot,service.id);
      setEndpoint(subscription.endpoint);
      return 'Notifications are on for this device.';
    }),
    turnOff:() => void run(async () => {
      if (!endpoint) return undefined;
      setState(await service.remove(endpoint));
      setEndpoint(undefined);
      await release(service.slot);
      return 'Notifications are off on this device.';
    }),
    test:() => void run(async () => {
      if (!endpoint) return undefined;
      await service.test(endpoint);
      return 'Sent. If it does not pop up, look in your notification list. A Focus or Do Not Disturb mode keeps it quiet, and so does recording or sharing the screen.';
    }),
  };
}

function Controls({ control }: { control: ReturnType<typeof useSwitch> }) {
  return control.endpoint ? <div className="inline-actions"><button className="button" disabled={control.busy} onClick={control.test}>Send a test</button>
    <button className="button" disabled={control.busy} onClick={control.turnOff}>Turn off</button></div>
    : <button className="button primary" disabled={control.busy} onClick={control.turnOn}>Turn on notifications</button>;
}

const blockedText = 'Notifications from MakerHub are blocked on this device. Allow them in your browser’s settings for this site, then reload this page.';

export function NotificationSettings({ username }: { username: string }) {
  const control = useSwitch(useMemo(() => accountService(username),[username]));
  const { state,endpoint,blocked,result } = control;
  const others = (state?.devices ?? 0) - (endpoint ? 1 : 0);
  return <section className="panel inset notification-settings" aria-labelledby="notifications-heading">
    <h2 id="notifications-heading"><BellRing size={19} />Notifications on this device</h2>
    <p>Hear about a new print request, a friend’s reply or an accepted price, even when MakerHub is closed.</p>
    <Feedback error={result.error}>{result.message}</Feedback>
    {!state && !result.error && <p className="loading" role="status">Checking this device…</p>}
    {state && (!supported() ? appleTouch()
      ? <div><p><strong>Add MakerHub to your home screen first.</strong></p>
        <ol><li>Open MakerHub in Safari and choose <strong>Share</strong>.</li><li>Choose <strong>Add to Home Screen</strong>.</li><li>Open MakerHub from its new icon, sign in, and come back to this page.</li></ol></div>
      : <p>This browser cannot show notifications from websites.</p>
      : blocked ? <p>{blockedText}</p> : <Controls control={control} />)}
    {others > 0 && <p className="muted-text">Also on for {others} other {others === 1 ? 'device' : 'devices'}. Signing out of a device turns it off there.</p>}
    <p className="muted-text">They show who it is from and the name of the request. Message text and prices are left out, because others may see your lock screen.</p>
  </section>;
}

function FriendSwitch({ service,brief,home }: { service: Service; brief?: boolean; home?: ReactNode }) {
  const control = useSwitch(service);
  const { state,endpoint,blocked,result } = control;
  // Most people need this once, so it says nothing when it cannot help.
  if (!state?.key || (!supported() && (brief || !appleTouch() || !home)) || (brief && (blocked || (endpoint && !result.message)))) return null;
  return <section className="friend-alerts" aria-label="Notifications">
    <BellRing size={20} />
    <div><strong>{endpoint ? 'You will hear when there is news' : 'Hear when there is news'}</strong>
      {!supported() ? home : <p>{blocked ? blockedText : 'Be told here when the workshop has a question, sends a price or finishes your print.'}</p>}
      <Feedback error={result.error}>{result.message}</Feedback></div>
    {supported() && !blocked && <Controls control={control} />}
  </section>;
}

export function AccountAlerts({ username }: { username: string }) {
  return <FriendSwitch service={useMemo(() => accountService(username),[username])} />;
}

/** For a friend without an account. `brief` offers it once, on the page for a single request. */
export function GuestAlerts({ deviceKey,brief,hasPin }: { deviceKey: string; brief?: boolean; hasPin?: boolean }) {
  return <FriendSwitch service={useMemo(() => guestService(deviceKey),[deviceKey])} brief={brief} home={<>
    <p>On an iPhone or iPad this works from your home screen.</p>
    <ol>{!hasPin && <li>Choose a PIN above. You need it to open your list from the new icon.</li>}<li>In Safari, choose <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</li>
      <li>Open the new icon, enter your username and PIN, and turn notifications on there.</li></ol></>} />;
}
