import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import { workshopEnabled } from "~/features/students/follow-up-workshop/config";
import { SCENARIOS } from "~/features/students/new-student-workshop/fixtures";
import { DIRECTIONS, STEPS } from "~/features/students/new-student-workshop/model";
import { NewStudentWorkshop } from "~/features/students/new-student-workshop/workshop";

export const metadata = { title: "Oficina · Novo aluno" };

type Query = Promise<Record<string, string | string[] | undefined>>;

function oneOf<T extends string>(options: readonly T[], value: unknown): T {
  return options.find((option) => option === value) ?? options[0]!;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Query;
}): Promise<ReactElement> {
  if (!workshopEnabled) notFound();
  const query = await searchParams;
  return (
    <NewStudentWorkshop
      controls={query.controles !== "0"}
      direction={oneOf(DIRECTIONS, query.direcao)}
      scenario={oneOf(SCENARIOS, query.cenario)}
      step={oneOf(STEPS, query.etapa)}
    />
  );
}
