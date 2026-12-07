const STOP = new Set("a o as os de da do das dos e em um uma para por com que se na no nas nos the of and to in is".split(" "));
function shingles(text: string, n = 4): Set<string> {
  const w = text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/).filter((x) => x && !STOP.has(x));
  const s = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) s.add(w.slice(i, i + n).join(" "));
  return s;
}
/** Similaridade de Jaccard por shingles de 4 palavras (0..1). */
export function similarity(a: string, b: string): number {
  const A = shingles(a), B = shingles(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
export function maxSimilarity(script: string, previous: { id: string; topic: string; script: string }[]) {
  let best = { score: 0, id: null as string | null, topic: null as string | null };
  for (const p of previous) {
    const s = similarity(script, p.script);
    if (s > best.score) best = { score: s, id: p.id, topic: p.topic };
  }
  return best;
}
/** Estrutura repetitiva: abertura/encerramento idênticos entre roteiros. */
export function repeatedOpening(script: string, previous: string[]): boolean {
  const open = (s: string) => s.trim().split(/\s+/).slice(0, 12).join(" ").toLowerCase();
  return previous.some((p) => open(p) === open(script));
}
