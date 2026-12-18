const DAY_MS = 86_400_000;

/** Construit une série cumulative sur les derniers mois pour les sparklines. */
export function buildMonthlyTrend(
  dates: Array<string | null | undefined>,
  months = 6,
): number[] {
  const now = new Date();
  const keys: string[] = [];
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  for (let index = 0; index < months; index += 1) {
    keys.unshift(`${year}-${String(month).padStart(2, "0")}`);
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
  }

  const valid = dates
    .map((value) => (value ?? "").slice(0, 7))
    .filter((key) => /^\d{4}-\d{2}$/.test(key))
    .sort();

  if (valid.length === 0) return [0, 0];

  const series = keys.map(
    (key) => valid.filter((value) => value <= key).length,
  );
  return series.length >= 2 ? series : [0, series[0] ?? 0];
}

/** Nombre de jours écoulés depuis une date ISO (AAAA-MM-JJ), sans heure. */
export function ageInDays(
  value: string | null | undefined,
  reference: Date = new Date(),
): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((value ?? "").trim());
  if (!match) return 0;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return 0;
  const today = new Date(
    reference.getFullYear(),
    reference.getMonth(),
    reference.getDate(),
  );
  return Math.max(0, Math.floor((today.getTime() - date.getTime()) / DAY_MS));
}

/** Clé AAAA-MM de la date courante. */
export function currentMonthKey(reference: Date = new Date()): string {
  return `${reference.getFullYear()}-${String(reference.getMonth() + 1).padStart(2, "0")}`;
}
