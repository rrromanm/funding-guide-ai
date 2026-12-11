import type { FundingRound } from "@/lib/types";

const copenhagenDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Copenhagen",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function copenhagenDate(now = new Date()): string {
  const parts = copenhagenDateFormatter.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function millisecondsUntilCopenhagenMidnight(now = new Date()): number {
  const today = copenhagenDate(now);
  let lower = now.getTime();
  let upper = lower + 36 * 60 * 60 * 1000;
  while (upper - lower > 1) {
    const midpoint = Math.floor((lower + upper) / 2);
    if (copenhagenDate(new Date(midpoint)) === today) lower = midpoint;
    else upper = midpoint;
  }
  return upper - now.getTime();
}

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function getNextOpening(rounds: FundingRound[], today = copenhagenDate()) {
  return rounds.flatMap((round) => [
    { date: round.openDate, kind: "confirmed" as const },
    { date: round.expectedNextOpenDate, kind: "estimated" as const },
  ])
    .filter((opening): opening is { date: string; kind: "confirmed" | "estimated" } =>
      !!opening.date && isValidDateOnly(opening.date) && opening.date >= today,
    )
    .sort((left, right) => left.date.localeCompare(right.date) || (left.kind === right.kind ? 0 : left.kind === "confirmed" ? -1 : 1))[0];
}

export function formatOpportunityDate(value?: string) {
  if (!value || !isValidDateOnly(value)) {
    return "—";
  }

  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
