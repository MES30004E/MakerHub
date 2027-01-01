import { isIP, isIPv6 } from 'node:net';
import { HttpError } from './domain.mjs';

const maxVisitors = 10_000;
const maxMistakes = 5;
const lockTime = 15 * 60_000;

function plainAddress(value) {
  const address = String(value ?? '').trim().split('%')[0].toLowerCase();
  return /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)?.[1] ?? address;
}

// Identifies a visitor for limits. Behind a web server on this computer, the last forwarded entry is the one
// that server added. A home or phone usually holds a whole IPv6 /64, so it counts as one visitor.
export function clientKey(req,trustProxy) {
  let address = plainAddress(req.socket.remoteAddress);
  if (trustProxy && ['127.0.0.1','::1'].includes(address)) {
    const forwarded = plainAddress(String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1));
    if (isIP(forwarded)) address = forwarded;
  }
  if (!isIPv6(address) || address === '::1') return address;
  const [left,right] = address.split('::').map(part => part ? part.split(':') : []);
  const groups = right ? [...left,...Array(Math.max(0,8 - left.length - right.length)).fill('0'),...right] : left;
  return groups.slice(0,4).map(group => parseInt(group,16).toString(16)).join(':') + '::/64';
}

// Forgets the oldest entry when full, so many addresses cannot shut everyone else out.
export function remember(entries,key,value) {
  entries.delete(key);
  if (entries.size >= maxVisitors) entries.delete(entries.keys().next().value);
  entries.set(key,value);
}

export function requestLimit() {
  const buckets = new Map();
  return (key,limit) => {
    const now = Date.now();
    const stored = buckets.get(key);
    if (stored?.end > now) {
      if (stored.count >= limit) throw new HttpError(429,'Request limit reached. Try again in a minute.');
      stored.count += 1;
    } else remember(buckets,key,{ end:now + 60_000,count:1 });
  };
}

export function signInLock(clock = Date.now,mistake = 'passwords') {
  const mistakes = new Map();
  const current = key => {
    const entry = mistakes.get(key);
    return entry?.end > clock() ? entry : undefined;
  };
  return {
    check(key) {
      const entry = current(key);
      if (!entry || entry.count < maxMistakes) return;
      const wait = Math.ceil((entry.end - clock()) / 1000);
      const minutes = Math.ceil(wait / 60);
      const error = new HttpError(429,'Too many wrong ' + mistake + '. Try again in ' + minutes + (minutes === 1 ? ' minute.' : ' minutes.'));
      error.retryAfter = wait;
      throw error;
    },
    failed(key) {
      const entry = current(key);
      if (entry) entry.count += 1;
      else remember(mistakes,key,{ end:clock() + lockTime,count:1 });
    },
    passed(key) { mistakes.delete(key); },
  };
}

/** Limits requests that are still arriving: a few for each visitor, and none that has stopped moving. */
export function arrivingRequests(patience,places = 10) {
  const held = new Map(),timers = new WeakMap();
  return {
    begin(req,visitor) {
      if (!Number(req.headers['content-length']) && !req.headers['transfer-encoding']) return true;
      const count = held.get(visitor) ?? 0;
      if (count >= places) return false;
      held.set(visitor,count + 1);
      let counted = true;
      const release = () => {
        if (!counted) return;
        counted = false;
        const left = held.get(visitor) - 1;
        if (left) held.set(visitor,left);
        else held.delete(visitor);
      };
      const timer = setTimeout(() => { if (!req.complete) req.socket.destroy(); },patience).unref();
      timers.set(req,timer);
      req.once('end',() => { clearTimeout(timer);release(); }).once('close',release);
      return true;
    },
    // Only uploads call this, so a small form cannot be stretched out.
    moved(req) { timers.get(req)?.refresh(); },
  };
}
