import crypto from "node:crypto";

function key(): Buffer {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 32) throw new Error("APP_SECRET ausente ou com menos de 32 caracteres (veja .env.example).");
  return crypto.createHash("sha256").update(s).digest();
}
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
export function decrypt(blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  return `${salt.toString("base64")}.${crypto.scryptSync(pw, salt, 64).toString("base64")}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [s, h] = stored.split(".");
  const calc = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64);
  return crypto.timingSafeEqual(calc, Buffer.from(h, "base64"));
}
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const uid = () => crypto.randomUUID();
