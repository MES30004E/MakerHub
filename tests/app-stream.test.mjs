import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const password = 'Synthetic-workshop-"password\\with:$symbols';
const firstRun = password + '\n' + password + '\n\n';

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
    flock: 'test -z "${LOCK_BUSY:-}"',
    curl: `case " $* " in
      *" --config - "*)
        IFS= read -r supplied
        mounted=$(cat "$FIXTURE/stream-secret")
        if grep -q 'SELKIES_BASIC_AUTH_PASSWORD_FILE=/run/secrets/stream-password' "$FIXTURE/docker.log"; then
          saved=$(cat "$mounted")
          encoded=$(printf 'makerhub:%s' "$saved" | base64 | tr -d '\\n')
        else
          # The pinned s6 overlay supplies the complete FILE__ value, including the last newline.
          encoded=$({ printf 'makerhub:'; cat "$mounted"; } | base64 | tr -d '\\n')
        fi
        if [ "$supplied" = "header = \\"Authorization: Basic $encoded\\"" ]; then
          printf '%s' "\${AUTH_STATUS:-200}"
        else
          printf 401
        fi ;;
      *) printf '%s' "\${HTTP_STATUS:-401}" ;;
    esac`,
    docker: `printf '%s\n' "$*" >> "$FIXTURE/docker.log"
      case $1 in
        ps)
          case "$*" in
            *"name=^/makerhub-freecad$"*"label=org.makerhub.workshop-app=freecad"*)
              if [ -e "$FIXTURE/managed" ]; then echo demo-id; fi ;;
          esac ;;
        version) echo "\${ENGINE_VERSION:-28.0.0}" ;;
        info) echo "\${DOCKER_PLATFORM:-linux/x86_64}" ;;
        run)
          for arg; do
            case "$arg" in
              type=bind,src=*,dst=/run/secrets/stream-password,readonly)
                mounted=\${arg#type=bind,src=}
                printf '%s\n' "\${mounted%,dst=*}" > "$FIXTURE/stream-secret"
                ;;
            esac
          done
          touch "$FIXTURE/managed"
          echo demo-id ;;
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
  const result = run('open', { input: firstRun });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /FreeCAD is ready at https:\/\/127\.0\.0\.1:4242\//);
  assert.match(result.output, /FreeCAD stopped/);
  const launches = log();
  assert.match(launches, /--publish 127\.0\.0\.1:4242:3001\/tcp/);
  assert.match(launches, /--env SELKIES_BASIC_AUTH_PASSWORD_FILE=\/run\/secrets\/stream-password/);
  assert.match(launches, /src=\S+\/private\/freecad\.session\.\w+,dst=\/run\/secrets\/stream-password,readonly/);
  assert.doesNotMatch(launches, /--env FILE__PASSWORD=/);
  assert.match(launches, /--env HARDEN_DESKTOP=true --env SELKIES_ENABLE_SHARING=false/);
  assert.match(launches, /--env SELKIES_DESKTOP=false\|locked --env SELKIES_WM_MAXIMIZE=true\|locked/);
  assert.match(launches, /SELKIES_FILE_MANAGER_PATH=\/config\/shared/);
  assert.match(launches, /src=\S+\/files\/exchange,dst=\/config\/shared/);
  assert.match(launches, /ghcr\.io\/linuxserver\/freecad@sha256:[0-9a-f]{64}/);
  assert.equal((launches + result.output).includes(password), false);
  assert.equal(result.output.includes(Buffer.from('makerhub:' + password).toString('base64')), false);
  assert.doesNotMatch(launches, /--privileged|docker\.sock|--network host/);
  const secret = join(root, 'private', 'freecad.password');
  assert.equal(statSync(secret).mode & 0o777, 0o600);
  assert.equal(readFileSync(secret, 'utf8'), password + '\n');
  assert.equal(existsSync(join(root, 'managed')), false);
  assert.deepEqual(readdirSync(join(root, 'private')).sort(), ['freecad.lock', 'freecad.password']);
  assert.equal(run('open', { input: '\n' }).status, 0);
  assert.equal(readFileSync(secret, 'utf8'), password + '\n');
});

test('Bambu Studio keeps its standard window controls', t => {
  const { run, log } = server(t);
  const result = run('open', { input: firstRun, PUBLISHED_BINDING: '127.0.0.1:4241' }, 'bambustudio');
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Bambu Studio is ready/);
  assert.doesNotMatch(log(), /SELKIES_DESKTOP=|SELKIES_WM_MAXIMIZE=/);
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
  assert.equal(existsSync(join(root, 'private', 'freecad.password')), false);
});

test('startup stops the desktop if the port is public or the password challenge is missing', t => {
  const { root, run, log } = server(t);
  for (const options of [{ PUBLISHED_BINDING: '0.0.0.0:4242' }, { HTTP_STATUS: '200' }]) {
    const result = run('open', { input: firstRun, ...options });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /private port|requiring a password/);
    assert.doesNotMatch(result.output, /is ready/);
    assert.equal(existsSync(join(root, 'managed')), false);
    assert.deepEqual(readdirSync(join(root, 'private')).sort(), ['freecad.lock', 'freecad.password']);
  }
  assert.equal(log().match(/^stop --time 8 demo-id$/gm)?.length, 2);
});

test('startup confirms the saved credentials work and shuts down when Selkies rejects them', t => {
  const { root, run, log } = server(t);
  const result = run('open', { input: firstRun, AUTH_STATUS: '401' });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FreeCAD did not accept the saved browser credentials \(HTTP 401\)/);
  assert.doesNotMatch(result.output, /is ready/);
  assert.equal(existsSync(join(root, 'managed')), false);
  assert.deepEqual(readdirSync(join(root, 'private')).sort(), ['freecad.lock', 'freecad.password']);
  assert.match(log(), /^stop --time 8 demo-id$/m);
});

test('password replaces only a stopped desktop password and requires matching entries', t => {
  const { root, run, log } = server(t);
  const secret = join(root, 'private', 'freecad.password');
  const locked = run('password', { LOCK_BUSY: '1', input: firstRun });
  assert.equal(locked.status, 1);
  assert.match(locked.output, /current FreeCAD launcher/);
  assert.equal(run('password', { input: firstRun }).status, 0);
  const newPassword = 'Different-synthetic-password';
  const mismatch = run('password', { input: newPassword + '\n' + password + '\n' });
  assert.match(mismatch.output, /did not match/);
  assert.equal(readFileSync(secret, 'utf8'), password + '\n');
  const input = newPassword + '\n' + newPassword + '\n';
  writeFileSync(join(root, 'managed'), '');
  assert.match(run('password', { input }).output, /already running/);
  assert.equal(readFileSync(secret, 'utf8'), password + '\n');
  run('stop');
  const rotated = run('password', { input });
  assert.equal(rotated.status, 0, rotated.output);
  assert.equal(readFileSync(secret, 'utf8'), newPassword + '\n');
  assert.equal(statSync(secret).mode & 0o777, 0o600);
  assert.doesNotMatch(log(), /^run /m);
  assert.equal(run('open', { input: '\n' }).status, 0);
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
  assert.equal(run('deploy/gs65-apps.sh', ['freecad', 'password']).status, 0);
  const ssh = readFileSync(join(root, 'ssh.log'), 'utf8');
  assert.match(ssh, /-L 127\.0\.0\.1:4241:127\.0\.0\.1:4241.*'bambustudio' 'open'/);
  assert.match(ssh, /'freecad' 'status'/);
  assert.match(ssh, /'freecad' 'password'/);
  assert.equal(ssh.match(/ -L /g)?.length, 1);
  assert.equal(readFileSync(join(root, 'upload'), 'utf8'), readFileSync('deploy/app-server.sh', 'utf8'));
});
