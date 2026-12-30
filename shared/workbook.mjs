import Papa from 'papaparse';
import { unzipSync } from 'fflate';
import { Parser } from 'saxen';
import readWorkbook from 'read-excel-file/universal-single-thread';

export const workbookBytes = 5 * 1024 * 1024;
const expandedBytes = 24 * 1024 * 1024;
const workbookCells = 250_000;
const rowLimit = 1500;
const columnLimit = 120;
const gridLimit = 'A worksheet exceeds the workbook row or column limits.';

function inspectSheet(xml) {
  const parser = new Parser();
  let root;
  let rows = 0, labelledRow = 0, widest = 0, nextColumn = 0;
  parser.on('error',() => { throw new Error('The workbook contains invalid XML.'); });
  parser.on('openTag',(name,attributes,decode) => {
    const tag = name.split(':').at(-1);
    root ??= tag;
    if (root !== 'worksheet') return;
    if (tag === 'row') {
      const r = attributes().r;
      labelledRow = r === undefined ? labelledRow+1 : Number(decode(r));
      rows = Math.max(rows+1,labelledRow);
      nextColumn = 0;
      if (!Number.isInteger(labelledRow) || labelledRow < 1 || rows > rowLimit) throw new Error(gridLimit);
    }
    if (tag === 'c') {
      const reference = attributes().r;
      if (reference === undefined) nextColumn += 1;
      else {
        const address = /^([A-Z]{1,3})(\d{1,7})$/.exec(decode(reference));
        if (!address || Number(address[2]) > rowLimit || Number(address[2]) < 1) throw new Error(gridLimit);
        rows = Math.max(rows,Number(address[2]));
        nextColumn = 0;
        for (const letter of address[1]) nextColumn = nextColumn*26+letter.charCodeAt(0)-64;
      }
      widest = Math.max(widest,nextColumn);
      if (widest > columnLimit) throw new Error(gridLimit);
    }
  });
  parser.parse(xml);
  return rows*widest;
}

export async function loadWorkbook(bytes) {
  if (bytes.byteLength > workbookBytes) throw new Error('Choose an XLSX workbook up to 5 MiB.');
  let total = 0;
  const names = new Set();
  const entries = unzipSync(bytes,{ filter(entry) {
    if (names.has(entry.name)) throw new Error('The workbook contains duplicate ZIP entries.');
    names.add(entry.name);
    total += Math.max(entry.originalSize,entry.compression === 0 ? entry.size : 0);
    if (total > expandedBytes || names.size > 128) throw new Error('The workbook expands beyond the import limit.');
    return /\.xml$/i.test(entry.name);
  } });
  let cells = 0;
  for (const bytes of Object.values(entries)) {
    const xml = new TextDecoder().decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('The workbook contains an unsupported XML declaration.');
    cells += inspectSheet(xml);
    if (cells > workbookCells) throw new Error('The workbook contains too many cells. Use a smaller copy of the worksheet.');
  }
  const workbook = await readWorkbook(bytes,{ detailed:true });
  if (!workbook.length || workbook.length > 24) throw new Error('Choose a workbook containing 1 to 24 worksheets.');
  return workbook;
}

export function recommendedHeader(name) {
  return ['print jobs','filament stock','design backlog'].includes(name.toLowerCase()) ? 5 : 1;
}

const text = value => value === null || value === undefined ? '' :
  value instanceof Date ? value.toISOString().slice(0,10) : String(value);
const lower = value => value.trim().toLowerCase();

function plannerMapping(sheet,kind,headers) {
  let columns = {};
  if (lower(sheet) === 'print jobs' && kind === 'prints') columns = {
    name:'Model / print',copies:'Qty sets',material:'Suggested material',colour:'Preferred colour',
    batch:'Suggested batch',modelUrl:'Model file page',actualCost:'Actual cost (known SGD)',
  };
  if (lower(sheet) === 'filament stock' && kind === 'inventory') columns = {
    name:'Brand / range',model:'Spool ID',material:'Material',colour:'Colour',initial:'Remaining g',unitCost:'SGD per g',unit:'Unit',
  };
  if (lower(sheet) === 'design backlog' && kind === 'projects') columns = {
    name:'Project / item',description:'Concept / scope',progress:'Next action',
  };
  const headersByName = new Map(headers.map(header => [lower(header),header]));
  return Object.fromEntries(Object.entries(columns).filter(([,value]) => headersByName.has(lower(value)))
    .map(([key,value]) => [key,headersByName.get(lower(value))]));
}

export function prepareWorksheet(workbook,name,headerRow,kind) {
  const sheet = workbook.find(item => item.sheet === name);
  if (!sheet || !Number.isInteger(headerRow) || headerRow < 1 || headerRow > sheet.cells.length) {
    throw new Error('Choose a worksheet and an existing header row.');
  }
  const cells = sheet.cells.slice(headerRow);
  const rawHeaders = sheet.cells[headerRow-1].map(cell => text(cell?.value).trim());
  const columns = rawHeaders.flatMap((header,index) => header ? [index] : []);
  const headers = columns.map(index => rawHeaders[index]);
  if (!headers.length || headers.length > 60 || headers.some(header => header.length > 180) ||
      new Set(headers.map(lower)).size !== headers.length || cells.some(row => row.some((cell,index) => text(cell?.value).trim() && !rawHeaders[index]))) {
    throw new Error('Choose a header row with up to 60 unique column names covering the populated cells.');
  }
  const rows = cells.filter(row => row.some(cell => text(cell?.value).trim()))
    .map(row => columns.map(index => text(row[index]?.value)));
  if (rows.length > 500) throw new Error('Import up to 500 rows at a time. Use a smaller copy of the worksheet.');
  if (lower(name) === 'filament stock' && kind === 'inventory' && !headers.some(header => lower(header) === 'unit')) {
    headers.push('Unit');
    rows.forEach(row => row.push('g'));
  }
  const csv = Papa.unparse({ fields:headers,data:rows });
  if (csv.length > 450_000) throw new Error('The selected worksheet is too large for one import.');
  const formulaCount = cells.reduce((count,row) => count+row.filter(cell => cell?.formula).length,0);
  return { csv,mapping:plannerMapping(name,kind,headers),formulaCount };
}
