/**
 * Who each `appRouter` procedure admits, one row per procedure.
 *
 * `procedure-access.unit.test.ts` calls every procedure as every identity and compares the
 * result with this table. The table is the reviewed expectation: change a cell here first, then
 * change the code until the test passes. A procedure missing from the table fails the test.
 *
 * Columns
 * - `yes`: the call gets past authorization (it then fails on input or on the stand-in database).
 * - `-`: refused. ANON is refused with UNAUTHORIZED, every signed-in identity with FORBIDDEN.
 * - ANON is a request without a staff identity. The other columns are the acting role
 *   (`staffUser.role`). An administrator who switched to the teaching profile is the TEACHER
 *   column: the API reads only the acting role, and the test pins that.
 * - COORDINATOR ("admin restrito") and SECRETARY ("operação") sign in like ADMIN
 *   (`packages/auth/src/staff-access.ts`); their columns are what the gates do with them.
 * - `handler`: `-`, or keys of `HANDLER_RULES` separated by commas. These rules run inside the
 *   handler, mostly after data is loaded, and narrow a `yes`. They were read from the code and are
 *   NOT exercised by this test, which only checks that each key exists and is used.
 * - `data`: `-`, or the `DATA_CLASSES` keys, separated by commas, that the procedure returns or
 *   writes. A procedure that only checks that such data exists, without returning it, is `-`. So
 *   are global settings, which are not one of the classes.
 *
 * How `data` decides the administrative columns (`CAPABILITY_HOLDERS` says who holds each class)
 * - No marker in `handler`: the whole procedure requires every class named. A profile lacking
 *   one is refused before the handler runs, and the test checks every such cell.
 * - `capability-part`: the procedure also returns data every administrative profile keeps, so
 *   all of them are admitted and the handler withholds or refuses only the part of the class.
 *   `procedure-parts.unit.test.ts` covers each refused request; the parts withheld from a result
 *   are covered by the integration tests of `students.list` and `dashboard.home`. `catalog.run`
 *   answers the refused request with a typed `denied` result rather than FORBIDDEN: the catalog's
 *   own access test covers every item, profile and client, and checks that the `data` cell of
 *   `catalog.run` is the union of the classes its items, dimensions, filters and columns require.
 * - `own-metrics`: a teacher-only procedure. A teacher's own numbers are scope, not capability.
 * - Any other rule, such as `activity-scope`, narrows inside the handler after the whole-gate
 *   on the classes named.
 */

/** Rules decided inside handlers. Each names the file that holds the check. */
export const HANDLER_RULES = {
  "note-subject":
    "Current subject filters access, changes require authorship or administration (notes/router.ts)",
  "own-session":
    "TEACHER only for sessions where they are the responsible teacher, and may not rewrite a record from an earlier day; administrative profiles unrestricted (class-records/data.ts, student-attendance/review.ts)",
  "own-class":
    "TEACHER only for classes they usually teach; attendance writes also only on the session day; administrative profiles unrestricted; any other role refused (trpc/rbac.ts assertResourceScope, attendance/access.ts, session-generation/router.ts)",
  "own-plan":
    "TEACHER only for classes they teach or substitute in, and cannot adjust the plan window; administrative profiles unrestricted (stage-planning/data.ts, stage-planning/read.ts)",
  "own-assessment":
    "TEACHER only for students of their classes or assigned assessments, and cannot confirm; administrative profiles unrestricted (assessments/data.ts, assessments/read.ts, assessments/rules.ts)",
  "own-upload":
    "TEACHER only for files they uploaded; `recent` lists the caller's own uploads for every role; administrative profiles unrestricted (assessment-files/data.ts, assessment-files/router.ts)",
  "own-appointment":
    "TEACHER only for appointments assigned to them; administrative profiles unrestricted (appointments/data.ts)",
  "own-occurrence":
    "TEACHER only for occurrences they recorded or interventions they are responsible for, and only for sessions they teach; administrative profiles unrestricted (occurrences/data.ts, occurrences/write.ts, occurrences/sessions.ts)",
  "artifact-scope":
    "an administrative profile reads an artifact only when it holds the classes of the artifact's kind; TEACHER only class-roster artifacts of their own class; TABLE_XLSX and CATALOG_XLSX only for whoever requested it (reports/get-artifact.ts, reports/artifact-access.ts)",
  "system-admin-target":
    "only SYSTEM_ADMIN may change a staff record whose role is SYSTEM_ADMIN; ADMIN is refused for that target (employees/read.ts requireEmployeeEditor, employees/save.ts, teachers/commands.ts)",
  "activity-scope":
    "the whole log requires every capability (SYSTEM_ADMIN, ADMIN); a holder of contracts-receivables alone may read only one student's financial history, by `financialStudentId` (activity/router.ts, activity/student-financial-scope.ts)",
  "capability-part":
    "the part of the result that belongs to a class in `data` is left out, or the request for it refused, for a caller lacking that capability; the rest is returned (trpc/rbac.ts holdsCapability and assertCapability, called where the part is assembled). `catalog.run` refuses with a typed `denied` result instead of FORBIDDEN; its `data` is the union of what its items require (catalog/run.ts, covered by test/catalog/catalog-access.unit.test.ts)",
  "own-metrics":
    "the teacher-only builder is the gate: a teacher sees their own numbers and no capability is involved (teacher-workspace/router.ts)",
  "assigned-visit":
    "only the teacher assigned to the entry visit (teacher-workspace/visits.ts, admissions/placement.ts)",
  "own-placement":
    "TEACHER only for placements of their own students, and only to signal risk (semester-organization/case-events.ts)",
  "link-token":
    "no staff identity; the attendance link token in the input is the credential (student-attendance/public.ts, student-attendance/projection.ts)",
} as const;

