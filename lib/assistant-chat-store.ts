import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  writeBatch,
} from 'firebase/firestore';
import { GUEST_DEMO_SHOP_ID } from './guest-session.ts';

export type StorageMode = 'firebase' | 'preview';

export const OWNER_CHAT_CACHE_PREFIX = 'btc_luna_owner_chat_v1:';
export const GUEST_CHAT_STORAGE_PREFIX = 'btc_luna_guest_chat_v1:';
export const MAX_PERSISTED_CHAT_MESSAGES = 60;

const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface PersistedAssistantMessage {
  messageId: string;
  ticketId: string;
  shopId: string;
  role: 'user' | 'assistant';
  text: string;
  provenance?: string;
  notice?: string;
  ticketNumber?: string;
  revisionNumber?: number;
  sequence: number;
  createdAt: string;
}

export interface AssistantChatScopeContext {
  mode: StorageMode;
  /** Authenticated Firebase UID when mode === 'firebase', or null in guest preview mode. */
  authenticatedUid: string | null;
  /** Shop ID recorded on the open ticket record. */
  ticketShopId: string;
  /** Open ticket ID. */
  ticketId: string;
}

export interface KeyValueStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys?(): string[];
}

export interface RemoteChatPersistenceAdapter {
  listMessages(shopId: string, ticketId: string): Promise<PersistedAssistantMessage[]>;
  saveMessages(
    shopId: string,
    ticketId: string,
    messages: PersistedAssistantMessage[]
  ): Promise<void>;
  clearMessages(shopId: string, ticketId: string): Promise<void>;
}

export class AssistantChatPermissionError extends Error {
  readonly code = 'PERMISSION_DENIED';
  readonly status = 403;

  constructor(message = 'You do not have permission to access chat history for this ticket.') {
    super(message);
    this.name = 'AssistantChatPermissionError';
  }
}

export function isValidChatEntityId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

/**
 * Mirrors `isValidAssistantMessage` in `firestore.rules`.
 */
export function isValidPersistedAssistantMessage(
  data: unknown,
  expectedShopId: string,
  expectedTicketId: string,
  expectedMessageId?: string
): data is PersistedAssistantMessage {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const rec = data as Record<string, unknown>;
  const allowedKeys = new Set([
    'messageId',
    'ticketId',
    'shopId',
    'role',
    'text',
    'provenance',
    'notice',
    'ticketNumber',
    'revisionNumber',
    'sequence',
    'createdAt',
  ]);
  const requiredKeys = [
    'messageId',
    'ticketId',
    'shopId',
    'role',
    'text',
    'sequence',
    'createdAt',
  ];

  for (const req of requiredKeys) {
    if (!(req in rec)) return false;
  }
  for (const key of Object.keys(rec)) {
    if (!allowedKeys.has(key)) return false;
  }

  if (!isValidChatEntityId(rec['messageId'])) return false;
  if (expectedMessageId && rec['messageId'] !== expectedMessageId) return false;
  if (!isValidChatEntityId(rec['ticketId']) || rec['ticketId'] !== expectedTicketId) return false;
  if (!isValidChatEntityId(rec['shopId']) || rec['shopId'] !== expectedShopId) return false;
  if (rec['role'] !== 'user' && rec['role'] !== 'assistant') return false;
  if (typeof rec['text'] !== 'string' || rec['text'].length < 1 || rec['text'].length > 4000) {
    return false;
  }
  if (
    'provenance' in rec &&
    rec['provenance'] !== undefined &&
    (typeof rec['provenance'] !== 'string' || rec['provenance'].length > 300)
  ) {
    return false;
  }
  if (
    'notice' in rec &&
    rec['notice'] !== undefined &&
    (typeof rec['notice'] !== 'string' || rec['notice'].length > 400)
  ) {
    return false;
  }
  if (
    'ticketNumber' in rec &&
    rec['ticketNumber'] !== undefined &&
    (typeof rec['ticketNumber'] !== 'string' || rec['ticketNumber'].length > 32)
  ) {
    return false;
  }
  if (
    'revisionNumber' in rec &&
    rec['revisionNumber'] !== undefined &&
    (typeof rec['revisionNumber'] !== 'number' ||
      !Number.isInteger(rec['revisionNumber']) ||
      rec['revisionNumber'] < 0 ||
      rec['revisionNumber'] > 1000)
  ) {
    return false;
  }
  if (
    typeof rec['sequence'] !== 'number' ||
    !Number.isInteger(rec['sequence']) ||
    rec['sequence'] < 1 ||
    rec['sequence'] > 1_000_000
  ) {
    return false;
  }
  if (
    typeof rec['createdAt'] !== 'string' ||
    rec['createdAt'].length < 1 ||
    rec['createdAt'].length > 64
  ) {
    return false;
  }
  return true;
}

