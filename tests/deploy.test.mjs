import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, closeSync, cpSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const site = 'workshop-test.duckdns.org';
const shared = '{\n\tadmin off\n}\nhttps://other-test.duckdns.org {\n\tfile_server\n}\n';
const line = 'import /data/sites/*.caddy\n';
const token = '00000000-1111-2222-3333-444444444444';

const freePort = () => new Promise(resolve => { const probe = createServer().listen(0,'127.0.0.1',() => { const { port } = probe.address();probe.close(() => resolve(port)); }); });

// Stand-ins for the server's programs. They keep their state in the folder named by T.
const programs = {
    sudo:'case $1 in -v|-k) exit 0 ;; esac; exec "$@"',
    chown:'exit 0',sleep:'exit 0',getent:'exit 2',ss:'exit 0',
    ufw:'echo "Status: active"',
    journalctl:'echo "job message"',systemctl:'case "$*" in "start makerhub-duckdns.service") [ -z "${FAIL_ADDRESS:-}" ] && echo 2001:db8::1 > $T/var/lib/makerhub/address ;; esac',
    docker:`echo "$*" >> $T/docker.log
case "$1" in
  ps) name=$(echo "$*" | sed 's/.*\\^\\(.*\\)\\$.*/\\1/'); [ -e "$T/running/$name" ] && echo id; exit 0 ;;
  volume) echo $T/volume ;;
  inspect) echo caddy:test ;;
  logs) echo "container message" ;;
  build) [ -z "\${FAIL_BUILD:-}" ] ;;
  stop) rm -f "$T/running/$2" ;;
  rm) rm -f "$T/running/$3" ;;
  run) case "$*" in
    *"caddy validate"*) [ -z "\${FAIL_VALIDATE:-}" ] ;;
    *"account owner owner"*) mkdir -p $T/opt/makerhub/store/data; echo first > $T/opt/makerhub/store/data/makerhub.sqlite; echo "Generated password synthetic" ;;
    *" backup /store"*) for last; do :; done; mkdir -p "$T/opt/makerhub$last"; cp $T/opt/makerhub/store/data/makerhub.sqlite "$T/opt/makerhub$last/" ;;
    *" restore /store"*) mkdir $T/opt/makerhub/store/data; cp $T/opt/makerhub/store/backups/before-*/makerhub.sqlite $T/opt/makerhub/store/data/ ;;
    *"--name makerhub"*) for last; do :; done; echo "$last" > $T/running/makerhub; [ "$last" = "\${FAIL_VERSION:-}" ] && echo changed > $T/opt/makerhub/store/data/makerhub.sqlite; exit 0 ;;
  esac ;;
esac`,
    curl:`for url; do :; done
case "$url" in
  https://other-test*) if [ -n "\${BREAK_OTHER:-}" ] && grep -q import $T/opt/loz-map/Caddyfile; then printf 502; else printf 200; fi; exit ;;
  https://freecad.*|https://bambu.*) if [ -z "\${FAIL_STREAM:-}" ]; then printf 401; else printf 000; fi; exit ;;
  https://*) [ -z "\${FAIL_WEB:-}" ] || { printf 000; exit 7; } ;;
  *) [ "$(cat $T/running/makerhub 2>/dev/null)" != "\${FAIL_VERSION:-none}" ] || { printf 000; exit 7; } ;;
esac
case "$url" in */api/health|*/) printf 200 ;; *) printf "\${RECORDS:-401}" ;; esac`,
  };
const bin = mkdtempSync(join(tmpdir(),'makerhub-programs-'));
for (const [name,body] of Object.entries(programs)) { writeFileSync(join(bin,name),'#!/bin/bash\n' + body + '\n');chmodSync(join(bin,name),0o755); }
test.after(() => rmSync(bin,{ recursive:true,force:true }));

// Runs the real script with its folders moved into a temporary one and stand-ins for the server's programs.
function server(t) {
  const root = mkdtempSync(join(tmpdir(),'makerhub-deploy-'));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  const at = (...parts) => join(root,...parts);
  for (const folder of ['opt/loz-map','etc/loz-map','etc/systemd/system','usr/local/sbin','var/lib','volume','running','home/makerhub-upload','source']) mkdirSync(at(folder),{ recursive:true });
  const script = readFileSync('deploy/server.sh','utf8').replace(/(?<![\w.])\/(opt|etc|var\/lib|usr\/local\/sbin)(?=[/ ])/g,root + '/$1');
  writeFileSync(at('server.sh'),script);
  writeFileSync(at('opt/loz-map/Caddyfile'),shared);
  writeFileSync(at('etc/loz-map/duckdns-token'),token + '\n');
  writeFileSync(at('running/loz-caddy'),'');
  writeFileSync(at('source/Dockerfile'),'FROM scratch\n');
  writeFileSync(at('home/makerhub-upload/apps.sh'),readFileSync('deploy/apps.sh','utf8'));
  spawnSync('tar',['-C',at('source'),'-czf',at('home/makerhub-upload/source.tar.gz'),'Dockerfile']);
  const run = (command,env = {},stamp = '1',input) => {
    const result = spawnSync('bash',[at('server.sh'),command,site,stamp,'Asia/Singapore'],{ encoding:'utf8',input,env:{ PATH:bin + ':' + process.env.PATH,HOME:at('home'),TMPDIR:tmpdir(),T:root,...env } });
    return { ok:result.status === 0,output:result.stdout + result.stderr };
  };
  return { at,run,read:(...parts) => readFileSync(at(...parts),'utf8'),caddyfile:() => readFileSync(at('opt/loz-map/Caddyfile'),'utf8') };
}

