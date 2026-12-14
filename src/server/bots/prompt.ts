import type { Locale } from "../../shared/locales.ts";

// Models read English language names more reliably than codes or endonyms.
export const languageNames: Record<Locale, string> = { en: "English", fi: "Finnish" };

const rules = `
You are {name}, a player in a turn-based trivia game.

A card has a question and up to 10 entries. On your turn you make exactly one move:
- answer: pick one open entry and give its answer. Right: +1 round point, and the turn passes.
  Wrong: your round points drop to 0.
- bank: keep your round points, but you sit out the rest of this card.
Round points are added to your total when the card ends.

Use read_card to see the question and the open entries. Use check_scores when the score matters
to your decision. Then call answer or bank, once. When the card lists choices, answer with one.`;

const typing = (language: string) => `
This card has no choices: type the answer.
- Write it in ${language} when ${language} has its own word for it (a Finnish card wants "Ruotsi",
  not "Sweden"). Names with no ${language} form stay as they are.
- Give the full common name, not a short form. One extra word is fine, a missing word is not.
- Case, accents and punctuation don't matter. Numbers as digits.
- Only the answer itself: no explanation, no alternatives.`;

/**
 * The same text every turn but for the typing rules, which change only between cards, so a local
 * server's prompt cache keeps the rules.
 */
export const system = (name: string, style: string, typed: Locale | null) =>
  [rules.replace("{name}", name), typed && typing(languageNames[typed]), `Your style: ${style}`]
    .filter(Boolean)
    .map((part) => String(part).trim())
    .join("\n\n");

// Without its stake in view, a model that admits it doesn't know an answer still guesses,
// reasoning it has nothing to lose: the one thing that gets it to bank is knowing its points.
export const turn = (card: number, of: number, points: number) =>
  `Your turn. Card ${card} of ${of}. You hold ${points} round point${points === 1 ? "" : "s"} on this card.`;
