import type { Brief } from "./api/types";

const ignored = new Set(
  "a an and are be can do does for from how i in is it me my of on our should the to us we what when where which who why with about".split(
    " ",
  ),
);

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !ignored.has(word));
}

/** Rank briefs by shared words. Rare words, such as product names, count for more. */
export function rankBriefs(question: string, briefs: Brief[]): Brief[] {
  const asked = new Set(words(question));
  if (asked.size === 0) {
    return [];
  }
  const vocab = briefs.map((brief) => new Set(brief.keywords.flatMap((word) => words(word))));
  const titles = briefs.map((brief) => new Set(words(brief.question)));
  const frequency = (word: string) => vocab.filter((set) => set.has(word)).length;
  return briefs
    .map((brief, index) => {
      let score = 0;
      for (const word of asked) {
        if (vocab[index]?.has(word)) {
          score += 1 / frequency(word);
        }
        if (titles[index]?.has(word)) {
          score += 0.1;
        }
      }
      return { brief, score };
    })
    .filter((item) => item.score >= 0.2)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.brief);
}
