import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { calculateStudentHealth } from "@lazuli/domain";
import { FollowUpButtons } from "../../src/features/pedagogical-follow-up/follow-up-header.js";
import { EvolutionCard } from "../../src/features/students/profile/pedagogy/evolution-card.js";
import { GradesCard } from "../../src/features/students/profile/pedagogy/grades-card.js";
import { ScoreCard } from "../../src/features/students/profile/pedagogy/score-card.js";
import type { StageCardsData } from "../../src/features/students/profile/pedagogy/attendance-card.js";

type Grades = StageCardsData["grades"];
type Health = NonNullable<Parameters<typeof ScoreCard>[0]["health"]>;

const text = (html: string): string => html.replaceAll(/<[^>]+>/g, " ").replaceAll(/\s+/g, " ");

function stageWith(grades: Partial<Grades>): StageCardsData {
  return {
    progressId: "progress",
    enrollmentId: "enrollment",
    classId: "class",
    stage: "Connect 2",
    grades: { competences: [], average: null, classAverage: null, withoutClass: null, ...grades },
    from: "2026-08-24",
    attendance: {
      progress: {
        presentCount: 0,
        heldSessions: 0,
        percent: null,
        flagged: false,
        heldMinutes: 0,
        presentMinutes: 0,
        compensatedMinutes: 0,
        missingMinutes: 0,
      },
      lessons: [],
      months: [],
    },
  };
}

function healthWith(grades: number[], occurrenceCount = 0): Health {
  return {
    ...calculateStudentHealth({
      attendancePercent: 0.9,
      grades,
      heldSessions: 20,
      occurrenceCount,
      accompaniedOccurrences: 0,
    }),
    from: "2026-08-01",
    through: "2026-12-15",
    heldSessions: 20,
    gradeCount: grades.length,
    occurrenceCount,
    interventionCount: 0,
    accompaniedOccurrences: 0,
  };
}

void it("blocks the intervention, with the reason, until there is an occurrence", () => {
  const render = (hasOccurrence: boolean): string =>
    renderToStaticMarkup(<FollowUpButtons admin hasOccurrence={hasOccurrence} open={() => {}} />);
  assert.match(render(false), /aria-disabled="true"/);
  assert.match(text(render(false)), /Intervenção só depois da primeira ocorrência/);
  assert.doesNotMatch(render(true), /aria-disabled="true"/);
  assert.doesNotMatch(text(render(true)), /primeira ocorrência/);
});

void it("offers no intervention to who is not administrative", () => {
  const html = text(
    renderToStaticMarkup(<FollowUpButtons admin={false} hasOccurrence={false} open={() => {}} />),
  );
  assert.doesNotMatch(html, /ntervenção/);
  assert.match(html, /Registrar ocorrência/);
});

void it("says the average the score uses, and that it includes the recovery", () => {
  const grades = [69, 71, 89, 95, 83, 87, 52, 61, 81];
  const plain = text(renderToStaticMarkup(<ScoreCard health={healthWith(grades)} />));
  assert.match(plain, /Média 76,4 em 9 notas/);
  assert.doesNotMatch(plain, /recuperação/);
  assert.match(
    text(renderToStaticMarkup(<ScoreCard recovered health={healthWith(grades)} />)),
    /Média 76,4 em 9 notas, com recuperação/,
  );
});

void it("explains the comparison it cannot make", () => {
  const render = (withoutClass: Grades["withoutClass"]): string =>
    text(
      renderToStaticMarkup(
        <GradesCard id="0" footer={null} stage={stageWith({ average: 70, withoutClass })} />,
      ),
    );
  assert.match(render("NOT_A_GROUP"), /Aula individual: não há turma para comparar/);
  assert.match(render("FEW_CLASSMATES"), /Menos de 4 colegas com nota/);
  assert.doesNotMatch(render("FEW_CLASSMATES"), /Média da turma/);
});

void it("keeps the cards while there are no grades or no second unit", () => {
  const stage = stageWith({});
  const grades = text(renderToStaticMarkup(<GradesCard id="0" footer={null} stage={stage} />));
  assert.match(grades, /Sem notas neste estágio/);
  const evolution = text(renderToStaticMarkup(<EvolutionCard id="0" stage={stage} />));
  assert.match(evolution, /Ainda não dá para comparar/);
});
