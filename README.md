# Before the Cut

Before the Cut is a voice-assisted alteration ticket workspace for tailoring shops. A tailor can capture spoken instructions, review the garment and measurements, and save a confirmed ticket in the shop queue. Team FloorX built this prototype for the Scaler × Wispr Flow India Runs on Voice hackathon.

## Run from a fresh clone

Install Docker with Docker Compose v2, then run:

```sh
git clone https://github.com/rahul180306/Before-the-cut.git
cd Before-the-cut
docker compose up
```

Open http://localhost:3000. The landing page and guest workspace do not require an `.env` file or voice API keys. Choose **Continue as guest** on the sign-in page to explore the sample and manual entry. Guest tickets are stored in the browser.

Live voice processing requires the server-side credentials below. Google sign-in on a new host also requires the host to be authorized in the Firebase project's Authentication settings. When a provider is unavailable, use manual ticket entry.

## Optional environment variables

Copy `.env.example` to `.env` for Docker Compose and add your own keys. Compose loads the file automatically. Never commit your `.env` file.

| Variable | Purpose |
| --- | --- |
| `APP_URL` | App origin; defaults to `http://localhost:3000` in Compose. |
| `SARVAM_API_KEY` | Sarvam speech processing and ticket extraction fallback. |
| `GROQ_API_KEY` | Groq Whisper transcription fallback. |
| `EXPLABS_API_KEY` | Experiential Labs gateway key for `gpt-6-luna` ticket extraction. |

Keep these provider keys on the server and do not add a `NEXT_PUBLIC_` prefix.

## Local development

```sh
bun install --frozen-lockfile
bun run dev
```

Run `docker compose up --build` after changing application code.
