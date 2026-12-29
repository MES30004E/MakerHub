import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { compatibilityFindings, extractPurchase, purchaseQuote } from '../server/purchase-analysis.mjs';

const fixture = (name) => fileURLToPath(new URL('../tests/fixtures/purchasing/' + name + '.png',import.meta.url));
const cli = fileURLToPath(new URL('./local-ocr.mjs',import.meta.url));
const fixtures = {
  speakers(p,quote) {
    return { '4Ω impedance':p.impedance === '4Ω','2W power':p.power === '2W','two items':quote.units === 2,'SGD 1.075 each':quote.unitSgd === '1.075' };
  },
  'push-button'(p) {
    return { '12 mm diameter':p.dimensions === '12 mm','momentary':p.behaviour === 'Momentary','no indicator':p.indicator === 'No indicator','category voltage excluded':p.voltage === '' };
  },
  'master-switch'(p) {
    return { 'two pins':p.connector.replace(/\s/g,'') === '2针','21 × 15 mm':p.dimensions.replace(/\s/g,'').replace(/×/g,'x') === '21x15mm',
      'DC rating blank':p.current === '', 'DC rating flagged':compatibilityFindings(p,null).some(result => result.level === 'Missing critical information' && result.field === 'current') };
  },
  'lithium-cell'(p) {
    return { '3000 mAh capacity':p.capacity === '3000 mAh','11100 mWh energy':p.energy === '11100 mWh',
      'voltage blank':p.voltage === '', 'discharge current blank':p.current === '' };
  },
};

for (const [name,check] of Object.entries(fixtures)) {
  const started = performance.now();
  const result = spawnSync(process.execPath,[cli,fixture(name)],{ encoding:'utf8',timeout:20000,maxBuffer:64*1024 });
  if (result.status !== 0) throw new Error('OCR failed on ' + name + '. Check the optional local installation.');
  const fields = extractPurchase(result.stdout);
  const checks = check(fields,purchaseQuote(fields));
  const missed = Object.keys(checks).filter(key => !checks[key]);
  console.log(JSON.stringify({ fixture:name,milliseconds:Math.round(performance.now()-started),
    recovered:Object.keys(checks).length-missed.length,total:Object.keys(checks).length,missed,workerWarnings:Boolean(result.stderr.trim()) }));
}
