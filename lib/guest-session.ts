import type { AlterationFields } from './types';
import type { DraftConversationTurn } from './voice-intake';

export const GUEST_SESSION_STORAGE_KEY = 'btc_guest_demo_session_v1';
export const GUEST_DEMO_SHOP_ID = 'preview-shop-owner';

/**
 * Isolated non-sensitive browser flag for the local Guest demo workspace.
 * Never stores credentials, tokens, or Firebase auth state.
 */
export function isGuestSessionFlagSet(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(GUEST_SESSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGuestSessionFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_SESSION_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions)
  }
}

export function clearGuestSessionFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface GuestDemoSampleDraft {
  customerReference: string;
  fields: AlterationFields;
  turns: DraftConversationTurn[];
}

/**
 * Clearly labeled fictional demo sample for Guest mode so reviewers can inspect
 * the Review screen without calling authenticated transcription or extraction APIs.
 */
export function createGuestDemoSampleDraft(capturedAt: string): GuestDemoSampleDraft {
  return {
    customerReference: 'Demo walk-in #19',
    fields: {
      garment: 'Cotton kurta',
      alteration: 'Shorten sleeves',
      measurement: '1',
      unit: 'inch',
      method: 'Fold and hand hem, keep cuff border intact',
      pickupDeadline: '',
      preservedPhrases: ['keep cuff border intact'],
      notes: 'Fictional guest demo sample — edit freely before saving locally.',
    },
    turns: [
      {
        id: 'guest-demo-turn-1',
        speaker: 'customer',
        spokenLanguageCode: 'en-IN',
        originalText:
          'Demo sample: Please shorten both sleeves on this cotton kurta by 1 inch and keep the cuff border intact.',
        translatedText:
          'Demo sample: Please shorten both sleeves on this cotton kurta by 1 inch and keep the cuff border intact.',
        wasTranslated: false,
        capturedAt,
        translationPending: false,
        translationError: null,
        extractedSnapshot: null,
      },
    ],
  };
}
