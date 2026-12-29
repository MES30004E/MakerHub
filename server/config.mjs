import { resolve } from 'node:path';

export function workspaceRoot() {
  return resolve(process.env.MAKERHUB_DATA_DIR || '.data');
}

export function listenConfig() {
  const host = process.env.MAKERHUB_HOST || '127.0.0.1';
  const port = Number(process.env.MAKERHUB_PORT ?? '4178');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a port between 1024 and 65535.');
  const configuredOrigin = process.env.MAKERHUB_ORIGIN;
  if (host !== '127.0.0.1' && !configuredOrigin) throw new Error('A non-loopback bind requires an explicit MAKERHUB_ORIGIN.');
  return { host, port, origin: configuredOrigin || 'http://127.0.0.1:' + port };
}
