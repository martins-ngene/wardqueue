import { FreezeWindowDTO } from '../types';

const DAY_TO_INDEX: Readonly<Record<string, number>> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/**
 * Parses weekly recurring rule syntax such as:
 * - "WEEKLY:FRI@16:00-MON@08:00"
 * - "FRI 16:00 - MON 08:00"
 * Evaluated in UTC minutes from Sunday 00:00.
 */
export function matchesWeeklyRecurrenceRule(
  rule: string,
  nowDate: Date
): boolean {
  const normalized = rule.trim().toUpperCase().replace(/^WEEKLY:/, '');
  const match =
    /^(SUN|MON|TUE|WED|THU|FRI|SAT)[\s@]+(\d{1,2}):(\d{2})\s*(?:-|TO)\s*(SUN|MON|TUE|WED|THU|FRI|SAT)[\s@]+(\d{1,2}):(\d{2})(?:\s*UTC)?$/.exec(
      normalized
    );
  if (!match) {
    return false;
  }

  const startDay = DAY_TO_INDEX[match[1]!];
  const startHour = Number.parseInt(match[2]!, 10);
  const startMin = Number.parseInt(match[3]!, 10);
  const endDay = DAY_TO_INDEX[match[4]!];
  const endHour = Number.parseInt(match[5]!, 10);
  const endMin = Number.parseInt(match[6]!, 10);

  if (
    startDay === undefined ||
    endDay === undefined ||
    startHour > 23 ||
    endHour > 23 ||
    startMin > 59 ||
    endMin > 59
  ) {
    return false;
  }

  const startWeekMinute = startDay * MINUTES_PER_DAY + startHour * 60 + startMin;
  const endWeekMinute = endDay * MINUTES_PER_DAY + endHour * 60 + endMin;
  const currentWeekMinute =
    nowDate.getUTCDay() * MINUTES_PER_DAY +
    nowDate.getUTCHours() * 60 +
    nowDate.getUTCMinutes();

  if (startWeekMinute === endWeekMinute) {
    return true;
  }

  // Non-wrapping interval (e.g. MON 09:00 - FRI 17:00)
  if (startWeekMinute < endWeekMinute) {
    return (
      currentWeekMinute >= startWeekMinute && currentWeekMinute < endWeekMinute
    );
  }

  // Week-wrapping interval (e.g. FRI 16:00 - MON 08:00)
  return (
    currentWeekMinute >= startWeekMinute ||
    currentWeekMinute < endWeekMinute % MINUTES_PER_WEEK
  );
}

export function doesScopeMatch(
  ruleScope: string,
  contextScopes: readonly string[]
): boolean {
  if (ruleScope === 'global' || ruleScope === '*') {
    return true;
  }
  return contextScopes.includes(ruleScope);
}

export function findActiveFreezeWindows(params: {
  windows: readonly FreezeWindowDTO[];
  scopes: readonly string[];
  nowIso: string;
}): FreezeWindowDTO[] {
  const nowMs = Date.parse(params.nowIso);
  const nowDate = new Date(nowMs);

  return params.windows.filter((win) => {
    if (!doesScopeMatch(win.scope, params.scopes)) {
      return false;
    }

    const startMs = Date.parse(win.startsAt);
    const endMs = Date.parse(win.endsAt);
    const inExplicitWindow =
      !Number.isNaN(startMs) &&
      !Number.isNaN(endMs) &&
      nowMs >= startMs &&
      nowMs < endMs;

    if (inExplicitWindow) {
      return true;
    }

    if (win.recurrenceCronOrRule) {
      return matchesWeeklyRecurrenceRule(win.recurrenceCronOrRule, nowDate);
    }

    return false;
  });
}
