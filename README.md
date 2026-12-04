# Clear Air Daily

An urban air quality assistant for families and communities facing winter smog. It turns the AQI number into answers: **what to do today**, when to step out, how to protect people at home, and what each choice is worth.

**Live demo:** https://urban-air-quality-nine.vercel.app

## What it does
- **Live air quality for any city**, in India's CPCB National AQI (default) or the US EPA scale, with the main pollutant. Auto-refreshes every 5 minutes.
- **"What to do today":** outdoors / mask / windows in plain language, adapted to the household.
- **Cleanest hours** for the next 24 hours (ranked by PM2.5) and a multi-day smog outlook with alerts.
- **Live ranking of 12 Indian cities.**
- **Household plan** (children, elders, asthma, pregnancy, commute, cooking, heating). Every tip states its direct impact.
- **Real-time AI assistant (Google Gemini):** replies stream in word by word, with voice input (Speak button, where the browser supports it). It answers with live data, can look up any other city, and builds a time-by-time day plan. Built-in rules answer if the AI is unavailable.
- **Live alerts:** a notice appears if the air category changes while the page is open.
- **Search that always gives feedback:** Search loads the best match at once and lists alternatives; if the first geocoder is down, OpenStreetMap is used as a backup. "Use my location" explains permission problems in plain words.
- **CO2 "switch" calculator** and a **Clean Air Score** with streaks.

## How it works
`public/index.html` (UI + logic) -> Open-Meteo (live air data + geocoding, no key) and `api/chat.js` (Vercel serverless function) -> Gemini. The Gemini key exists only as a server-side environment variable.

## Deploy (free)
1. Get a Gemini key at https://aistudio.google.com/apikey (never share or commit it).
2. Push this repo to GitHub, then import it at https://vercel.com (framework: **Other**).
3. Add environment variable `GEMINI_API_KEY`. Optional: `HEALTH_TOKEN` (any long random text) to enable the live test at `/api/health?token=...`.
4. Deploy. Environment variables apply to new deployments, so **Redeploy** after changing them.

Local run: `npm i -g vercel`, copy `.env.example` to `.env`, run `vercel dev`.

## Security
See [SECURITY.md](SECURITY.md). Highlights: no secrets in the repo, same-site-only AI endpoint, topic filter, input caps, per-visitor and global rate limits, strict CSP and security headers, escaped rendering (XSS-tested), `/api/health` locked behind a token. Turn on GitHub **Secret scanning** and **Push protection** in your repo settings.

## Tests
```
npm install
npm test
```
54 automated tests cover the serverless function (validation, model discovery and fallback, rate limits, origin and topic checks), the health endpoint, CPCB maths at every breakpoint, the 24-hour averaging, window selection, scale toggle, XSS escaping and the offline fallback, streaming replies, search and location flows, voice input and live alerts.

## Honest limits
- Air data is a **model forecast** (Copernicus CAMS, about 45 km grid, 3-hourly steps interpolated hourly), not a street-level measurement. Check your local CPCB station for the official reading.
- India AQI is computed from PM2.5 and PM10 using CPCB breakpoints and a trailing 24-hour average. Official values use more pollutants.
- Safety guidance follows the stricter US scale. This is guidance, not medical advice.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Chat shows "Basic guidance mode" | The note says why. Usually the key is missing, rejected, or the free quota is used. Update `GEMINI_API_KEY` in Vercel and Redeploy. |
| Key suspended or exposed | Delete it in AI Studio, create a new one, update Vercel, Redeploy. |
| Page shows no data | Open-Meteo may be briefly unreachable. Retry in a minute. |
| 404 on the live link | Vercel Output Directory must be `public` (set in `vercel.json`). |

MIT licensed.
