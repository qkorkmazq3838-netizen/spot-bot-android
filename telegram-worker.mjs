const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function telegram(token, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json();
  return response.ok && body.ok ? body.result : null;
}

async function findPrivateChat(env, code) {
  if (env.TELEGRAM_CHAT_ID) return json({ error: "Setup is already complete" }, 409);
  if (typeof code !== "string" || !/^kripto-kurulum-[a-zA-Z0-9-]{8,64}$/.test(code)) {
    return json({ error: "Invalid setup code" }, 400);
  }

  const updates = await telegram(env.TELEGRAM_BOT_TOKEN, "getUpdates", {
    allowed_updates: ["message"],
    limit: 100,
  });
  if (!Array.isArray(updates)) return json({ error: "Could not read Telegram updates" }, 502);

  const chatIds = new Set();
  for (const { message } of updates) {
    if (message?.chat?.type === "private" && message.text === code) {
      chatIds.add(String(message.chat.id));
    }
  }
  if (chatIds.size !== 1) return json({ error: "Expected one matching private chat" }, 404);
  return json({ chat_id: [...chatIds][0] });
}

async function sendNotification(env, text) {
  if (!/^\d+$/.test(env.TELEGRAM_CHAT_ID ?? "")) {
    return json({ error: "Private destination chat is not configured" }, 503);
  }
  if (typeof text !== "string" || !text.trim() || text.length > 3000) {
    return json({ error: "A message of 1–3000 characters is required" }, 400);
  }

  const result = await telegram(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
    chat_id: env.TELEGRAM_CHAT_ID,
    text: text.trim(),
    link_preview_options: { is_disabled: true },
  });
  if (!result) return json({ error: "Telegram did not accept the message" }, 502);
  return json({ ok: true, message_id: result.message_id });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/health") return json({ ok: true });
    if (path !== "/chat-id" && path !== "/notify") return json({ error: "Not found" }, 404);
    if (request.method !== "POST") return json({ error: "POST required" }, 405);
    if (!env.RELAY_KEY || request.headers.get("Authorization") !== `Bearer ${env.RELAY_KEY}`) {
      return json({ error: "Unauthorized" }, 401);
    }
    if (!env.TELEGRAM_BOT_TOKEN) return json({ error: "Telegram is not configured" }, 503);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "JSON object required" }, 400);
    }
    try {
      if (path === "/chat-id") return await findPrivateChat(env, body.code);
      return await sendNotification(env, body.text);
    } catch {
      return json({ error: "Could not reach Telegram" }, 502);
    }
  },
};
