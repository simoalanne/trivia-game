---
name: trivia-cards
description: Write, review or fix trivia cards (ORDER, CHOICES, OPEN), by hand or through the trivia MCP tools, in English or Finnish. Use whenever creating or editing cards.
---

# Writing trivia cards

A wrong answer loses everything unbanked, so every entry must be answerable by knowing something, never by reading the entry closely. A free entry cheapens the card; a disputed fact ruins the round.

Players mostly pick answers from a list, but a typed answer must contain the whole stored answer (one extra word is fine). Store the answer in its natural form. When players could reasonably type a shorter form than the one stored, say which form you want in the prompt, e.g. "(full name)". Do this only when it is genuinely unclear.

## Principles

- **One checkable right answer.** Pin facts that change or depend on a source in the prompt: "(2019; 1 = most)", "at Paris 2024". Test each answer two ways: would someone who knows the topic call it wrong or ambiguous, and does a quick search return it? If not, fix the entry.
- **Giveaways.** Ban only what anyone reading the card can't miss: the entry copies the answer or spells it out in the card's own language ("Turkish Airlines" → Turkey, "Google Translate" → Google, "Ruth Elizabeth Davis" → Bette Davis). Inference stays fair even when it's easy for some players: through another language (piña colada → pineapple juice, Les Bleus → France), a word root (watercolour → aquarelle) or general knowledge. A name that misleads makes a good trap (the Hundred Years' War lasted 116 years; frites → Belgium).
- **Choose subjects that aren't named after their answers.** Fashion houses → founders or airlines → countries hand out one giveaway after another. A single overlap is fine when the overlap is the fact worth knowing (Joey Ramone → Ramones: every member took the band's name) and the rest of the card is hard.
- **Same shape for every answer.** All surnames, all countries, all single words. In pick mode, the answer that looks different is guessed by elimination.
- **Disambiguate in the entry, without hinting:** "Titanic (1997)", "Rumours (Fleetwood Mac)", and do it the same way on every entry.
- **Distractors from the same shelf.** Victorian novels not by Dickens; non-NATO countries in Europe.
- **Playable by a typical group.** Most entries should be ones players half-know and can argue towards. A card only specialists can answer gets skipped, as does one everyone finds trivial. Pitch entries to the group's baseline for the topic: on mainstream topics go past the famous core, on niche topics the famous core is already enough.
- **Difficulty describes the whole card.** Mix a few easy entries with a few hard ones, but don't pad a HARD card with entries that have only one possible answer ("Human on the Moon" → United States).
- **Tags.** The first tag is an existing main topic (look them up with `cards_query`); file a subject under the same topic every time.
- **Language.** Write Finnish cards natively, with Finnish names, rather than translating English ones.
- **Short.** Prompts are a few words; an entry names the thing.

## ORDER

DO

- Composers by birth year (1 = earliest): Monteverdi 1567 … Tchaikovsky 1840
- Islands by area (1 = largest): Greenland, New Guinea, Borneo … Ellesmere Island
- Bands by number of studio albums (2019; 1 = most): Rush 19, Iron Maiden 16 … Joy Division 2

Name what is ranked and the direction. Neighbours should be clearly apart, with a few close calls on a HARD card.

DON'T

- Rank things whose names encode the order: wars by duration (Seven Years', Six-Day), Boeing 707/727/737/747 or Airbus A300/A320/A380 by first flight.
- Rank values that are effectively tied or depend on a definition: volleyball net 2.43 m vs football crossbar 2.44 m; alphabets whose letter count is disputed.
- Leave the subject out: "By official height" (of what?).

## CHOICES

DO

- Monet, Manet or Renoir?: Water Lilies, Olympia, Luncheon of the Boating Party
- Is a novel by Charles Dickens: Bleak House = Yes, The Woman in White = No, Vanity Fair = No
- Has French as an official language: Belgium = Yes, Algeria = No, Lebanon = No

Spread the entries roughly evenly over the options. The best No entries sound like a Yes.

DON'T

- Put an option's name in an entry unless some entries for other options share it too: "Soy sauce" for "Is made from soybeans", "Applejack" → Apples, "Makes magnets attract" → Electromagnetism, "Spain" for "Spanish or Portuguese?". French house = Yes beside Detroit house = No is fine.
- Write entries that just ask a second, easier question: with Shinkansen, TGV and ICE as options, "Introduced in Germany" asks for the country, and "Short for Inter-City Express" answers itself.

## OPEN

DO

- Which artist's song?: Tubthumping (1997) = Chumbawamba, The Ballroom Blitz (1973) = Sweet
- Which constellation is this star in?: Betelgeuse = Orion, Arcturus = Boötes
- Which stage name does this musician use?: Reginald Dwight = Elton John, Shawn Carter = Jay-Z

More distinct answers play better in pick mode.

DON'T

- Pick subjects named after their answer: fashion houses → founders (Versace, Vivienne Westwood), Dyson/Dell → founder, Diesel engine → Diesel, Pisco sour → Pisco, Mario → Super Mario, King James → LeBron James, Ruth Elizabeth Davis → Bette Davis.
- Give two things as one answer: "Banting and Best", "Bill Gates and Paul Allen". Choose subjects that have a single answer.
- Mix answer forms: "Yen", "Won" next to "Norwegian krone"; "William I" next to "Otto von Bismarck"; "The Flash" next to "Hulk".
- Accept a clue with several right answers: "Has three hearts" (every cephalopod), Lyon's river (Rhône and Saône), collective nouns with common alternatives (geese: gaggle or skein).

## Media

Use an image or sound as the entry only when seeing or hearing it is the question (a flag, a painting, a birdsong). Avoid files whose title or visible text shows the answer.

## When to use the MCP tools

- `cards_query` before writing: skip subjects that already have a card unless you take a clearly different angle, and reuse the existing tags. Use it also to check a set of cards, such as answers repeated across cards or topics a language lacks.
- Web search to check a fact you aren't sure of, against the source that owns it: the record keeper, official body, publisher or rights holder. Wikipedia and other encyclopedias only point to that source. Don't search to restate what you already know. When sources disagree, pick other entries.
- `wikidata_sparql` and `commons_*` only for media entries: finding subjects that have an image or sound, and the file itself. Check that the file shows the subject.
- Write cards from good references, review each against this file, then create them a few at a time in one collection per session. Don't edit or delete cards you didn't write unless asked.
