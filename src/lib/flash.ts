import type { ErrView } from "./errors";
export const errQuery = (v: ErrView) => `e=${encodeURIComponent(JSON.stringify(v))}`;
export function parseErr(s?: string): ErrView | null { try { return s ? (JSON.parse(s) as ErrView) : null; } catch { return null; } }
