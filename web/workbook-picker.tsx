import { useEffect, useRef, useState } from 'react';
import { type Collection } from './api';
import { Feedback, FileInput } from './ui';
import type { WorkbookMessage, WorkbookResult } from './workbook-worker';

const maxBytes = 5*1024*1024;

export function WorkbookPicker({ collection, disabled, prepared }: {
  collection:Collection; disabled:boolean;
  prepared:(result:Extract<WorkbookResult,{ kind:'prepared' }>) => void;
}) {
  const worker = useRef<Worker | undefined>(undefined);
  const timeout = useRef<number | undefined>(undefined);
  const [sheets,setSheets] = useState<{ name:string;headerRow:number }[]>([]);
  const [sheet,setSheet] = useState('');
  const [row,setRow] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => () => {
    worker.current?.terminate();
    window.clearTimeout(timeout.current);
  },[]);

  function stop(message:string) {
    worker.current?.terminate();
    worker.current = undefined;
    window.clearTimeout(timeout.current);
    setSheets([]);
    setBusy(false);
    setError(message);
  }
  function send(message:WorkbookMessage) {
    if (!worker.current) return;
    setBusy(true);
    setError('');
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => stop('Reading the workbook timed out. Choose a smaller copy.'),12_000);
    worker.current.postMessage(message);
  }
  function open(file: File | null) {
    worker.current?.terminate();
    window.clearTimeout(timeout.current);
    worker.current = undefined;
    setSheets([]);
    setError('');
    setBusy(false);
    if (!file) return;
    if (file.size > maxBytes || !/\.xlsx$/i.test(file.name)) {
      setError('Choose an XLSX workbook up to 5 MiB.');
      return;
    }
    try {
      const next = new Worker(new URL('./workbook-worker.ts',import.meta.url),{ type:'module' });
      worker.current = next;
      next.onmessage = ({ data }:MessageEvent<WorkbookResult>) => {
        if (worker.current !== next) return;
        setBusy(false);
        window.clearTimeout(timeout.current);
        if (data.kind === 'error') setError(data.error);
        if (data.kind === 'opened') {
          setSheets(data.sheets);
          setSheet(data.sheets[0].name);
          setRow(data.sheets[0].headerRow);
        }
        if (data.kind === 'prepared') prepared(data);
      };
      next.onerror = () => stop('The workbook could not be read. Try another file.');
      send({ kind:'open',file });
    } catch { stop('Workbook reading is unavailable in this browser. You can upload a CSV.'); }
  }

  return <div className="workbook-picker">
    <FileInput label="Choose XLSX" onChange={open} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={disabled || busy} />
    <Feedback error={error} />
    {busy && <p role="status">Reading workbook…</p>}
    {!!sheets.length && <div className="form-grid">
      <label className="field">Worksheet<select disabled={disabled || busy} value={sheet} onChange={event => {
        const chosen = sheets.find(item => item.name === event.currentTarget.value);
        if (chosen) { setSheet(chosen.name);setRow(chosen.headerRow); }
      }}>{sheets.map(option => <option key={option.name}>{option.name}</option>)}</select></label>
      <label className="field">Header row<input type="number" min={1} step={1} disabled={disabled || busy} value={row}
        onChange={event => setRow(Number(event.currentTarget.value))} /></label>
      <button className="button" type="button" disabled={disabled || busy || row < 1 || !Number.isInteger(row)}
        onClick={() => send({ kind:'prepare',sheet,headerRow:row,collection })}>Use worksheet</button>
    </div>}
  </div>;
}