/** The kinds of data the owner separates by profile. Everything else is `-`. */
export const DATA_CLASSES = {
  "personal-notes": "personal notes, including family and health information",
  "student-removal":
    "deleting a student registered by mistake, with contracts, charges and enrollments, and restoring it",
  expenses: "expenses, payable installments, supplier payments and their proofs",
  "revenue-totals":
    "school-level billing: how much came in and how much is expected (finance analytics, receipts and forecast, contract closings by value, average ticket)",
  "contracts-receivables":
    "one payer's or student's contracts and receivables: contract values and coverage, installments, ledger, overdue state, payment proofs",
  "staff-records":
    "collaborator and teacher registration data: employment, contact, private documents, files",
  "teacher-performance":
    "any metric that exposes or ranks an individual teacher, including the teacher's own view of it",
} as const;

/**
 * The owner's decisions through 17/12/2026, written out by hand: the profiles that hold each class.
 * The test compares it with the map the code uses, and with every whole-gated row of the table.
 */
export const CAPABILITY_HOLDERS = {
  expenses: ["SYSTEM_ADMIN", "ADMIN"],
  "revenue-totals": ["SYSTEM_ADMIN", "ADMIN"],
  "contracts-receivables": ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"],
  "staff-records": ["SYSTEM_ADMIN", "ADMIN"],
  "teacher-performance": ["SYSTEM_ADMIN", "ADMIN"],
  "personal-notes": ["SYSTEM_ADMIN", "ADMIN"],
  "student-removal": ["SYSTEM_ADMIN", "ADMIN"],
} as const;

