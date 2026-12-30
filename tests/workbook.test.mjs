import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';

test('selects the filament sheet and maps the planner headers without inventing opening stock', async () => {
  const { loadWorkbook, prepareWorksheet } = await import('../shared/workbook.mjs');
  const workbook = await loadWorkbook(readFileSync(new URL('./fixtures/workbooks/synthetic-print-planner.xlsx',import.meta.url)));
  assert.deepEqual(workbook.map(row => row.sheet),['Print jobs','Filament stock']);
  const prepared = prepareWorksheet(workbook,'Filament stock',5,'inventory');
  assert.equal(prepared.mapping.initial,'Remaining g');
  assert.equal(prepared.mapping.model,'Spool ID');
  assert.equal(prepared.mapping.unit,'Unit');
  assert.match(prepared.csv,/Sample PETG,P-01,PETG,Black,430,0\.0285,g/);
  assert.throws(() => prepareWorksheet(workbook,'Filament stock',1,'inventory'),/column names/);
});

test('a workbook with excessive sparse coordinates is rejected before materialising cells', async () => {
  const { loadWorkbook } = await import('../shared/workbook.mjs');
  const bytes = zipSync({
    'xl/worksheets/sheet1.xml':strToU8('<worksheet><sheetData><row r="1048576"><c r="XFD1048576"/></row></sheetData></worksheet>'),
  });
  await assert.rejects(loadWorkbook(bytes),/row or column limits/);
});
