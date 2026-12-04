# Security

- **No secrets in this repository.** The Gemini key lives only in a Vercel environment variable (`GEMINI_API_KEY`). `.env` files are git-ignored. Never paste a key in code, README, screenshots, chats or videos.
- **Enable GitHub Secret scanning + Push protection** (repo Settings > Code security) so an accidental key is blocked before it is pushed.
- **The AI endpoint is not an open proxy:** same-site requests only, air/health/home topics only, small inputs, per-visitor and global rate limits.
- **`/api/health`** runs a live Gemini test only when called with the secret `HEALTH_TOKEN`.
- **Privacy:** the city, household choices and questions are sent to Google Gemini to produce answers. City search text goes to Open-Meteo (or OpenStreetMap as a backup). The Speak button uses the browser's own speech service. The app stores nothing on a server; preferences stay in the browser (localStorage).
- **If a key is ever exposed:** delete it in Google AI Studio, create a new one, update `GEMINI_API_KEY` in Vercel and redeploy.
- Report a vulnerability by opening a private security advisory on GitHub.
