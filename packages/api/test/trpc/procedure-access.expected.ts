/**
 * Who each `appRouter` procedure admits today, one row per procedure.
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
 * - SECRETARY and FINANCE cannot sign in today (`packages/auth/src/staff-access.ts`), so a real
 *   request from them arrives as ANON. Their columns record what the gates would do with such an
 *   identity once sign-in is enabled.
 * - `handler`: `-`, or keys of `HANDLER_RULES` separated by commas. These rules run inside the
 *   handler, mostly after data is loaded, and narrow a `yes`. They were read from the code and are
 *   NOT exercised by the test, which only checks that each key exists and is used.
 * - `data`: `-`, or the `DATA_CLASSES` keys, separated by commas, that the procedure returns or
 *   writes. It records what the data is, not who may see it. A procedure that only checks that
 *   such data exists, without returning it, is `-`. So are global settings, which are not one of
 *   the five classes.
 */

/** Rules decided inside handlers. Each names the file that holds the check. */
export const HANDLER_RULES = {
  "own-session":
    "TEACHER only for sessions where they are the responsible teacher, and may not rewrite a record from an earlier day; other roles unrestricted (class-records/data.ts, student-attendance/review.ts)",
  "own-class":
    "TEACHER only for classes they usually teach; attendance writes also only on the session day; ADMIN and SYSTEM_ADMIN unrestricted; any other role refused (trpc/rbac.ts assertResourceScope, attendance/access.ts, session-generation/router.ts)",
  "own-plan":
    "TEACHER only for classes they teach or substitute in, and cannot adjust the plan window; other roles unrestricted (stage-planning/data.ts, stage-planning/read.ts)",
  "own-assessment":
    "TEACHER only for students of their classes or assigned assessments, and cannot confirm; other roles unrestricted (assessments/data.ts, assessments/read.ts, assessments/rules.ts)",
  "own-upload":
    "TEACHER only for files they uploaded; `recent` lists the caller's own uploads for every role; other roles unrestricted (assessment-files/data.ts, assessment-files/router.ts)",
  "own-appointment":
    "TEACHER only for appointments assigned to them; other roles unrestricted (appointments/data.ts)",
  "own-occurrence":
    "TEACHER only for occurrences they recorded or interventions they are responsible for, and only for sessions they teach; other roles unrestricted (occurrences/data.ts, occurrences/write.ts, occurrences/sessions.ts)",
  "artifact-scope":
    "ADMIN reads any artifact; SYSTEM_ADMIN and TEACHER only class-roster artifacts, TEACHER only of their own class; TABLE_XLSX only for whoever requested it (reports/get-artifact.ts)",
  "system-admin-target":
    "only SYSTEM_ADMIN may change a staff record whose role is SYSTEM_ADMIN; ADMIN is refused for that target (employees/read.ts requireEmployeeEditor, employees/save.ts, teachers/commands.ts)",
  "finance-matrix":
    "finance content requires ROLE_MATRIX finance access, which ADMIN and SYSTEM_ADMIN both hold today, so nothing is refused yet (dashboard/router.ts, dashboard/home.ts)",
  "assigned-visit":
    "only the teacher assigned to the entry visit (teacher-workspace/visits.ts, admissions/placement.ts)",
  "own-placement":
    "TEACHER only for placements of their own students, and only to signal risk (semester-organization/case-events.ts)",
  "link-token":
    "no staff identity; the attendance link token in the input is the credential (student-attendance/public.ts, student-attendance/projection.ts)",
} as const;

