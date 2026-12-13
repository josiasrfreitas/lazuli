import copyPt from "../../../i18n/pt";
import { createJobNotifier } from "~/features/shared/job-toast";

const notifier = createJobNotifier();
const titles: Record<string, string> = {
  STARTING: copyPt.callingForBackupToUpdateTheScore,
  QUEUED: copyPt.scoreUpdateInLine,
  RUNNING: copyPt.checkingTheBondPuttingThePiecesTogether,
  COMPLETED: copyPt.scoreUpToDateMonitorEngagement,
};
export function notifyHealthRefresh(input: {
  studentId: string;
  state: string;
  description?: string | undefined;
  retry: () => void;
}): void {
  let outcome: "working" | "success" | "error" = "working";
  if (["FAILED", "CANCELLED", "UNAVAILABLE"].includes(input.state)) outcome = "error";
  if (input.state === "COMPLETED") outcome = "success";
  notifier.notify({
    key: input.studentId,
    state: input.state,
    outcome,
    title: titles[input.state] ?? copyPt.theScoreUpdateTookABreak,
    description: input.description ?? copyPt.healthOfTheBondOfThisStudent,
    retry: outcome === "error" ? input.retry : undefined,
  });
}
