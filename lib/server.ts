import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";

export function db() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim()
    .replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) throw new Error("Supabase não configurado: confira as variáveis de ambiente.");
  if (key.startsWith("sb_publishable_"))
    throw new Error("SUPABASE_SERVICE_ROLE_KEY está com a chave publicável. Troque pela chave secreta (sb_secret_...) ou service_role do Supabase e faça redeploy.");
  return createClient(url, key, { auth: { persistSession: false } });
}

export const sha = (s: string) =>
  crypto.createHash("sha256").update(s + (process.env.SESSION_SECRET || "")).digest("hex");

export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
export function checkPassword(pw: string, stored: string) {
  if (!stored?.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  const test = crypto.scryptSync(pw, salt, 64).toString("hex");
  const a = Buffer.from(hash), b = Buffer.from(test);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const newToken = () => crypto.randomBytes(32).toString("hex");
export const normCode = (s: string) => (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export function shortCode(prefix: string) {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[crypto.randomInt(chars.length)];
  return `${prefix}-${out}`;
}
export const cookieOpts = {
  httpOnly: true, sameSite: "lax" as const, path: "/",
  secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 30,
};

// Comparação de códigos sem vazar tempo de resposta.
export function safeEqual(a: string, b: string) {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
