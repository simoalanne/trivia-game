import { mkdirSync } from "node:fs";

import { getRotatingFileSink } from "@logtape/file";
import {
  configureSync,
  getAnsiColorFormatter,
  getConsoleSink,
  getJsonLinesFormatter,
  getLogger,
  jsonLinesFormatter,
  parseLogLevel,
  withFilter,
} from "@logtape/logtape";

// Vercel's filesystem is read-only and its log viewer wants one JSON object a line, so the bot
// trace file and colors are for running on your own machine only.
const local = !process.env.NODE_ENV || process.env.NODE_ENV === "development";
const BOT_TRACE = "logs/bots.jsonl";
if (local) mkdirSync("logs", { recursive: true });

configureSync({
  // `bun --hot` evaluates this module again on every change.
  reset: true,
  sinks: {
    console: withFilter(
      getConsoleSink({
        formatter: local ? getAnsiColorFormatter({ value: "bare" }) : jsonLinesFormatter,
      }),
      parseLogLevel(process.env.LOG_LEVEL || "info"),
    ),
    bots: local
      ? getRotatingFileSink(BOT_TRACE, {
          formatter: getJsonLinesFormatter({ message: "template" }),
          // A match script killed mid-game would otherwise lose the turns still in the buffer.
          bufferSize: 0,
          maxSize: 10 * 1024 * 1024,
          maxFiles: 3,
        })
      : () => {},
  },
  loggers: [
    { category: ["logtape", "meta"], lowestLevel: "warning", sinks: ["console"] },
    { category: ["trivia"], lowestLevel: "debug", sinks: ["console"] },
    { category: ["trivia", "bots"], sinks: ["bots"] },
  ],
});

/** A logger under `trivia`, e.g. `log("bots")`. Debug only reaches the console with LOG_LEVEL=debug. */
export const log = (...category: string[]) => getLogger(["trivia", ...category]);
