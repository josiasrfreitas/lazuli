import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";

export type HomeData = RouterOutputs["teacherWorkspace"]["home"];
export type PendingLesson = RouterOutputs["teacherWorkspace"]["pending"][number];

const dayFormatter = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
export const homeLongDate = (date: string): string =>
  dayFormatter.format(new Date(`${date}T12:00:00Z`));
export function AgendaLink(): ReactElement {
  return (
    <Button
      variant="link"
      size="compact-responsive"
      nativeButton={false}
      render={<Link href="/professor/agenda" />}
    >
      Agenda
      <ArrowUpRight aria-hidden="true" />
    </Button>
  );
}
