import {
  assessmentResults,
  type AcademicCompetence,
  type AcademicGrade,
  type CompetenceResult,
} from "./assessment.js";

/** With fewer classmates than this, the class average would point at someone's grade. */
export const MIN_CLASSMATES_TO_COMPARE = 4;

export type ComparedCompetence = {
  competence: AcademicCompetence;
  blockOne: number | null;
  blockTwo: number | null;
  recovery: number | null;
  /** Recovery when there is one, otherwise the mean of the blocks graded so far. */
  value: number | null;
  /** Mean of the whole class over the same blocks; null without enough classmates. */
  classAverage: number | null;
};
export type ClassComparison = {
  competences: ComparedCompetence[];
  average: number | null;
  classAverage: number | null;
};

/**
 * Sets a student beside the class over the same blocks, so a partial record is never compared
 * with a complete one. Only means leave this function, never a classmate's grade.
 */
export function compareWithClass(
  own: readonly AcademicGrade[],
  classmates: readonly (readonly AcademicGrade[])[],
): ClassComparison {
  const classResults = classmates.map((grades) => assessmentResults(grades));
  const competences = assessmentResults(own).map((result) => {
    const value = gradedValue(result, result);
    const others = classResults.flatMap((results) => {
      const other = results.find((row) => row.competence === result.competence);
      const otherValue = other ? gradedValue(other, result) : null;
      return otherValue === null ? [] : [otherValue];
    });
    const { competence, blockOne, blockTwo, recovery } = result;
    return {
      competence,
      blockOne,
      blockTwo,
      recovery,
      value,
      classAverage:
        value !== null && others.length >= MIN_CLASSMATES_TO_COMPARE
          ? mean([value, ...others])
          : null,
    };
  });
  const graded = competences.filter((row) => row.value !== null);
  const comparable = graded.flatMap((row) => row.classAverage ?? []);
  return {
    competences,
    average: mean(graded.flatMap((row) => row.value ?? [])),
    // An average over other competences than the student's would compare different things.
    classAverage: comparable.length === graded.length ? mean(comparable) : null,
  };
}

/** The value over the blocks `reference` has; null when any of them is missing here. */
function gradedValue(result: CompetenceResult, reference: CompetenceResult): number | null {
  if (reference.blockOne !== null && reference.blockTwo !== null) return result.effective;
  if (reference.blockOne !== null) return result.blockOne;
  return reference.blockTwo === null ? null : result.blockTwo;
}

function mean(values: readonly number[]): number | null {
  return values.length === 0
    ? null
    : values.reduce((total, value) => total + value, 0) / values.length;
}
