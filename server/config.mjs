import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { existsSync } from 'node:fs';

export function workspaceRoot() {
  if (process.env.MAKERHUB_DATA_DIR) return resolve(process.env.MAKERHUB_DATA_DIR);
  if (existsSync('.data/makerhub.sqlite')) return resolve('.data');
  const local = process.platform === 'darwin' ? join(homedir(),'Library','Application Support') : join(homedir(),'.local','share');
  return join(process.env.XDG_DATA_HOME || local,'MakerHub');
}

export function listenConfig() {
  const host = process.env.MAKERHUB_HOST || '127.0.0.1';
  const port = Number(process.env.MAKERHUB_PORT ?? '4178');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a port between 1024 and 65535.');
  const configuredOrigin = process.env.MAKERHUB_ORIGIN;
  if (host !== '127.0.0.1' && !configuredOrigin) throw new Error('A non-loopback bind requires an explicit MAKERHUB_ORIGIN.');
  const trustProxy = process.env.MAKERHUB_TRUST_PROXY === 'true';
  if (trustProxy && host !== '127.0.0.1') throw new Error('Trust a web server in front only when MakerHub listens on 127.0.0.1.');
  return { host, port, trustProxy, origin: configuredOrigin || 'http://127.0.0.1:' + port };
}
