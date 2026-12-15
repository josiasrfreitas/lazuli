import type { ReactElement } from "react";
import { ChartNoAxesCombined, ListChecks } from "lucide-react";
import { Button } from "@lazuli/ui";
import cards from "~/features/analytics/cards.module.css";
import { FollowUpHeaderLoading } from "~/features/pedagogical-follow-up/follow-up-header";
import { useStaffAccess } from "~/lib/staff-access-context";
import copyPt from "../../../../i18n/pt";
import { AttendanceCard } from "./attendance-card";
import { EnrollmentLineLoading } from "./enrollment-line";
import { EvolutionCard } from "./evolution-card";
import { GradesCard } from "./grades-card";
import { ScoreCard } from "./score-card";
import { StageCardFrame } from "./stage-card";
import styles from "./pedagogy.module.css";

const LOADING = "0";

/** The dialog link of a card before its dialog can open. */
export function FooterLoading({ card }: { card: "attendance" | "grades" }): ReactElement {
  const Icon = card === "attendance" ? ListChecks : ChartNoAxesCombined;
  return (
    <Button variant="link" size="inline" disabled>
      <Icon aria-hidden="true" />
      {card === "attendance" ? copyPt.viewAttendanceHistory : copyPt.viewStageGrades}
    </Button>
  );
}

/** The panel while its code arrives: the same blocks, without data or dialogs. */
export function PedagogyPanelLoading(): ReactElement {
  const { administrative } = useStaffAccess();
  return (
    <div className={styles.section}>
      <EnrollmentLineLoading />
      <FollowUpHeaderLoading admin={administrative} />
      <div className={cards.board}>
        <div className={cards.grid}>
          <div className={cards.slot} data-span="2">
            <ScoreCard health={undefined} />
          </div>
          <div className={cards.slot}>
            <AttendanceCard
              id={LOADING}
              stage={undefined}
              footer={<FooterLoading card="attendance" />}
            />
          </div>
          <div className={cards.slot}>
            <GradesCard id={LOADING} stage={undefined} footer={<FooterLoading card="grades" />} />
          </div>
          <div className={cards.slot}>
            <EvolutionCard id={LOADING} stage={undefined} />
          </div>
          <div className={cards.slot}>
            <StageCardFrame id={LOADING} name={null} reading={undefined} around={undefined} />
          </div>
        </div>
      </div>
    </div>
  );
}
