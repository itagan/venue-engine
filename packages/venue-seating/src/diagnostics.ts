/**
 * Domain-agnostic structured diagnostic issue codes for allocation trials
 * and conflict reporting. Hosts map codes and IDs to localized UI messages.
 */
export type IssueCode =
  | "ELIGIBILITY"
  | "FIXED_TARGET_UNAVAILABLE"
  | "SCOPE_DISJOINT"
  | "SCOPE_FULL"
  | "NO_VACANCY"
  | "CONTENTION"
  | "GROUP_CONFLICT"
  | "CAPACITY_LIMIT"
  | "PREFERENCE_UNMET";

export interface SeatBlockBreakdown {
  readonly disabled: number;
  readonly locked: number;
  readonly occupied: number;
  readonly reserved: number;
}

export interface DiagnosticIssue {
  readonly subjectId: string;
  readonly code: IssueCode;
  readonly ruleIds: readonly string[];
  readonly groupIds: readonly string[];
  readonly seatIds: readonly string[];
  readonly competitorIds: readonly string[];
  readonly seatBlocks?: SeatBlockBreakdown;
}

export interface SeatOccupancyState {
  readonly disabled?: boolean;
  readonly locked?: boolean;
  readonly occupied?: boolean;
  readonly reserved?: boolean;
}

export interface GroupAvoidanceRule {
  readonly id?: string;
  readonly tagA: string;
  readonly tagB: string;
}

/** Construct a normalized diagnostic issue with empty arrays for omitted ID lists. */
export function createDiagnosticIssue(
  subjectId: string,
  code: IssueCode,
  extra: Partial<Omit<DiagnosticIssue, "subjectId" | "code">> = {},
): DiagnosticIssue {
  return {
    subjectId,
    code,
    ruleIds: extra.ruleIds ? [...extra.ruleIds] : [],
    groupIds: extra.groupIds ? [...extra.groupIds] : [],
    seatIds: extra.seatIds ? [...extra.seatIds] : [],
    competitorIds: extra.competitorIds ? [...extra.competitorIds] : [],
    ...(extra.seatBlocks ? { seatBlocks: { ...extra.seatBlocks } } : {}),
  };
}

/** Tally why seats within a scope cannot be assigned. */
export function countSeatBlocks(
  seats: readonly SeatOccupancyState[],
): SeatBlockBreakdown {
  let disabled = 0;
  let locked = 0;
  let occupied = 0;
  let reserved = 0;
  for (const s of seats) {
    if (s.disabled) disabled++;
    else if (s.locked) locked++;
    else if (s.occupied) occupied++;
    else if (s.reserved) reserved++;
  }
  return { disabled, locked, occupied, reserved };
}

/**
 * Increment or decrement a group tag counter map, deleting keys whose count
 * returns to zero so `.has()` stays accurate during backtracking/swaps.
 */
export function adjustGroupCount(
  counts: Map<string, number>,
  tag: string,
  delta: number,
): void {
  const next = (counts.get(tag) ?? 0) + delta;
  if (next > 0) counts.set(tag, next);
  else counts.delete(tag);
}

/**
 * Return the IDs (or `"tagA:tagB"` fallback keys) of any avoidance rules
 * violated if a subject carrying `subjectTags` is placed into a group whose
 * current occupancy counts are `presentTags`.
 */
export function findGroupAvoidanceConflicts(
  subjectTags: readonly string[],
  presentTags: ReadonlyMap<string, number>,
  rules: readonly GroupAvoidanceRule[],
): string[] {
  if (!subjectTags.length || !presentTags.size || !rules.length) return [];
  const tags = new Set(subjectTags);
  const conflicts: string[] = [];
  for (const rule of rules) {
    const aMatches =
      tags.has(rule.tagA) && (presentTags.get(rule.tagB) ?? 0) > 0;
    const bMatches =
      tags.has(rule.tagB) && (presentTags.get(rule.tagA) ?? 0) > 0;
    if (aMatches || bMatches) {
      conflicts.push(rule.id ?? `${rule.tagA}:${rule.tagB}`);
    }
  }
  return conflicts;
}
