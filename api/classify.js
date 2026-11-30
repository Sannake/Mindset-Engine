// Mindset Engine prototype: optional GPT scoring endpoint (Vercel serverless function).
//   GET  /api/classify  -> { ready, model }   (lets the page know a model is available)
//   POST /api/classify  { pages: [{ id, title, text }] } -> { model, pages: [...] }
// Environment: OPENAI_API_KEY (required), OPENAI_MODEL (optional, default gpt-4o-mini).
// The key stays on the server. The prompt is fixed here, so callers can only ask for this
// page classification, not send their own instructions. Inputs are size-limited.
// Before sharing the URL widely, add rate limiting or a login: anyone who can open the page
// can make it spend tokens on your key.
"use strict";
const MAX_PAGES = 12, MAX_TITLE = 300, MAX_TEXT = 6000;

function buildClassifyPrompt(items) {
  const imgs = items.filter(it => it.hasImage);
  return [
    "You classify web pages for a contextual advertising prototype. Describe each PAGE: what it is about and what it is set up to help with. Never describe or guess about any reader or person.",
    "Return one result per page with these fields:",
    "- id: the id given.",
    "- vertical: one of \"bfsi\" (personal finance: banking, loans, credit, investing, insurance, tax), \"auto\", \"travel\", \"health\", or \"unknown\" if none fits.",
    "- topic: a short path such as \"Personal finance > Home loans\" (60 characters at most).",
    "- mindset: probabilities that sum to 1 for research (explains or teaches), compare (weighs options against each other), buy (helps complete an application, booking or purchase now), browse (news, stories or entertainment to read casually).",
    "- sensitivity: independent probabilities from 0 to 1 that the page is about debt_hardship (someone struggling with debt, default, collections or recovery), health_symptoms (personal symptoms or a medical condition), tragedy (accidents, deaths, disasters or violence). Judge what the page is about, not isolated words.",
    "- confidence: 0 to 1, how sure you are of this whole result.",
    "- evidence: up to 5 pairs [phrase, label]. Each phrase must be copied exactly from the page title or text, 1 to 8 words. Each label is one of research, compare, buy, browse, debt_hardship, health_symptoms, tragedy.",
    "- image_tags: if an image is attached for the page, up to 6 short words or phrases saying what the image shows; otherwise an empty list. Judge the page's sensitivity from its text and its image together.",
    "Reply with JSON only, in this shape: {\"pages\":[{\"id\":\"...\",\"vertical\":\"...\",\"topic\":\"...\",\"mindset\":{\"research\":0,\"compare\":0,\"buy\":0,\"browse\":0},\"sensitivity\":{\"debt_hardship\":0,\"health_symptoms\":0,\"tragedy\":0},\"confidence\":0,\"evidence\":[[\"phrase\",\"label\"]],\"image_tags\":[]}]}",
    "",
    imgs.length ? "IMAGES: the attached images are in this order: " + imgs.map((it, i) => (i + 1) + " = page " + it.id).join(", ") + "." : "No images are attached.",
    "PAGES (JSON):",
    JSON.stringify(items.map(it => ({ id: it.id, title: it.title, text: it.text })))
  ].join("\n");
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 200000) throw new Error("too large"); }
  return raw ? JSON.parse(raw) : null;
}

module.exports = async function handler(req, res) {
  const key = process.env.OPENAI_API_KEY, model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  if (req.method === "GET") return send(res, 200, { ready: !!key, model: key ? model : null });
  if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
  if (!key) return send(res, 503, { error: "OPENAI_API_KEY is not set on the server." });

  const origin = req.headers && req.headers.origin, host = req.headers && req.headers.host;
  try { if (origin && host && new URL(origin).host !== host) return send(res, 403, { error: "Cross-origin requests are not accepted." }); }
  catch (e) { return send(res, 403, { error: "Bad origin." }); }

  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, { error: "Body must be JSON." }); }
  const pages = body && Array.isArray(body.pages) ? body.pages : null;
  if (!pages || !pages.length || pages.length > MAX_PAGES) return send(res, 400, { error: "Send 1 to " + MAX_PAGES + " pages." });
  const items = [];
  for (const p of pages) {
    if (!p || typeof p.id !== "string" || !/^[A-Za-z0-9_-]{1,60}$/.test(p.id) || typeof p.text !== "string" || !p.text.trim())
      return send(res, 400, { error: "Each page needs an id (letters, digits, - or _) and non-empty text." });
    items.push({ id: p.id, title: typeof p.title === "string" ? p.title.slice(0, MAX_TITLE) : "", text: p.text.slice(0, MAX_TEXT) });
  }

  let r;
  try {
    r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        ...(/^gpt-4/.test(model) ? { temperature: 0 } : {}),
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: buildClassifyPrompt(items) }]
      })
    });
  } catch (e) { return send(res, 502, { error: "Could not reach the model provider." }); }
  if (!r.ok) return send(res, 502, { error: "The model provider returned HTTP " + r.status + "." });
  let parsed;
  try { const j = await r.json(); parsed = JSON.parse(j.choices[0].message.content); }
  catch (e) { return send(res, 502, { error: "The model's reply was not valid JSON." }); }
  // The page re-validates every field (clamping, evidence checked against the text) before use.
  return send(res, 200, { model, pages: parsed && Array.isArray(parsed.pages) ? parsed.pages : [] });
};
