import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseEvidence, claimReview, deferVisionReview, finishReview, getEvidence, pruneEvidence, reviewTextLimit } from './purchase-reviews.mjs';
import { VisionOffline } from './purchase-vision.mjs';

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

export function startPurchaseWorker(stores,{ ocr,vision,interval = 1000,visionRetryMs = 30000 }) {
  const workers = [
    { name:'ocr',provider:ocr,timeout:55_000 },
    { name:'vision',provider:vision,timeout:120_000 },
  ].filter(worker => worker.provider);
  let closed = false, lastPrune = 0;
  async function processJob(worker,databases) {
    for (const db of databases) {
      const job = claimReview(db,Date.now(),worker.name,worker.timeout+30_000);
      if (!job) continue;
      const controller = new AbortController();
      worker.active = { db,id:job.id,controller };
      const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(worker.timeout)]);
      try {
        if (worker.name === 'vision') {
          const bytes = getEvidence(db,job.id,job.image).bytes;
          const { text,proposal } = await interruptible(worker.provider(bytes,signal),signal);
          if (!closed) finishReview(db,job,text,'',proposal);
        } else {
          const fragments = [];
          for (const image of analyseEvidence(db,job.id)) {
            signal.throwIfAborted();
            const text = await interruptible(Promise.resolve(worker.provider(image,signal)),signal);
            if (typeof text !== 'string') throw new Error('OCR output must be text.');
            if (text.trim()) fragments.push(text.trim());
          }
          if (!closed) finishReview(db,job,[...new Set(fragments)].join('\n').slice(0,reviewTextLimit));
        }
      } catch (error) {
        if (!closed && !controller.signal.aborted) {
          if (error instanceof VisionOffline) deferVisionReview(db,job,Date.now()+visionRetryMs);
          else finishReview(db,job,'',worker.name === 'vision' ?
            'Local vision did not return a usable structured result. Retry, use OCR or paste a transcript.' :
            'Local OCR could not process these screenshots. Retry analysis or paste a transcript.');
        }
      } finally {
        worker.active = undefined;
      }
      break;
    }
  }
  const timer = setInterval(() => {
    if (closed || (workers.every(worker => worker.task) && Date.now() - lastPrune <= 60*60*1000)) return;
    try {
      const databases = stores();
      if (Date.now() - lastPrune > 60*60*1000) {
        for (const db of databases) pruneEvidence(db,Date.now());
        lastPrune = Date.now();
      }
      for (const worker of workers) {
        if (!worker.task) worker.task = processJob(worker,databases)
          .catch(() => console.error('Purchase review worker could not access its workspace.'))
          .finally(() => { worker.task = undefined; });
      }
    } catch {
      console.error('Purchase review worker could not access its workspace.');
    }
  },interval).unref();
  return {
    ocr:Boolean(ocr),vision:Boolean(vision),
    cancel(db,id) {
      for (const worker of workers) {
        if (worker.active?.db === db && worker.active.id === id) worker.active.controller.abort();
      }
    },
    async close() {
      closed = true;
      clearInterval(timer);
      for (const worker of workers) worker.active?.controller.abort();
      await Promise.all(workers.map(worker => worker.task));
    },
  };
}
