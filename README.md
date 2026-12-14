# Trivia

A turn-based trivia game for 1 to 4 players around one board. Host a game, share the code, and take turns revealing the answers around each question card. A right answer scores a point, a wrong one wipes your points for the round, and banking keeps them but sits you out until the next card.

```sh
cp .env.example .env
docker compose up -d   # Postgres on port 5434, Redis on 6380
bun install
bun db:push            # applies src/server/db.ts to DATABASE_URL and creates the card_reader role
bun db:seed            # replaces the seed cards with scripts/seed.json
bun dev                # restarts on server changes; reload the page for client ones
```

`bun dev` serves `src/client/index.html` as a Bun HTML import. Vercel doesn't support HTML imports, so production serves a prebuilt copy instead: `bun run build` writes it to `dist/client`, and `bun start` serves it.

Cards live in Postgres (`DATABASE_URL`). Games live in Redis (`REDIS_URL`) and expire ten minutes after their last change; each change is published through Redis pub/sub, so it reaches every server instance.

Manage the cards with an agent over MCP:

```sh
claude mcp add --transport http trivia http://localhost:3000/mcp --header "Authorization: Bearer $OWNER_TOKEN"
```

Bots are LLM players a host can seat in the lobby, or hand a seat to between cards. They run on any OpenAI-compatible Chat Completions server, set by `BOT_MODEL`, `BOT_BASE_URL` and `BOT_API_KEY`; leave `BOT_MODEL` empty to turn them off. Locally, Ollama with `qwen3.5:9b` works. Each turn is one short tool-calling run (`src/server/bots/`), and the server logs one line per turn with the tools the bot used.
