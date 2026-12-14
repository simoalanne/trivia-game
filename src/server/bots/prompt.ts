import type { Playing } from "../../shared/game/state.ts";
import type { VisibleToken } from "../../shared/game/view.ts";
import type { Locale } from "../../shared/locales.ts";

// Models read English language names more reliably than codes or endonyms.
const languageNames: Record<Locale, string> = { en: "English", fi: "Finnish" };

const rules = `
You are {name}, a player in a turn-based trivia game.

A card has a question and up to 10 entries. On your turn you make exactly one move:
- answer: give the answer to one open entry. Right: +1 round point, and the turn passes.
  Wrong: your round points drop to 0.
- bank: keep your round points, but you sit out the rest of this card.
Round points are added to your total when the card ends.

Not sure whether to answer or bank? Call check_scores first: the standings show whether you must
answer to catch up, can bank to keep your lead, or the match is already decided either way.`;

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

const label = (token: VisibleToken) => token.text ?? `[${token.media?.kind.toLowerCase()}]`;

/**
 * The turn with the card on it, so the model can move in its first reply. Built from what every
 * player sees (`GameView`'s tokens), never the game itself, so it can't hold an unrevealed answer.
 */
export function turn(game: Playing<VisibleToken>, me: string) {
  const { round } = game;
  const points = round.points[me] ?? 0;
  const open = round.tokens.flatMap((t, i) => (t.outcome ? [] : [`${i}: ${label(t)}`]));
  const answered = round.tokens.flatMap((t, i) =>
    t.outcome ? [`${i}: ${label(t)} = ${t.answer}`] : [],
  );
  return [
    // Without its stake in view, a model that admits it doesn't know an answer still guesses,
    // reasoning it has nothing to lose: the one thing that gets it to bank is knowing its points.
    `Your turn. Card ${game.roundNumber} of ${game.queue.length}. You hold ${points} round point${points === 1 ? "" : "s"} on this card.`,
    `Question: ${round.prompt}`,
    round.choices && `Choices: ${round.choices.join(" | ")}`,
    `Open entries:\n${open.join("\n")}`,
    answered.length > 0 && `Answered:\n${answered.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
