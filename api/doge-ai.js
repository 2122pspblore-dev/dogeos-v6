const UPSTREAM = "https://dogeubos.2122pspblore.workers.dev/api/doge-ai";
const MAX_BODY_BYTES = 200 * 1024;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 2000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body);
  } catch {
    return res.status(400).json({ error: "Invalid JSON body." });
  }

  let encoded;
  try {
    encoded = JSON.stringify(body ?? {});
  } catch {
    return res.status(400).json({ error: "Invalid request body." });
  }
  if (Buffer.byteLength(encoded, "utf8") > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "Conversation is too long." });
  }

  if (!Array.isArray(body?.messages)) {
    return res.status(400).json({ error: "A messages array is required." });
  }

  const messages = body.messages
    .slice(-MAX_MESSAGES)
    .map((item) => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      content: String(item?.content ?? "").slice(0, MAX_MESSAGE_CHARS)
    }))
    .filter((item) => item.content.trim());

  if (!messages.length) {
    return res.status(400).json({ error: "At least one non-empty message is required." });
  }

  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const upstream = await fetch(UPSTREAM, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ messages }),
        signal: AbortSignal.timeout(25_000)
      });

      const payload = await upstream.text();
      let payloadJson = null;
      try { payloadJson = JSON.parse(payload); } catch {}
      const emptyModelResponse = payload.trim().length === 0 || payloadJson?.error === "Doge AI returned an empty response.";
      if (([502, 503, 504].includes(upstream.status) || (upstream.ok && emptyModelResponse)) && attempt < 2) {
        await wait(300 * (2 ** attempt));
        continue;
      }

      if (upstream.ok && emptyModelResponse) {
        return res.status(502).json({ error: "Doge AI returned an empty response after retries. Please try again." });
      }

      const contentType = upstream.headers.get("content-type");
      if (contentType) res.setHeader("Content-Type", contentType);
      return res.status(upstream.status).send(payload);
    } catch (error) {
      lastError = error;
      if (attempt < 2) await wait(300 * (2 ** attempt));
    }
  }

  console.error("Doge AI upstream unavailable after retries:", String(lastError || "unknown error"));
  return res.status(502).json({ error: "Doge AI is temporarily unavailable. Please try again shortly." });
}
