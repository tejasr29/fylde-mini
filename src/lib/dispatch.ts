/**
 * Return the UK calendar date ("YYYY-MM-DD") on which an order that our
 * prescriber approved at `approvedAt` will be dispatched by the pharmacy.
 *
 * Rules:
 *  - The pharmacy dispatches Monday to Friday only.
 *  - Orders approved BEFORE 12:00 (midday) UK time on a dispatch day go out
 *    the same day. At 12:00 or later, they go out on the next dispatch day.
 *  - `closures` lists extra closed dates ("YYYY-MM-DD", UK dates), e.g. bank
 *    holidays and Christmas. A closed date is never a dispatch day.
 *  - "UK time" means Europe/London, so remember GMT in winter and BST
 *    (GMT+1) in summer. The server itself runs in UTC.
 *
 * Approach: read the wall-clock date and hour in Europe/London with Intl
 * (no dependency, handles GMT/BST), then do all day-stepping on plain
 * calendar dates in UTC so the server time zone and DST can never shift a day.
 */

const CUTOFF_HOUR = 12;
/** Safety stop so a bad closures list can never loop forever. */
const MAX_DAYS_AHEAD = 366;

const londonParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function toLondonDateAndHour(instant: Date): { date: string; hour: number } {
  const p: Record<string, string> = {};
  for (const part of londonParts.formatToParts(instant)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/** Add days to a "YYYY-MM-DD" calendar date (pure date maths, no time zones). */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function isWeekday(date: string): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return dow >= 1 && dow <= 5;
}

export function nextDispatchDate(
  approvedAt: Date,
  closures: string[] = [],
): string {
  if (Number.isNaN(approvedAt.getTime())) {
    throw new Error("approvedAt is not a valid date");
  }
  const closed = new Set(closures);
  const isDispatchDay = (date: string) => isWeekday(date) && !closed.has(date);

  const { date, hour } = toLondonDateAndHour(approvedAt);

  // Before midday on a dispatch day: out the same day.
  if (hour < CUTOFF_HOUR && isDispatchDay(date)) return date;

  // Otherwise the next dispatch day strictly after today (UK date).
  let candidate = date;
  for (let i = 0; i < MAX_DAYS_AHEAD; i++) {
    candidate = addDays(candidate, 1);
    if (isDispatchDay(candidate)) return candidate;
  }
  throw new Error("No dispatch day found within a year; check closures");
}
