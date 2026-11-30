import type { ShopProfile, TicketRecord, TicketStatus } from './types';

export const OFFLINE_DB_NAME = 'btc_offline_queue_v1';
export const OFFLINE_DB_VERSION = 1;
export const OFFLINE_STORE_NAME = 'snapshots';

export const TRUSTED_OPT_IN_KEY = 'btc_trusted_offline_optin_v1';
export const SESSION_EPOCH_KEY = 'btc_offline_session_epoch_v1';
export const ACTIVE_OFFLINE_UID_KEY = 'btc_offline_active_uid_v1';
export const SESSION_WIPE_SIGNAL_KEY = 'btc_offline_wipe_signal_v1';
export const AUTH_BROADCAST_CHANNEL = 'btc_auth_session';

export type OfflineSessionEventType =
  | 'SIGN_OUT'
  | 'ACCOUNT_SWITCH'
  | 'TRUST_REVOKED';

export interface OfflineSessionEvent {
  type: OfflineSessionEventType;
  uid?: string | null;
  timestamp: number;
}

/**
 * Strictly minimized read-only queue item stored in IndexedDB ONLY when
 * the signed-in shop owner explicitly opts in on a trusted device.
 * Excludes customerName, customerReference, phone, notes, measurements,
 * transcripts, revisions, audio, and Ask Luna chat.
 */
export interface MinimalOfflineTicket {
  ticketId: string;
  ticketNumber: string;
  garment: string;
  status: TicketStatus;
  pickupDeadline: string;
  updatedAt: string;
}

export interface OfflineQueueSnapshot {
  uid: string;
  sessionEpoch: string;
  shopName: string;
  shopCode: string;
  timezone: string;
  syncedAt: string;
  tickets: MinimalOfflineTicket[];
}

export function isIndexedDBSupported(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

/**
 * Pure serializer enforcing strict data minimization for trusted-device offline storage.
 */
export function buildMinimalOfflineSnapshot(params: {
  uid: string;
  sessionEpoch: string;
  shop: Pick<ShopProfile, 'shopName' | 'shopCode' | 'timezone'>;
  tickets: TicketRecord[];
  syncedAt?: string;
}): OfflineQueueSnapshot {
  const { uid, sessionEpoch, shop, tickets } = params;
  const syncedAt = params.syncedAt ?? new Date().toISOString();

  const minimalTickets: MinimalOfflineTicket[] = tickets
    .filter((t) => t.shopId === uid)
    .map((t) => ({
      ticketId: String(t.ticketId || ''),
      ticketNumber: String(t.ticketNumber || ''),
      garment: String(t.garment || ''),
      status: t.status,
      pickupDeadline: String(t.pickupDeadline || ''),
      updatedAt: String(t.updatedAt || t.createdAt || ''),
    }));

  return {
    uid,
    sessionEpoch,
    shopName: String(shop.shopName || ''),
    shopCode: String(shop.shopCode || ''),
    timezone: String(shop.timezone || 'Asia/Kolkata'),
    syncedAt,
    tickets: minimalTickets,
  };
}

function readTrustedMap(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TRUSTED_OPT_IN_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function isTrustedOfflineEnabledForUid(uid: string | null | undefined): boolean {
  if (!uid) return false;
  return readTrustedMap()[uid] === true;
}

export function getActiveOfflineUid(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_OFFLINE_UID_KEY) || null;
  } catch {
    return null;
  }
}

export function setActiveOfflineSession(uid: string): string {
  const epoch = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  if (typeof window !== 'undefined') {
    try {
      const prevUid = window.localStorage.getItem(ACTIVE_OFFLINE_UID_KEY);
      window.localStorage.setItem(ACTIVE_OFFLINE_UID_KEY, uid);
      if (!window.localStorage.getItem(SESSION_EPOCH_KEY) || prevUid !== uid) {
        window.localStorage.setItem(SESSION_EPOCH_KEY, epoch);
      }
      return window.localStorage.getItem(SESSION_EPOCH_KEY) || epoch;
    } catch {
      return epoch;
    }
  }
  return epoch;
}

export function getActiveSessionEpoch(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SESSION_EPOCH_KEY) || '';
  } catch {
    return '';
  }
}

