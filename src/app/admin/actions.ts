"use server";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { setUserStatus, setUserPlan, adjustCredits, savePlan } from "@/lib/admin";
import { setPricing, applyPricing, refreshRate, PRICING_DEFAULTS, type PricingKey } from "@/lib/pricing";
import { toView } from "@/lib/errors";
import { errQuery } from "@/lib/flash";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Number(str(f, k));
/** Cada ação exige sessão válida e o backend (lib/admin) confere o papel de proprietário no banco. */
async function run(path: string, ok: string, fn: (actorId: string) => void): Promise<never> {
  const u = await requireUser(); let v;
  try { fn(u.id); } catch (e) { v = toView(e, { what: "Administração", integration: "Administração", userId: u.id }); }
  redirect(`${path}${path.includes("?") ? "&" : "?"}${v ? errQuery(v) : `ok=${encodeURIComponent(ok)}`}`);
}
export async function setStatusAction(f: FormData) { const id = str(f, "userId"), st = str(f, "status") as "active" | "suspended"; await run(`/admin/users/${id}`, st === "suspended" ? "Conta suspensa (sessões encerradas)." : "Conta reativada.", (a) => setUserStatus(a, id, st)); }
export async function setPlanAction(f: FormData) { const id = str(f, "userId"); await run(`/admin/users/${id}`, "Plano atualizado.", (a) => setUserPlan(a, id, str(f, "planId") || null)); }
export async function creditsAction(f: FormData) {
  const id = str(f, "userId"); const d = num(f, "delta"); const sign = f.get("op") === "remove" ? -1 : 1;
  await run(`/admin/users/${id}`, "Créditos ajustados e registrados na auditoria.", (a) => { adjustCredits(a, id, sign * Math.abs(d), str(f, "reason"), str(f, "idem") || undefined); });
}
export async function savePlanAction(f: FormData) {
  const price = str(f, "price");
  await run("/admin/plans", "Plano salvo.", (a) => { savePlan(a, { id: str(f, "id") || undefined, name: str(f, "name"), monthlyCredits: num(f, "credits"), maxDurationSec: num(f, "maxDuration"), maxAiClips: num(f, "maxClips"),
    maxResolution: str(f, "maxRes") || "720P", priceCents: price === "" ? null : Math.round(Number(price.replace(",", ".")) * 100), active: f.get("active") === "on", maxVideosPerWeek: Number(str(f, "perWeek") || 7), isDefault: f.get("isDefault") === "on" }); });
}

export async function pricingAction(f: FormData) {
  const patch: Partial<Record<PricingKey, number>> = {};
  for (const k of Object.keys(PRICING_DEFAULTS) as PricingKey[]) if (str(f, k) !== "") patch[k] = Number(str(f, k).replace(",", "."));
  await run("/admin/plans", "Parâmetros salvos.", (a) => setPricing(a, patch));
}
export async function applyPricingAction() { await run("/admin/plans", "Preços dos planos recalculados a partir do modelo de custo.", (a) => { applyPricing(a); }); }
export async function refreshRateAction() {
  const u = await requireUser(); let v;
  try { await refreshRate(u.id); } catch (e) { v = toView(e, { what: "Atualizar câmbio", integration: "API de câmbio", userId: u.id }); }
  redirect(`/admin/plans?${v ? errQuery(v) : "ok=" + encodeURIComponent("Câmbio atualizado.")}`);
}