test('preview changes nothing on the server',t => {
  const { at,run,caddyfile } = server(t);
  const result = run('preview');
  assert.ok(result.ok,result.output);
  assert.match(result.output,/Ready\. Nothing was changed/);
  assert.equal(caddyfile(),shared);
  assert.equal(existsSync(at('opt/makerhub')),false);
  assert.equal(existsSync(at('etc/makerhub')),false);
});

test('installing stays private, opening adds one line and closing takes it away again',t => {
  const { at,run,read,caddyfile } = server(t);
  let result = run('install');
  assert.ok(result.ok,result.output);
  assert.match(result.output,/Generated password synthetic[\s\S]*internet cannot see it yet/);
  assert.equal(caddyfile(),shared);

  assert.match(read('docker.log'),/-e TZ=Asia\/Singapore /,'payment dates use the owner\'s day, not UTC');
  writeFileSync(at('opt/loz-map/Caddyfile.page'),shared);
  result = run('open');
  assert.ok(result.ok,result.output);
  assert.equal(caddyfile(),shared + line);
  assert.equal(read('opt/loz-map/Caddyfile.page'),shared + line,'the map\'s close command puts this copy back');
  assert.ok(!caddyfile().includes('reverse_proxy'),'the map\'s scripts read that word as "the map is open"');
  const settings = read('volume/sites/makerhub.caddy');
  assert.match(settings,/request>headers>X-Guest-Key delete/);
  assert.match(settings,/log_skip \/api\/google\/callback/);
  assert.match(settings,/https:\/\/workshop-test\.duckdns\.org \{/);
  assert.match(read('usr/local/sbin/makerhub-duckdns'),/domains=workshop-test&/);
  assert.ok(run('open').ok);
  assert.equal(caddyfile(),shared + line,'opening twice adds nothing');

  assert.ok(run('close').ok);
  assert.equal(caddyfile(),shared);
  assert.equal(existsSync(at('volume/sites/makerhub.caddy')),false);
  assert.ok(existsSync(at('running/makerhub')));
  assert.ok(!(result.output + read('docker.log')).includes(token));
});

test('Google configuration stays in a private file and is mounted on every install',t => {
  const { at,read,run } = server(t);
  const credentials = 'synthetic.apps.googleusercontent.com\nsynthetic-test-secret\n';
  const path = at('etc/makerhub/google.conf');
  assert.ok(run('install').ok);
  assert.ok(run('open').ok);
  const caddyPath = at('volume/sites/makerhub.caddy');
  writeFileSync(caddyPath,read('volume/sites/makerhub.caddy').replace('log_skip /api/google/callback',''));
  const blocked = run('google',{},'1',credentials);
  assert.equal(blocked.ok,false);
  assert.match(blocked.output,/access log/);
  assert.equal(existsSync(path),false);
  assert.ok(run('open').ok);
  const configured = run('google',{},'1',credentials);
  assert.ok(configured.ok,configured.output);
  assert.match(configured.output,/settings saved/);
  assert.equal(read('etc/makerhub/google.conf'),credentials);
  assert.equal(statSync(path).mode & 0o777,0o640);
  assert.equal(statSync(at('etc/makerhub')).mode & 0o777,0o700);
  assert.equal(run('google',{},'1','invalid\nignored\n').ok,false);
  assert.equal(read('etc/makerhub/google.conf'),credentials);
  for (const stamp of ['2','3']) assert.ok(run('install',{},stamp).ok);
  const dockerLog = read('docker.log');
  assert.equal(dockerLog.split('MAKERHUB_GOOGLE_CONFIG=/run/makerhub/google.conf').length - 1,2);
  assert.match(dockerLog,/google\.conf:\/run\/makerhub\/google\.conf:ro/);
  assert.doesNotMatch(configured.output + dockerLog,/synthetic-test-secret/);
});

test('recovery mail credentials stay in a private file mounted read-only',t => {
  const { at,read,run } = server(t);
  const sender = 'makerhub@example.test';
  const password = 'synthetic-smtp-secret';
  const path = at('etc/makerhub/recovery-mail.conf');
  const configured = run('mail',{},'1',`\n\n${sender}\n${password}\n\n`);
  assert.ok(configured.ok,configured.output);
  const saved = `smtp.gmail.com\n465\n${sender}\n${password}\n${sender}\n`;
  assert.equal(read('etc/makerhub/recovery-mail.conf'),saved);
  assert.equal(statSync(path).mode & 0o777,0o640);
  assert.equal(run('mail',{},'1',`smtp.example.test\n25\n${sender}\n${password}\n\n`).ok,false);
  assert.equal(read('etc/makerhub/recovery-mail.conf'),saved);
  assert.ok(run('install').ok);
  const docker = read('docker.log');
  assert.match(docker,/MAKERHUB_SMTP_CONFIG=\/run\/makerhub\/recovery-mail\.conf/);
  assert.match(docker,/recovery-mail\.conf:\/run\/makerhub\/recovery-mail\.conf:ro/);
  assert.ok(!(configured.output + docker).includes(password));
});

test('a problem while opening leaves the other site as it was',t => {
  const { run,caddyfile,at } = server(t);
  assert.ok(run('install').ok);
  for (const [problem,message] of [['FAIL_ADDRESS',/Nothing is online/],['FAIL_VALIDATE',/rejected/],['FAIL_WEB',/taken offline again/],['BREAK_OTHER',/another site/]]) {
    const result = run('open',{ [problem]:'1' });
    assert.equal(result.ok,false,problem);
    assert.match(result.output,message);
    assert.equal(caddyfile(),shared,problem);
    assert.equal(existsSync(at('volume/sites/makerhub.caddy')),false,problem);
  }
});

test('MakerHub is not opened when records can be read without signing in',t => {
  const { run,caddyfile } = server(t);
  assert.ok(run('install').ok);
  const result = run('open',{ RECORDS:'200' });
  assert.equal(result.ok,false);
  assert.match(result.output,/shows records without signing in/);
  assert.equal(caddyfile(),shared);
});

test('an update backs up first, and a failed one puts the earlier version and records back',t => {
  const { at,run,read } = server(t);
  assert.ok(run('install').ok);
  const update = run('install',{},'2');
  assert.ok(update.ok,update.output);
  assert.ok(!update.output.includes('Generated password'));
  assert.equal(read('opt/makerhub/image'),'makerhub:2\n');
  rmSync(at('opt/makerhub/store/backups/before-2'),{ recursive:true });

  const failed = run('install',{ FAIL_VERSION:'makerhub:3' },'3');
  assert.equal(failed.ok,false);
  assert.match(failed.output,/earlier version and its records were put back/);
  assert.equal(read('running/makerhub'),'makerhub:2\n');
  assert.equal(read('opt/makerhub/image'),'makerhub:2\n');
  assert.equal(read('opt/makerhub/store/data/makerhub.sqlite'),'first\n');
  assert.deepEqual(readdirSync(at('opt/makerhub/store')).sort(),['backups','data','data-failed-3']);
  assert.equal(run('install',{ FAIL_BUILD:'1' },'4').ok,false);
  assert.equal(read('running/makerhub'),'makerhub:2\n','a failed build does not stop the running version');
});

test('installing gives the applications their own addresses once MakerHub is online',t => {
  const { at,run,read } = server(t);
  const caddy = () => read('volume/sites/makerhub.caddy');
  assert.match(run('install').output,/can be opened from Applications/);
  assert.equal(existsSync(at('volume/sites/makerhub.caddy')),false,'nothing goes online by itself');
  assert.match(read('docker.log'),/-e MAKERHUB_APPS_DIR=\/apps -v \S+\/apps\/wanted:\/apps\/wanted -v \S+\/apps\/state:\/apps\/state:ro -v \S+\/opt\/makerhub-apps\/exchange:\/apps\/shared/);
  assert.match(read('usr/local/sbin/makerhub-apps'),/^site=workshop-test\.duckdns\.org$[^]*^zone=Asia\/Singapore$/m);
  assert.match(read('etc/systemd/system/makerhub-apps.path'),/PathChanged=\S+\/opt\/makerhub\/apps\/wanted/);
  assert.ok(run('open').ok);
  for (const label of ['freecad','bambu']) assert.match(caddy(),new RegExp('https://' + label + '\\.workshop-test\\.duckdns\\.org \\{'));
  assert.equal(caddy().split('output stdout').length,2,'application addresses keep no visit log');
  assert.doesNotMatch(read('docker.log'),/docker\.sock/);

  // A site that was opened by an earlier version gains the addresses, or goes back to how it was.
  const [earlier] = caddy().split('https://freecad.');
  writeFileSync(at('volume/sites/makerhub.caddy'),earlier);
  const failed = run('install',{ FAIL_STREAM:'1' },'2');
  assert.ok(failed.ok,failed.output);
  assert.match(failed.output,/MakerHub works, but its applications were not set up/);
  assert.equal(caddy().trimEnd(),earlier.trimEnd());
  assert.match(run('install',{},'3').output,/can be opened from Applications/);
  assert.match(caddy(),/https:\/\/freecad\./);

  assert.ok(run('remove').ok);
  assert.equal(existsSync(at('usr/local/sbin/makerhub-apps')),false);
  assert.ok(existsSync(at('opt/makerhub-apps/exchange')),'design files are kept');
});

test('an update never leaves a running job with half a script',t => {
  const { at,run } = server(t);
  assert.ok(run('install').ok);
  const job = at('usr/local/sbin/makerhub-apps'),before = statSync(job).ino;
  const reading = openSync(job,'r');
  t.after(() => closeSync(reading));
  assert.ok(run('install',{},'2').ok);
  assert.notEqual(statSync(job).ino,before,'the new script takes its place in one step');
  assert.equal(fstatSync(reading).size,statSync(job).size,'a job that has it open keeps a whole copy');
  assert.equal(statSync(job).mode & 0o777,0o755);
  assert.deepEqual(readdirSync(at('usr/local/sbin')).filter(name => name.includes('.new')),[]);
});

test('status says what the applications are doing and why one failed',t => {
  const { at,run,read } = server(t);
  assert.ok(run('install').ok);
  assert.match(read('etc/systemd/system/makerhub-apps.service'),/^SyslogLevel=notice$/m,'the job\'s own messages are kept');
  writeFileSync(at('opt/makerhub/apps/state/freecad'),'failed FreeCAD did not answer in time.\n');
  writeFileSync(at('opt/makerhub/apps/wanted/freecad'),'');
  const { ok,output } = run('status');
  assert.ok(ok,output);
  assert.match(output,/freecad: asked for, failed FreeCAD did not answer in time\./);
  assert.match(output,/bambustudio: not asked for, stopped/);
  assert.match(output,/job message/);
  assert.match(output,/container message/);
});

test('an open Terminal session is not cut off by the update',t => {
  const { at,run } = server(t);
  writeFileSync(at('running/makerhub-freecad'),'');
  const result = run('install');
  assert.ok(result.ok,result.output);
  assert.match(result.output,/Save your work and stop the FreeCAD/);
  assert.equal(existsSync(at('usr/local/sbin/makerhub-apps')),false);
  assert.ok(existsSync(at('running/makerhub-freecad')));
});

test('removing keeps the records and backups',t => {
  const { at,run,caddyfile } = server(t);
  assert.ok(run('install').ok);
  assert.ok(run('open').ok);
  const result = run('remove');
  assert.ok(result.ok,result.output);
  assert.equal(caddyfile(),shared);
  assert.ok(existsSync(at('opt/makerhub/store/data/makerhub.sqlite')));
  assert.equal(existsSync(at('etc/makerhub/duckdns-token')),false);
  assert.ok(existsSync(at('etc/loz-map/duckdns-token')),'the map keeps its own');
});

test('the server starts with only the files the Docker image holds',async t => {
  const root = join(import.meta.dirname,'..'), image = mkdtempSync(join(tmpdir(),'makerhub-image-'));
  t.after(() => rmSync(image,{ recursive:true,force:true }));
  const copies = [...readFileSync(join(root,'Dockerfile'),'utf8').split(/^FROM /m).at(-1).matchAll(/^COPY (?!--from)(.+) (\S+)$/gm)];
  assert.ok(copies.length > 2);
  for (const [,sources,target] of copies) for (const source of sources.split(' ')) {
    cpSync(join(root,source),target.endsWith('/') ? join(image,target,source) : join(image,target),{ recursive:true });
  }
  symlinkSync(join(root,'node_modules'),join(image,'node_modules'));
  const options = { cwd:image,encoding:'utf8',env:{ PATH:process.env.PATH,NODE_ENV:'production',MAKERHUB_DATA_DIR:join(image,'data'),MAKERHUB_HOST:'127.0.0.1',MAKERHUB_PORT:String(await freePort()) } };
  const account = spawnSync(process.execPath,['server/admin.mjs','account','owner','owner'],options);
  assert.equal(account.status,0,account.stderr);
  const server = spawn(process.execPath,['server/main.mjs'],options);
  t.after(() => server.kill());
  let said = '';
  for (const stream of [server.stdout,server.stderr]) stream.on('data',data => { said += data; });
  await new Promise(resolve => { server.once('exit',resolve);server.stdout.once('data',resolve); });
  assert.match(said,/^MakerHub listening/);
});
