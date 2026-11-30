# Before the Cut

**Before the Cut** is a voice-first tailoring alteration ticket workspace built with Next.js 15 (App Router), React 19, Tailwind CSS v4, Firebase Auth/Firestore, Experiential Labs `gpt-6-luna`, Sarvam AI, Groq Whisper fallback, and Google Workbox.

Shop owners capture spoken or typed customer alteration requests, verify exact measurements and non-cutting constraints before cutting, manage their live alteration queue, switch smoothly across 7 Indic and English UI locales (`en-IN`, `ta-IN`, `hi-IN`, `te-IN`, `kn-IN`, `ml-IN`, `bn-IN`), and query each open ticket with **Ask Luna**.

---

## Core Capabilities

- **Voice-First Alteration Intake (`/tickets/new`)**: Records short voice clips via `/api/voice/transcribe` (automatically preferring verified `gemini-3.5-transcribe` when `GEMINI_API_KEY` is set, with Sarvam AI and Groq Whisper fallback), supports optional bilateral counter conversation via `/api/voice/live-token` (`gemini-3.8-live`), and extracts structured ticket fields via `/api/voice/extract` (Experiential Labs `gpt-6-luna` primary with Sarvam fallback and Sarvam translation). Preserves exact fractions, units, and non-cutting constraints, and prompts for one missing critical detail at a time.
- **Confirmation & Revision Safety (`/dashboard`, `/tickets/[ticketId]`)**: Tickets stay in `Draft` / `Awaiting confirmation` until confirmed to `Ready for work`. Completed tickets can only reopen to `Ready for work` with their confirmed revision intact; deleting a ticket removes its revisions, transcript turns, and ticket chat history.
- **Ticket-Scoped Ask Luna Assistant (`/tickets/[ticketId]`, `/api/assistant/ask`)**: Floating bottom-right assistant anchored exclusively to each open ticket detail view. Uses an explicit decision graph to handle general tailoring/app questions and current-ticket queries, fetches only the authorized single ticket on demand, supports push-to-talk voice input via `/api/voice/transcribe`, persists ticket-scoped chat history across reloads/devices in Firestore (`shops/{uid}/tickets/{ticketId}/assistantMessages`) for signed-in owners (or isolated browser storage in Guest mode), and includes a confirmed per-ticket clear history action with late-response protection.
- **Multilingual Indic & English Locale Switcher**: Typed dictionaries for English (`en-IN`), Tamil (`ta-IN`), Hindi (`hi-IN`), Telugu (`te-IN`), Kannada (`kn-IN`), Malayalam (`ml-IN`), and Bengali (`bn-IN`) with `Intl` timezone formatting (`shop.timezone`) across landing, sign-in, and workspace screens without resetting active routes, drafts, STT language, or stored customer transcripts.
- **Offline Queue & PWA (Google Workbox)**: Production-only service worker built with `workbox-build` (`injectManifest`), `workbox-precaching`, and `workbox-routing`. Caches only allowlisted revisioned static assets and `/offline-dashboard`, never `/api/*`, RSC payloads, auth, or Firestore traffic. Optional Account-menu toggle stores a minimal non-PII IndexedDB snapshot on trusted devices and wipes it across tabs on sign-out, account switch, or revocation.
- **Guest Demo Mode**: Local-only browser workspace with sample data for exploration. Guest mode explicitly discloses its scope and never accesses cloud shop data, Ask Luna AI, or voice APIs. Guest-created tickets (excluding built-in samples) migrate automatically into the shop on first signed-in dashboard load.

---

## Security & Tenant Isolation

- **Google Sign-In & Firestore Rules**: Every shop lives under `shops/{uid}` with `firestore.rules` enforcing `request.auth.uid == shopId` and `email_verified == true` across shop profiles, tickets, revisions, turns, and `assistantMessages`.
- **Authenticated API Routes**: `/api/assistant/ask`, `/api/voice/extract`, `/api/voice/transcribe`, and `/api/voice/live-token` verify the caller's Firebase ID token server-side before making any upstream call. Ask Luna forwards the caller's verified ID token to Firestore REST so database security rules enforce ownership per request.
- **PII Minimization & Prompt Guard**: Customer names, phone numbers, and raw transcripts are stripped before conversational `gpt-6-luna` calls, and ticket fields are isolated inside `<untrusted_ticket_data>` tags.
- **Server-Only Secrets**: API keys are read exclusively from server `process.env` and never exposed to client bundles or baked into Docker images.