/**
 * Validates and resolves the storage scope for a ticket chat session.
 * Rejects any cross-shop or unauthenticated access to a signed-in shop ticket.
 */
export function resolveAuthorizedChatScope(context: AssistantChatScopeContext): {
  mode: StorageMode;
  shopId: string;
  ticketId: string;
  scopeKey: string;
  localStorageKey: string;
} {
  const ticketId = context.ticketId?.trim() ?? '';
  const ticketShopId = context.ticketShopId?.trim() ?? '';
  if (!isValidChatEntityId(ticketId) || !isValidChatEntityId(ticketShopId)) {
    throw new AssistantChatPermissionError('Invalid ticket or shop identifier for chat history.');
  }

  if (context.mode === 'preview') {
    const guestNamespace = GUEST_DEMO_SHOP_ID;
    if (ticketShopId !== guestNamespace) {
      throw new AssistantChatPermissionError(
        'Guest mode can only access local guest demo ticket chat history.'
      );
    }
    return {
      mode: 'preview',
      shopId: guestNamespace,
      ticketId,
      scopeKey: `preview:${guestNamespace}:${ticketId}`,
      localStorageKey: `${GUEST_CHAT_STORAGE_PREFIX}${guestNamespace}:${ticketId}`,
    };
  }

  const uid = context.authenticatedUid?.trim() ?? '';
  if (!isValidChatEntityId(uid)) {
    throw new AssistantChatPermissionError(
      'Sign in with your shop owner account to access ticket chat history.'
    );
  }
  if (uid !== ticketShopId) {
    throw new AssistantChatPermissionError(
      'Cross-shop access denied: signed-in owner UID does not match this ticket’s shop.'
    );
  }

  return {
    mode: 'firebase',
    shopId: uid,
    ticketId,
    scopeKey: `firebase:${uid}:${ticketId}`,
    localStorageKey: `${OWNER_CHAT_CACHE_PREFIX}${uid}:${ticketId}`,
  };
}

export function sortAndDedupeMessages(
  messages: PersistedAssistantMessage[],
  shopId: string,
  ticketId: string
): PersistedAssistantMessage[] {
  const byId = new Map<string, PersistedAssistantMessage>();
  for (const msg of messages) {
    if (!isValidPersistedAssistantMessage(msg, shopId, ticketId)) {
      continue;
    }
    byId.set(msg.messageId, msg);
  }
  return Array.from(byId.values())
    .sort((a, b) => {
      if (a.sequence !== b.sequence) return a.sequence - b.sequence;
      const cmp = a.createdAt.localeCompare(b.createdAt);
      if (cmp !== 0) return cmp;
      return a.messageId.localeCompare(b.messageId);
    })
    .slice(-MAX_PERSISTED_CHAT_MESSAGES);
}

function getBrowserLocalStorage(): KeyValueStorageAdapter | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return {
    getItem: (k) => window.localStorage.getItem(k),
    setItem: (k, v) => window.localStorage.setItem(k, v),
    removeItem: (k) => window.localStorage.removeItem(k),
    keys: () => {
      const result: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k) result.push(k);
      }
      return result;
    },
  };
}