export const PROCEDURE_ACCESS_TABLE = `
procedure                                    kind      ANON  SYSTEM_ADMIN  ADMIN  COORDINATOR  SECRETARY  TEACHER  handler              data
addresses.location                           mutation  -     yes           yes    yes          yes        -        -                    -
addresses.search                             query     -     yes           yes    yes          yes        -        -                    -
addresses.resolve                            mutation  -     yes           yes    yes          yes        -        -                    -

studentDocuments.photos                      query     -     yes           yes    yes          yes        -        -                    -
studentDocuments.list                        query     -     yes           yes    yes          yes        -        -                    -
studentDocuments.retry                       mutation  -     yes           yes    yes          yes        -        -                    -
studentDocuments.remove                      mutation  -     yes           yes    yes          yes        -        -                    -
studentDocuments.photo                       query     -     yes           yes    yes          yes        -        -                    -
studentDocuments.create                      mutation  -     yes           yes    yes          yes        -        -                    -
studentDocuments.status                      query     -     yes           yes    yes          yes        -        -                    -
studentDocuments.close                       mutation  -     yes           yes    yes          yes        -        -                    -

studentAttendance.confirm                    mutation  -     yes           yes    yes          yes        yes      own-session          -
studentAttendance.settings                   query     -     yes           yes    yes          yes        -        -                    -
studentAttendance.saveSettings               mutation  -     yes           yes    yes          yes        -        -                    -
studentAttendance.projection                 mutation  yes   yes           yes    yes          yes        yes      link-token           -
studentAttendance.receipt                    mutation  yes   yes           yes    yes          yes        yes      link-token           -
studentAttendance.status                     query     -     yes           yes    yes          yes        yes      own-session          -
studentAttendance.open                       mutation  -     yes           yes    yes          yes        yes      own-session          -
studentAttendance.close                      mutation  -     yes           yes    yes          yes        yes      own-session          -
studentAttendance.inspect                    mutation  yes   yes           yes    yes          yes        yes      link-token           -
studentAttendance.search                     mutation  yes   yes           yes    yes          yes        yes      link-token           -
studentAttendance.submit                     mutation  yes   yes           yes    yes          yes        yes      link-token           -

chat.dailyAllowance                          query     -     yes           -      -            -          -        -                    -
chat.models                                  query     -     yes           yes    yes          yes        yes      -                    -
chat.myUsage                                 query     -     yes           yes    yes          yes        yes      -                    -
chat.ownVersion                              query     -     yes           -      -            -          -        -                    -
chat.people                                  query     -     yes           -      -            -          -        -                    -
chat.readSettings                            query     -     yes           -      -            -          -        -                    -
chat.saveSettings                            mutation  -     yes           -      -            -          -        -                    -
chat.sessions                                query     -     yes           -      -            -          -        -                    -
chat.setOwnVersion                           mutation  -     yes           -      -            -          -        -                    -
chat.setPersonVersion                        mutation  -     yes           -      -            -          -        -                    -
chat.status                                  query     -     yes           yes    yes          yes        yes      -                    -
chat.usageByPerson                            query     -     yes           -      -            -          -        -                    -
chat.usageByPersonDay                         query     -     yes           -      -            -          -        -                    -

classRecords.experimentalSessions            query     -     yes           yes    yes          yes        yes      own-session          -
classRecords.progress                        query     -     yes           yes    yes          yes        yes      own-session          -
classRecords.pending                         query     -     yes           yes    yes          yes        yes      own-session          -
classRecords.list                            query     -     yes           yes    yes          yes        yes      own-session          -
classRecords.detail                          query     -     yes           yes    yes          yes        yes      own-session          -
classRecords.save                            mutation  -     yes           yes    yes          yes        yes      own-session          -

planning.previewExtra                        mutation  -     yes           yes    yes          yes        -        -                    -
planning.scheduleExtra                       mutation  -     yes           yes    yes          yes        -        -                    -
planning.previewEnd                          mutation  -     yes           yes    yes          yes        -        -                    -
planning.endClasses                          mutation  -     yes           yes    yes          yes        -        -                    -
planning.prepare                             mutation  -     yes           yes    yes          yes        yes      own-plan             -
planning.contexts                            query     -     yes           yes    yes          yes        yes      own-plan             -
planning.detail                              query     -     yes           yes    yes          yes        yes      own-plan             -
planning.history                             query     -     yes           yes    yes          yes        yes      own-plan             -
planning.saveStart                           mutation  -     yes           yes    yes          yes        yes      own-plan             -
planning.saveWindow                          mutation  -     yes           yes    yes          yes        yes      own-plan             -
planning.saveItem                            mutation  -     yes           yes    yes          yes        yes      own-plan             -
planning.removeItem                          mutation  -     yes           yes    yes          yes        yes      own-plan             -

teacherWorkspace.weeklyAttendance            query     -     -             -      -            -          yes      own-metrics          teacher-performance
teacherWorkspace.analytics                   query     -     -             -      -            -          yes      own-metrics          teacher-performance
teacherWorkspace.formationCases              query     -     -             -      -            -          yes      -                    -
teacherWorkspace.signalFormationRisk         mutation  -     -             -      -            -          yes      own-placement        -
teacherWorkspace.home                        query     -     -             -      -            -          yes      -                    -
teacherWorkspace.metrics                     query     -     -             -      -            -          yes      own-metrics          teacher-performance
teacherWorkspace.visits                      query     -     -             -      -            -          yes      -                    -
teacherWorkspace.visit                       query     -     -             -      -            -          yes      assigned-visit       -
teacherWorkspace.stages                      query     -     -             -      -            -          yes      -                    -
teacherWorkspace.visitOutcome                mutation  -     -             -      -            -          yes      assigned-visit       -
teacherWorkspace.placementDownload           mutation  -     -             -      -            -          yes      assigned-visit       -
teacherWorkspace.placementUpload             mutation  -     -             -      -            -          yes      assigned-visit       -
teacherWorkspace.placementResult             mutation  -     -             -      -            -          yes      assigned-visit       -
teacherWorkspace.classes                     query     -     -             -      -            -          yes      -                    -
teacherWorkspace.class                       query     -     -             -      -            -          yes      -                    -
teacherWorkspace.students                    query     -     -             -      -            -          yes      -                    -
teacherWorkspace.student                     query     -     -             -      -            -          yes      -                    -
teacherWorkspace.pending                     query     -     -             -      -            -          yes      -                    -
teacherWorkspace.agenda                      query     -     -             -      -            -          yes      -                    -

assessmentFiles.list                         query     -     yes           yes    yes          yes        yes      own-assessment       -
assessmentFiles.recent                       query     -     yes           yes    yes          yes        yes      own-upload           -
assessmentFiles.identify                     mutation  -     yes           yes    yes          yes        yes      own-upload           -
assessmentFiles.appointment                  query     -     yes           yes    yes          yes        yes      own-appointment      -
assessmentFiles.retry                        mutation  -     yes           yes    yes          yes        yes      own-upload           -
assessmentFiles.remove                       mutation  -     yes           yes    yes          yes        yes      own-upload           -

teachingPrograms.directory                   query     -     yes           yes    yes          yes        -        -                    -
teachingPrograms.editCatalog                 mutation  -     yes           yes    yes          yes        -        -                    -
teachingPrograms.editProgram                 mutation  -     yes           yes    yes          yes        -        -                    -
teachingPrograms.detail                      query     -     yes           yes    yes          yes        -        -                    -
teachingPrograms.catalog                     query     -     yes           yes    yes          yes        -        -                    -

commandSearch.lookup                         query     -     yes           yes    yes          yes        -        -                    -

semesterOrganization.caseHistory             query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.caseFinance             query     -     yes           yes    yes          -          -        -                    contracts-receivables
semesterOrganization.recordCase              mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.postpone                mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.undatedIntakes          query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.assignLeadInterest      mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.pendingLead             mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.dissolveClass           mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.mergeClass              mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.planStatus              mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.studentIntent           query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.prepare                 mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.move                    mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.decline                 mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.leftOut                 query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.semesters               query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.central.board           query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
semesterOrganization.central.room            query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
semesterOrganization.central.person          query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
semesterOrganization.central.preview         query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.central.checks          query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.central.locate          query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.central.decide          mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.central.check           mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.central.configure       mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.detail                  query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.students                query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.student                 query     -     yes           yes    yes          yes        -        -                    -
semesterOrganization.savePlan                mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.savePlacement           mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.publish                 mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.withdraw                mutation  -     yes           yes    yes          yes        -        -                    -
semesterOrganization.withdrawPublication     mutation  -     yes           yes    yes          yes        -        -                    -

health                                       query     yes   yes           yes    yes          yes        yes      -                    -

me                                           query     -     yes           yes    yes          yes        yes      -                    -

students.saveContractDetails                 mutation  -     yes           yes    yes          yes        -        capability-part      contracts-receivables
students.refreshHealth                       mutation  -     yes           yes    yes          yes        -        -                    -
students.healthRefreshStatus                 query     -     yes           yes    yes          yes        -        -                    -
students.healthBatch                         query     -     yes           yes    yes          yes        -        -                    -
students.health                              query     -     yes           yes    yes          yes        -        -                    -
students.agenda                              query     -     yes           yes    yes          yes        -        -                    -
students.resumeIntake                        mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
students.pendingActions                      query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
students.allocate                            mutation  -     yes           yes    yes          yes        -        -                    -
students.intakeOptions                       query     -     yes           yes    yes          yes        -        -                    -
students.enrollNew                           mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
students.listFilterOptions                   query     -     yes           yes    yes          yes        -        -                    -
students.list                                query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
students.preview                             query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
students.pedagogy                            query     -     yes           yes    yes          yes        -        -                    -
students.pedagogyCards                       query     -     yes           yes    yes          yes        -        -                    -
students.attendanceHistory                   query     -     yes           yes    yes          yes        -        -                    -
notes.subjects                               query     -     yes           yes    yes          yes        -        note-subject         -
notes.list                                   query     -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
notes.count                                  query     -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
notes.history                                query     -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
notes.create                                 mutation  -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
notes.edit                                   mutation  -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
notes.remove                                 mutation  -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
notes.restore                                mutation  -     yes           yes    yes          yes        -        note-subject,capability-part contracts-receivables,personal-notes
students.byId                                query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
students.search                              query     -     yes           yes    yes          yes        -        -                    -
students.create                              mutation  -     yes           yes    yes          yes        -        -                    -
students.completeCreation                    mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
students.updateContact                       mutation  -     yes           yes    yes          yes        -        -                    -
students.updateNotes                         mutation  -     yes           yes    yes          yes        -        -                    -
students.setStatus                           mutation  -     yes           yes    yes          yes        -        -                    -
students.previewDeletion                     query     -     yes           yes    -            -          -        -                    contracts-receivables,student-removal
students.delete                              mutation  -     yes           yes    -            -          -        -                    contracts-receivables,student-removal
students.restore                             mutation  -     yes           yes    -            -          -        -                    contracts-receivables,student-removal

classes.generation                           query     -     yes           yes    yes          yes        -        -                    -
classes.sessions                             query     -     yes           yes    yes          yes        -        -                    -
classes.list                                 query     -     yes           yes    yes          yes        -        -                    -
classes.openSeats                            query     -     yes           yes    yes          yes        -        -                    -
classes.byId                                 query     -     yes           yes    yes          yes        -        -                    -
classes.rosterAverages                       query     -     yes           yes    yes          yes        -        -                    -
classes.roster                               query     -     yes           yes    yes          yes        -        -                    -
classes.actions                              query     -     yes           yes    yes          yes        -        -                    -
classes.formOptions                          query     -     yes           yes    yes          yes        -        -                    -
classes.create                               mutation  -     yes           yes    yes          yes        -        -                    -
classes.updateCapacity                       mutation  -     yes           yes    yes          yes        -        -                    -
classes.archive                              mutation  -     yes           yes    yes          yes        -        -                    -
classes.cloneForNextPeriod                   mutation  -     yes           yes    yes          yes        -        -                    -
classes.generateSessions                     mutation  -     yes           yes    yes          yes        -        -                    -

employees.byId                               query     -     yes           yes    -            -          -        -                    staff-records
employees.list                               query     -     yes           yes    -            -          -        -                    staff-records
employees.save                               mutation  -     yes           yes    -            -          -        system-admin-target  staff-records

teachers.listScores                          query     -     yes           yes    -            -          -        -                    teacher-performance
teachers.metrics                             query     -     yes           yes    -            -          -        -                    teacher-performance
teachers.monthlyHours                        query     -     yes           yes    -            -          -        -                    teacher-performance
teachers.uploads.renew                       mutation  -     yes           yes    -            -          -        system-admin-target  staff-records
teachers.uploads.create                      mutation  -     yes           yes    -            -          -        system-admin-target  staff-records
teachers.uploads.status                      query     -     yes           yes    -            -          -        -                    staff-records
teachers.uploads.close                       mutation  -     yes           yes    -            -          -        -                    staff-records
teachers.files                               query     -     yes           yes    -            -          -        -                    staff-records
teachers.classes                             query     -     yes           yes    yes          yes        -        -                    -
teachers.list                                query     -     yes           yes    -            -          -        -                    staff-records
teachers.profile                             query     -     yes           yes    -            -          -        -                    staff-records
teachers.byId                                query     -     yes           yes    -            -          -        -                    staff-records
teachers.options                             query     -     yes           yes    yes          yes        -        -                    -
teachers.directory                           query     -     yes           yes    yes          yes        -        -                    -
teachers.create                              mutation  -     yes           yes    -            -          -        system-admin-target  staff-records
teachers.update                              mutation  -     yes           yes    -            -          -        system-admin-target  staff-records
teachers.agenda                              query     -     yes           yes    yes          yes        -        -                    -
teachers.week                                query     -     yes           yes    yes          yes        -        -                    -
teachers.nextLessons                         query     -     yes           yes    yes          yes        -        -                    -
teachers.uncovered                           query     -     yes           yes    yes          yes        -        -                    -
teachers.previewDeparture                    query     -     yes           yes    -            -          -        -                    staff-records
teachers.depart                              mutation  -     yes           yes    -            -          -        system-admin-target  staff-records
teachers.substitute                          mutation  -     yes           yes    yes          yes        -        -                    -
teachers.assignClass                         mutation  -     yes           yes    yes          yes        -        -                    -

admissions.assignPlacement                   mutation  -     yes           yes    yes          yes        -        -                    -
admissions.visitCalendar                     query     -     yes           yes    yes          yes        -        -                    -
admissions.stages                            query     -     yes           yes    yes          yes        -        -                    -
admissions.placementCalendar                 query     -     yes           yes    yes          yes        -        -                    -
admissions.placementSchedule                 mutation  -     yes           yes    yes          yes        -        -                    -
admissions.placementUpload                   mutation  -     yes           yes    yes          yes        -        -                    -
admissions.placementDownload                 mutation  -     yes           yes    yes          yes        -        -                    -
admissions.placementResult                   mutation  -     yes           yes    yes          yes        -        -                    -
admissions.details                           mutation  -     yes           yes    yes          yes        -        -                    -
admissions.capture                           mutation  -     yes           yes    yes          yes        -        -                    -
admissions.guests                            query     -     yes           yes    yes          yes        -        -                    -
admissions.list                              query     -     yes           yes    yes          yes        -        -                    -
admissions.byId                              query     -     yes           yes    yes          yes        -        -                    -
admissions.save                              mutation  -     yes           yes    yes          yes        -        -                    -
admissions.matches                           query     -     yes           yes    yes          yes        -        -                    -
admissions.meetings                          query     -     yes           yes    yes          yes        -        -                    -
admissions.schedule                          mutation  -     yes           yes    yes          yes        -        -                    -
admissions.outcome                           mutation  -     yes           yes    yes          yes        -        -                    -
admissions.enroll                            mutation  -     yes           yes    yes          yes        -        -                    -
admissions.setStatus                         mutation  -     yes           yes    yes          yes        -        -                    -

calendar.academic.changes.preview            mutation  -     yes           yes    yes          yes        -        -                    -
calendar.academic.changes.confirm            mutation  -     yes           yes    yes          yes        -        -                    -
calendar.academic.changes.executionStatuses  query     -     yes           yes    yes          yes        -        -                    -
calendar.academic.changes.runPending         mutation  -     yes           yes    yes          yes        -        -                    -
calendar.academic.changes.retry              mutation  -     yes           yes    yes          yes        -        -                    -
calendar.academic.holidays                   query     -     yes           yes    yes          yes        -        -                    -
calendar.academic.year                       query     -     yes           yes    yes          yes        -        -                    -
calendar.academic.saveEvent                  mutation  -     yes           yes    yes          yes        -        -                    -
calendar.academic.removeEvent                mutation  -     yes           yes    yes          yes        -        -                    -

enrollment.searchCandidates                  query     -     yes           yes    yes          yes        -        -                    -
enrollment.create                            mutation  -     yes           yes    yes          yes        -        -                    -
enrollment.advanceStage                      mutation  -     yes           yes    yes          yes        -        -                    -
enrollment.close                             mutation  -     yes           yes    yes          yes        -        -                    -
enrollment.cancelScheduled                   mutation  -     yes           yes    yes          yes        -        -                    -
enrollment.return                            mutation  -     yes           yes    yes          yes        -        -                    -
enrollment.previewCorrection                 query     -     yes           yes    yes          yes        -        -                    -
enrollment.applyCorrection                   mutation  -     yes           yes    yes          yes        -        -                    -
enrollment.pausedSearch                      query     -     yes           yes    yes          yes        -        -                    -
enrollment.transfer                          mutation  -     yes           yes    yes          yes        -        -                    -
continuity.read                              query     -     yes           yes    yes          yes        -        -                    -
continuity.save                              mutation  -     yes           yes    yes          yes        -        -                    -
continuity.undo                              mutation  -     yes           yes    yes          yes        -        -                    -

attendance.sessionRoster                     query     -     yes           yes    yes          yes        yes      own-class            -
attendance.sessionRates                      query     -     yes           yes    yes          yes        yes      own-session          -
attendance.enrollmentSemesterPercent         query     -     yes           yes    yes          yes        yes      own-class            -
attendance.confirmSession                    mutation  -     yes           yes    yes          yes        yes      own-class            -
attendance.editSession                       mutation  -     yes           yes    yes          yes        yes      own-class            -
attendance.scheduleMakeup                    mutation  -     yes           yes    yes          yes        -        -                    -
attendance.cancelMakeup                      mutation  -     yes           yes    yes          yes        -        -                    -
attendance.markMakeupOutcome                 mutation  -     yes           yes    yes          yes        yes      own-appointment      -

appointments.academicDay                     query     -     yes           yes    yes          yes        -        -                    -
appointments.forStudent                      query     -     yes           yes    yes          yes        yes      own-appointment      -
appointments.list                            query     -     yes           yes    yes          yes        yes      own-appointment      -
appointments.detail                          query     -     yes           yes    yes          yes        yes      own-appointment      -
appointments.student                         query     -     yes           yes    yes          yes        -        -                    -
appointments.availability                    query     -     yes           yes    yes          yes        -        -                    -
appointments.destinations                    query     -     yes           yes    yes          yes        -        -                    -
appointments.absences                        query     -     yes           yes    yes          yes        -        -                    -
appointments.schedule                        mutation  -     yes           yes    yes          yes        -        -                    -
appointments.record                          mutation  -     yes           yes    yes          yes        yes      own-appointment      -
appointments.cancel                          mutation  -     yes           yes    yes          yes        -        -                    -
appointments.reschedule                      mutation  -     yes           yes    yes          yes        -        -                    -

sessionGeneration.status                     query     -     yes           yes    yes          yes        yes      own-class            -

assessments.classes                          query     -     yes           yes    yes          yes        yes      own-assessment       -
assessments.byProgress                       query     -     yes           yes    yes          yes        yes      own-assessment       -
assessments.student                          query     -     yes           yes    yes          yes        yes      own-assessment       -
assessments.class                            query     -     yes           yes    yes          yes        yes      own-assessment       -
assessments.save                             mutation  -     yes           yes    yes          yes        yes      own-assessment       -
assessments.saveBatch                        mutation  -     yes           yes    yes          yes        yes      own-assessment       -
assessments.confirm                          mutation  -     yes           yes    yes          yes        -        -                    -

occurrences.pendingForClass                  query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.recentForClass                   query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.changeStatus                     mutation  -     yes           yes    yes          yes        -        -                    -
occurrences.list                             query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.byId                             query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.forStudent                       query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.sessions                         query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.roster                           query     -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.create                           mutation  -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.createForStudents                mutation  -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.link                             mutation  -     yes           yes    yes          yes        yes      own-occurrence       -
occurrences.update                           mutation  -     yes           yes    yes          yes        yes      own-occurrence       -

interventions.list                           query     -     yes           yes    yes          yes        yes      own-occurrence       -
interventions.byId                           query     -     yes           yes    yes          yes        yes      own-occurrence       -
interventions.staff                          query     -     yes           yes    yes          yes        -        -                    -
interventions.formOptions                    query     -     yes           yes    yes          yes        -        -                    -
interventions.create                         mutation  -     yes           yes    yes          yes        -        -                    -
interventions.followUp                       mutation  -     yes           yes    yes          yes        yes      own-occurrence       -
interventions.link                           mutation  -     yes           yes    yes          yes        -        -                    -

activity.list                                query     -     yes           yes    yes          -          -        activity-scope       contracts-receivables
activity.actors                              query     -     yes           yes    -            -          -        -                    -

finance.requestContractPreviewDocx           mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.contractPreviewDocxStatus            query     -     yes           yes    yes          yes        -        -                    -
finance.requestContractPreviewPdf            mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.contractPreviewPdfStatus             query     -     yes           yes    yes          yes        -        -                    -
finance.expenseReasons                       query     -     yes           yes    -            -          -        -                    expenses
finance.createExpenseReason                  mutation  -     yes           yes    -            -          -        -                    expenses
finance.suppliers                            query     -     yes           yes    -            -          -        -                    expenses
finance.expenseFilterOptions                 query     -     yes           yes    -            -          -        -                    expenses
finance.expenseMonths                        query     -     yes           yes    -            -          -        -                    expenses
finance.expenseCategories                    query     -     yes           yes    -            -          -        -                    expenses
finance.payablesPosition                     query     -     yes           yes    -            -          -        -                    expenses
finance.largestExpenses                      query     -     yes           yes    -            -          -        -                    expenses
finance.expenseRevenue                       query     -     yes           yes    -            -          -        -                    expenses,revenue-totals
finance.moneySeries                          query     -     yes           yes    -            -          -        -                    expenses,revenue-totals
finance.upcoming                             query     -     yes           yes    -            -          -        -                    expenses,revenue-totals
finance.expenses                             query     -     yes           yes    -            -          -        -                    expenses
finance.payables                             query     -     yes           yes    -            -          -        -                    expenses
finance.supplierPaymentHistory               query     -     yes           yes    -            -          -        -                    expenses
finance.reverseSupplierPayment               mutation  -     yes           yes    -            -          -        -                    expenses
finance.recordSupplierPayment                mutation  -     yes           yes    -            -          -        -                    expenses
finance.changeExpenseRecurrence              mutation  -     yes           yes    -            -          -        -                    expenses
finance.createExpense                        mutation  -     yes           yes    -            -          -        -                    expenses
finance.contractInstallments                 query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.paymentReversalOptions               query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.installmentPayments                  query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentPayments                      query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.paymentMethods                       query     -     yes           yes    yes          yes        -        -                    -
finance.createPaymentMethod                  mutation  -     yes           yes    yes          yes        -        -                    -
finance.renegotiationOptions                 query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.previewRenegotiation                 query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.confirmRenegotiation                 mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.contractTerms                        query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.contractRestructureSchedule          query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.previewContractRestructure           query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.confirmContractRestructure           mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.contractRestructureHistory           query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.undoContractRestructure              mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.setContractSignature                 mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.renewalTerms                         query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.previewTermination                   query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.confirmTermination                   mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.reviewTerminationUndo                query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.undoTermination                      mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.treatmentInstallments                query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.treatmentHistory                     query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.previewTreatment                     query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.confirmTreatment                     mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.treatmentUndoOptions                 query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.undoTreatment                        mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentBooks                         query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentMaterials                     query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentLedger                        query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.payerOpenCharges                     query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentLedgerCommand                 query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.payersWithDocument                   query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.previewStudentLedger                 query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.saveStudentLedger                    mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.revertStudentLedger                  mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentPeriods                       query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.studentSummary                       query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.analytics                            query     -     yes           yes    -            -          -        -                    revenue-totals
finance.contractClosings                     query     -     yes           yes    -            -          -        -                    revenue-totals
finance.previewPayments                      query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.confirmPayments                      mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.readMaterialPrice                    query     -     yes           yes    yes          yes        -        -                    -
finance.readSettings                         query     -     yes           -      -            -          -        -                    -
finance.saveSettings                         mutation  -     yes           -      -            -          -        -                    -
finance.createPayer                          mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.createMonthlyContract                mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.readContract                         query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.contractMaterialOptions              query     -     yes           yes    yes          yes        -        -                    -
finance.planContractMaterials                mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.addContractMaterial                  mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.cancelMaterialOrder                  mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.setContractEnrollmentFee             mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.removePlannedBook                    mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.listContracts                        query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.listEnrollments                      query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.searchContractParties                query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.readContractOffer                    query     -     yes           yes    yes          yes        -        -                    -
finance.createOrder                          mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.updateOrder                          mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.cancelCharge                         mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.registerPayment                      mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.reversePayment                       mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.batchReconcile                       mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.waiveInstallment                     mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.addInstallmentAdjustment             mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
finance.receivablesSnapshot                  query     -     yes           yes    -            -          -        -                    revenue-totals
finance.overdueList                          query     -     yes           yes    yes          -          -        -                    contracts-receivables
finance.installments                         query     -     yes           yes    yes          -          -        -                    contracts-receivables

reports.requestTableExport                   mutation  -     yes           yes    yes          yes        -        capability-part      contracts-receivables,revenue-totals,staff-records,teacher-performance
reports.tableExportStatus                    query     -     yes           yes    yes          yes        -        -                    -
reports.requestStudentStatement              mutation  -     yes           yes    yes          -          -        -                    contracts-receivables
reports.requestClassRoster                   mutation  -     yes           yes    yes          yes        yes      own-class            -
reports.requestAttendanceSummary             mutation  -     yes           yes    yes          yes        -        -                    -
reports.requestOverdueCsv                    mutation  -     yes           yes    -            -          -        -                    contracts-receivables,revenue-totals
reports.requestMonthlyAccountantCsv          mutation  -     yes           yes    -            -          -        -                    contracts-receivables,revenue-totals
reports.getArtifact                          query     -     yes           yes    yes          yes        yes      artifact-scope       -

dashboard.pedagogicalPeriods                 query     -     yes           yes    yes          yes        -        -                    -
dashboard.pedagogicalRetention               query     -     yes           yes    yes          yes        -        capability-part      teacher-performance
dashboard.pedagogicalRetentionTeachers       query     -     yes           yes    yes          yes        -        -                    -
dashboard.pedagogicalDemand                  query     -     yes           yes    yes          yes        -        -                    -
dashboard.pedagogicalIndicators              query     -     yes           yes    yes          yes        -        capability-part      teacher-performance
dashboard.overdueStudents                    query     -     yes           yes    yes          -          -        -                    contracts-receivables
dashboard.weeklyAttendance                   query     -     yes           yes    yes          yes        -        -                    -
dashboard.classTickets                       query     -     yes           yes    -            -          -        -                    revenue-totals
dashboard.leadOrigins                        query     -     yes           yes    yes          yes        -        -                    -
dashboard.leadPerformance                    query     -     yes           yes    yes          yes        -        -                    -
dashboard.enrollmentProduction               query     -     yes           yes    yes          yes        -        -                    -
dashboard.schoolRetention                    query     -     yes           yes    yes          yes        -        -                    -
dashboard.teachingActivity                   query     -     yes           yes    yes          yes        -        -                    -
dashboard.receiptTypes                       query     -     yes           yes    -            -          -        -                    revenue-totals
dashboard.placementDemand                    query     -     yes           yes    yes          yes        -        -                    -
dashboard.reenrollment                       query     -     yes           yes    yes          yes        -        -                    -
dashboard.continuityForecast                 query     -     yes           yes    yes          yes        -        -                    -
dashboard.exitReasons                        query     -     yes           yes    yes          yes        -        -                    -
dashboard.activeStudents                     query     -     yes           yes    yes          yes        -        -                    -
dashboard.home                               query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
dashboard.studentAges                        query     -     yes           yes    yes          yes        -        -                    -
dashboard.activeStudentCount                 query     -     yes           yes    yes          yes        -        -                    -
dashboard.pendingWork                        query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables,revenue-totals,teacher-performance
dashboard.pending                            query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables
dashboard.pendingLessons                     query     -     yes           yes    -            -          -        -                    teacher-performance
dashboard.pendingLessonSummaries             query     -     yes           yes    -            -          -        -                    teacher-performance
dashboard.pendingLessonPage                  query     -     yes           yes    -            -          -        -                    teacher-performance
dashboard.overdueContracts                   query     -     yes           yes    yes          -          -        -                    contracts-receivables
dashboard.business                           query     -     yes           yes    -            -          -        -                    revenue-totals
dashboard.adminMetrics                       query     -     yes           yes    yes          yes        -        -                    -
dashboard.teacherHome                        query     -     -             -      -            -          yes      -                    -

catalog.list                                 query     -     yes           yes    yes          yes        -        -                    -
catalog.run                                  query     -     yes           yes    yes          yes        -        capability-part      contracts-receivables,expenses,revenue-totals,staff-records,teacher-performance
catalog.exportAccess                         query     -     yes           yes    yes          yes        -        -                    -
catalog.requestExport                        mutation  -     yes           yes    yes          yes        -        capability-part      contracts-receivables,expenses,revenue-totals,staff-records,teacher-performance
`;
