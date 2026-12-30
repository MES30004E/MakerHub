// Runs every check at the same time. The browser tests wait only for the build they need.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';

const started = performance.now();
const seconds = from => ((performance.now() - from) / 1000).toFixed(1) + ' s';
let failed = false;

function run(name, command, args) {
  const from = performance.now();
  return new Promise(resolve => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
    child.on('error', error => { output += error.message; });
    child.on('close', code => {
      const passed = code === 0;
      const total = output.match(/^\s*\d+ passed.*$/m)?.[0].trim() ?? output.match(/^ℹ pass (\d+)$/m)?.[1].concat(' passed');
      console.log((passed ? 'Passed  ' : 'FAILED  ') + name + ' · ' + seconds(from) + (total ? ' · ' + total : ''));
      if (!passed) { failed = true; console.log(output); }
      resolve(passed);
    });
  });
}

const tests = readdirSync('tests').filter(name => name.endsWith('.test.mjs')).map(name => 'tests/' + name);
await Promise.all([
  run('Lint', 'npx', ['eslint', '.']),
  run('Types', 'npx', ['tsc', '--noEmit']),
  run('Server tests', process.execPath, ['--test', '--test-reporter=spec', ...tests]),
  run('Build', 'npx', ['vite', 'build']).then(built => built
    ? run('Browser tests', 'npx', ['playwright', 'test'])
    : console.log('SKIPPED Browser tests · the build failed')),
]);
console.log((failed ? 'Some checks failed' : 'Every check passed') + ' · ' + seconds(started));
process.exitCode = failed ? 1 : 0;
