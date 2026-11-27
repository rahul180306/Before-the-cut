export interface NavLinkItem {
  label: string;
  href: string;
}

export interface StepItem {
  number: string;
  id: 'speak' | 'review' | 'confirm';
  title: string;
  description: string;
}

export const SITE_CONTENT = {
  brand: {
    name: 'FlowerX',
    homeHref: '#top',
  },
  skipLink: {
    label: 'Skip to main content',
    href: '#main-content',
  },
  header: {
    navLinks: [
      { label: 'How it works', href: '#how-it-works' },
      { label: 'About FlowerX', href: '#about-flowerx' },
    ] satisfies NavLinkItem[],
  },
  hero: {
    headlineLead: 'Speak in',
    headlineAccent: 'your own words.',
    supportingCopy:
      'We’re building a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
    ctaLabel: 'Explore the flow',
    ctaHref: '#how-it-works',
  },
  voiceIllustration: {
    regionLabel:
      'Example interaction showing a Tamil voice request and its English meaning',
    cardLabel: 'Example interaction',
    languageDirection: 'Tamil → English',
    spokenSlip: {
      caption: 'Spoken · Tamil',
      lang: 'ta',
      text: 'எனக்கு ஒரு மாற்றம் செய்யணும்.',
    },
    understoodSlip: {
      caption: 'Understood · English',
      lang: 'en',
      text: 'I need to make a change.',
    },
    waveformBars: [
      26, 44, 34, 62, 78, 48, 86, 94, 58, 72, 40, 88, 96, 68, 52, 82, 92, 60,
      42, 74, 56, 36, 64, 46, 30, 50, 34, 22,
    ],
  },
  howItWorks: {
    id: 'how-it-works',
    kicker: 'Three clear steps',
    heading: 'How it works',
    steps: [
      {
        number: '01',
        id: 'speak',
        title: 'Speak',
        description: 'Say what you need in your own words.',
      },
      {
        number: '02',
        id: 'review',
        title: 'Review',
        description: 'Check what the app understood.',
      },
      {
        number: '03',
        id: 'confirm',
        title: 'Confirm',
        description: 'Approve it or correct a detail.',
      },
    ] satisfies StepItem[],
    vignettes: {
      speak: {
        bubbleLabel: 'Speak naturally',
        signTitle: 'VOICE IN',
        signSubtitle: 'STEP 01 · ANY LANGUAGE',
      },
      review: {
        headerLeft: 'AI draft',
        headerRight: '1 detail fixed',
        prefix: 'Move appointment to',
        misheard: 'Tuesday',
        corrected: 'Thursday',
        note: 'Corrected before confirming',
      },
      confirm: {
        header: 'READY TO PROCEED',
        status: 'Details verified',
        subline: 'Your corrected request is set.',
      },
    },
  },
  about: {
    id: 'about-flowerx',
    kicker: 'India Runs on Voice Hackathon',
    heading: 'Meet FlowerX',
    paragraphs: [
      'We’re FlowerX, a team building for the India Runs on Voice hackathon. Our idea started with a simple question. What happens when AI mishears the one detail that matters?',
      'We’re designing voice interactions that give people a clear chance to review and correct what they said. Our next step is a dashboard where you can save work on your phone and pick it up on your computer.',
    ],
    plannedNoteLabel: 'Planned next step',
    plannedNoteValue: 'Cross-device dashboard (phone to computer)',
  },
  footer: {
    backToTopLabel: 'Back to top',
    backToTopHref: '#top',
  },
} as const;