---

## Environment Variables

Copy `.env.example` to `.env.local` for local development (never commit real secrets):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `EXPLABS_API_KEY` | Server-only | Experiential Labs Bearer key for `gpt-6-luna` (`https://api.experientiallabs.ai/v1`) used by ticket extraction and Ask Luna. |
| `GEMINI_API_KEY` | Server-only | Google Gemini API key for `gemini-3.5-transcribe` (default preferred STT when present) and `gemini-3.8-live` (ephemeral token minting for live counter voice intake). |
| `SARVAM_API_KEY` | Server-only | Sarvam AI speech-to-text, translation, and fallback ticket extraction key. |
| `GROQ_API_KEY` | Server-only | Groq Whisper speech-to-text fallback key when primary STT providers are unavailable. |
| `APP_URL` | Server/Runtime | Public origin URL of the running app (injected automatically in hosted environments). |

Optional non-secret tuning: `VOICE_STT_PROVIDER` is **not required** (and intentionally omitted from `.env.example` so hosted platforms do not prompt for it as a secret). When unset or blank, `/api/voice/transcribe` automatically prefers `gemini-3.5-transcribe` if `GEMINI_API_KEY` is configured and falls back through Sarvam and Groq. To override the default server-side order, you may optionally set `VOICE_STT_PROVIDER` to `auto`, `gemini`, `sarvam`, or `groq` (invalid values return a clear sanitized configuration error without calling upstream providers). Run `npm run diagnose:voice-fallback` for a zero-network local routing check.

Firebase web client configuration is loaded from `firebase-applet-config.json`.

---

## Local Development

Requirements: **Node.js 24+** (or **Bun 1.4.4+** with `bun install --frozen-lockfile`).

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Tests, Type Checking, and Linting

```bash
# Run all unit & regression test suites (Node 22+ native test runner)
node --test i18n.test.ts assistant.test.ts firestore.rules.test.ts offline-workbox.test.ts dashboard.test.ts voice-intake.test.ts routing.test.ts ticket-lifecycle.test.ts guest-migration.test.ts guest-mode.test.ts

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

## Running with Docker (One-Command Startup)

Start the entire app on port `3000` with a single command using `docker-compose.yml` (`node:24-alpine` runtime with `bun install --frozen-lockfile` using `bun.lock`):

```bash
docker compose up --build
```

Then open `http://localhost:3000` (or run on an isolated host port with `PORT=3001 docker compose up --build` and open `http://localhost:3001`).

### Supplying Environment Variables Safely

`.dockerignore` excludes all `.env*` secret files (except `.env.example`) so secrets are never baked into the image. To enable server-side AI/voice providers in Docker, export variables in your shell or pass `--env-file .env.local`:

```bash
# Start with your local .env.local file (not baked into the image)
docker compose --env-file .env.local up --build
```

Safe placeholder template (`.env.example`):

```dotenv
EXPLABS_API_KEY="your_experiential_labs_api_key_here"
GEMINI_API_KEY="your_gemini_api_key_here"
SARVAM_API_KEY="your_sarvam_api_key_here"
GROQ_API_KEY="your_groq_api_key_here"
APP_URL="http://localhost:3000"
```

### What Works Without Optional Provider Keys

- **Zero API keys required for**: Marketing landing page (`/`), Guest Demo workspace (`/dashboard`, `/tickets/new` typed/manual intake, `/tickets/[ticketId]`), Google Sign-In & Firestore live sync (`firebase-applet-config.json`), 7-language UI switcher, Workbox offline queue (`/offline-dashboard`), and offline PDF export.
- **When optional provider keys are omitted**:
  - Without `GEMINI_API_KEY`, `SARVAM_API_KEY`, and `GROQ_API_KEY`: `/api/voice/transcribe` and `/api/voice/live-token` return a sanitized `503` configuration notice instructing the user to use **Type instead** or manual ticket fields.
  - Without `EXPLABS_API_KEY` and `SARVAM_API_KEY`: `/api/voice/extract` returns a sanitized `503 VOICE_NOT_CONFIGURED` notice while the client preserves the customer transcript (and applies deterministic client-side measurement/phrase checks during manual review); `/api/assistant/ask` returns a clear provider configuration notice.

### Direct Docker CLI Alternative

```bash
docker build -t before-the-cut .
docker run --rm -p 3000:3000 --env-file .env.local before-the-cut
```

