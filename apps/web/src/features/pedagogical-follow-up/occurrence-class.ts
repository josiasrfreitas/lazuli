import { createContext, useContext } from "react";
import copyPt from "../../i18n/pt";

type ClassSession = { class: { id: string; portalClassName: string } } | null;
type DescribeClass = (studentClass: { id: string; portalClassName: string }) => string | null;

/**
 * How a record names the class of its lesson. The student's record already spells the class out, so
 * it replaces the code; everywhere else the code is the name.
 */
export const OccurrenceClassContext = createContext<DescribeClass>(
  (studentClass) => studentClass.portalClassName,
);

/** The class of the lesson, "Fora de aula", or null when the screen already says which one it is. */
export function useOccurrenceClass(): (session: ClassSession) => string | null {
  const describe = useContext(OccurrenceClassContext);
  return (session) => (session ? describe(session.class) : copyPt.outOfLessonTitle);
}
