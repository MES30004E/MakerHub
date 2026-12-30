const fileSafe = (text: string) => text.replace(/[/\\:*?"<>|\p{C}]+/gu,' ').replace(/^[\s.]+/,'');

/** A file name that says what the picture shows, without characters that file names cannot hold. */
export const pictureName = (record: string, kind: 'picture' | 'photo') => fileSafe(record).slice(0,100).trim() + ' ' + kind + '.jpg';

/** Keeps a found photo's title, creator and licence with the file. The end holds the licence, so a long title is cut instead. */
export function creditName(credit: string) {
  const text = fileSafe(credit).trim();
  return (text.length > 150 ? text.slice(0,70).trim() + '… ' + text.slice(-78).trim() : text) + '.jpg';
}

/** Redraws a picture upright as a JPEG of up to `longest` pixels a side. Redrawing leaves out location and camera details. */
export async function redraw(file: File, longest: number, name: string) {
  let image: ImageBitmap;
  try { image = await createImageBitmap(file,{ imageOrientation:'from-image' }); }
  catch { throw new Error('This browser cannot open that picture. Save it as a JPEG or PNG and try again.'); }
  try {
    const scale = Math.min(1,longest / Math.max(image.width,image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(image.width * scale));
    canvas.height = Math.max(1,Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot prepare pictures.');
    // JPEG has no transparency, so clear areas become white instead of black.
    context.fillStyle = '#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,'image/jpeg',0.85));
    if (!blob) throw new Error('This browser could not prepare that picture.');
    return new File([blob],name,{ type:'image/jpeg' });
  } finally { image.close(); }
}
