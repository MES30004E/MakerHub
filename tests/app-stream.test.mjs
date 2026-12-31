import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const password = 'Synthetic-workshop-password';

function fixture(t, programs) {
  const root = mkdtempSync(join(tmpdir(), 'makerhub-apps-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const [name, body] of Object.entries(programs)) {
    writeFileSync(join(bin, name), '#!/bin/bash\n' + body + '\n', { mode: 0o755 });
  }
  const run = (script, args, { input = '', ...extraEnv } = {}) => {
    const result = spawnSync('bash', [script, ...args], {
      cwd: root,
      input,
      encoding: 'utf8',
      timeout: 5000,
      env: { ...process.env, PATH: bin + ':' + process.env.PATH, FIXTURE: root, ...extraEnv },
    });
    if (result.error) throw result.error;
    return { status: result.status, output: result.stdout + result.stderr };
  };
  return { root, run };
}

function server(t) {
  const { root, run } = fixture(t, {
    id: 'echo 0',
    chown: 'exit 0',
    sleep: 'exit 0',
    curl: 'printf "%s" "${HTTP_STATUS:-401}"',
    docker: `printf '%s\n' "$*" >> "$FIXTURE/docker.log"
      case $1 in
        ps)
          case "$*" in
            *"name=^/makerhub-freecad$"*"label=org.makerhub.workshop-app=freecad"*)
              if [ -e "$FIXTURE/managed" ]; then echo demo-id; fi ;;
          esac ;;
        version) echo "\${ENGINE_VERSION:-28.0.0}" ;;
        info) echo "\${DOCKER_PLATFORM:-linux/x86_64}" ;;
        run) touch "$FIXTURE/managed"; echo demo-id ;;
        port) echo "\${PUBLISHED_BINDING:-127.0.0.1:4242}" ;;
        container) test -e "$FIXTURE/managed" ;;
        stop) rm -f "$FIXTURE/managed" ;;
      esac`,
  });
  const script = join(root, 'app-server.sh');
  writeFileSync(script, readFileSync('deploy/app-server.sh', 'utf8').replaceAll(
    '/etc/makerhub-apps', join(root, 'private'),
  ).replaceAll('/opt/makerhub-apps', join(root, 'files')));
  return {
    root,
    run: (action, options, app = 'freecad') => run(script, [app, action, 'Asia/Singapore'], options),
    log: () => readFileSync(join(root, 'docker.log'), 'utf8'),
  };
}

test('desktop opens on loopback, uses a password file, shares only the exchange folder and stops at session end', t => {
  const { root, run, log } = server(t);
  const result = run('open', { input: password + '\n\n' });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /FreeCAD is ready at https:\/\/127\.0\.0\.1:4242\//);
  assert.match(result.output, /FreeCAD stopped/);
  const launches = log();
  assert.match(launches, /--publish 127\.0\.0\.1:4242:3001\/tcp/);
  assert.match(launches, /--env FILE__PASSWORD=\/run\/secrets\/stream-password/);
  assert.match(launches, /dst=\/run\/secrets\/stream-password,readonly/);
  assert.match(launches, /--env HARDEN_DESKTOP=true --env SELKIES_ENABLE_SHARING=false/);
  assert.match(launches, /SELKIES_FILE_MANAGER_PATH=\/config\/shared/);
  assert.match(launches, /src=\S+\/files\/exchange,dst=\/config\/shared/);
  assert.match(launches, /ghcr\.io\/linuxserver\/freecad@sha256:[0-9a-f]{64}/);
  assert.doesNotMatch(launches + result.output, new RegExp(password));
  assert.doesNotMatch(launches, /--privileged|docker\.sock|--network host/);
  const secret = join(root, 'private', 'freecad.password');
  assert.equal(statSync(secret).mode & 0o777, 0o600);
  assert.equal(readFileSync(secret, 'utf8'), password + '\n');
  assert.equal(existsSync(join(root, 'managed')), false);
  assert.equal(run('open', { input: '\n' }).status, 0);
  assert.equal(readFileSync(secret, 'utf8'), password + '\n');
});

test('startup refuses old Docker and unsupported Bambu Studio platforms before writing a password', t => {
  const { root, run, log } = server(t);
  const old = run('open', { ENGINE_VERSION: '27.5.1' });
  assert.equal(old.status, 1);
  assert.match(old.output, /Docker Engine 28/);
  const arch = run('open', { DOCKER_PLATFORM: 'linux/aarch64' }, 'bambustudio');
  assert.equal(arch.status, 1);
  assert.match(arch.output, /Bambu Studio is unavailable/);
  assert.doesNotMatch(log(), /^run /m);
  assert.equal(existsSync(join(root, 'private')), false);
});

test('startup stops the desktop if the port is public or the password challenge is missing', t => {
  const { root, run, log } = server(t);
  for (const options of [{ PUBLISHED_BINDING: '0.0.0.0:4242' }, { HTTP_STATUS: '200' }]) {
    const result = run('open', { input: password + '\n', ...options });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /private port|requiring a password/);
    assert.doesNotMatch(result.output, /is ready/);
    assert.equal(existsSync(join(root, 'managed')), false);
  }
  assert.equal(log().match(/^stop --time 8 demo-id$/gm)?.length, 2);
});

test('status and stop address only the named MakerHub desktop and do not launch one', t => {
  const { root, run, log } = server(t);
  writeFileSync(join(root, 'managed'), '');
  assert.match(run('status').output, /FreeCAD is running/);
  assert.match(run('stop', {}, 'bambustudio').output, /Bambu Studio is stopped/);
  assert.equal(existsSync(join(root, 'managed')), true);
  assert.match(run('open').output, /already running/);
  assert.match(run('stop').output, /FreeCAD is stopped/);
  assert.match(run('status').output, /FreeCAD is stopped/);
  assert.doesNotMatch(log(), /^run /m);
  assert.equal(log().match(/^stop --time 8 demo-id$/gm)?.length, 1);
});

test('Mac launcher forwards only the chosen browser port and only for open', t => {
  const { root, run } = fixture(t, {
    ssh: `printf '%s\n' "$*" >> "$FIXTURE/ssh.log"
      case "$*" in
        *"mktemp -d"*) cat > "$FIXTURE/upload"; echo /tmp/makerhub-app.12345678/app.sh ;;
      esac`,
  });
  cpSync('deploy', join(root, 'deploy'), { recursive: true });
  mkdirSync(join(root, '.local'));
  writeFileSync(join(root, '.local', 'gs65.env'), 'MAKERHUB_SERVER=owner@test\nMAKERHUB_TIMEZONE=Asia/Singapore\n');
  assert.equal(run('deploy/gs65-apps.sh', ['bambustudio', 'open']).status, 0);
  assert.equal(run('deploy/gs65-apps.sh', ['freecad', 'status']).status, 0);
  const ssh = readFileSync(join(root, 'ssh.log'), 'utf8');
  assert.match(ssh, /-L 127\.0\.0\.1:4241:127\.0\.0\.1:4241.*'bambustudio' 'open'/);
  assert.match(ssh, /'freecad' 'status'/);
  assert.equal(ssh.match(/ -L /g)?.length, 1);
  assert.equal(readFileSync(join(root, 'upload'), 'utf8'), readFileSync('deploy/app-server.sh', 'utf8'));
});
