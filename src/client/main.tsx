import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";

import { gameCode } from "../shared/game/state.ts";
import { isLocale, localeCookieHeader } from "../shared/locales.ts";
import { LocaleContext } from "./messages.ts";
import { GamePage } from "./pages/game/game.tsx";
import { Home, Landing } from "./pages/landing/landing.tsx";

const [, locale, segment, rawCode, mode] = location.pathname.split("/");
const watching = mode === "watch";
const parsed = segment === "g" && rawCode ? gameCode.safeParse(rawCode) : null;

function Game({ code }: { code: string }) {
  const [invite, setInvite] = useState(false);
  if (invite) return <Landing invite={code} />;
  return <GamePage code={code} watching={watching} onInvite={() => setInvite(true)} />;
}

if (!isLocale(locale)) {
  location.replace("/");
} else if (parsed && !parsed.success) {
  location.replace(`/${locale}?error=GAME_NOT_FOUND`);
} else {
  const code = parsed?.data ?? null;
  document.documentElement.lang = locale;
  document.cookie = localeCookieHeader(locale);
  if (code && code !== rawCode) {
    history.replaceState(null, "", `/${locale}/g/${code}${watching ? "/watch" : ""}`);
  }

  createRoot(document.getElementById("app") as HTMLElement).render(
    <LocaleContext value={locale}>
      <QueryClientProvider client={new QueryClient()}>
        {code ? <Game code={code} /> : <Home />}
      </QueryClientProvider>
    </LocaleContext>,
  );
}
