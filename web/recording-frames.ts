const limit = 16 * 1024 * 1024;
const grid = 32;
const unreadable = 'This browser could not read the recording. Try a different file or upload screenshots.';

function mediaEvent(video:HTMLVideoElement, name:string, signal:AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve,reject) => {
    function cleanup() {
      clearTimeout(timeout);
      video.removeEventListener(name,ready);
      video.removeEventListener('error',failed);
      signal.removeEventListener('abort',cancel);
    }
    function ready() { cleanup();resolve(); }
    function failed() { cleanup();reject(new Error(unreadable)); }
    function cancel() { cleanup();reject(signal.reason); }
    const timeout = setTimeout(failed,5000);
    video.addEventListener(name,ready);
    video.addEventListener('error',failed);
    signal.addEventListener('abort',cancel);
  });
}

function frameName(at:number) {
  const seconds = Math.floor(at / 1000);
  const fraction = String(at % 1000).padStart(3,'0');
  return 'Frame at ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0') + '.' + fraction;
}

function similar(first:Uint8ClampedArray, second:Uint8ClampedArray) {
  let changed = 0;
  for (let pixel = 0; pixel < first.length; pixel += 4) {
    const difference = Math.max(
      Math.abs(first[pixel] - second[pixel]),
      Math.abs(first[pixel + 1] - second[pixel + 1]),
      Math.abs(first[pixel + 2] - second[pixel + 2]),
    );
    if (difference >= 22 && ++changed >= 8) return false;
  }
  return true;
}

export async function sampleRecording(file:File, available:number, signal:AbortSignal) {
  if (!file.size || file.size > limit) throw new Error('Choose a recording up to 16 MiB.');
  if (available < 1) throw new Error('Remove a screenshot before adding recording frames.');
  signal.throwIfAborted();
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  const url = URL.createObjectURL(file);
  try {
    const loaded = mediaEvent(video,'loadeddata',signal);
    video.src = url;
    await loaded;
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 60) {
      throw new Error('Choose a recording up to 60 seconds long.');
    }
    if (!video.videoWidth || !video.videoHeight || video.videoWidth * video.videoHeight > 3840 * 2160) {
      throw new Error('Choose a recording with a video track up to 8.3 megapixels.');
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,1600 / Math.max(video.videoWidth,video.videoHeight));
    canvas.width = Math.max(1,Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1,Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    const preview = document.createElement('canvas');
    preview.width = grid;
    preview.height = grid;
    const previewContext = preview.getContext('2d',{ willReadFrequently:true });
    if (!context || !previewContext) throw new Error(unreadable);
    const fingerprints:Uint8ClampedArray[] = [];
    const frames:{ at:number; file:File }[] = [];
    const last = Math.max(0,video.duration - 0.05);
    for (let index = 0; index < 10 && frames.length < Math.min(6,available); index += 1) {
      signal.throwIfAborted();
      const time = index * last / 9;
      if (time !== video.currentTime) {
        const sought = mediaEvent(video,'seeked',signal);
        video.currentTime = time;
        await sought;
      }
      previewContext.drawImage(video,0,0,grid,grid);
      const fingerprint = previewContext.getImageData(0,0,grid,grid).data;
      if (fingerprints.some(previous => similar(previous,fingerprint))) continue;
      context.drawImage(video,0,0,canvas.width,canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,'image/png'));
      if (!blob || blob.size > 8 * 1024 * 1024) throw new Error(unreadable);
      fingerprints.push(fingerprint);
      const at = Math.round(time * 1000);
      frames.push({ at,file:new File([blob],frameName(at)+'.png',{ type:'image/png' }) });
    }
    return frames;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
