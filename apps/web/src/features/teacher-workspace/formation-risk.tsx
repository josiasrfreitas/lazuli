"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { CaseForm } from "~/features/class-organization/case-form";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { trpc } from "~/lib/trpc";

export function TeacherFormationRisk({
  studentId,
  name,
}: {
  studentId: string;
  name: string;
}): ReactElement | null {
  const placements = trpc.teacherWorkspace.formationCases.useQuery({ studentId });
  const [selected, setSelected] = useState("");
  const [feedback, setFeedback] = useState("");
  const row = placements.data?.find((item) => item.id === selected);
  if (placements.isError)
    return (
      <Button size="sm" variant="link" onClick={() => void placements.refetch()}>
        {copyPt.tryToLoadLinksFromTheFormation}
      </Button>
    );
  if (!placements.data?.length) return null;
  return (
    <section aria-label={copyPt.continuityInTheClass} className="grid gap-2">
      <h3 className="font-semibold">{copyPt.continuityInTheClass}</h3>
      {placements.data.map((item) => (
        <div key={item.id} className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {[item.semester.name, item.stage?.internalCode].filter(Boolean).join(" · ")}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFeedback("");
                setSelected(item.id);
              }}
            >
              {copyPt.signalExitRisk}
            </Button>
          </div>
          {item.caseEvents.map((signal) => (
            <details key={signal.createdAt.toISOString()}>
              <summary>
                {copyPt.yourLastReportWithSeparator}{" "}
                {formatDateOnlyBR(toDateOnlySaoPaulo(signal.createdAt))}
              </summary>
              <p className="whitespace-pre-line">{signal.narrative}</p>
              <p>
                {signal.verbalReport
                  ? copyPt.theStudentOrFamilySaidTheyDLeave
                  : copyPt.noVerbalOutgoingManifestation}
              </p>
            </details>
          ))}
        </div>
      ))}
      {feedback && <p role="status">{feedback}</p>}
      {row && (
        <CaseForm
          id={row.id}
          semesterId={row.semesterId}
          mode="teacher"
          description={`${name} · ${row.semester.name}`}
          onClose={() => setSelected("")}
          onSaved={async () => {
            setFeedback(copyPt.signalingRecordedInTheFormation);
            await placements.refetch();
          }}
        />
      )}
    </section>
  );
}
