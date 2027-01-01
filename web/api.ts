export type Scalar = string | number | boolean | null;
export type Values = Record<string, Scalar | undefined>;
export type Costs = { filament: number; electricity: number; waste: number; consumables: number; handling: number; total: number; source: string };
export type PurchasePart = { quantity: number; estimatedSgd: number | null; actualSgd: number | null };
export type PurchaseShare = PurchasePart & { bomId: string; projectId: string };
export type Filament = { material: string; colour: string; grams: number | null };
export type WorkRecord = { id: string; [key: string]: Scalar | Costs | undefined } & { shares?: PurchaseShare[]; spare?: PurchasePart | null; filaments?: Filament[]; onshape?: OnshapeLink[] };
export type OnshapeLink = { name: string; url: string };
export type FoundPhoto = { id: string; title: string; creator: string; licence: string; page: string };
export type Collection = 'projects' | 'tasks' | 'inventory' | 'bom' | 'purchases' | 'prints';
export type Section = 'overview' | Collection | 'requests' | 'files' | 'settings' | 'purchase-assistant' | 'models' | 'applications';
export type Actor = { username: string; role: 'owner' | 'friend'; requester?:boolean };
export type WorkshopSummary = { id: string; name: string; role: Actor['role']; archivedAt: string | null };
export type Session = { actor: Actor | null; demo: boolean; workspaces?: WorkshopSummary[]; requesterAuth?:boolean; passkeys?:boolean; google?:boolean; emailRecovery?:boolean; applications?:boolean; tour?:boolean; notifications?:boolean };

export function apiUrl(path: string) {
  const url = new URL('/api/' + path,location.origin);
  const workspace = new URLSearchParams(location.search).get('workspace');
  if (workspace !== null) url.searchParams.set('workspace',workspace);
  return url.pathname + url.search;
}

export function workshopUrl(id: string) {
  return id === 'personal' ? '/' : '/?' + new URLSearchParams({ workspace:id });
}
export type Settings = { brand: string; dashboard: string[]; currency: 'SGD'; labourRate?: number | null; electricityRate?: number | null; printerWatts?: number | null };
export type DesktopApp = { id: string; name: string; state: 'unavailable' | 'stopped' | 'starting' | 'ready' | 'stopping' | 'failed'; problem?: string };
export type PricedQuote = { lines: { label: string; amount: number }[]; total: number; estimatedCost?: number | null };
type Acceptance = 'friend' | 'owner' | 'free' | null;
export type Pricing = PricedQuote & {
  version: number; note: string; createdAt: string; acceptedAt: string | null; acceptedBy: Acceptance;
  terms?: Values; acceptanceNote?: string; history?: { version: number; total: number; createdAt: string; acceptedBy: Acceptance }[];
};
export type Payment = {
  id: string; kind: 'payment' | 'refund'; amount: number; method: string; paidOn: string; createdAt: string;
  note?: string; removedAt?: string | null;
};
export type Payments = {
  state: 'agreed' | 'waiting' | 'none' | 'closed'; price: number | null; paid: number; refunded: number;
  due: number | null; overpaid: number | null; entries: Payment[];
};
export type Model = {
  id:string; name:string; description:string; tags:string[]; collections:string[]; sourceUrl:string; licence:string;
  parentId:string|null; thumbnailId:string|null; updatedAt:string;
};
export type Workspace = Record<Collection, WorkRecord[]> & { requests: WorkRecord[]; settings: Settings; models: Model[] };
export type Message = { id: string; role: string; message: string; createdAt: string };
export type RequestDetail = { messages: Message[]; record: WorkRecord };
export type Attachment = { id: string; target: string; targetId: string; name: string; hash: string; size: number; version: number; deletedAt: string | null; createdAt: string; identicalModels?: Pick<Model,'id'|'name'>[] };
export type StockLine = { id: string; itemId: string; bomId: string | null; printId: string | null; kind: string; quantity: number; note: string; createdAt: string };

export class ApiError extends Error {
  status: number;
  /** The server wants the person to prove who they are before it goes ahead. */
  confirm: boolean;
  constructor(status: number, message: string, confirm = false) {
    super(message);
    this.status = status;
    this.confirm = confirm;
  }
}

export async function api<T>(path: string, input: { method?: string; data?: unknown; file?: File; signal?: AbortSignal; guestKey?: string } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method: input.method ?? 'GET', signal: input.signal, cache: 'no-store',
      headers: {
        ...(input.file ? { 'Content-Type': 'application/octet-stream' } : input.data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(input.guestKey !== undefined ? { 'X-Guest-Key': input.guestKey } : {}),
      },
      body: input.file ?? (input.data === undefined ? undefined : JSON.stringify(input.data)),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'MakerHub could not be reached. Check the local server and try again.');
  }
  const content = await response.json().catch(() => null);
  const signInAction = path === 'session' || path.startsWith('session/') || (path.startsWith('requester-auth/') && path !== 'requester-auth/profile');
  if (response.status === 401 && !signInAction) window.dispatchEvent(new Event('makerhub-auth-expired'));
  if (!response.ok || content === null) {
    throw new ApiError(response.status, content?.error || 'MakerHub returned an unexpected response.', content?.confirm === true);
  }
  return content as T;
}

export function post<T>(path: string, data: unknown = {}) {
  return api<T>(path, { method: 'POST', data });
}

export function patch<T>(path: string, data: unknown) {
  return api<T>(path, { method: 'PATCH', data });
}

export const collections: Collection[] = ['projects','tasks','inventory','bom','purchases','prints'];
export const str = (row: WorkRecord | Values, key: string) => typeof row[key] === 'string' ? row[key] : '';
export const num = (row: WorkRecord | Values, key: string) => typeof row[key] === 'number' ? row[key] : 0;
export const label = (row: WorkRecord | Values) => str(row, 'name') || str(row, 'title');
export const dateLabel = (value: string) => value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value.length === 10 ? value + 'T00:00:00' : value)) : '—';
/** Today where the person is, which is not always the UTC date. */
export const localToday = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0,10);
export const cash = (value: number, currency = 'SGD') => new Intl.NumberFormat('en-SG', { style: 'currency', currency, currencyDisplay: currency === 'SGD' ? 'narrowSymbol' : 'code' }).format(value).replace(/^\$/, 'S$');
/** Like cash, but keeps the extra decimals of unit prices such as S$1.075. */
export const exactCash = (value: number | string, currency = 'SGD') => new Intl.NumberFormat('en-SG', { style: 'currency', currency, currencyDisplay: currency === 'SGD' ? 'narrowSymbol' : 'code', maximumFractionDigits: 8 }).format(Number(value)).replace(/^\$/, 'S$');
export const counted = (value: number, one: string) => value + ' ' + one + (value === 1 ? '' : 's');
export const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
export const uploadPath = (target: string, id: string, file: File) => 'files?' + new URLSearchParams({ target, id, name: file.name });
