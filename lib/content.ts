export interface NavLinkItem {
  label: string;
  href: string;
}

export interface StepItem {
  number: string;
  id: 'measure' | 'translate' | 'ticket' | 'stitch';
  title: string;
  description: string;
  imageAlt: string;
  roles: [string, string];
  stat: { value: string; label: string };
  next: string;
  bubble: string[];
}

export interface CraftPrincipleItem {
  id: 'confirm' | 'tongue' | 'counter';
  number: string;
  tabLabel: string;
  title: string;
  description: string;
  practiceLabel: string;
  practiceDetail: string;
}

export const SITE_CONTENT = {
  brand: {
    name: 'Before the Cut',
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
    kicker: 'Four clear steps',
    heading: 'How it works',
    steps: [
      { number: '01', id: 'measure', title: 'Measure', description: 'The tailor takes the measurements and the customer says what they want, in their own words.', imageAlt: 'A tailor measuring a customer’s chest with a tape', roles: ['Customer explains', 'Tailor measures'], stat: { value: '12', label: 'practice handoffs tested' }, next: 'Next: Speak & translate', bubble: ['Chest 40', 'Sleeve 24', 'Length 42'] },
      { number: '02', id: 'translate', title: 'Speak & translate', description: 'The customer speaks a change like “make the sleeves a little shorter”. Before the Cut shows it in the tailor’s language, such as Tamil, so nothing is lost.', imageAlt: 'Tailor and customer reading an English-to-Tamil translation on a phone', roles: ['Customer speaks', 'Tailor listens'], stat: { value: '≤20s', label: 'added per handoff' }, next: 'Next: Check the order ticket', bubble: ['Make the sleeves a little shorter', 'கைகளை கொஞ்சம் குட்டையாக்குங்கள்'] },
      { number: '03', id: 'ticket', title: 'Check the order ticket', description: 'The request becomes an order ticket with the item, size and deadline. Both of them check it and fix any wrong detail before confirming.', imageAlt: 'Tailor and customer checking an order ticket on a phone', roles: ['Both check', 'Both confirm'], stat: { value: '≥90%', label: 'clear handoffs' }, next: 'Next: Stitch with confidence', bubble: ['#T-2047', 'Kurta', 'Size L', 'Nov 14'] },
      { number: '04', id: 'stitch', title: 'Stitch with confidence', description: 'The worker gets the confirmed instruction at the bench, before the fabric is cut, and stitches exactly what was asked.', imageAlt: 'A tailor stitching purple fabric on a sewing machine', roles: ['Worker receives', 'Worker stitches'], stat: { value: '≥50%', label: 'fewer errors reaching the bench' }, next: 'That’s it – no wrong cuts', bubble: ['Confirmed at the bench'] },
    ] satisfies StepItem[],
  },
  beforeAfter: {
    kicker: 'Why it matters',
    heading: 'The same order, two endings',
    without: {
      label: 'Without Before the Cut',
      points: [
        { title: 'Lack of understanding', text: 'The customer speaks Hindi, the tailor understands Tamil. “Make the sleeves shorter” gets lost.' },
        { title: 'Deadline not mentioned', text: 'Nobody writes down when it is needed, so the worker never knows it is due Nov 14.' },
        { title: 'Details missed', text: 'Size and item are only remembered — they may not be written down.' },
      ],
      ticket: ['#T-????', 'Item ?', 'Size ?', 'Due ?'],
      stamp: 'WRONG CUT',
      outcome: 'May ruin the order',
    },
    with: {
      label: 'With Before the Cut',
      points: [
        { title: 'Understood', text: 'The change shows up in the tailor’s own language, Tamil, right on the phone.' },
        { title: 'Deadline on the ticket', text: 'The order ticket holds the item, size and the deadline Nov 14, like step 03.' },
        { title: 'Both confirm', text: 'Tailor and customer check the ticket and tick it before anyone cuts.' },
      ],
      ticket: ['#T-2047', 'Kurta', 'Size L', 'Nov 14'],
      stamp: 'SAVED',
      outcome: 'Stitched right, on time',
    },
  },
  about: {
    id: 'about-flowerx',
    kicker: 'India Runs on Voice Hackathon',
    kickerMeta: 'Built by FlowerX',
    headingLead: 'Meet FlowerX.',
    headingAccent: 'Before a single cut is made.',
    paragraphs: [
      'We’re FlowerX, building Before the Cut for the India Runs on Voice hackathon. The project began at busy tailoring counters, watching how one misheard measurement or forgotten change can cost an entire garment.',
      'Instead of asking shops to type through complex forms, we design voice-first handoffs that let customers speak naturally while giving tailors a clear, confirmed record before scissors ever touch cloth.',
    ],
    ctaLabel: 'Open shop workspace',
    ctaHref: '/sign-in',
    folioLabel: 'Craft principles',
    principles: [
      {
        id: 'confirm',
        number: '01',
        tabLabel: 'Confirm first',
        title: 'Confirm every change before cutting',
        description:
          'Every alteration becomes a plain ticket both customer and tailor can verify in seconds. Whenever an instruction is corrected later, the earlier approval clears automatically until the new detail is confirmed.',
        practiceLabel: 'At the bench',
        practiceDetail:
          'Stale approvals can never slip past a revised measurement or finish.',
      },
      {
        id: 'tongue',
        number: '02',
        tabLabel: 'Any tongue',
        title: 'Speak naturally across six languages',
        description:
          'Customers and tailors often speak different languages during a busy counter rush. Before the Cut turns natural spoken requests into the tailor’s preferred language so subtle instructions stay intact.',
        practiceLabel: 'At the counter',
        practiceDetail:
          'Designed for Tamil, Hindi, Malayalam, Telugu, Kannada, and Bengali handoffs.',
      },
      {
        id: 'counter',
        number: '03',
        tabLabel: 'Built to stay',
        title: 'Made for the counter and cutting table',
        description:
          'Paper chits fade and verbal promises get lost between drop-off and stitching. Each ticket saves directly to your private shop queue so work started on a phone opens cleanly at the bench.',
        practiceLabel: 'Across devices',
        practiceDetail:
          'One live shop queue with full revision history from intake to pickup.',
      },
    ] satisfies CraftPrincipleItem[],
    groundingNotes: [
      '4 Chennai shops',
      '6 Indian languages',
      'Human confirmation before every cut',
    ],
  },
  footer: {
    tagline:
      'A voice-first handoff for tailoring shops, so a late correction reaches the bench before the fabric is cut.',
    navLabel: 'Footer sections',
    sectionLinks: [
      { label: 'How it works', href: '#how-it-works' },
      { label: 'Meet FlowerX', href: '#about-flowerx' },
    ] satisfies NavLinkItem[],
    languages: [
      { id: 'ta', label: 'Tamil', native: 'தமிழ்', font: '"Noto Sans Tamil"' },
      { id: 'hi', label: 'Hindi', native: 'हिन्दी', font: '"Noto Sans Devanagari"' },
      { id: 'ml', label: 'Malayalam', native: 'മലയാളം', font: '"Noto Sans Malayalam"' },
      { id: 'te', label: 'Telugu', native: 'తెలుగు', font: '"Noto Sans Telugu"' },
      { id: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ', font: '"Noto Sans Kannada"' },
      { id: 'bn', label: 'Bengali', native: 'বাংলা', font: '"Noto Sans Bengali"' },
    ],
    pilot: {
      kicker: 'Supervised pilot targets',
      scope: '4 tailoring shops in Chennai · 8–12 owners and workers · 40 orders',
      targets: [
        { value: '≥50%', label: 'fewer errors reaching the bench undetected' },
        { value: '≥90%', label: 'handoffs the worker confirms clear' },
        { value: '≤20s', label: 'added to each handoff, median' },
      ],
    },
    credit: 'Built for the India Runs on Voice hackathon',
    repoLabel: 'Before the Cut on GitHub',
    repoHref: 'https://github.com/rahul180306/Before-the-cut',
    copyrightLabel: 'FlowerX · Before the Cut',
    backToTopLabel: 'Back to top',
    backToTopHref: '#top',
  },
} as const;
