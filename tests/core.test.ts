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
