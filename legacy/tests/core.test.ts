import test from "node:test";
import assert from "node:assert/strict";
import { similarity } from "../src/lib/similarity.ts";
import { evaluate } from "../src/lib/monetization.ts";

test("similaridade alta para textos iguais, baixa para distintos", () => {
  const a = "buracos negros curvam o espaço tempo ao redor do horizonte de eventos com enorme gravidade";
  assert.ok(similarity(a, a) > 0.99);
  assert.ok(similarity(a, "receita de bolo de cenoura com cobertura de chocolate derretido bem doce") < 0.05);
});
test("monetização não inventa dados ausentes", () => {
  const [early] = evaluate(null, {});
  assert.ok(early.reqs.every((r) => r.current === null && r.met === null));
});
test("limiares oficiais", () => {
  const [early, ads] = evaluate({ subscribers: 600, views: 1, videos: 5, hiddenSubs: false, watchHours12m: 3100, shortsViews90d: null, publicUploads90d: 3, fetchedAt: "" }, {});
  assert.equal(early.reqs.find((r) => r.key === "subs")!.met, true);
  assert.equal(ads.reqs.find((r) => r.key === "subs")!.met, false);
  assert.equal(ads.reqs.find((r) => r.key === "hours")!.met, false);
});

import { splitScript } from "../src/lib/ai-tasks.ts";
import { buildSrt, timeline, wrap, pickTransition, TRANSITION_T } from "../src/lib/render.ts";
import { toView, AppError } from "../src/lib/errors.ts";

test("splitScript: cenas de ~18-45 palavras preservando todo o texto", () => {
  const t = "Primeira frase curta aqui. Segunda frase também curta mas com mais algumas palavras para somar. Terceira frase longa que continua por mais alguns termos até completar o limite desejado de palavras. Quarta. Quinta frase final com algum conteúdo extra para fechar bem o roteiro todo.";
  const parts = splitScript(t); assert.ok(parts.length >= 2);
  assert.equal(parts.join(" ").replace(/\s+/g, " "), t.replace(/\s+/g, " ")); for (const p of parts) assert.ok(p.split(" ").length <= 45);
});
test("timeline: duração total = soma das cenas − sobreposições; fala começa após o respiro", () => {
  const tl = timeline([{ audioDur: 4 }, { audioDur: 6 }, { audioDur: 2 }]);
  assert.equal(tl.durs.join(","), [5, 7, 3].join(",")); assert.equal(tl.total, 5 + 7 + 3 - 2 * TRANSITION_T);
  assert.equal(tl.starts[1], 5 - TRANSITION_T); assert.equal(tl.narrStarts[1], tl.starts[1] + TRANSITION_T);
});
test("SRT: tempos dentro da fala de cada cena e linhas limitadas", () => {
  const srt = buildSrt([{ narration: "um dois três quatro cinco seis sete oito nove dez onze doze", start: 1, dur: 6 }], 20);
  const times = [...srt.matchAll(/(\d\d):(\d\d):(\d\d),(\d{3}) --> (\d\d):(\d\d):(\d\d),(\d{3})/g)];
  assert.ok(times.length >= 3); const sec = (h: string, m: string, s: string, ms: string) => +h * 3600 + +m * 60 + +s + +ms / 1000;
  assert.ok(sec(...(times[0].slice(1, 5) as [string, string, string, string])) >= 1); assert.ok(sec(...(times.at(-1)!.slice(5, 9) as [string, string, string, string])) <= 7.01);
  for (const l of srt.split("\n")) if (!/^\d+$|-->|^$/.test(l)) assert.ok(l.length <= 20);
});
test("wrap e transições", () => { assert.equal(wrap("aaa bbb ccc", 7), "aaa bbb\nccc"); assert.equal(pickTransition("dissolve", 0), "dissolve"); });
test("errors: AppError preserva os 6 campos exigidos; erro de rede é retryable", () => {
  const v = toView(new AppError({ what: "X", why: "Y", integration: "Z", missing: ["K"], fix: "F", retryable: false }), { what: "w", integration: "i" });
  assert.deepEqual(Object.keys(v).sort(), ["fix", "integration", "missing", "retryable", "what", "why"]);
  assert.equal(toView(new Error("fetch failed"), { what: "w", integration: "i" }).retryable, true);
});
