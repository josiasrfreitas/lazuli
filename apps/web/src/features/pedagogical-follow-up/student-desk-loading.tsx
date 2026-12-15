import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { ClipboardList, Plus } from "lucide-react";
import { Button, InlineSkeleton, Input, Tabs, TabsList, TabsTab } from "@lazuli/ui";
import styles from "./student-desk.module.css";

const SKELETON_ROW_COUNT = 4;

/** Without `open` the actions are shown disabled: the record behind them is still loading. */
export function DeskHeading({
  admin,
  canRecord,
  open,
}: {
  admin: boolean;
  canRecord: boolean;
  open?: ((action: "occurrence" | "intervention") => void) | undefined;
}): ReactElement {
  return (
    <header className={styles.heading}>
      <div>
        <h2>{canRecord ? copyPt.educationalFollowUp : copyPt.academicHistory}</h2>
        <p>
          {canRecord
            ? copyPt.eventsTreatativesAndStudentEvolutions
            : copyPt.previousRecordsAvailableForConsultation}
        </p>
      </div>
      {canRecord && (
        <div className={styles.actions}>
          {admin && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!open}
              onClick={() => open?.("intervention")}
            >
              <ClipboardList aria-hidden="true" />
              {copyPt.registerIntervention}
            </Button>
          )}
          <Button size="sm" disabled={!open} onClick={() => open?.("occurrence")}>
            <Plus aria-hidden="true" />
            {copyPt.logIncident}
          </Button>
        </div>
      )}
    </header>
  );
}

export function DeskRowsLoading(): ReactElement {
  return (
    <div role="status" aria-label={copyPt.loadingRecords} aria-busy="true">
      <span className="sr-only">{copyPt.loadingLogs}</span>
      {Array.from({ length: SKELETON_ROW_COUNT }, (_unused, index) => index).map((row) => (
        <div key={row} className={styles.recordButton} aria-hidden="true">
          <InlineSkeleton className="h-3.5 w-48 max-w-full rounded-sm" />
          <InlineSkeleton className="h-3 w-32 max-w-full rounded-sm" />
        </div>
      ))}
    </div>
  );
}

export function DeskDetailLoading(): ReactElement {
  return (
    <div className={styles.loadingDetail} role="status" aria-busy="true">
      <span className="sr-only">{copyPt.loadingLog}</span>
      <InlineSkeleton shape="block" className="h-6 w-72 max-w-full" />
      <InlineSkeleton className="w-48 max-w-full" />
      <InlineSkeleton className="mt-4 w-full max-w-xl" />
      <InlineSkeleton className="w-full max-w-md" />
    </div>
  );
}

/** One digit wide, so the next tab does not slide when the counts arrive. */
function TabCountLoading(): ReactElement {
  return (
    <span className={styles.tabCount} aria-hidden="true">
      <InlineSkeleton className="w-[1ch]" />
    </span>
  );
}

export function StudentDeskLoading({ selected = false }: { selected?: boolean }): ReactElement {
  return (
    <div className={styles.deskContainer}>
      <div className={styles.desk} data-selected={selected}>
        <aside className={styles.rail}>
          <div className={styles.railToolbar}>
            <Tabs value="occurrence" variant="underline" className="gap-0">
              <TabsList aria-label={copyPt.registrationType}>
                <TabsTab value="occurrence">
                  {copyPt.incidents}
                  <TabCountLoading />
                </TabsTab>
                <TabsTab value="intervention">
                  {copyPt.interventions}
                  <TabCountLoading />
                </TabsTab>
              </TabsList>
            </Tabs>
            <Input
              size="sm"
              placeholder={copyPt.findIncident}
              aria-label={copyPt.findIncident}
              disabled
            />
          </div>
          <DeskRowsLoading />
        </aside>
        <section className={styles.detail}>
          <DeskDetailLoading />
        </section>
      </div>
    </div>
  );
}
