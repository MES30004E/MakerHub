import { useEffect, useRef, useState } from 'react';
import { maxStlBytes, parseStl } from '../shared/stl-preview.mjs';
import { apiUrl, errorText, type Attachment } from './api';
import { Feedback, Modal } from './ui';

type Orbit = { yaw:number; tilt:number; zoom:number };
const initialOrbit = { yaw:-0.65,tilt:0.45,zoom:1 };
const canvasWidth = 720;
const canvasHeight = 480;
const drawLimit = 5_000;

function drawModel(canvas:HTMLCanvasElement,vertices:Float32Array,orbit:Orbit) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas preview is unavailable in this browser.');
  const yawCos = Math.cos(orbit.yaw), yawSin = Math.sin(orbit.yaw);
  const tiltCos = Math.cos(orbit.tilt), tiltSin = Math.sin(orbit.tilt);
  const scale = canvasHeight*0.65*orbit.zoom;
  const faces = [];
  const step = Math.ceil(vertices.length/(drawLimit*9))*9;
  for (let start=0;start<vertices.length;start+=step) {
    const points = [start,start+3,start+6].map(index => {
      const worldX = vertices[index], worldY = vertices[index+1], worldZ = vertices[index+2];
      const x = worldX*yawCos-worldY*yawSin;
      const y = worldX*yawSin+worldY*yawCos;
      const vertical = worldZ*tiltCos-y*tiltSin;
      const depth = y*tiltCos+worldZ*tiltSin;
      return { x:canvasWidth/2+x*scale,y:canvasHeight/2-vertical*scale,depth };
    });
    const [a,b,c] = points;
    const ux = b.x-a.x,uy = b.y-a.y,uz = (b.depth-a.depth)*scale;
    const vx = c.x-a.x,vy = c.y-a.y,vz = (c.depth-a.depth)*scale;
    const dx = uy*vz-uz*vy,dy = uz*vx-ux*vz,dz = ux*vy-uy*vx;
    const length = Math.hypot(dx,dy,dz);
    if (!length) continue;
    const light = 0.35+0.55*Math.abs((0.35*dx-0.45*dy+0.82*dz)/length);
    faces.push({ points,depth:(a.depth+b.depth+c.depth)/3,light });
  }
  context.fillStyle = '#eeefe9';
  context.fillRect(0,0,canvasWidth,canvasHeight);
  faces.sort((a,b) => b.depth-a.depth);
  for (const { points,light } of faces) {
    context.beginPath();
    context.moveTo(points[0].x,points[0].y);
    context.lineTo(points[1].x,points[1].y);
    context.lineTo(points[2].x,points[2].y);
    context.closePath();
    context.fillStyle = `hsl(139 19% ${Math.round(30+light*47)}%)`;
    context.fill();
    context.strokeStyle = 'rgba(31,47,34,0.22)';
    context.lineWidth = 0.65;
    context.stroke();
  }
}

export function ModelPreview({ file, close, saveThumbnail }: { file:Attachment; close:() => void; saveThumbnail?:(image:File) => Promise<void> }) {
  const [mesh,setMesh] = useState<ReturnType<typeof parseStl>>();
  const [orbit,setOrbit] = useState(initialOrbit);
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id:number;x:number;y:number } | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        if (file.size > maxStlBytes) throw new Error('This STL is too large to preview.');
        const response = await fetch(apiUrl('files/'+file.id),{ signal:controller.signal,cache:'no-store' });
        if (response.status === 401) window.dispatchEvent(new Event('makerhub-auth-expired'));
        if (!response.ok) throw new Error('The model file could not be read.');
        const parsed = parseStl(new Uint8Array(await response.arrayBuffer()));
        if (!controller.signal.aborted) setMesh(parsed);
      } catch (error) {
        if (!controller.signal.aborted) setError(errorText(error));
      }
    }
    void load();
    return () => controller.abort();
  },[file.id,file.size]);
  useEffect(() => {
    if (!mesh || !canvasRef.current) return;
    try { drawModel(canvasRef.current,mesh.vertices,orbit); }
    catch (error) { setError(errorText(error)); }
  },[mesh,orbit]);

  function rotate(yaw:number,tilt:number) {
    setOrbit(value => ({ ...value,yaw:value.yaw+yaw,tilt:value.tilt+tilt }));
  }

  async function thumbnail() {
    const element = canvasRef.current;
    if (!element || !saveThumbnail || saving || error) return;
    setSaving(true);
    try {
      const image = await new Promise<Blob | null>(resolve => element.toBlob(resolve,'image/png'));
      if (!image) throw new Error('The preview could not be saved as an image.');
      await saveThumbnail(new File([image],'Model preview.png',{ type:'image/png' }));
    } catch (error) { setError(errorText(error)); }
    finally { setSaving(false); }
  }

  return <Modal title={file.name} onClose={close} wide>
    <div className="model-viewer">
      <Feedback error={error} />
      {!mesh && !error && <p role="status">Loading STL…</p>}
      {mesh && <>
        <canvas ref={canvasRef} width={canvasWidth} height={canvasHeight} role="img" aria-label={'3D preview of '+file.name}
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id:event.pointerId,x:event.clientX,y:event.clientY };
          }}
          onPointerMove={event => {
            const position = drag.current;
            if (position?.id !== event.pointerId) return;
            rotate((event.clientX-position.x)*0.014,(event.clientY-position.y)*0.014);
            drag.current = { id:event.pointerId,x:event.clientX,y:event.clientY };
          }}
          onLostPointerCapture={() => { drag.current = undefined; }} />
        <p className="muted-text">{mesh.triangles.toLocaleString('en-GB')} triangles{mesh.triangles > drawLimit && ' · Simplified preview'}</p>
        <div className="inline-actions">
          <button className="button" onClick={() => rotate(-Math.PI/8,0)}>Rotate left</button>
          <button className="button" onClick={() => rotate(Math.PI/8,0)}>Rotate right</button>
          <button className="button" onClick={() => rotate(0,Math.PI/8)}>Tilt</button>
          <button className="button" onClick={() => setOrbit(value => ({ ...value,zoom:value.zoom >= 1.7 ? 1 : value.zoom+0.35 }))}>Zoom</button>
          <button className="button" onClick={() => setOrbit(initialOrbit)}>Reset view</button>
          {saveThumbnail && <button className="button primary" disabled={saving || Boolean(error)} onClick={() => void thumbnail()}>{saving ? 'Saving thumbnail…' : 'Use as thumbnail'}</button>}
        </div>
      </>}
      <a className="button" href={apiUrl('files/'+file.id)}>Download original</a>
    </div>
  </Modal>;
}
