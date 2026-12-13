import { CrosshairIcon, Dice5Icon, ScaleIcon, ShieldIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { personas, type PersonaId } from "../../shared/bots.ts";
import type { Player } from "../../shared/game/state.ts";

const personaIcons: Record<(typeof personas)[PersonaId]["icon"], LucideIcon> = {
  shield: ShieldIcon,
  scale: ScaleIcon,
  dice: Dice5Icon,
  crosshair: CrosshairIcon,
};

export function PersonaIcon({ persona, size = 14 }: { persona: PersonaId; size?: number }) {
  const Icon = personaIcons[personas[persona].icon];
  return <Icon size={size} strokeWidth={2.5} />;
}

export const seatColor = (seat: number) => `var(--color-seat-${seat})`;

export const initial = (name: string) => name.charAt(0).toUpperCase();

export function Pawn({
  player,
  children,
}: {
  player: Pick<Player, "name" | "seat" | "bot">;
  children?: ReactNode;
}) {
  return (
    <span
      className="relative grid size-7.5 flex-none place-items-center rounded-full font-display text-[13px] font-extrabold text-table-deep shadow-[inset_0_-3px_0_rgb(0_0_0/18%)]"
      style={{ background: seatColor(player.seat) }}
    >
      {player.bot ? <PersonaIcon persona={player.bot} /> : initial(player.name)}
      {children}
    </span>
  );
}
