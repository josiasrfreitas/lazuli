"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@lazuli/ui";
import { StudentPage } from "../profile/student-page";
import { LayoutWorkshop, LAYOUTS, type LayoutDirection } from "./layout-workshop";
import type { AppointmentScenario } from "./appointment-preview";

const SCENARIOS = [
  { id: "empty", label: copyPt.none },
  { id: "one", label: copyPt.one },
  { id: "few", label: copyPt.few },
  { id: "several", label: copyPt.several },
] as const;

export function FollowUpWorkshop(): ReactElement {
  const [direction, setDirection] = useState<LayoutDirection>("strip");
  const [scenario, setScenario] = useState<AppointmentScenario>("one");
  const studentId = useSearchParams().get("aluno");
  if (!studentId)
    return (
      <div className="grid gap-4 p-6">
        <h1 className="text-xl font-semibold">{copyPt.monitoringWorkshop}</h1>
        <p>{copyPt.openWorkshopStudentYouWantView}</p>
        <Link href="/alunos">{copyPt.chooseStudent}</Link>
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <WorkshopControls
        direction={direction}
        setDirection={setDirection}
        scenario={scenario}
        setScenario={setScenario}
      />
      <StudentPage
        id={studentId}
        pedagogyWorkspacePreview={
          <LayoutWorkshop direction={direction} scenario={scenario} studentId={studentId} />
        }
      />
    </div>
  );
}

function WorkshopControls({
  direction,
  setDirection,
  scenario,
  setScenario,
}: {
  direction: LayoutDirection;
  setDirection: (value: LayoutDirection) => void;
  scenario: AppointmentScenario;
  setScenario: (value: AppointmentScenario) => void;
}): ReactElement {
  return (
    <header className="grid shrink-0 gap-3 border-b border-border px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <strong className="text-sm">{copyPt.monitoringTableAppointments}</strong>
          <p className="text-xs text-muted-foreground">
            {copyPt.layoutWorkshopFictitiousRecordsAndAppointments}
          </p>
        </div>
        <LayoutChoices direction={direction} setDirection={setDirection} />
      </div>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={copyPt.amountOfAppointmentInTheExample}
      >
        <span className="text-xs text-muted-foreground">{copyPt.appointmentInTheExample}</span>
        {SCENARIOS.map((option) => (
          <Button
            key={option.id}
            type="button"
            size="sm"
            variant={scenario === option.id ? "secondary" : "ghost"}
            aria-pressed={scenario === option.id}
            onClick={() => setScenario(option.id)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </header>
  );
}

function LayoutChoices({
  direction,
  setDirection,
}: {
  direction: LayoutDirection;
  setDirection: (value: LayoutDirection) => void;
}): ReactElement {
  return (
    <div
      className="flex flex-wrap gap-2"
      role="group"
      aria-label={copyPt.arrangementOfTheTableAndTheAppointments}
    >
      {LAYOUTS.map((option) => (
        <Button
          key={option.id}
          type="button"
          size="sm"
          variant={direction === option.id ? "primary" : "secondary"}
          aria-pressed={direction === option.id}
          onClick={() => setDirection(option.id)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
