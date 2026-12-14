// Sending Telegram messages from the background jobs.

// TELEGRAM_CHAT_ID can hold several chats separated by commas, e.g.
// "5965233038,123456789,-1001234567890" (your account, a second account,
// a group). Every alert goes to all of them.
function chatIds() {
  return (process.env.TELEGRAM_CHAT_ID ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export function telegramConfigured() {
  return !!process.env.TELEGRAM_BOT_TOKEN && chatIds().length > 0;
}

async function sendTo(chatId: string, html: string) {
  const response = await fetch(
    `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    }
  );
  const data = (await response.json()) as { ok?: boolean; description?: string };
  if (!data.ok) throw new Error(`Telegram (${chatId}): ${data.description || response.status}`);
}

// Sends to every chat. One chat failing (e.g. the bot was removed from a
// group) doesn't stop the others; it only fails if none worked.
export async function sendTelegram(html: string) {
  const ids = chatIds();
  const results = await Promise.allSettled(ids.map((id) => sendTo(id, html)));
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  for (const f of failed) console.error(f.reason instanceof Error ? f.reason.message : f.reason);
  if (ids.length && failed.length === ids.length) throw new Error("Telegram: no chat received the message");
}

// Private messages to you (the owner) only, e.g. "a job has stopped".
// Set TELEGRAM_ADMIN_CHAT_ID to your own chat ID; subscribers never see these.
export function adminConfigured() {
  return !!process.env.TELEGRAM_BOT_TOKEN && !!process.env.TELEGRAM_ADMIN_CHAT_ID?.trim();
}

export async function sendAdminTelegram(html: string) {
  const id = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim();
  if (!process.env.TELEGRAM_BOT_TOKEN || !id) return;
  await sendTo(id, html);
}

export function esc(text: unknown) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function money(n: unknown) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}