export function setTrustedOfflineEnabledForUid(uid: string, enabled: boolean): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const map = readTrustedMap();
    if (enabled) {
      // Only one active owner can hold an offline opt-in on a shared browser at a time
      window.localStorage.setItem(TRUSTED_OPT_IN_KEY, JSON.stringify({ [uid]: true }));
      window.localStorage.setItem(ACTIVE_OFFLINE_UID_KEY, uid);
    } else {
      delete map[uid];
      window.localStorage.setItem(TRUSTED_OPT_IN_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota/security errors
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDBSupported()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: 'uid' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open offline DB'));
  });
}

export async function saveOfflineQueueSnapshot(
  snapshot: OfflineQueueSnapshot
): Promise<boolean> {
  if (!isIndexedDBSupported()) return false;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      // Clear any stale snapshots from other accounts before writing this owner's snapshot
      store.clear();
      store.put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Write failed'));
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadOfflineQueueSnapshot(
  uid?: string | null
): Promise<OfflineQueueSnapshot | null> {
  if (!isIndexedDBSupported()) return null;
  try {
    const targetUid = uid || getActiveOfflineUid();
    if (!targetUid) return null;
    if (!isTrustedOfflineEnabledForUid(targetUid)) return null;

    const db = await openOfflineDb();
    const record = await new Promise<OfflineQueueSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readonly');
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      const req = store.get(targetUid);
      req.onsuccess = () => {
        const res = req.result as OfflineQueueSnapshot | undefined;
        resolve(res ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Read failed'));
    });
    db.close();

    if (!record || record.uid !== targetUid) return null;
    const expectedEpoch = getActiveSessionEpoch();
    if (expectedEpoch && record.sessionEpoch !== expectedEpoch) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

export async function clearAllOfflineQueueSnapshots(): Promise<void> {
  if (!isIndexedDBSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
      tx.objectStore(OFFLINE_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Clear failed'));
    });
    db.close();
  } catch {
    // Ignore errors when storage is blocked or unavailable
  }
}

/**
 * Broadcasts sign-out, account-switch, or trust-revocation across all open tabs
 * and immediately wipes IndexedDB snapshots and session epoch markers.
 */
export async function wipeOfflineQueueAndBroadcast(
  type: OfflineSessionEventType,
  uid?: string | null
): Promise<void> {
  await clearAllOfflineQueueSnapshots();

  if (typeof window !== 'undefined') {
    try {
      if (type === 'SIGN_OUT' || type === 'ACCOUNT_SWITCH') {
        window.localStorage.removeItem(SESSION_EPOCH_KEY);
        window.localStorage.removeItem(ACTIVE_OFFLINE_UID_KEY);
      }
      if (type === 'TRUST_REVOKED' && uid) {
        setTrustedOfflineEnabledForUid(uid, false);
      }
      if (type === 'SIGN_OUT' || type === 'ACCOUNT_SWITCH') {
        // Clear Ask Luna owner chat cache and session memory on sign-out or account switch
        try {
          const localKeysToRemove: string[] = [];
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i);
            if (k && k.startsWith('btc_luna_owner_chat_v1:')) {
              localKeysToRemove.push(k);
            }
          }
          for (const k of localKeysToRemove) {
            window.localStorage.removeItem(k);
          }

          const sessionKeysToRemove: string[] = [];
          for (let i = 0; i < window.sessionStorage.length; i += 1) {
            const k = window.sessionStorage.key(i);
            if (k && k.startsWith('btc_luna_session_v1:')) {
              sessionKeysToRemove.push(k);
            }
          }
          for (const k of sessionKeysToRemove) {
            window.sessionStorage.removeItem(k);
          }
        } catch {
          // Ignore storage errors
        }
      }

      const event: OfflineSessionEvent = {
        type,
        uid: uid ?? null,
        timestamp: Date.now(),
      };
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
        channel.postMessage(event);
        channel.close();
      }
      window.localStorage.setItem(SESSION_WIPE_SIGNAL_KEY, JSON.stringify(event));
    } catch {
      // Ignore storage/broadcast errors
    }
  }
}

export function subscribeOfflineSessionWipe(
  onEvent: (event: OfflineSessionEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      channel.onmessage = (msg) => {
        const data = msg.data as OfflineSessionEvent | undefined;
        if (data && typeof data.type === 'string') {
          onEvent(data);
        }
      };
    } catch {
      channel = null;
    }
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === SESSION_WIPE_SIGNAL_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as OfflineSessionEvent;
        if (parsed && typeof parsed.type === 'string') {
          onEvent(parsed);
        }
      } catch {
        // Ignore malformed signal
      }
    }
  };

  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
    }
  };
}
