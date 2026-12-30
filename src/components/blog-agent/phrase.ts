// The search phrase a blog is written and scored around, when nobody has typed one.
import type { AgentSettings } from "./types";

/** Words that introduce a topic but are not what people search for. */
const FILLER = new Set(
  ("a an the to of for in on at with from by is are be can do does did and or how what why when where which who your you our we it its this that these those " +
    "expect expecting during before after understanding managing manage treating treat dealing guide complete simple essential top best tips ways way things need know " +
    "about vs versus more than beyond right safe safely effective effectively every modern new common helps help get getting keep keeping choosing choose").split(" "),
);
/** These may sit inside a phrase ("eczema and psoriasis", "loss of hair"). */
const JOINERS = new Set(["and", "of"]);
const MAX_WORDS = 3;

/** Up to three telling words that stand together in the title. */
function fromTitle(title: string, brand: string): string {
  const clean = (brand ? title.replace(new RegExp(brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), " | ") : title)
    .toLowerCase()
    .replace(/[’']s\b/g, " |")
    .replace(/[^a-z0-9\s-]+/g, " | ");
  const runs: string[][] = [[]];
  const words = clean.split(/\s+/).filter(Boolean);
  words.forEach((w, i) => {
    const run = runs[runs.length - 1]!;
    const next = words[i + 1] ?? "";
    if (w !== "|" && !FILLER.has(w)) run.push(w);
    else if (JOINERS.has(w) && run.length && next !== "|" && !FILLER.has(next)) run.push(w);
    else if (run.length) runs.push([]);
  });
  const telling = (r: string[]) => r.filter((w) => !JOINERS.has(w)).length;
  const best = runs.find((r) => telling(r) >= 2) ?? runs.find((r) => telling(r) === 1) ?? [];
  const out: string[] = [];
  for (const w of best) {
    if (telling([...out, w]) > MAX_WORDS) break;
    out.push(w);
  }
  while (out.length && JOINERS.has(out[out.length - 1]!)) out.pop();
  return out.join(" ");
}

/** A phrase from Settings that fits the title, else a treatment named in it, else its main words. */
export function pickPhrase(title: string, s: AgentSettings): string {
  const t = title.toLowerCase();
  const titleWords = t.split(/\W+/);
  const listed = s.phrases
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((o) => ({ o, n: o.toLowerCase().split(/\s+/).filter((w) => titleWords.includes(w)).length }))
    .sort((x, y) => y.n - x.n)[0];
  if (listed?.n) return listed.o;
  const named = (s.profile?.links ?? [])
    .map((l) => l.term.toLowerCase())
    .filter((term) => t.includes(term))
    .sort((x, y) => y.length - x.length)[0];
  return named ?? (fromTitle(title, s.profile?.name?.trim() ?? "") || (listed?.o ?? ""));
}
