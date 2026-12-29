import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseEvidence, claimReview, finishReview, pruneEvidence, reviewTextLimit } from './purchase-reviews.mjs';

function recogniser(command,args) {
  return (image, signal) => new Promise((resolve,reject) => {
    const child = spawn(command,args,{ stdio:['pipe','pipe','ignore'],signal,killSignal:'SIGKILL',windowsHide:true });
    const output = [];
    let bytes = 0;
    child.on('error',reject);
    child.stdin.on('error',() => {});
    child.stdout.on('data',chunk => {
      bytes += chunk.length;
      if (bytes > reviewTextLimit * 4) child.kill('SIGKILL');
      else output.push(chunk);
    });
    child.on('close',code => {
      if (code === 0 && bytes <= reviewTextLimit * 4) resolve(Buffer.concat(output).toString('utf8'));
      else reject(new Error('Local OCR exited unsuccessfully.'));
    });
    child.stdin.end(image);
  });
}

export function localOcr() {
  if (isAbsolute(process.env.MAKERHUB_TESSERACT ?? '')) {
    return recogniser(process.env.MAKERHUB_TESSERACT,['stdin','stdout','-l','chi_sim+eng','--psm','6']);
  }
  if (isAbsolute(process.env.MAKERHUB_OCR_PACKAGE_DIR ?? '')) {
    return recogniser(process.execPath,[fileURLToPath(new URL('../scripts/local-ocr.mjs',import.meta.url))]);
  }
  return null;
}

function interruptible(promise, signal) {
  return new Promise((resolve,reject) => {
    if (signal.aborted) { promise.catch(() => {}); reject(signal.reason); return; }
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort',abort,{ once:true });
    promise.then(resolve,reject).finally(() => signal.removeEventListener('abort',abort));
  });
}

export function startPurchaseWorker(stores, provider, interval = 1000) {
  let active, task, closed = false, lastPrune = 0;
  async function tick() {
    if (closed) return;
    const now = Date.now();
    const pruning = now - lastPrune > 60*60*1000;
    if (!provider && !pruning) return;
    const databases = stores();
    if (pruning) {
      for (const db of databases) pruneEvidence(db,now);
      lastPrune = now;
    }
    if (!provider) return;
    for (const db of databases) {
      const job = claimReview(db,Date.now());
      if (!job) continue;
      const controller = new AbortController();
      active = { db,id:job.id,controller };
      const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(55_000)]);
      try {
        const fragments = [];
        const files = analyseEvidence(db,job.id);
        for (const image of files) {
          signal.throwIfAborted();
          const text = await interruptible(Promise.resolve(provider(image,signal)),signal);
          if (typeof text !== 'string') throw new Error('OCR output must be text.');
          if (text.trim()) fragments.push(text.trim());
        }
        if (!closed) finishReview(db,job,[...new Set(fragments)].join('\n').slice(0,reviewTextLimit));
      } catch {
        if (!closed && !controller.signal.aborted) finishReview(db,job,'',
          'Local OCR could not process these screenshots. Retry analysis or paste a transcript.');
      } finally {
        active = undefined;
      }
      break;
    }
  }
  const timer = setInterval(() => {
    if (!task) task = tick().catch(() => console.error('Purchase review worker could not access its workspace.')).finally(() => { task = undefined; });
  },interval).unref();
  return {
    enabled:Boolean(provider),
    cancel(db,id) { if (active?.db === db && active.id === id) active.controller.abort(); },
    async close() {
      closed = true;
      clearInterval(timer);
      active?.controller.abort();
      await task;
    },
  };
}
