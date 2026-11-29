import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import {
  EMPTY_ALTERATION_FIELDS,
  sanitizeAlterationFields,
  type SupportedLanguage,
  type TicketRecord,
  type TicketStatus,
} from './types.ts';

const FIRESTORE_REST_TIMEOUT_MS = 10_000;
const MAX_TICKET_PAGES = 3;
const TICKET_PAGE_SIZE = 100;
const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

const VALID_STATUSES: ReadonlySet<TicketStatus> = new Set([
  'Draft',
  'Awaiting confirmation',
  'Ready for work',
  'Completed',
  'Cancelled',
]);

export interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string | number;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

export interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

export class AssistantFirestoreError extends Error {
  readonly status: number;
  readonly code: string;
  readonly upstreamStatus?: number;
  readonly upstreamReason?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { upstreamStatus?: number; upstreamReason?: string }
  ) {
    super(message);
    this.name = 'AssistantFirestoreError';
    this.status = status;
    this.code = code;
    this.upstreamStatus = options?.upstreamStatus;
    this.upstreamReason = options?.upstreamReason;
  }
}

export interface FirestoreRestConfig {
  projectId: string;
  databaseId: string;
  apiKey: string;
  appId: string;
  resourcePrefix: string;
  requestParamsHeader: string;
  documentsBaseUrl: string;
}

export function getFirestoreRestConfig(): FirestoreRestConfig {
  const projectId = String(firebaseConfig.projectId || '').trim();
  const databaseId = String(firebaseConfig.firestoreDatabaseId || '(default)').trim();
  const apiKey = String(firebaseConfig.apiKey || '').trim();
  const appId = String(firebaseConfig.appId || '').trim();

  if (!projectId) {
    throw new AssistantFirestoreError(
      503,
      'FIRESTORE_NOT_CONFIGURED',
      'Firebase project is not configured on this server.'
    );
  }

  const encodedProject = encodeURIComponent(projectId);
  const encodedDb = encodeURIComponent(databaseId);
  const resourcePrefix = `projects/${encodedProject}/databases/${encodedDb}`;
  const requestParamsHeader =
    databaseId === '(default)'
      ? `project_id=${encodedProject}`
      : `project_id=${encodedProject}&database_id=${encodedDb}`;

  return {
    projectId,
    databaseId,
    apiKey,
    appId,
    resourcePrefix,
    requestParamsHeader,
    documentsBaseUrl: `https://firestore.googleapis.com/v1/${resourcePrefix}/documents`,
  };
}

export function getFirestoreRestDocumentsBaseUrl(): string {
  return getFirestoreRestConfig().documentsBaseUrl;
}

