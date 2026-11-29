# Before the Cut

**Before the Cut** is a voice-first tailoring alteration ticket workspace built with Next.js 15 (App Router), React 19, Tailwind CSS v4, Firebase Auth/Firestore, Experiential Labs `gpt-6-luna`, Sarvam AI, Groq Whisper fallback, and Google Workbox.

Shop owners capture spoken or typed customer alteration requests, verify exact measurements and non-cutting constraints before cutting, manage their live alteration queue, switch smoothly between English (`en-IN`) and Tamil (`ta-IN`), and query their own shop queue with **Ask Luna**.

---

## Core Capabilities

- **Voice-First Alteration Intake (`/tickets/new`)**: Records short voice clips via `/api/voice/transcribe` (automatically preferring verified `gemini-3.5-transcribe` when `GEMINI_API_KEY` is set, with Sarvam AI and Groq Whisper fallback) and extracts structured ticket fields via `/api/voice/extract` (Experiential Labs `gpt-6-luna` primary with Sarvam fallback and Sarvam translation). Preserves exact fractions, units, and non-cutting constraints, and prompts for one missing critical detail at a time.
- **Confirmation & Revision Safety (`/dashboard`, `/tickets/[ticketId]`)**: Tickets stay in `Draft` / `Awaiting confirmation` until confirmed to `Ready for work`. Completed tickets can only reopen to `Ready for work` with their confirmed revision intact; deleting a ticket removes its revisions and transcript turns.
- **Ticket-Scoped Ask Luna Assistant (`/tickets/[ticketId]`, `/api/assistant/ask`, `/api/assistant/tts`)**: Lives inside each opened ticket's detail view. Treats greetings conversationally without Firestore calls, fetches only the authorized single ticket on demand, supports deterministic answers and `gpt-6-luna` follow-ups, push-to-talk via `/api/voice/transcribe`, and user-initiated audio playback via `gemini-3.8-flash-tts`. Guest mode answers only from the local guest ticket with zero cloud calls.
- **English & Tamil Locale Switcher**: Typed EN/TA dictionaries with `Intl` timezone formatting (`shop.timezone`) across landing, sign-in, and workspace screens without resetting active routes, drafts, STT language, or stored customer transcripts.
- **Offline Queue & PWA (Google Workbox)**: Production-only service worker built with `workbox-build` (`injectManifest`), `workbox-precaching`, and `workbox-routing`. Caches only allowlisted revisioned static assets and `/offline-dashboard`, never `/api/*`, RSC payloads, auth, or Firestore traffic. Optional Account-menu toggle stores a minimal non-PII IndexedDB snapshot on trusted devices and wipes it across tabs on sign-out, account switch, or revocation.
- **Guest Demo Mode**: Local-only browser workspace with sample data for exploration. Guest mode explicitly discloses its scope and never accesses cloud shop data, Ask Luna AI, or voice APIs.

---

## Security & Tenant Isolation

- **Google Sign-In & Firestore Rules**: Every shop lives under `shops/{uid}` with `firestore.rules` enforcing `request.auth.uid == shopId` and `email_verified == true`.
- **Authenticated API Routes**: `/api/assistant/ask`, `/api/voice/extract`, and `/api/voice/transcribe` verify the caller's Firebase ID token server-side before making any upstream call. Ask Luna forwards the caller's verified ID token to Firestore REST so database security rules enforce ownership per request.
- **PII Minimization & Prompt Guard**: Customer names, phone numbers, and raw transcripts are stripped before conversational `gpt-6-luna` calls, and ticket fields are isolated inside `<untrusted_ticket_data>` tags.
- **Server-Only Secrets**: API keys are read exclusively from server `process.env` and never exposed to client bundles or baked into Docker images.

---

## Environment Variables

Copy `.env.example` to `.env.local` for local development (never commit real secrets):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `EXPLABS_API_KEY` | Server-only | Experiential Labs Bearer key for `gpt-6-luna` (`https://api.experientiallabs.ai/v1`) used by ticket extraction and Ask Luna. |
| `GEMINI_API_KEY` | Server-only | Google Gemini API key for `gemini-3.5-transcribe` (default preferred STT when present) and `gemini-3.8-flash-tts` (ticket audio playback). |
| `SARVAM_API_KEY` | Server-only | Sarvam AI speech-to-text, translation, and fallback ticket extraction key. |
| `GROQ_API_KEY` | Server-only | Groq Whisper speech-to-text fallback key when primary STT providers are unavailable. |
| `APP_URL` | Server/Runtime | Public origin URL of the running app (injected automatically in hosted environments). |

Optional non-secret tuning: `VOICE_STT_PROVIDER` is **not required** (and intentionally omitted from `.env.example` so hosted platforms do not prompt for it as a secret). When unset or blank, `/api/voice/transcribe` automatically prefers `gemini-3.5-transcribe` if `GEMINI_API_KEY` is configured and falls back through Sarvam and Groq. To override the default server-side order, you may optionally set `VOICE_STT_PROVIDER` to `auto`, `gemini`, `sarvam`, or `groq` (invalid values safely fall back to `auto`).

Firebase web client configuration is loaded from `firebase-applet-config.json`.

---

## Local Development

Requirements: **Node.js 22+**.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Tests, Type Checking, and Linting

```bash
# Run all unit & regression test suites (Node 22 native test runner)
node --test i18n.test.ts assistant.test.ts offline-workbox.test.ts dashboard.test.ts voice-intake.test.ts routing.test.ts ticket-lifecycle.test.ts guest-migration.test.ts guest-mode.test.ts

# TypeScript check
npx tsc --noEmit

# ESLint
npm run lint
```

### Production Build (Next.js Standalone + Workbox SW)

```bash
npm run build
npm run start
```

`npm run build` runs `next build && node scripts/build-workbox-sw.mjs`, generating both `.next/standalone` and the allowlisted Workbox service worker at `public/sw.js`.

---

## Running with Docker

The multi-stage `Dockerfile` builds the Next.js standalone server and Workbox service worker on `node:22-alpine` and runs as a non-root user on port `3000`. Pass runtime secrets via `--env-file` or `-e` (never bake secrets into the image):

```bash
docker build -t before-the-cut .

docker run --rm -p 3000:3000 \
  --env-file .env.local \
  before-the-cut
```

Or pass individual server keys at runtime:

```bash
docker run --rm -p 3000:3000 \
  -e EXPLABS_API_KEY="..." \
  -e SARVAM_API_KEY="..." \
  -e GROQ_API_KEY="..." \
  before-the-cut
```
