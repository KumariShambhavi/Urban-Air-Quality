// GET /api/health
// Public: only says whether a key is configured (no outside calls, no quota used).
// With ?token=<HEALTH_TOKEN> (a secret you set in Vercel) it also runs a live Gemini test. Never returns the key.
const crypto = require('crypto');
const { getModels } = require('./_models');

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.GEMINI_API_KEY, token = process.env.HEALTH_TOKEN;
  let supplied = ''; try { supplied = new URL(req.url || '/', 'http://x').searchParams.get('token') || ''; } catch {}
  if (!key) return res.status(200).json({ keyPresent: false, hint: 'Add GEMINI_API_KEY in Vercel > Settings > Environment Variables, then Redeploy.' });
  if (!token || !same(supplied, token)) return res.status(200).json({ keyPresent: true, hint: token ? 'Add ?token=YOUR_HEALTH_TOKEN for a live test.' : 'Set HEALTH_TOKEN in Vercel to enable the live test.' });

  const { models, discovered, listStatus } = await getModels(key);
  const model = models[0], started = Date.now(), ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 20000);
  let result;
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Say OK' }] }], generationConfig: { maxOutputTokens: 16 } })
    });
    result = { model, status: r.status, ok: r.ok };
  } catch (e) { result = { model, status: e.name === 'AbortError' ? 'timeout' : 'network', ok: false }; }
  finally { clearTimeout(timer); }
  res.status(200).json({ keyPresent: true, working: result.ok, listStatus, modelsYourKeyCanUse: discovered.slice(0, 8), tested: result, ms: Date.now() - started,
    hint: result.ok ? 'AI is working.' : '400/403 = key invalid or restricted; 429 = quota used; 404 = model unavailable; timeout = Google too slow.' });
};
