// Частый пинг (GitHub Actions, каждые 5 минут): публикует посты, у которых наступило заданное владельцем время.
// Публикует только то, что владелец уже заказал на это время, поэтому пароль не нужен.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { tickJob } from "../lib/flow";

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    return res.status(200).json({ ok: true, result: await tickJob() });
  } catch (e: any) {
    console.error("tick failed", e);
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
