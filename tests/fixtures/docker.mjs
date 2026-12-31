// Stands in for Docker on the server: runs the real MakerHub programs with a container's folders and port moved.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { T:root, PROJECT:project, PORT:port, FAIL = '' } = process.env;
const args = process.argv.slice(2);
appendFileSync(join(root,'docker.log'),args.join(' ') + '\n');
const file = name => join(root,'running',name);
const [action] = args;

if (action === 'ps') {
  const name = /name=\^(.*)\$/.exec(args.join(' '))[1];
  if (existsSync(file(name))) console.log('id');
} else if (action === 'rm') {
  const name = args.at(-1);
  if (existsSync(file(name))) {
    const { pid } = JSON.parse(readFileSync(file(name),'utf8'));
    if (pid) process.kill(pid);
    rmSync(file(name));
  }
} else if (action === 'run') {
  const values = flag => args.flatMap((arg,index) => arg === flag ? [args[index + 1]] : []);
  const mounts = values('-v').map(value => value.split(':'));
  const outside = value => { const [host,inside] = mounts.find(([,inside]) => value === inside || value.startsWith(inside + '/')) ?? ['','']; return host + value.slice(inside.length); };
  const image = args.findIndex(arg => arg.startsWith('makerhub:')),command = args.slice(image + 1);
  const env = { ...process.env,...Object.fromEntries(values('-e').map(value => [value.split('=')[0],value.slice(value.indexOf('=') + 1)])) };
  if (command.includes('restore')) {
    if (FAIL === 'restore') process.exit(1);
    process.exit(spawnSync(process.execPath,[join(project,command[1]),'restore',...command.slice(3).map(outside)],{ env,stdio:'inherit' }).status);
  }
  if (FAIL === 'start') process.exit(0);
  const child = spawn(process.execPath,[join(project,'server/main.mjs')],{ detached:true,stdio:'ignore',env:{ ...env,MAKERHUB_DATA_DIR:outside(env.MAKERHUB_DATA_DIR),MAKERHUB_PORT:port } });
  child.unref();
  writeFileSync(file(values('--name')[0]),JSON.stringify({ pid:child.pid,mounts }));
} else if (action === 'exec') {
  const name = args.find(arg => arg.startsWith('makerhub'));
  if (!existsSync(file(name))) process.exit(1);
  const [[host,inside]] = JSON.parse(readFileSync(file(name),'utf8')).mounts;
  const script = readFileSync(0,'utf8').replaceAll(inside + '/',host + '/').replaceAll(':4178',':' + port);
  process.exit(spawnSync(process.execPath,['--input-type=module','-'],{ input:script,stdio:['pipe','inherit','inherit'] }).status);
}
