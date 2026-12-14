import { isDefinedError } from "@better-rest/core";
import { useMutation } from "@tanstack/react-query";
import { EyeIcon } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { gameCode } from "../../../shared/game/state.ts";
import { client, queries } from "../../api.ts";
import { Footer } from "../../components/footer.tsx";
import { Header } from "../../components/header.tsx";
import { appName, useLocale, useMessages, type Messages } from "../../messages.ts";
import { DemoBoard } from "./demo-board.tsx";

const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

function failure(error: unknown, t: Messages) {
  if (!isDefinedError(error, client.games.join)) return t.somethingWrong;
  if (error.code === "ACTION_REJECTED") return t.rejections[error.data.reason];
  return error.code === "GAME_NOT_FOUND" ? t.joinErrors.GAME_NOT_FOUND : t.somethingWrong;
}

export function Home() {
  const locale = useLocale();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    client.games.session().then(
      ({ body }) => (body ? location.replace(`/${locale}/g/${body.code}`) : setChecked(true)),
      () => setChecked(true),
    );
  }, [locale]);
  if (!checked) return <div className="shell" aria-busy="true" />;
  return (
    <Landing notFound={new URLSearchParams(location.search).get("error") === "GAME_NOT_FOUND"} />
  );
}

export function Landing({ notFound, invite }: { notFound?: boolean; invite?: string }) {
  const t = useMessages();
  const locale = useLocale();
  const [message, setMessage] = useState(notFound ? t.joinErrors.GAME_NOT_FOUND : null);
  const enter = {
    onSuccess: ({ body }: { body: { code: string } | null }) =>
      body && location.assign(`/${locale}/g/${body.code}`),
    onError: (cause: unknown) => setMessage(failure(cause, t)),
  };
  const create = useMutation(queries.games.create.mutationOptions(enter));
  const join = useMutation(queries.games.join.mutationOptions(enter));
  const pending = create.isPending || join.isPending;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    const name = field(form, "name");
    if (!name) return setMessage(t.joinErrors.NAME);
    if (form.get("intent") === "host") return create.mutate({ body: { name } });
    const code = gameCode.safeParse(invite ?? field(form, "code"));
    if (!code.success) return setMessage(t.joinErrors.CODE);
    join.mutate({ params: { code: code.data }, body: { name } });
  };

  return (
    <div className="shell">
      <title>{invite ? `${t.join} ${invite} · ${appName}` : appName}</title>
      <Header path={invite && `/g/${invite}`} />
      <main className="grid flex-1 grid-cols-1 content-start items-center gap-6 pt-[2vh] [grid-template-areas:'title''play''demo''rules'] md:grid-cols-[minmax(0,1fr)_minmax(300px,380px)] md:content-center md:gap-x-12 md:pt-[3vh] md:[grid-template-areas:'title_play''demo_play''rules_play']">
        <div className="[grid-area:title]">
          <h1 className="font-display text-[clamp(48px,8vw,96px)] leading-[0.9] font-extrabold tracking-[-0.04em]">
            {invite ? `${t.join} ${invite}` : appName}
          </h1>
          <p className="mt-3 text-[17px] text-muted">{t.description}</p>
        </div>
        <form
          className="grid gap-3.5 rounded-[22px] bg-board p-5 text-ink shadow-[0_24px_48px_rgb(0_0_0/45%)] [grid-area:play]"
          onSubmit={onSubmit}
        >
          <label className="grid gap-1.5">
            <span className="text-xs font-semibold text-ink/60">{t.yourName}</span>
            <input
              className="input"
              name="name"
              maxLength={20}
              autoComplete="name"
              placeholder={t.name}
              required
            />
          </label>
          {invite ? (
            <>
              <button className="btn bg-ink text-board" disabled={pending}>
                {t.joinGame}
              </button>
              <a
                className="btn flex items-center justify-center gap-2 border border-ink/20 text-ink"
                href={`/${locale}/g/${invite}/watch`}
              >
                <EyeIcon size={16} />
                {t.watch}
              </a>
            </>
          ) : (
            <>
              <button
                className="btn bg-ink text-board"
                name="intent"
                value="host"
                disabled={pending}
              >
                {t.hostGame}
              </button>
              <div className="flex items-center gap-2.5 text-xs font-semibold text-ink/40 before:h-px before:flex-1 before:bg-ink/15 after:h-px after:flex-1 after:bg-ink/15">
                {t.orJoin}
              </div>
              <div className="flex gap-2">
                <input
                  className="input min-w-0 flex-1 tracking-[0.18em] uppercase"
                  name="code"
                  maxLength={6}
                  placeholder={t.code}
                  aria-label={t.gameCode}
                />
                <button className="btn bg-ink text-board" disabled={pending}>
                  {t.join}
                </button>
              </div>
            </>
          )}
          {message && <p className="text-sm font-semibold text-wrong">{message}</p>}
        </form>
        <div className="w-full max-w-140 justify-self-center [grid-area:demo] md:justify-self-start">
          <DemoBoard />
        </div>
        <div className="flex flex-wrap gap-4.5 [grid-area:rules]">
          <Rule chip="+1" className="bg-right text-white">
            {t.ruleRight}
          </Rule>
          <Rule chip="0" className="bg-wrong text-white">
            {t.ruleWrong}
          </Rule>
          <Rule chip={t.bank} className="bg-board text-ink">
            {t.ruleBank}
          </Rule>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function Rule({
  chip,
  className,
  children,
}: {
  chip: string;
  className: string;
  children: string;
}) {
  return (
    <span className="flex items-center gap-2.5 text-[13px] text-muted">
      <span
        className={`grid h-7.5 min-w-11.5 place-items-center rounded-[10px] px-2.5 font-display text-sm font-extrabold ${className}`}
      >
        {chip}
      </span>
      {children}
    </span>
  );
}
