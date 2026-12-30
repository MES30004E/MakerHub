import { loadWorkbook, prepareWorksheet, recommendedHeader } from '../shared/workbook.mjs';

export type WorkbookMessage = { kind:'open'; file:File } |
  { kind:'prepare'; sheet:string; headerRow:number; collection:string };
export type WorkbookResult = { kind:'opened'; sheets:{ name:string;headerRow:number }[] } |
  { kind:'prepared'; csv:string; mapping:Record<string,string>; formulaCount:number } |
  { kind:'error'; error:string };

let workbook:Awaited<ReturnType<typeof loadWorkbook>> | undefined;
self.addEventListener('message',async (event:MessageEvent<WorkbookMessage>) => {
  const input = event.data;
  let result:WorkbookResult;
  try {
    if (input.kind === 'open') {
      workbook = await loadWorkbook(new Uint8Array(await input.file.arrayBuffer()));
      result = { kind:'opened',sheets:workbook.map(({ sheet }) => ({ name:sheet,headerRow:recommendedHeader(sheet) })) };
    } else {
      if (!workbook) throw new Error('Choose an XLSX workbook first.');
      result = { kind:'prepared',...prepareWorksheet(workbook,input.sheet,input.headerRow,input.collection) };
    }
  } catch (error) {
    result = { kind:'error',error:error instanceof Error ? error.message : 'The workbook could not be read.' };
  }
  self.postMessage(result);
});
