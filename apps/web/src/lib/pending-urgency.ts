/**
 * Urgency tiers shared by the home Pendências block and the students pending columns, so both
 * screens rank the same case the same way. Pure: no React, no formatting.
 */

/** Strongest to quietest. They map onto the status meanings (destructive, warning, info, neutral). */
export const URGENCY_TONES = ["critical", "attention", "info", "calm"] as const;
export type UrgencyTier = (typeof URGENCY_TONES)[number];
/** Tiers that ask for attention; "calm" never gets a count, chip or label of its own. */
export const URGENT_TONES = ["critical", "attention", "info"] as const;

export type TierBounds = { critical: number; attention: number; info: number };

/** Lower bounds of each tier, in days unless named otherwise. */
export const URGENCY_LIMITS = {
  overdue: { critical: 90, attention: 30, info: 0 },
  renewalAttention: 7,
  renewalInfo: 30,
  classWaiting: { critical: 45, attention: 21, info: 7 },
  contractWaiting: { critical: 14, attention: 7, info: 3 },
  occurrenceOpen: 7,
  occurrenceFollowUp: 30,
  lowScore: 50,
  /** Days before a teacher's departure when the uncovered class starts to ask for action. */
  departureSoon: 14,
  lessons: { critical: 14, attention: 7, info: 0 },
  appointments: { critical: 14, attention: 7, info: 0 },
} as const;

export function tier(value: number, { critical, attention, info }: TierBounds): UrgencyTier {
  if (value >= critical) return "critical";
  if (value >= attention) return "attention";
  if (value >= info) return "info";
  return "calm";
}

export function renewalTone(daysLeft: number): UrgencyTier {
  if (daysLeft <= URGENCY_LIMITS.renewalAttention) return "attention";
  return daysLeft <= URGENCY_LIMITS.renewalInfo ? "info" : "calm";
}

/** Only a score below `lowScore` asks for action today; the rest stays listed without urgency. */
export function healthTone(fact: { score: number; observing: boolean }): UrgencyTier {
  if (fact.observing) return "info";
  return fact.score < URGENCY_LIMITS.lowScore ? "critical" : "info";
}

/** A missing registration attachment is listed work, never an urgency of the day. */
export function documentsTone(missing: number): UrgencyTier {
  return missing > 0 ? "info" : "calm";
}

/**
 * An uncovered class: critical once the teacher has left, attention when the exit is near or the
 * class has no teacher and no dated exit, listed without urgency while the exit is further away.
 */
export function departureTone(daysUntilDeparture: number | null): UrgencyTier {
  if (daysUntilDeparture === null) return "attention";
  if (daysUntilDeparture < 0) return "critical";
  return daysUntilDeparture <= URGENCY_LIMITS.departureSoon ? "attention" : "info";
}

export function occurrenceTone(fact: { oldestOpen: boolean; oldestDays: number }): UrgencyTier {
  if (fact.oldestOpen) {
    return fact.oldestDays >= URGENCY_LIMITS.occurrenceOpen ? "critical" : "info";
  }
  return fact.oldestDays >= URGENCY_LIMITS.occurrenceFollowUp ? "attention" : "info";
}

/** The worst tier present, or "calm" when nothing asks for attention. */
export function strongestTier(tones: Iterable<UrgencyTier>): UrgencyTier {
  const present = new Set(tones);
  return URGENCY_TONES.find((tone) => present.has(tone)) ?? "calm";
}
