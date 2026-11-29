import type { AppLocale } from './i18n/locales';

export interface CuratedFaqEntry {
  id: string;
  patterns: RegExp[];
  answerEn: string;
  answerTa: string;
}

export const CURATED_FAQ_ENTRIES: readonly CuratedFaqEntry[] = [
  {
    id: 'confirm_ticket',
    patterns: [
      /\bhow\b.*\b(confirm|approve|ready for work)\b/i,
      /எப்படி.*உறுதி/,
      /டிக்கெட்.*உறுதி/,
    ],
    answerEn:
      'Open any ticket in Draft or Awaiting confirmation, verify the garment, alteration, measurement, method, and pickup deadline with the customer, and click “Confirm & mark ready for work”. Once confirmed, the latest revision locks in for cutting.',
    answerTa:
      'வரைவு அல்லது உறுதிப்படுத்தல் காத்திருக்கும் டிக்கெட்டைத் திறந்து, ஆடை, மாற்றம், அளவு, தைக்கும் முறை மற்றும் ஒப்படைப்பு தேதியைச் சரிபார்த்து “வேலைக்கு தயார் என உறுதி செய்” என்பதைக் கிளிக் செய்யுங்கள். உறுதி செய்த பிறகே வெட்டுவதற்குத் தயாராகும்.',
  },
  {
    id: 'reopen_completed',
    patterns: [
      /\b(reopen|undo|accidentally completed|un-?complete)\b/i,
      /மீண்டும் திற/,
      /தவறாக முடி/,
    ],
    answerEn:
      'Open the Completed ticket and choose “Reopen ticket”. Completed tickets always move back to “Ready for work” with their confirmed revision intact so no alteration history is lost.',
    answerTa:
      'முடிந்த டிக்கெட்டைத் திறந்து “டிக்கெட்டை மீண்டும் திற” என்பதைத் தேர்ந்தெடுக்கவும். முடிந்த டிக்கெட் அதன் உறுதிப்படுத்தப்பட்ட திருத்தத்துடன் நேரடியாக “வேலைக்கு தயார்” நிலைக்குத் திரும்பும்.',
  },
  {
    id: 'language_switcher',
    patterns: [
      /\b(change|switch)\b.*\b(language|tamil|english)\b/i,
      /மொழி.*மாற்ற/,
      /தமிழ்.*மாற்ற/,
    ],
    answerEn:
      'Use the EN / தமிழ் switcher in the top header to change the interface language anytime. Switching interface language never resets your current ticket draft, active page, microphone recognition language, or saved customer transcripts.',
    answerTa:
      'மேல் பட்டியில் உள்ள EN / தமிழ் மாற்றியைப் பயன்படுத்தி எப்போது வேண்டுமானாலும் திரை மொழியை மாற்றலாம். இது உங்கள் தற்போதைய டிக்கெட் வரைவு, மைக் மொழி அல்லது வாடிக்கையாளர் உரையை மாற்றாது.',
  },
  {
    id: 'offline_mode',
    patterns: [
      /\b(offline|without internet|no wifi|trusted device|install|pwa)\b/i,
      /ஆஃப்லைன்/,
      /இணையம் இல்லாமல்/,
    ],
    answerEn:
      'Open the Account menu in the top-right header and turn on “Keep offline queue on this trusted device” on your own shop device. Only ticket number, garment, status, and pickup deadline are stored locally (no customer names or transcripts), and signing out wipes them immediately across all tabs.',
    answerTa:
      'மேல் வலதுபுற கணக்குப் பட்டியில் உங்கள் சொந்த கடை சாதனத்தில் மட்டும் “ஆஃப்லைன் வரிசையைச் சேமி” என்பதை இயக்கவும். டிக்கெட் எண், ஆடை, நிலை, ஒப்படைப்பு தேதி மட்டுமே சேமிக்கப்படும்; வெளியேறியதும் உடனே அழிக்கப்படும்.',
  },
  {
    id: 'voice_intake',
    patterns: [
      /\bhow\b.*\b(voice|record|mic|microphone|dictate)\b/i,
      /குரல்.*பதிவு/,
      /மைக்.*பயன்படு/,
    ],
    answerEn:
      'Tap “New ticket” to open Voice capture, pick the speaker (Customer or Shop owner) and spoken language, then tap the microphone to record. Before the Cut transcribes the clip, translates if needed, and fills the draft fields for you to review before saving.',
    answerTa:
      '“புதிய டிக்கெட்” என்பதைத் தட்டி குரல் பதிவைத் திறக்கவும். பேசுபவர் மற்றும் மொழியைத் தேர்ந்தெடுத்து மைக்கை அழுத்திப் பேசுங்கள். Before the Cut உரையாக மாற்றி, தேவையானால் மொழிபெயர்த்து, சேமிப்பதற்கு முன் சரிபார்க்கத் தயாராக்கும்.',
  },
  {
    id: 'delete_ticket',
    patterns: [
      /\b(delete|remove)\b.*\bticket\b/i,
      /டிக்கெட்.*நீக்க/,
    ],
    answerEn:
      'You can delete a ticket from the Dashboard row or inside the Ticket detail page. Deleting a ticket permanently removes the ticket along with all of its revisions and transcript turns.',
    answerTa:
      'டாஷ்போர்டு வரிசையில் அல்லது டிக்கெட் விவரப் பக்கத்தில் இருந்து டிக்கெட்டை நீக்கலாம். டிக்கெட்டை நீக்கும்போது அதன் அனைத்து திருத்தங்களும் உரையாடல் பதிவுகளும் நிரந்தரமாக நீக்கப்படும்.',
  },
];

export function matchCuratedFaq(
  question: string,
  locale: AppLocale
): { id: string; answer: string } | null {
  const trimmed = question.trim();
  if (!trimmed) return null;
  for (const entry of CURATED_FAQ_ENTRIES) {
    if (entry.patterns.some((re) => re.test(trimmed))) {
      return {
        id: entry.id,
        answer: locale === 'ta-IN' ? entry.answerTa : entry.answerEn,
      };
    }
  }
  return null;
}