export function readLocalScopedChatMessages(
  context: AssistantChatScopeContext,
  storage: KeyValueStorageAdapter | null = getBrowserLocalStorage()
): PersistedAssistantMessage[] {
  const scope = resolveAuthorizedChatScope(context);
  if (!storage) return [];
  try {
    const raw = storage.getItem(scope.localStorageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return sortAndDedupeMessages(
      parsed as PersistedAssistantMessage[],
      scope.shopId,
      scope.ticketId
    );
  } catch {
    return [];
  }
}

export function writeLocalScopedChatMessages(
  context: AssistantChatScopeContext,
  messages: PersistedAssistantMessage[],
  storage: KeyValueStorageAdapter | null = getBrowserLocalStorage()
): PersistedAssistantMessage[] {
  const scope = resolveAuthorizedChatScope(context);
  const clean = sortAndDedupeMessages(messages, scope.shopId, scope.ticketId);
  if (!storage) return clean;
  try {
    if (clean.length === 0) {
      storage.removeItem(scope.localStorageKey);
    } else {
      storage.setItem(scope.localStorageKey, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

function stripUndefinedFields(msg: PersistedAssistantMessage): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    messageId: msg.messageId,
    ticketId: msg.ticketId,
    shopId: msg.shopId,
    role: msg.role,
    text: msg.text,
    sequence: msg.sequence,
    createdAt: msg.createdAt,
  };
  if (typeof msg.provenance === 'string' && msg.provenance.length > 0) {
    payload['provenance'] = msg.provenance.slice(0, 300);
  }
  if (typeof msg.notice === 'string' && msg.notice.length > 0) {
    payload['notice'] = msg.notice.slice(0, 400);
  }
  if (typeof msg.ticketNumber === 'string' && msg.ticketNumber.length > 0) {
    payload['ticketNumber'] = msg.ticketNumber.slice(0, 32);
  }
  if (
    typeof msg.revisionNumber === 'number' &&
    Number.isInteger(msg.revisionNumber) &&
    msg.revisionNumber >= 0 &&
    msg.revisionNumber <= 1000
  ) {
    payload['revisionNumber'] = msg.revisionNumber;
  }
  return payload;
}

const defaultFirestoreRemoteAdapter: RemoteChatPersistenceAdapter = {
  async listMessages(shopId: string, ticketId: string): Promise<PersistedAssistantMessage[]> {
    const { getFirebaseServices, handleFirestoreError, OperationType } = await import('./firebase');
    const services = getFirebaseServices();
    if (!services) return [];
    const path = `shops/${shopId}/tickets/${ticketId}/assistantMessages`;
    try {
      const colRef = collection(
        services.db,
        'shops',
        shopId,
        'tickets',
        ticketId,
        'assistantMessages'
      );
      const q = query(colRef, orderBy('sequence', 'asc'));
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => d.data() as PersistedAssistantMessage);
      return sortAndDedupeMessages(rows, shopId, ticketId);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
      throw error;
    }
  },

  async saveMessages(
    shopId: string,
    ticketId: string,
    messages: PersistedAssistantMessage[]
  ): Promise<void> {
    if (messages.length === 0) return;
    const { getFirebaseServices, handleFirestoreError, OperationType } = await import('./firebase');
    const services = getFirebaseServices();
    if (!services) return;
    const path = `shops/${shopId}/tickets/${ticketId}/assistantMessages`;
    try {
      const batch = writeBatch(services.db);
      for (const msg of messages) {
        const candidateId = msg.messageId;
        if (!isValidPersistedAssistantMessage(msg, shopId, ticketId)) {
          throw new Error(`Invalid assistant message payload for ${candidateId}`);
        }
        const ref = doc(
          services.db,
          'shops',
          shopId,
          'tickets',
          ticketId,
          'assistantMessages',
          msg.messageId
        );
        batch.set(ref, stripUndefinedFields(msg));
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async clearMessages(shopId: string, ticketId: string): Promise<void> {
    const { getFirebaseServices, handleFirestoreError, OperationType } = await import('./firebase');
    const services = getFirebaseServices();
    if (!services) return;
    const path = `shops/${shopId}/tickets/${ticketId}/assistantMessages`;
    try {
      const colRef = collection(
        services.db,
        'shops',
        shopId,
        'tickets',
        ticketId,
        'assistantMessages'
      );
      const snap = await getDocs(colRef);
      if (snap.empty) return;
      const batch = writeBatch(services.db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};

export async function loadScopedTicketChatHistory(
  context: AssistantChatScopeContext,
  options?: {
    storage?: KeyValueStorageAdapter | null;
    remote?: RemoteChatPersistenceAdapter | null;
  }
): Promise<PersistedAssistantMessage[]> {
  const scope = resolveAuthorizedChatScope(context);
  const storage = options?.storage !== undefined ? options.storage : getBrowserLocalStorage();
  const localMessages = readLocalScopedChatMessages(context, storage);

  if (scope.mode === 'preview') {
    return localMessages;
  }

  const remote = options?.remote !== undefined ? options.remote : defaultFirestoreRemoteAdapter;
  if (!remote) {
    return localMessages;
  }

  try {
    const remoteMessages = await remote.listMessages(scope.shopId, scope.ticketId);
    const authoritative = sortAndDedupeMessages(
      remoteMessages,
      scope.shopId,
      scope.ticketId
    );
    writeLocalScopedChatMessages(context, authoritative, storage);
    return authoritative;
  } catch (err) {
    if (err instanceof AssistantChatPermissionError) {
      throw err;
    }
    if (localMessages.length > 0) {
      return localMessages;
    }
    throw err;
  }
}

export async function appendScopedTicketChatMessages(
  context: AssistantChatScopeContext,
  newMessages: PersistedAssistantMessage[],
  options?: {
    storage?: KeyValueStorageAdapter | null;
    remote?: RemoteChatPersistenceAdapter | null;
  }
): Promise<PersistedAssistantMessage[]> {
  const scope = resolveAuthorizedChatScope(context);
  const storage = options?.storage !== undefined ? options.storage : getBrowserLocalStorage();

  for (const msg of newMessages) {
    if (!isValidPersistedAssistantMessage(msg, scope.shopId, scope.ticketId)) {
      throw new AssistantChatPermissionError(
        'Cannot persist chat message that does not match the active shop and ticket scope.'
      );
    }
  }

  const existingLocal = readLocalScopedChatMessages(context, storage);
  const updated = writeLocalScopedChatMessages(
    context,
    [...existingLocal, ...newMessages],
    storage
  );

  if (scope.mode === 'firebase') {
    const remote = options?.remote !== undefined ? options.remote : defaultFirestoreRemoteAdapter;
    if (remote) {
      await remote.saveMessages(scope.shopId, scope.ticketId, newMessages);
    }
  }

  return updated;
}

export async function clearScopedTicketChatHistory(
  context: AssistantChatScopeContext,
  options?: {
    storage?: KeyValueStorageAdapter | null;
    remote?: RemoteChatPersistenceAdapter | null;
  }
): Promise<void> {
  const scope = resolveAuthorizedChatScope(context);
  const storage = options?.storage !== undefined ? options.storage : getBrowserLocalStorage();

  if (storage) {
    try {
      storage.removeItem(scope.localStorageKey);
    } catch {
      // Ignore local removal errors
    }
  }

  if (scope.mode === 'firebase') {
    const remote = options?.remote !== undefined ? options.remote : defaultFirestoreRemoteAdapter;
    if (remote) {
      await remote.clearMessages(scope.shopId, scope.ticketId);
    }
  }
}

/**
 * Wipes cached owner chat history from browser storage on sign-out or account switch.
 * Never touches guest demo storage unless explicitly requested.
 */
export function wipeOwnerAssistantChatCache(
  uid?: string | null,
  storage: KeyValueStorageAdapter | null = getBrowserLocalStorage()
): void {
  if (!storage) return;
  try {
    const prefix = uid?.trim()
      ? `${OWNER_CHAT_CACHE_PREFIX}${uid.trim()}:`
      : OWNER_CHAT_CACHE_PREFIX;
    const allKeys = storage.keys ? storage.keys() : [];
    for (const k of allKeys) {
      if (k.startsWith(prefix) || k.startsWith('btc_luna_session_v1:')) {
        storage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage iteration errors
  }
}

export interface ChatTurnHandle {
  scopeKey: string;
  ticketId: string;
  shopId: string;
  mode: StorageMode;
  epoch: number;
}

/**
 * Coordinates per-ticket chat persistence, reload hydration, ticket/account switching,
 * cross-tab sync, and epoch-guarded clear operations so a late in-flight response can
 * never resurrect cleared messages or cross-contaminate another ticket.
 */
export class TicketChatSessionCoordinator {
  private readonly storage: KeyValueStorageAdapter | null;
  private readonly remote: RemoteChatPersistenceAdapter | null;
  private readonly epochs = new Map<string, number>();
  private readonly cache = new Map<string, PersistedAssistantMessage[]>();
  private activeScopeKey: string | null = null;

  constructor(options?: {
    storage?: KeyValueStorageAdapter | null;
    remote?: RemoteChatPersistenceAdapter | null;
  }) {
    this.storage = options?.storage !== undefined ? options.storage : getBrowserLocalStorage();
    this.remote = options?.remote !== undefined ? options.remote : defaultFirestoreRemoteAdapter;
  }

  getEpoch(scopeKey: string): number {
    return this.epochs.get(scopeKey) ?? 0;
  }

  getActiveScopeKey(): string | null {
    return this.activeScopeKey;
  }

  async activateAndLoad(
    context: AssistantChatScopeContext
  ): Promise<{ scopeKey: string; epoch: number; messages: PersistedAssistantMessage[] }> {
    const scope = resolveAuthorizedChatScope(context);
    this.activeScopeKey = scope.scopeKey;
    const epochBeforeLoad = this.getEpoch(scope.scopeKey);

    const loaded = await loadScopedTicketChatHistory(context, {
      storage: this.storage,
      remote: this.remote,
    });

    // If a clear happened while load was in flight, honour the cleared state
    if (this.getEpoch(scope.scopeKey) !== epochBeforeLoad) {
      const current = this.cache.get(scope.scopeKey) ?? [];
      return {
        scopeKey: scope.scopeKey,
        epoch: this.getEpoch(scope.scopeKey),
        messages: current,
      };
    }

    this.cache.set(scope.scopeKey, loaded);
    return {
      scopeKey: scope.scopeKey,
      epoch: epochBeforeLoad,
      messages: loaded,
    };
  }

  beginTurn(context: AssistantChatScopeContext): ChatTurnHandle {
    const scope = resolveAuthorizedChatScope(context);
    this.activeScopeKey = scope.scopeKey;
    return {
      scopeKey: scope.scopeKey,
      ticketId: scope.ticketId,
      shopId: scope.shopId,
      mode: scope.mode,
      epoch: this.getEpoch(scope.scopeKey),
    };
  }

  nextSequence(context: AssistantChatScopeContext): number {
    const scope = resolveAuthorizedChatScope(context);
    const existing =
      this.cache.get(scope.scopeKey) ?? readLocalScopedChatMessages(context, this.storage);
    const maxSeq = existing.reduce((max, m) => Math.max(max, m.sequence), 0);
    return maxSeq + 1;
  }

  async commitTurn(
    context: AssistantChatScopeContext,
    handle: ChatTurnHandle,
    turnMessages: PersistedAssistantMessage[]
  ): Promise<{
    committed: boolean;
    reason?: 'STALE_EPOCH' | 'SCOPE_CHANGED';
    messages: PersistedAssistantMessage[];
  }> {
    const scope = resolveAuthorizedChatScope(context);
    if (this.activeScopeKey !== scope.scopeKey || handle.scopeKey !== scope.scopeKey) {
      return {
        committed: false,
        reason: 'SCOPE_CHANGED',
        messages: this.cache.get(scope.scopeKey) ?? [],
      };
    }
    const currentEpoch = this.getEpoch(scope.scopeKey);
    if (handle.epoch !== currentEpoch) {
      return {
        committed: false,
        reason: 'STALE_EPOCH',
        messages: this.cache.get(scope.scopeKey) ?? [],
      };
    }

    const updated = await appendScopedTicketChatMessages(context, turnMessages, {
      storage: this.storage,
      remote: this.remote,
    });

    // Re-check epoch after async remote write in case clear was confirmed mid-write
    if (this.getEpoch(scope.scopeKey) !== currentEpoch) {
      await clearScopedTicketChatHistory(context, {
        storage: this.storage,
        remote: this.remote,
      });
      this.cache.set(scope.scopeKey, []);
      return {
        committed: false,
        reason: 'STALE_EPOCH',
        messages: [],
      };
    }

    this.cache.set(scope.scopeKey, updated);
    return {
      committed: true,
      messages: updated,
    };
  }

  async clearHistory(context: AssistantChatScopeContext): Promise<number> {
    const scope = resolveAuthorizedChatScope(context);
    const nextEpoch = this.getEpoch(scope.scopeKey) + 1;
    this.epochs.set(scope.scopeKey, nextEpoch);
    this.cache.set(scope.scopeKey, []);

    await clearScopedTicketChatHistory(context, {
      storage: this.storage,
      remote: this.remote,
    });

    return nextEpoch;
  }

  /**
   * Synchronizes coordinator state when another tab updates or clears the same ticket's
   * localStorage key (`window.addEventListener('storage', ...)`).
   */
  applyExternalStorageSync(
    context: AssistantChatScopeContext,
    rawNewValue: string | null
  ): {
    cleared: boolean;
    epoch: number;
    messages: PersistedAssistantMessage[];
  } {
    const scope = resolveAuthorizedChatScope(context);
    if (!rawNewValue) {
      const nextEpoch = this.getEpoch(scope.scopeKey) + 1;
      this.epochs.set(scope.scopeKey, nextEpoch);
      this.cache.set(scope.scopeKey, []);
      return {
        cleared: true,
        epoch: nextEpoch,
        messages: [],
      };
    }

    const latest = readLocalScopedChatMessages(context, this.storage);
    this.cache.set(scope.scopeKey, latest);
    return {
      cleared: false,
      epoch: this.getEpoch(scope.scopeKey),
      messages: latest,
    };
  }
}
