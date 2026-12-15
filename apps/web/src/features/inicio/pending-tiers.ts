import copyPt from "../../i18n/pt";
import type { UrgencyTier } from "~/lib/pending-urgency";

import type { PendingGroupId } from "../admin-home/home-pending-rows";

/** The words of each urgency level in the filter of a long list. */
const WORDS: Record<UrgencyTier, string> = {
  critical: copyPt.critical,
  attention: copyPt.attention2,
  info: copyPt.toFollow,
  calm: copyPt.withinTheTimeLimit,
};

type Words = Partial<Record<UrgencyTier, string>>;

const RECORD: Words = {
  critical: copyPt.value14DaysAgo,
  attention: copyPt.value713DaysAgo,
  info: copyPt.upTo6DaysAgo,
};
const WAITING: Words = {
  critical: copyPt.value45DaysAgo,
  attention: copyPt.value2144DaysAgo,
  info: copyPt.value720DaysAgo,
};

/** Groups whose levels have a more exact name than "crítico" or "atenção". */
const GROUP_WORDS: Partial<Record<PendingGroupId, Words>> = {
  overdue: {
    critical: copyPt.value90PlusDays,
    attention: copyPt.value3089Days,
    info: copyPt.upTo29Days,
  },
  occurrences: {
    critical: copyPt.open7Days,
    attention: copyPt.inFollowUpFor30Days,
    info: copyPt.toBeTreatedOrMonitored,
  },
  health: { critical: copyPt.below50, info: copyPt.between50And69OrUnderObservation },
  coverage: {
    critical: copyPt.exitAlreadyOccurred,
    attention: copyPt.exitInUpTo14DaysOrWithoutTeacher,
    info: copyPt.outputChecked,
  },
  formation: { info: copyPt.belowMinimum },
  planning: { info: copyPt.reviewing2 },
  lessons: RECORD,
  appointments: RECORD,
  renewals: { attention: copyPt.inUpTo7Days, info: copyPt.in830Days },
  contract: {
    critical: copyPt.value14DaysAgo,
    attention: copyPt.value713DaysAgo,
    info: copyPt.value36DaysAgo,
  },
  class: WAITING,
  documents: { info: copyPt.attachmentsToBeCompleted },
  nextClass: WAITING,
  allocation: WAITING,
};

export function tierLabel(id: PendingGroupId, tone: UrgencyTier): string {
  return GROUP_WORDS[id]?.[tone] ?? WORDS[tone];
}