function appendApiKey(url: string, apiKey: string): string {
  if (!apiKey) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}key=${encodeURIComponent(apiKey)}`;
}

/**
 * Matches the official @firebase/firestore/lite REST transport headers so named
 * databases (such as AI Studio Starter Tier Enterprise DBs) route cleanly.
 */
export function buildFirestoreRestHeaders(
  idToken: string,
  config: FirestoreRestConfig,
  includeJsonContentType = false
): Record<string, string> {
  return {
    Authorization: `Bearer ${idToken}`,
    Accept: 'application/json',
    'google-cloud-resource-prefix': config.resourcePrefix,
    'x-goog-request-params': config.requestParamsHeader,
    ...(config.appId ? { 'X-Firebase-GMPID': config.appId } : {}),
    ...(includeJsonContentType ? { 'Content-Type': 'application/json' } : {}),
  };
}

const SAFE_GCP_STATUS_RE = /^[A-Z][A-Z0-9_]{1,47}$/;

function extractSanitizedFirestoreReason(rawBody: unknown): string | undefined {
  const inspect = (obj: unknown): string | undefined => {
    if (!obj || typeof obj !== 'object') return undefined;
    const rec = obj as Record<string, unknown>;
    const errObj =
      rec['error'] && typeof rec['error'] === 'object'
        ? (rec['error'] as Record<string, unknown>)
        : rec;
    const status = errObj['status'];
    if (typeof status === 'string' && SAFE_GCP_STATUS_RE.test(status.trim())) {
      return status.trim();
    }
    return undefined;
  };

  if (Array.isArray(rawBody)) {
    for (const item of rawBody) {
      const found = inspect(item);
      if (found) return found;
    }
    return undefined;
  }
  return inspect(rawBody);
}

export function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('integerValue' in val) {
    const n = Number(val.integerValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('doubleValue' in val) {
    return typeof val.doubleValue === 'number' && Number.isFinite(val.doubleValue)
      ? val.doubleValue
      : 0;
  }
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue ?? '';
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreRestValue> | undefined
): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

function extractDocumentId(docName: string | undefined): string {
  if (!docName) return '';
  const idx = docName.lastIndexOf('/');
  return idx >= 0 ? docName.slice(idx + 1) : docName;
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asInt(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function asLang(v: unknown): SupportedLanguage {
  return v === 'ta' ? 'ta' : 'en';
}

/**
 * Decodes a Firestore REST document from `shops/{shopId}/tickets/{ticketId}` into a TicketRecord.
 * Enforces that `ticket.shopId === expectedShopId` as a defense-in-depth tenant boundary.
 */
export function decodeFirestoreTicketDocument(
  doc: FirestoreRestDocument,
  expectedShopId: string
): TicketRecord | null {
  const data = decodeFirestoreFields(doc.fields);
  const ticketId = asString(data.ticketId) || extractDocumentId(doc.name);
  const shopId = asString(data.shopId) || expectedShopId;

  if (!ticketId || shopId !== expectedShopId) {
    return null;
  }

  const rawStatus = asString(data.status) as TicketStatus;
  const status: TicketStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'Draft';

  const latestFieldsRaw =
    data.latestFields && typeof data.latestFields === 'object'
      ? (data.latestFields as Record<string, unknown>)
      : EMPTY_ALTERATION_FIELDS;

  const latestFields = sanitizeAlterationFields(latestFieldsRaw);

  return {
    ticketId,
    shopId,
    ticketNumber: asString(data.ticketNumber, ticketId),
    customerName: asString(data.customerName),
    customerReference: asString(data.customerReference),
    garment: asString(data.garment) || latestFields.garment,
    status,
    ownerLanguage: asLang(data.ownerLanguage),
    customerLanguage: asLang(data.customerLanguage),
    latestInstructionSummary: asString(data.latestInstructionSummary),
    latestConfirmedInstruction: asString(data.latestConfirmedInstruction),
    latestFields,
    latestRevisionNumber: Math.max(1, asInt(data.latestRevisionNumber, 1)),
    confirmedRevisionNumber: Math.max(0, asInt(data.confirmedRevisionNumber, 0)),
    instructionAt: asString(data.instructionAt) || asString(data.updatedAt) || doc.updateTime || '',
    pickupDeadline: asString(data.pickupDeadline) || latestFields.pickupDeadline,
    createdAt: asString(data.createdAt) || doc.createTime || '',
    updatedAt: asString(data.updatedAt) || doc.updateTime || '',
    ...(typeof data.completedAt === 'string' && data.completedAt
      ? { completedAt: data.completedAt }
      : {}),
    ...(typeof data.cancelledAt === 'string' && data.cancelledAt
      ? { cancelledAt: data.cancelledAt }
      : {}),
  };
}

interface FirestoreRestFetchResult {
  status: number;
  data: unknown;
  reason?: string;
}

async function fetchFirestoreJson(
  url: string,
  idToken: string,
  config: FirestoreRestConfig,
  fetchImpl: typeof fetch,
  options?: { method?: 'GET' | 'POST'; body?: Record<string, unknown> }
): Promise<FirestoreRestFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FIRESTORE_REST_TIMEOUT_MS);
  const method = options?.method ?? 'GET';
  const requestUrl = appendApiKey(url, config.apiKey);

  try {
    const res = await fetchImpl(requestUrl, {
      method,
      headers: buildFirestoreRestHeaders(idToken, config, method === 'POST'),
      ...(method === 'POST' && options?.body ? { body: JSON.stringify(options.body) } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });

    if (res.status === 404) {
      return { status: 404, data: null };
    }

    if (res.status === 401 || res.status === 403) {
      let reason: string | undefined;
      try {
        const errPayload: unknown = await res.json();
        reason = extractSanitizedFirestoreReason(errPayload);
      } catch {
        // Ignore non-JSON error body
      }
      return { status: res.status, data: null, reason };
    }

    if (!res.ok) {
      throw new AssistantFirestoreError(
        502,
        'FIRESTORE_UPSTREAM_ERROR',
        'Could not read your live shop queue right now. Please try again.',
        { upstreamStatus: res.status }
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('json')) {
      throw new AssistantFirestoreError(
        502,
        'FIRESTORE_NON_JSON',
        'Firestore returned an unexpected non-JSON response. Please try again.'
      );
    }

    const parsed: unknown = await res.json();
    return { status: res.status, data: parsed };
  } catch (err) {
    if (err instanceof AssistantFirestoreError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AssistantFirestoreError(
        504,
        'FIRESTORE_TIMEOUT',
        'Reading your live shop queue timed out. Please try again.'
      );
    }
    throw new AssistantFirestoreError(
      502,
      'FIRESTORE_NETWORK_ERROR',
      'Could not reach Firestore to read your live shop queue.'
    );
  } finally {
    clearTimeout(timer);
  }
}

function throwFirestoreAuthOrPermissionError(
  status: number,
  reason: string | undefined,
  resourceLabel: 'shop' | 'tickets'
): never {
  if (status === 401) {
    throw new AssistantFirestoreError(
      401,
      'FIRESTORE_TOKEN_REJECTED',
      'Your Google sign-in token was rejected while reading your live shop data. Please sign in again.',
      { upstreamStatus: 401, upstreamReason: reason || 'UNAUTHENTICATED' }
    );
  }
  const suffix = reason ? ` (${reason})` : '';
  throw new AssistantFirestoreError(
    403,
    'SHOP_ACCESS_DENIED',
    resourceLabel === 'shop'
      ? `Firestore denied read access to your shop profile${suffix}. Verify you are signed into the shop owner Google account.`
      : `Firestore denied read access to your shop tickets${suffix}. Verify you are signed into the shop owner Google account.`,
    { upstreamStatus: 403, upstreamReason: reason || 'PERMISSION_DENIED' }
  );
}

export interface LiveShopContext {
  shopName: string;
  timezone: string;
}

function parseShopProfileFromDoc(doc: FirestoreRestDocument | null): LiveShopContext {
  if (!doc || !doc.fields) {
    return { shopName: 'Your Shop', timezone: 'Asia/Kolkata' };
  }
  const fields = decodeFirestoreFields(doc.fields);
  return {
    shopName: asString(fields.shopName, 'Your Shop'),
    timezone: asString(fields.timezone, 'Asia/Kolkata'),
  };
}

export async function fetchShopProfileViaRest(
  shopId: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<LiveShopContext> {
  if (!SAFE_DOC_ID_RE.test(shopId)) {
    throw new AssistantFirestoreError(400, 'INVALID_SHOP_ID', 'Invalid shop identifier.');
  }

  const config = getFirestoreRestConfig();
  const docUrl = `${config.documentsBaseUrl}/shops/${encodeURIComponent(shopId)}`;
  let result = await fetchFirestoreJson(docUrl, idToken, config, fetchImpl);

  // Fallback to @firebase/firestore/lite's POST :batchGet RPC if raw GET is rejected by named-DB routing
  if (result.status === 401 || result.status === 403) {
    const batchDocPath = `${config.resourcePrefix}/documents/shops/${shopId}`;
    const batchResult = await fetchFirestoreJson(
      `${config.documentsBaseUrl}:batchGet`,
      idToken,
      config,
      fetchImpl,
      {
        method: 'POST',
        body: { documents: [batchDocPath] },
      }
    );

    if (batchResult.status === 200 && Array.isArray(batchResult.data)) {
      const firstEntry = batchResult.data[0] as
        | { found?: FirestoreRestDocument; missing?: string }
        | undefined;
      if (firstEntry?.found) {
        return parseShopProfileFromDoc(firstEntry.found);
      }
      if (firstEntry?.missing) {
        return { shopName: 'Your Shop', timezone: 'Asia/Kolkata' };
      }
    }

    result = batchResult.status === 401 || batchResult.status === 403 ? batchResult : result;
    throwFirestoreAuthOrPermissionError(result.status, result.reason, 'shop');
  }

  if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
    return { shopName: 'Your Shop', timezone: 'Asia/Kolkata' };
  }

  return parseShopProfileFromDoc(result.data as FirestoreRestDocument);
}

/**
 * Lists all tickets strictly under `shops/{verifiedUid}/tickets` using the caller's Firebase ID token.
 * Firestore security rules (`isShopOwner(shopId)`) validate ownership at the database boundary.
 */
export async function fetchShopTicketsViaRest(
  shopId: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<TicketRecord[]> {
  if (!SAFE_DOC_ID_RE.test(shopId)) {
    throw new AssistantFirestoreError(400, 'INVALID_SHOP_ID', 'Invalid shop identifier.');
  }

  const config = getFirestoreRestConfig();
  const tickets: TicketRecord[] = [];
  let pageToken = '';

  for (let page = 0; page < MAX_TICKET_PAGES; page += 1) {
    const qs = new URLSearchParams({ pageSize: String(TICKET_PAGE_SIZE) });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `${config.documentsBaseUrl}/shops/${encodeURIComponent(shopId)}/tickets?${qs.toString()}`;

    const result = await fetchFirestoreJson(url, idToken, config, fetchImpl);
    if (result.status === 401 || result.status === 403) {
      // On page 0, fall back to @firebase/firestore/lite's POST :runQuery RPC
      if (page === 0) {
        const runQueryUrl = `${config.documentsBaseUrl}/shops/${encodeURIComponent(shopId)}:runQuery`;
        const queryResult = await fetchFirestoreJson(
          runQueryUrl,
          idToken,
          config,
          fetchImpl,
          {
            method: 'POST',
            body: {
              structuredQuery: {
                from: [{ collectionId: 'tickets' }],
                limit: MAX_TICKET_PAGES * TICKET_PAGE_SIZE,
              },
            },
          }
        );

        if (queryResult.status === 200 && Array.isArray(queryResult.data)) {
          for (const row of queryResult.data as Array<{ document?: FirestoreRestDocument }>) {
            if (!row?.document) continue;
            const ticket = decodeFirestoreTicketDocument(row.document, shopId);
            if (ticket) tickets.push(ticket);
          }
          tickets.sort((a, b) =>
            (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
          );
          return tickets;
        }

        const finalErr =
          queryResult.status === 401 || queryResult.status === 403 ? queryResult : result;
        throwFirestoreAuthOrPermissionError(finalErr.status, finalErr.reason, 'tickets');
      }

      throwFirestoreAuthOrPermissionError(result.status, result.reason, 'tickets');
    }

    if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) break;
    const obj = result.data as Record<string, unknown>;

    const docs = Array.isArray(obj['documents'])
      ? (obj['documents'] as FirestoreRestDocument[])
      : [];
    for (const doc of docs) {
      const ticket = decodeFirestoreTicketDocument(doc, shopId);
      if (ticket) tickets.push(ticket);
    }

    const next = typeof obj['nextPageToken'] === 'string' ? obj['nextPageToken'].trim() : '';
    if (!next) break;
    pageToken = next;
  }

  tickets.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  return tickets;
}

export type StrictSingleTicketResult =
  | { kind: 'found'; ticket: TicketRecord }
  | { kind: 'not_found' };

/**
 * Strictly reads ONLY `shops/{verifiedUid}/tickets/{ticketId}` on demand.
 * Distinguishes missing/unowned documents (`not_found`) from invalid auth tokens (`401`)
 * and shop-level Firestore rule denials (`403`), without ever querying the whole queue
 * or leaking cross-tenant existence.
 */
export async function fetchSingleTicketStrictViaRest(
  shopId: string,
  ticketId: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<StrictSingleTicketResult> {
  if (!SAFE_DOC_ID_RE.test(shopId)) {
    throw new AssistantFirestoreError(400, 'INVALID_SHOP_ID', 'Invalid shop identifier.');
  }
  if (!SAFE_DOC_ID_RE.test(ticketId)) {
    return { kind: 'not_found' };
  }

  const config = getFirestoreRestConfig();
  const url = `${config.documentsBaseUrl}/shops/${encodeURIComponent(shopId)}/tickets/${encodeURIComponent(ticketId)}`;
  let result = await fetchFirestoreJson(url, idToken, config, fetchImpl);

  if (result.status === 401 || result.status === 403) {
    const batchDocPath = `${config.resourcePrefix}/documents/shops/${shopId}/tickets/${ticketId}`;
    const batchResult = await fetchFirestoreJson(
      `${config.documentsBaseUrl}:batchGet`,
      idToken,
      config,
      fetchImpl,
      {
        method: 'POST',
        body: { documents: [batchDocPath] },
      }
    );

    if (batchResult.status === 200 && Array.isArray(batchResult.data)) {
      const firstEntry = batchResult.data[0] as
        | { found?: FirestoreRestDocument; missing?: string }
        | undefined;
      if (firstEntry?.found) {
        const decoded = decodeFirestoreTicketDocument(firstEntry.found, shopId);
        return decoded ? { kind: 'found', ticket: decoded } : { kind: 'not_found' };
      }
      if (firstEntry?.missing) {
        return { kind: 'not_found' };
      }
    }

    result = batchResult.status === 401 || batchResult.status === 403 ? batchResult : result;
    throwFirestoreAuthOrPermissionError(result.status, result.reason, 'tickets');
  }

  if (
    result.status === 404 ||
    !result.data ||
    typeof result.data !== 'object' ||
    Array.isArray(result.data)
  ) {
    return { kind: 'not_found' };
  }

  const decoded = decodeFirestoreTicketDocument(result.data as FirestoreRestDocument, shopId);
  return decoded ? { kind: 'found', ticket: decoded } : { kind: 'not_found' };
}

/**
 * Reads a single ticket strictly under `shops/{verifiedUid}/tickets/{ticketId}`.
 * Never leaks cross-tenant existence: returns null on 403/404.
 */
export async function fetchSingleTicketViaRest(
  shopId: string,
  ticketId: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<TicketRecord | null> {
  if (!SAFE_DOC_ID_RE.test(shopId) || !SAFE_DOC_ID_RE.test(ticketId)) {
    return null;
  }

  const config = getFirestoreRestConfig();
  const url = `${config.documentsBaseUrl}/shops/${encodeURIComponent(shopId)}/tickets/${encodeURIComponent(ticketId)}`;
  const result = await fetchFirestoreJson(url, idToken, config, fetchImpl);
  if (result.status === 401 || result.status === 403) {
    const batchDocPath = `${config.resourcePrefix}/documents/shops/${shopId}/tickets/${ticketId}`;
    const batchResult = await fetchFirestoreJson(
      `${config.documentsBaseUrl}:batchGet`,
      idToken,
      config,
      fetchImpl,
      {
        method: 'POST',
        body: { documents: [batchDocPath] },
      }
    );
    if (batchResult.status === 200 && Array.isArray(batchResult.data)) {
      const firstEntry = batchResult.data[0] as
        | { found?: FirestoreRestDocument }
        | undefined;
      if (firstEntry?.found) {
        return decodeFirestoreTicketDocument(firstEntry.found, shopId);
      }
    }
    return null;
  }

  if (
    result.status === 404 ||
    !result.data ||
    typeof result.data !== 'object' ||
    Array.isArray(result.data)
  ) {
    return null;
  }

  return decodeFirestoreTicketDocument(result.data as FirestoreRestDocument, shopId);
}