/** The kinds of data the owner separates by profile. Everything else is `-`. */
export const DATA_CLASSES = {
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

export const PROCEDURE_ACCESS_TABLE = `
procedure                                    kind      ANON  SYSTEM_ADMIN  ADMIN  SECRETARY  TEACHER  FINANCE  handler              data
addresses.location                           mutation  -     yes           yes    -          -        -        -                    -
addresses.search                             query     -     yes           yes    -          -        -        -                    -
addresses.resolve                            mutation  -     yes           yes    -          -        -        -                    -

studentDocuments.photos                      query     -     yes           yes    -          -        -        -                    -
studentDocuments.list                        query     -     yes           yes    -          -        -        -                    -
studentDocuments.retry                       mutation  -     yes           yes    -          -        -        -                    -
studentDocuments.remove                      mutation  -     yes           yes    -          -        -        -                    -
studentDocuments.photo                       query     -     yes           yes    -          -        -        -                    -
studentDocuments.create                      mutation  -     yes           yes    -          -        -        -                    -
studentDocuments.status                      query     -     yes           yes    -          -        -        -                    -
studentDocuments.close                       mutation  -     yes           yes    -          -        -        -                    -

studentAttendance.confirm                    mutation  -     yes           yes    -          yes      -        own-session          -
studentAttendance.settings                   query     -     yes           yes    -          -        -        -                    -
studentAttendance.saveSettings               mutation  -     yes           yes    -          -        -        -                    -
studentAttendance.projection                 mutation  yes   yes           yes    yes        yes      yes      link-token           -
studentAttendance.receipt                    mutation  yes   yes           yes    yes        yes      yes      link-token           -
studentAttendance.status                     query     -     yes           yes    -          yes      -        own-session          -
studentAttendance.open                       mutation  -     yes           yes    -          yes      -        own-session          -
studentAttendance.close                      mutation  -     yes           yes    -          yes      -        own-session          -
studentAttendance.inspect                    mutation  yes   yes           yes    yes        yes      yes      link-token           -
studentAttendance.search                     mutation  yes   yes           yes    yes        yes      yes      link-token           -
studentAttendance.submit                     mutation  yes   yes           yes    yes        yes      yes      link-token           -

classRecords.experimentalSessions            query     -     yes           yes    -          yes      -        own-session          -
classRecords.progress                        query     -     yes           yes    -          yes      -        own-session          -
classRecords.pending                         query     -     yes           yes    -          yes      -        own-session          -
classRecords.list                            query     -     yes           yes    -          yes      -        own-session          -
classRecords.detail                          query     -     yes           yes    -          yes      -        own-session          -
classRecords.save                            mutation  -     yes           yes    -          yes      -        own-session          -

planning.previewExtra                        mutation  -     yes           yes    -          -        -        -                    -
planning.scheduleExtra                       mutation  -     yes           yes    -          -        -        -                    -
planning.previewEnd                          mutation  -     yes           yes    -          -        -        -                    -
planning.endClasses                          mutation  -     yes           yes    -          -        -        -                    -
planning.prepare                             mutation  -     yes           yes    -          yes      -        own-plan             -
planning.contexts                            query     -     yes           yes    -          yes      -        own-plan             -
planning.detail                              query     -     yes           yes    -          yes      -        own-plan             -
planning.history                             query     -     yes           yes    -          yes      -        own-plan             -
planning.saveStart                           mutation  -     yes           yes    -          yes      -        own-plan             -
planning.saveWindow                          mutation  -     yes           yes    -          yes      -        own-plan             -
planning.saveItem                            mutation  -     yes           yes    -          yes      -        own-plan             -
planning.removeItem                          mutation  -     yes           yes    -          yes      -        own-plan             -

teacherWorkspace.weeklyAttendance            query     -     -             -      -          yes      -        -                    teacher-performance
teacherWorkspace.analytics                   query     -     -             -      -          yes      -        -                    teacher-performance
teacherWorkspace.formationCases              query     -     -             -      -          yes      -        -                    -
teacherWorkspace.signalFormationRisk         mutation  -     -             -      -          yes      -        own-placement        -
teacherWorkspace.home                        query     -     -             -      -          yes      -        -                    -
teacherWorkspace.metrics                     query     -     -             -      -          yes      -        -                    teacher-performance
teacherWorkspace.visits                      query     -     -             -      -          yes      -        -                    -
teacherWorkspace.visit                       query     -     -             -      -          yes      -        assigned-visit       -
teacherWorkspace.stages                      query     -     -             -      -          yes      -        -                    -
teacherWorkspace.visitOutcome                mutation  -     -             -      -          yes      -        assigned-visit       -
teacherWorkspace.placementDownload           mutation  -     -             -      -          yes      -        assigned-visit       -
teacherWorkspace.placementUpload             mutation  -     -             -      -          yes      -        assigned-visit       -
teacherWorkspace.placementResult             mutation  -     -             -      -          yes      -        assigned-visit       -
teacherWorkspace.classes                     query     -     -             -      -          yes      -        -                    -
teacherWorkspace.class                       query     -     -             -      -          yes      -        -                    -
teacherWorkspace.students                    query     -     -             -      -          yes      -        -                    -
teacherWorkspace.student                     query     -     -             -      -          yes      -        -                    -
teacherWorkspace.pending                     query     -     -             -      -          yes      -        -                    -
teacherWorkspace.agenda                      query     -     -             -      -          yes      -        -                    -

assessmentFiles.list                         query     -     yes           yes    -          yes      -        own-assessment       -
assessmentFiles.recent                       query     -     yes           yes    -          yes      -        own-upload           -
assessmentFiles.identify                     mutation  -     yes           yes    -          yes      -        own-upload           -
assessmentFiles.appointment                  query     -     yes           yes    -          yes      -        own-appointment      -
assessmentFiles.retry                        mutation  -     yes           yes    -          yes      -        own-upload           -
assessmentFiles.remove                       mutation  -     yes           yes    -          yes      -        own-upload           -

teachingPrograms.directory                   query     -     yes           yes    -          -        -        -                    -
teachingPrograms.editCatalog                 mutation  -     yes           yes    -          -        -        -                    -
teachingPrograms.editProgram                 mutation  -     yes           yes    -          -        -        -                    -
teachingPrograms.detail                      query     -     yes           yes    -          -        -        -                    -
teachingPrograms.catalog                     query     -     yes           yes    -          -        -        -                    -

commandSearch.lookup                         query     -     yes           yes    -          -        -        -                    -

semesterOrganization.caseHistory             query     -     yes           yes    -          -        -        -                    -
semesterOrganization.caseFinance             query     -     yes           yes    -          -        -        -                    contracts-receivables
semesterOrganization.recordCase              mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.postpone                mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.riskLimit               mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.undatedIntakes          query     -     yes           yes    -          -        -        -                    -
semesterOrganization.assignLeadInterest      mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.continuity              mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.pendingLead             mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.dissolveClass           mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.planStatus              mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.studentIntent           query     -     yes           yes    -          -        -        -                    -
semesterOrganization.resetPreview            query     -     yes           yes    -          -        -        -                    -
semesterOrganization.reset                   mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.prepare                 mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.move                    mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.decline                 mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.semesters               query     -     yes           yes    -          -        -        -                    -
semesterOrganization.detail                  query     -     yes           yes    -          -        -        -                    contracts-receivables
semesterOrganization.students                query     -     yes           yes    -          -        -        -                    -
semesterOrganization.student                 query     -     yes           yes    -          -        -        -                    -
semesterOrganization.history                 query     -     yes           yes    -          -        -        -                    -
semesterOrganization.savePlan                mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.savePlacement           mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.publish                 mutation  -     yes           yes    -          -        -        -                    -
semesterOrganization.withdraw                mutation  -     yes           yes    -          -        -        -                    -

health                                       query     yes   yes           yes    yes        yes      yes      -                    -

me                                           query     -     yes           yes    yes        yes      yes      -                    -

students.saveContractDetails                 mutation  -     yes           yes    -          -        -        -                    -
students.refreshHealth                       mutation  -     yes           yes    -          -        -        -                    -
students.healthRefreshStatus                 query     -     yes           yes    -          -        -        -                    -
students.healthBatch                         query     -     yes           yes    -          -        -        -                    -
students.health                              query     -     yes           yes    -          -        -        -                    -
students.agenda                              query     -     yes           yes    -          -        -        -                    -
students.resumeIntake                        mutation  -     yes           yes    -          -        -        -                    contracts-receivables
students.pendingActions                      query     -     yes           yes    -          -        -        -                    -
students.allocate                            mutation  -     yes           yes    -          -        -        -                    -
students.intakeOptions                       query     -     yes           yes    -          -        -        -                    -
students.enrollNew                           mutation  -     yes           yes    -          -        -        -                    contracts-receivables
students.listFilterOptions                   query     -     yes           yes    -          -        -        -                    -
students.list                                query     -     yes           yes    -          -        -        -                    contracts-receivables
students.preview                             query     -     yes           yes    -          -        -        -                    contracts-receivables
students.pedagogy                            query     -     yes           yes    -          -        -        -                    -
students.attendanceHistory                   query     -     yes           yes    -          -        -        -                    -
students.byId                                query     -     yes           yes    -          -        -        -                    -
students.search                              query     -     yes           yes    -          -        -        -                    -
students.create                              mutation  -     yes           yes    -          -        -        -                    -
students.completeCreation                    mutation  -     yes           yes    -          -        -        -                    contracts-receivables
students.updateContact                       mutation  -     yes           yes    -          -        -        -                    -
students.updateNotes                         mutation  -     yes           yes    -          -        -        -                    -
students.setStatus                           mutation  -     yes           yes    -          -        -        -                    -

classes.generation                           query     -     yes           yes    -          -        -        -                    -
classes.sessions                             query     -     yes           yes    -          -        -        -                    -
classes.list                                 query     -     yes           yes    -          -        -        -                    -
classes.byId                                 query     -     yes           yes    -          -        -        -                    -
classes.rosterAverages                       query     -     yes           yes    -          -        -        -                    -
classes.roster                               query     -     yes           yes    -          -        -        -                    -
classes.actions                              query     -     yes           yes    -          -        -        -                    -
classes.formOptions                          query     -     yes           yes    -          -        -        -                    -
classes.create                               mutation  -     yes           yes    -          -        -        -                    -
classes.updateCapacity                       mutation  -     yes           yes    -          -        -        -                    -
classes.archive                              mutation  -     yes           yes    -          -        -        -                    -
classes.cloneForNextPeriod                   mutation  -     yes           yes    -          -        -        -                    -
classes.generateSessions                     mutation  -     yes           yes    -          -        -        -                    -

employees.byId                               query     -     yes           yes    -          -        -        -                    staff-records
employees.list                               query     -     yes           yes    -          -        -        -                    staff-records
employees.save                               mutation  -     yes           yes    -          -        -        system-admin-target  staff-records

teachers.listScores                          query     -     yes           yes    -          -        -        -                    teacher-performance
teachers.metrics                             query     -     yes           yes    -          -        -        -                    teacher-performance
teachers.uploads.renew                       mutation  -     yes           yes    -          -        -        system-admin-target  staff-records
teachers.uploads.create                      mutation  -     yes           yes    -          -        -        system-admin-target  staff-records
teachers.uploads.status                      query     -     yes           yes    -          -        -        -                    staff-records
teachers.uploads.close                       mutation  -     yes           yes    -          -        -        -                    staff-records
teachers.files                               query     -     yes           yes    -          -        -        -                    staff-records
teachers.classes                             query     -     yes           yes    -          -        -        -                    -
teachers.list                                query     -     yes           yes    -          -        -        -                    staff-records
teachers.profile                             query     -     yes           yes    -          -        -        -                    staff-records
teachers.byId                                query     -     yes           yes    -          -        -        -                    staff-records
teachers.options                             query     -     yes           yes    -          -        -        -                    -
teachers.create                              mutation  -     yes           yes    -          -        -        system-admin-target  staff-records
teachers.update                              mutation  -     yes           yes    -          -        -        system-admin-target  staff-records
teachers.agenda                              query     -     yes           yes    -          -        -        -                    -
teachers.week                                query     -     yes           yes    -          -        -        -                    -
teachers.uncovered                           query     -     yes           yes    -          -        -        -                    -
teachers.previewDeparture                    query     -     yes           yes    -          -        -        -                    staff-records
teachers.depart                              mutation  -     yes           yes    -          -        -        system-admin-target  staff-records
teachers.substitute                          mutation  -     yes           yes    -          -        -        -                    -
teachers.assignClass                         mutation  -     yes           yes    -          -        -        -                    -

admissions.assignPlacement                   mutation  -     yes           yes    -          -        -        -                    -
admissions.visitCalendar                     query     -     yes           yes    -          -        -        -                    -
admissions.stages                            query     -     yes           yes    -          -        -        -                    -
admissions.placementCalendar                 query     -     yes           yes    -          -        -        -                    -
admissions.placementSchedule                 mutation  -     yes           yes    -          -        -        -                    -
admissions.placementUpload                   mutation  -     yes           yes    -          -        -        -                    -
admissions.placementDownload                 mutation  -     yes           yes    -          -        -        -                    -
admissions.placementResult                   mutation  -     yes           yes    -          -        -        -                    -
admissions.details                           mutation  -     yes           yes    -          -        -        -                    -
admissions.capture                           mutation  -     yes           yes    -          -        -        -                    -
admissions.guests                            query     -     yes           yes    -          -        -        -                    -
admissions.list                              query     -     yes           yes    -          -        -        -                    -
admissions.byId                              query     -     yes           yes    -          -        -        -                    -
admissions.save                              mutation  -     yes           yes    -          -        -        -                    -
admissions.matches                           query     -     yes           yes    -          -        -        -                    -
admissions.meetings                          query     -     yes           yes    -          -        -        -                    -
admissions.schedule                          mutation  -     yes           yes    -          -        -        -                    -
admissions.outcome                           mutation  -     yes           yes    -          -        -        -                    -
admissions.enroll                            mutation  -     yes           yes    -          -        -        -                    -
admissions.setStatus                         mutation  -     yes           yes    -          -        -        -                    -

calendar.academic.changes.preview            mutation  -     yes           yes    -          -        -        -                    -
calendar.academic.changes.confirm            mutation  -     yes           yes    -          -        -        -                    -
calendar.academic.changes.executionStatuses  query     -     yes           yes    -          -        -        -                    -
calendar.academic.changes.runPending         mutation  -     yes           yes    -          -        -        -                    -
calendar.academic.changes.retry              mutation  -     yes           yes    -          -        -        -                    -
calendar.academic.holidays                   query     -     yes           yes    -          -        -        -                    -
calendar.academic.year                       query     -     yes           yes    -          -        -        -                    -
calendar.academic.saveEvent                  mutation  -     yes           yes    -          -        -        -                    -
calendar.academic.removeEvent                mutation  -     yes           yes    -          -        -        -                    -

enrollment.searchCandidates                  query     -     yes           yes    -          -        -        -                    -
enrollment.create                            mutation  -     yes           yes    -          -        -        -                    -
enrollment.advanceStage                      mutation  -     yes           yes    -          -        -        -                    -
enrollment.close                             mutation  -     yes           yes    -          -        -        -                    -
enrollment.cancelScheduled                   mutation  -     yes           yes    -          -        -        -                    -
enrollment.return                            mutation  -     yes           yes    -          -        -        -                    -
enrollment.previewCorrection                 query     -     yes           yes    -          -        -        -                    -
enrollment.applyCorrection                   mutation  -     yes           yes    -          -        -        -                    -
enrollment.pausedSearch                      query     -     yes           yes    -          -        -        -                    -
enrollment.transfer                          mutation  -     yes           yes    -          -        -        -                    -

attendance.sessionRoster                     query     -     yes           yes    -          yes      -        own-class            -
attendance.sessionRates                      query     -     yes           yes    -          yes      -        own-session          -
attendance.enrollmentSemesterPercent         query     -     yes           yes    -          yes      -        own-class            -
attendance.confirmSession                    mutation  -     yes           yes    -          yes      -        own-class            -
attendance.editSession                       mutation  -     yes           yes    -          yes      -        own-class            -
attendance.scheduleMakeup                    mutation  -     yes           yes    -          -        -        -                    -
attendance.cancelMakeup                      mutation  -     yes           yes    -          -        -        -                    -
attendance.markMakeupOutcome                 mutation  -     yes           yes    -          yes      -        own-appointment      -

appointments.academicDay                     query     -     yes           yes    -          -        -        -                    -
appointments.forStudent                      query     -     yes           yes    -          yes      -        own-appointment      -
appointments.list                            query     -     yes           yes    -          yes      -        own-appointment      -
appointments.detail                          query     -     yes           yes    -          yes      -        own-appointment      -
appointments.student                         query     -     yes           yes    -          -        -        -                    -
appointments.availability                    query     -     yes           yes    -          -        -        -                    -
appointments.destinations                    query     -     yes           yes    -          -        -        -                    -
appointments.absences                        query     -     yes           yes    -          -        -        -                    -
appointments.schedule                        mutation  -     yes           yes    -          -        -        -                    -
appointments.record                          mutation  -     yes           yes    -          yes      -        own-appointment      -
appointments.cancel                          mutation  -     yes           yes    -          -        -        -                    -
appointments.reschedule                      mutation  -     yes           yes    -          -        -        -                    -

sessionGeneration.status                     query     -     yes           yes    -          yes      -        own-class            -

assessments.classes                          query     -     yes           yes    -          yes      -        own-assessment       -
assessments.byProgress                       query     -     yes           yes    -          yes      -        own-assessment       -
assessments.student                          query     -     yes           yes    -          yes      -        own-assessment       -
assessments.class                            query     -     yes           yes    -          yes      -        own-assessment       -
assessments.save                             mutation  -     yes           yes    -          yes      -        own-assessment       -
assessments.saveBatch                        mutation  -     yes           yes    -          yes      -        own-assessment       -
assessments.confirm                          mutation  -     yes           yes    -          -        -        -                    -

occurrences.pendingForClass                  query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.recentForClass                   query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.changeStatus                     mutation  -     yes           yes    -          -        -        -                    -
occurrences.list                             query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.byId                             query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.forStudent                       query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.sessions                         query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.roster                           query     -     yes           yes    -          yes      -        own-occurrence       -
occurrences.create                           mutation  -     yes           yes    -          yes      -        own-occurrence       -
occurrences.createForStudents                mutation  -     yes           yes    -          yes      -        own-occurrence       -
occurrences.link                             mutation  -     yes           yes    -          yes      -        own-occurrence       -
occurrences.update                           mutation  -     yes           yes    -          yes      -        own-occurrence       -

interventions.list                           query     -     yes           yes    -          yes      -        own-occurrence       -
interventions.byId                           query     -     yes           yes    -          yes      -        own-occurrence       -
interventions.staff                          query     -     yes           yes    -          -        -        -                    -
interventions.formOptions                    query     -     yes           yes    -          -        -        -                    -
interventions.create                         mutation  -     yes           yes    -          -        -        -                    -
interventions.followUp                       mutation  -     yes           yes    -          yes      -        own-occurrence       -
interventions.link                           mutation  -     yes           yes    -          -        -        -                    -

activity.list                                query     -     yes           yes    -          -        -        -                    contracts-receivables,staff-records
activity.actors                              query     -     yes           yes    -          -        -        -                    -

finance.requestContractPreviewDocx           mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.contractPreviewDocxStatus            query     -     yes           yes    -          -        -        -                    -
finance.requestContractPreviewPdf            mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.contractPreviewPdfStatus             query     -     yes           yes    -          -        -        -                    -
finance.expenseReasons                       query     -     yes           yes    -          -        -        -                    expenses
finance.createExpenseReason                  mutation  -     yes           yes    -          -        -        -                    expenses
finance.suppliers                            query     -     yes           yes    -          -        -        -                    expenses
finance.expenseFilterOptions                 query     -     yes           yes    -          -        -        -                    expenses
finance.expenses                             query     -     yes           yes    -          -        -        -                    expenses
finance.payables                             query     -     yes           yes    -          -        -        -                    expenses
finance.supplierPaymentHistory               query     -     yes           yes    -          -        -        -                    expenses
finance.reverseSupplierPayment               mutation  -     yes           yes    -          -        -        -                    expenses
finance.recordSupplierPayment                mutation  -     yes           yes    -          -        -        -                    expenses
finance.changeExpenseRecurrence              mutation  -     yes           yes    -          -        -        -                    expenses
finance.createExpense                        mutation  -     yes           yes    -          -        -        -                    expenses
finance.contractInstallments                 query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.paymentReversalOptions               query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.installmentPayments                  query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.studentPayments                      query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.paymentMethods                       query     -     yes           yes    -          -        -        -                    -
finance.createPaymentMethod                  mutation  -     yes           yes    -          -        -        -                    -
finance.renegotiationOptions                 query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.previewRenegotiation                 query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.confirmRenegotiation                 mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.renewalTerms                         query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.previewTermination                   query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.confirmTermination                   mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.treatmentInstallments                query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.treatmentHistory                     query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.previewTreatment                     query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.confirmTreatment                     mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.studentMaterials                     query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.studentSummary                       query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.analytics                            query     -     yes           yes    -          -        -        -                    revenue-totals
finance.contractClosings                     query     -     yes           yes    -          -        -        -                    revenue-totals
finance.previewPayments                      query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.confirmPayments                      mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.readMaterialPrice                    query     -     yes           yes    -          -        -        -                    -
finance.readSettings                         query     -     yes           -      -          -        -        -                    -
finance.saveSettings                         mutation  -     yes           -      -          -        -        -                    -
finance.createPayer                          mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.createMonthlyContract                mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.readContract                         query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.contractMaterialOptions              query     -     yes           yes    -          -        -        -                    -
finance.planContractMaterials                mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.addContractMaterial                  mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.listContracts                        query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.searchContractParties                query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.readContractOffer                    query     -     yes           yes    -          -        -        -                    -
finance.createOrder                          mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.updateOrder                          mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.registerPayment                      mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.reversePayment                       mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.batchReconcile                       mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.waiveInstallment                     mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.addInstallmentAdjustment             mutation  -     yes           yes    -          -        -        -                    contracts-receivables
finance.receivablesSnapshot                  query     -     yes           yes    -          -        -        -                    revenue-totals
finance.overdueList                          query     -     yes           yes    -          -        -        -                    contracts-receivables
finance.installments                         query     -     yes           yes    -          -        -        -                    contracts-receivables

reports.requestTableExport                   mutation  -     yes           yes    -          -        -        -                    contracts-receivables,revenue-totals,staff-records,teacher-performance
reports.tableExportStatus                    query     -     yes           yes    -          -        -        -                    -
reports.requestStudentStatement              mutation  -     yes           yes    -          -        -        -                    contracts-receivables
reports.requestClassRoster                   mutation  -     yes           yes    -          yes      -        own-class            -
reports.requestAttendanceSummary             mutation  -     yes           yes    -          -        -        -                    -
reports.requestOverdueCsv                    mutation  -     yes           yes    -          -        -        -                    contracts-receivables
reports.requestMonthlyAccountantCsv          mutation  -     yes           yes    -          -        -        -                    contracts-receivables,revenue-totals
reports.getArtifact                          query     -     yes           yes    -          yes      -        artifact-scope       -

dashboard.pedagogicalPeriods                 query     -     yes           yes    -          -        -        -                    -
dashboard.pedagogicalRetention               query     -     yes           yes    -          -        -        -                    teacher-performance
dashboard.pedagogicalRetentionTeachers       query     -     yes           yes    -          -        -        -                    -
dashboard.pedagogicalDemand                  query     -     yes           yes    -          -        -        -                    -
dashboard.pedagogicalIndicators              query     -     yes           yes    -          -        -        -                    teacher-performance
dashboard.overdueStudents                    query     -     yes           yes    -          -        -        -                    contracts-receivables
dashboard.weeklyAttendance                   query     -     yes           yes    -          -        -        -                    -
dashboard.classTickets                       query     -     yes           yes    -          -        -        -                    revenue-totals
dashboard.leadPerformance                    query     -     yes           yes    -          -        -        -                    -
dashboard.enrollmentProduction               query     -     yes           yes    -          -        -        -                    -
dashboard.schoolRetention                    query     -     yes           yes    -          -        -        -                    -
dashboard.teachingActivity                   query     -     yes           yes    -          -        -        -                    -
dashboard.receiptTypes                       query     -     yes           yes    -          -        -        -                    revenue-totals
dashboard.placementDemand                    query     -     yes           yes    -          -        -        -                    -
dashboard.home                               query     -     yes           yes    -          -        -        finance-matrix       contracts-receivables
dashboard.pending                            query     -     yes           yes    -          -        -        finance-matrix       contracts-receivables
dashboard.pendingLessons                     query     -     yes           yes    -          -        -        -                    teacher-performance
dashboard.pendingLessonSummaries             query     -     yes           yes    -          -        -        -                    teacher-performance
dashboard.pendingLessonPage                  query     -     yes           yes    -          -        -        -                    teacher-performance
dashboard.overdueContracts                   query     -     yes           yes    -          -        -        finance-matrix       contracts-receivables
dashboard.business                           query     -     yes           yes    -          -        -        finance-matrix       revenue-totals
dashboard.adminMetrics                       query     -     yes           yes    -          -        -        -                    -
dashboard.teacherHome                        query     -     -             -      -          yes      -        -                    -
`;
