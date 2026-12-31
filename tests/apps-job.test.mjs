import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const programs = {
  chown:'exit 0',chgrp:'exit 0',sleep:'exit 0',awk:'echo 1000',
  docker:`echo "$*" >> $T/docker.log
case "$1" in
  ps) name=$(echo "$*" | sed 's/.*\\^\\(.*\\)\\$.*/\\1/'); [ -e "$T/running/$name" ] && echo id; exit 0 ;;
  image) [ -z "\${NO_IMAGE:-}" ] ;;
  pull) [ -n "\${CHANGE_MIND:-}" ] && rm -f $T/opt/makerhub/apps/wanted/freecad; [ -z "\${FAIL_PULL:-}" ] ;;
  rm) rm -f "$T/running/$3" ;;
  run) name=$(echo "$*" | sed 's/.*--name \\([^ ]*\\).*/\\1/'); : > "$T/running/$name" ;;
esac`,
  curl:`secret=; case "$*" in *"-K -"*) secret=$(cat) ;; esac
echo "$*" >> $T/curl.log
[ -z "\${SILENT:-}" ] || { printf 000; exit 7; }
if [ -n "$secret" ] || [ -n "\${NO_PASSWORD:-}" ]; then printf 200; else printf 401; fi`,
};

function job(t) {
  const root = mkdtempSync(join(tmpdir(),'makerhub-job-'));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  const at = (...parts) => join(root,...parts);
  for (const folder of ['bin','running','opt/makerhub/apps/wanted','opt/makerhub/apps/state','opt/makerhub-apps/exchange']) mkdirSync(at(folder),{ recursive:true });
  for (const [name,body] of Object.entries(programs)) { writeFileSync(at('bin',name),'#!/bin/bash\n' + body + '\n');chmodSync(at('bin',name),0o755); }
  writeFileSync(at('job.sh'),readFileSync('deploy/apps.sh','utf8').replace(/=\/opt\//g,'=' + root + '/opt/').replace('site=SITE','site=workshop-test.duckdns.org').replace('zone=ZONE','zone=Asia/Singapore'));
  const wanted = name => at('opt/makerhub/apps/wanted',name);
  const read = name => { try { return readFileSync(at(name),'utf8').trim(); } catch { return ''; } };
  return { at,read,
    run:(env = {}) => { const result = spawnSync('bash',[at('job.sh')],{ encoding:'utf8',env:{ PATH:at('bin') + ':' + process.env.PATH,T:root,...env } });assert.equal(result.status,0,result.stderr);return result; },
    want:(name,later = 0) => { writeFileSync(wanted(name),'ignored; $(touch pwned)');const time = new Date(Date.now() + later);utimesSync(wanted(name),time,time); },
    drop:name => rmSync(wanted(name)),state:name => read('opt/makerhub/apps/state/' + name),running:name => existsSync(at('running/makerhub-' + name)),
    starts:() => read('docker.log').split('\n').filter(line => line.startsWith('run ')) };
}

test('FreeCAD starts locked open, private and only when asked',t => {
  const { run,want,drop,state,running,starts,read } = job(t);
  run();
  assert.deepEqual([state('freecad'),state('bambustudio'),starts().length],['stopped','stopped',0]);
  want('freecad');
  run();
  assert.deepEqual([state('freecad'),running('freecad'),running('bambustudio')],['ready',true,false]);
  const [start] = starts();
  for (const lock of ['HARDEN_DESKTOP=true','HARDEN_OPENBOX=true','SELKIES_DESKTOP=false|locked','SELKIES_WM_MAXIMIZE=true|locked','SELKIES_WM_BUTTONS=close','SELKIES_WM_MENUS=false','SELKIES_WM_KEYBINDS=false','SELKIES_APP_RESTART=true','SELKIES_ENABLE_SHARING=false']) assert.ok(start.includes('--env ' + lock + ' '),lock);
  assert.match(start,/--publish 127\.0\.0\.1:4242:3000\/tcp/);
  assert.equal(start.match(/--publish/g).length,1);
  assert.match(start,/--restart unless-stopped/);
  assert.match(start,/SELKIES_ALLOWED_ORIGINS=https:\/\/freecad\.workshop-test\.duckdns\.org /);
  assert.match(start,/SELKIES_FRAME_ANCESTORS='self',https:\/\/workshop-test\.duckdns\.org /);
  assert.match(start,/freecad@sha256:[0-9a-f]{64}$/);
  assert.match(start,/src=makerhub-freecad-config,dst=\/config /,'earlier settings are kept');
  assert.doesNotMatch(start,/privileged|docker\.sock|seccomp/);
  const password = state('freecad.password');
  assert.match(password,/^[0-9a-f]{64}$/);
  assert.ok(!read('docker.log').includes(password) && !read('curl.log').includes(password),'the password stays out of every command');

  run();
  assert.equal(starts().length,1,'looking again changes nothing');
  drop('freecad');
  run();
  assert.deepEqual([state('freecad'),running('freecad'),state('freecad.password')],['stopped',false,'']);
});

test('only the main window loses its title bar, and file windows fit a laptop screen',t => {
  const { run,want,starts,read } = job(t);
  want('freecad');want('bambustudio');
  run();
  assert.equal(starts().length,2);
  for (const start of starts()) assert.match(start,/type=bind,src=\S+\/opt\/makerhub\/apps\/windows\.xml,dst=\/etc\/xdg\/labwc\/rc\.xml,readonly /);
  const rules = [...read('opt/makerhub/apps/windows.xml').matchAll(/<application ([^>]*)>(.*?)<\/application>/g)].map(([,match,effect]) => ({ match:Object.fromEntries([...match.matchAll(/(\w+)="([^"]*)"/g)].map(([,key,value]) => [key,value])),effect }));
  // The first rule that matches wins, as in the window manager.
  const ruleFor = window => rules.find(({ match }) => Object.entries(match).every(([key,glob]) => new RegExp('^' + glob.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*') + '$','i').test(window[key])))?.effect ?? '';
  const bambu = { class:'BambuStudio',name:'BambuStudio' };
  assert.match(ruleFor({ ...bambu,type:'normal',title:'Untitled' }),/<decor>no<\/decor>/);
  assert.match(ruleFor({ class:'org.freecad.FreeCAD',name:'freecad',type:'normal',title:'FreeCAD 1.1' }),/<decor>no<\/decor>/);
  assert.doesNotMatch(ruleFor({ ...bambu,type:'dialog',title:'Parameter recommendation' }),/decor|size/,'a pop-up keeps its close button and its size');
  assert.doesNotMatch(ruleFor({ class:'firefox',name:'firefox',type:'normal',title:'Bambu Lab Wiki' }),/decor/);
  for (const title of ['Choose one or more files (3mf/step/stl/svg/obj/amf/gltf/glb/fbx):','Choose one file (3mf):','Choose a directory','Save Sliced file as:','Save G-code file as:','Select a G-code file:','Select profile to load:']) {
    const [,width,height] = /<size><width>(\d+)<\/width><height>(\d+)<\/height><\/size>/.exec(ruleFor({ ...bambu,type:'dialog',title })) ?? [];
    assert.ok(Number(width) <= 1000 && Number(height) <= 540,title);
  }
});

test('the shared folder is listed in the file windows',t => {
  const { run,want,read } = job(t);
  want('bambustudio');
  run();
  const [added,...others] = read('docker.log').split('\n').filter(line => line.startsWith('exec '));
  assert.equal(others.length,0);
  assert.match(added,/^exec --user 1000:1000 makerhub-bambustudio sh -c /);
  // The same command run on a stand-in home adds the folder once and keeps what is there.
  const home = join(tmpdir(),'makerhub-home-' + process.pid),command = added.slice(added.indexOf('sh -c ') + 6).replaceAll('/config/.config',home);
  t.after(() => rmSync(home,{ recursive:true,force:true }));
  mkdirSync(join(home,'gtk-3.0'),{ recursive:true });
  writeFileSync(join(home,'gtk-3.0/bookmarks'),'file:///config/Desktop\n');
  for (let time = 0;time < 2;time++) assert.equal(spawnSync('sh',['-c',command]).status,0);
  assert.equal(readFileSync(join(home,'gtk-3.0/bookmarks'),'utf8'),'file:///config/Desktop\nfile:///config/shared MakerHub files\n');
});

test('a problem is reported once and tried again only when asked',t => {
  const { run,want,state,running,starts } = job(t);
  want('freecad',-5000);
  run({ NO_IMAGE:'1',FAIL_PULL:'1' });
  assert.match(state('freecad'),/^failed The download of FreeCAD/);
  run();
  assert.equal(starts().length,0);
  want('freecad',5000);
  run({ SILENT:'1' });
  assert.match(state('freecad'),/^failed FreeCAD did not answer/);
  assert.equal(running('freecad'),false);
});

test('a desktop that lets anyone in is stopped at once',t => {
  const { run,want,state,running } = job(t);
  want('bambustudio',-5000);
  run({ NO_PASSWORD:'1' });
  assert.match(state('bambustudio'),/^failed Bambu Studio answered without a password/);
  assert.equal(running('bambustudio'),false);
});

test('going back closes the web browser once and leaves Bambu Studio running',t => {
  const { run,want,state,running,starts,read } = job(t);
  const closed = () => read('docker.log').split('\n').filter(line => line.startsWith('exec makerhub'));
  want('bambustudio');
  run();
  want('bambustudio.return');
  run();
  assert.deepEqual(closed(),['exec makerhub-bambustudio pkill firefox']);
  run();
  assert.equal(closed().length,1,'a request is answered once');
  assert.deepEqual([state('bambustudio'),running('bambustudio'),starts().length],['ready',true,1]);
});

test('stopping during a download is respected',t => {
  const { run,want,state,starts } = job(t);
  want('freecad');
  run({ NO_IMAGE:'1',CHANGE_MIND:'1' });
  assert.deepEqual([state('freecad'),starts().length],['stopped',0]);
});
