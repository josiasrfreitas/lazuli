# Lazuli

School operations for a language school: students, classes, calendars, enrollment, attendance,
finance and reporting, operated by staff. One bounded context; the areas below are its main
clusters and name the first-level folders under `packages/api/src` and `packages/api/test`.

## Areas

**Employees and teachers**

A **Colaborador** holds the shared registration, contact, employment and private documents for a staff member. A **Docente** is a collaborator with a teaching profile. Area and job title describe the employment relationship. The account role controls access independently. Use _docente_ in Portuguese product copy.

**Students**:
People who study at the school, with their guardians, contacts and addresses.

**Notes and attachments**

A **Nota** belongs to one student, class or semester class plan. Its current **Assunto** determines access to the entire history, including **Anexos**. An attachment is a private stored file linked to its owner. A risk signal can reference a revision without depending on the note for its own lifecycle. The old student profile field points to one Geral note until deletion or reclassification. See [ADR 0034](docs/decisions/0034-notas-e-arquivos-privados.md).

**Classes**:
The academic catalog (product line, track, stage) and the groups that meet on a schedule.
_Avoid_: Course, group, turma

**Calendar**:
Periods and closed days that bound when classes meet. Academic windows and commercial
installment schedules are separate concepts (decision 0005).

**Enrollment**:
A student's operational membership in a class. Stage placement over time is Pedagogical Progress,
not Enrollment (decision 0009).

**Registration** (Matrícula):
One agreed period of the student in the school, with at most one Contract and a sequence of
Enrollments. Any part may be missing and come later; renewing makes another one. It belongs to one
or more Semesters, which give it its name (decision 0037, proposed).
_Avoid_: Enrollment (the link to one class), Rematrícula

**Attendance**:
Who was present at each class session, and the makeups that respond to absences.

**Finance**:
Everything the school charges and collects: payers, orders, installments, adjustments, payments
and finance settings.
_Avoid_: Receivables (as a name for the whole area), billing, financeiro

**Reports**:
Generated artifacts requested by staff.

**Dashboard**:
Aggregated views for the admin home and the teacher home.

## Finance terms

**Receivables**:
The derived, payer-scoped ledger of what is still owed: snapshots, overdue lists and balances
(decision 0007). A view inside Finance, never the name of the area.
_Avoid_: Ledger (alone), accounts receivable, contas a receber

**Payer**:
The person or organization responsible for paying one or more orders. Distinct from the student
who benefits from each order.
_Avoid_: Customer, guardian (as a synonym), responsável financeiro

**Contract**:
An agreement between the school and a payer for one beneficiary over an agreed term.
An educational contract defines tuition and the conditions for payment and early termination.
_Avoid_: Order (as a synonym)

**Order**:
A financial commitment owed by a payer for one beneficiary, payable through installments.
Its type identifies what is charged: Tuition for educational service, or Material for learning
materials. A separate optional association identifies the related Contract.
_Avoid_: Contract, purchase, sale

**Installment**:
One dated amount of an order. Adjustments and waivers change what it owes without rewriting it.
A restructure, a negotiation or a direct edit may rewrite its date, and all but the negotiation
its amount; the earlier value has to stay recoverable (decision 0039, proposed).
_Avoid_: Parcela, invoice, charge

**Settled Installment** (parcela quitada):
An installment that owes nothing any more, through receipts or a waiver. Changes made to other
installments or to the contract leave it as it was.

**Payment Reversal** (estorno):
A record that takes back all or part of a recorded payment, which stays as it was. A
cancellation says the money never came in; a refund says it came in and was given back.
_Avoid_: Deleted payment, edited payment

**Restructure** (remanejamento):
A reviewed change to the schedule, the terms or the end of a contract in force, kept with what
it replaced so that it can be undone.
_Avoid_: Renegotiation, negotiation

**Negotiation** (negociação):
More time for an installment, or forgiveness of its late charges, kept with the earlier due date.
_Avoid_: Restructure, renegotiation

**Renegotiation** (renegociação):
A lower amount agreed for several open installments of one contract, recorded as adjustments
without rewriting them.
_Avoid_: Negotiation, restructure

**Tuition**:
The price of the student's educational service for an agreed period, commonly paid monthly.
The service period and payment schedule are distinct.

**Tuition Price Range**:
The authorized tuition range defined by a price ceiling and a maximum discount percentage.
Its derived floor applies to the final on-time price; the negotiated monthly terms cover the whole plan.
_Avoid_: Profit margin, markup

**Commercial Term**:
The agreed start and end of an individual educational commitment. It is distinct from academic
periods, class membership dates and payment due dates.

**Payment Schedule**:
The agreed amounts and due dates of a financial commitment. Its timing is independent of the
academic calendar and the duration of the commercial term.

**Material Markup**:
The percentage added to the acquisition base to obtain the selling price of a material order.
_Avoid_: Profit margin, card fee

**Punctuality Discount**:
A percentage reduction in tuition conditional on payment by the agreed deadline.
_Avoid_: Fixed discount, waiver

**Cancellation Fee**:
A negotiable charge for early contract termination, defaulting to 20% of all unpaid principal,
including overdue and future installments; amounts already paid and late charges are excluded from its base.
_Avoid_: Late fee

**Contract Termination**:
A closure of a contract and its selected active enrollments, preserving receipts and
replacing open installments with an agreed settlement of the overdue principal still charged, negotiated
late charges and cancellation fee. Staff may waive overdue installments; principal due after the
effective date is released, and a zero total creates no charge. The student leaves, or pauses when the
reason is a study pause, unless another contract or enrollment keeps them. Books stay due. Staff may undo it until the settlement
is paid or a later contract, restructure or enrollment replaces it.

**Late Payment Interest**:
Simple interest on overdue tuition at one agreed monthly rate (initially 2%), prorated by
actual days of delay using a 30-day month. Partial payments cover charges before reducing
the principal on which further interest accrues; interest is never capitalized.
_Avoid_: Late fee, cancellation fee

## Attendance terms

**Class Session**:
One scheduled meeting of a class on a date.
_Avoid_: Lesson, aula, meeting

**Class Record**:
The confirmed account of a Class Session: attendance and work actually performed, shared in a
regular class and individual for each present PPT student. A correction preserves the previous
account and its authorship. Planned work remains a distinct intention.

**Attendance Declaration**:
A student’s own report of presence for one Class Session, submitted for the teacher’s review.
It is separate from the final attendance confirmed by staff.
_Avoid_: Confirmed attendance, check-in approval

**Attendance Window**:
The teacher-opened period during which students can submit presence declarations for a Class Session.
Closing or replacing the window preserves declarations already received.

**Teaching Hour** (hora-aula):
An ordered 60-minute block in a Teaching Program. A dated Class Session can cover one or more Teaching Hours.
_Avoid_: Lesson, Class Session (as synonyms)

**Makeup**:
A Pedagogical Appointment that replaces missed teaching time from identified absences. Confirmed
coverage compensates attendance while preserving the original absences.
_Avoid_: Reposição, make-up class, recovery session

**Makeup Coverage**:
The portion of an original absence addressed by a Makeup, measured in teaching minutes.
A planned allocation reserves that portion; confirmed delivery compensates it.

**Absence Contact**:
An attributed record of contact with a student or responsible adult about attendance, including
its outcome and any planned follow-up.

## Class formation terms

**Formação de turmas** groups recurring weekly teaching slots, pending placements and continuity decisions for one Period.

**Period**:
An academic window with a start and end date, normally six months long. Every class belongs to one Period.
_Avoid_: Semester (as the entity name)

**Pré-confirmado** means a student is expected to follow their own class in the Period and the proposed membership has no blockers and no pending contract. The source enrollment identifies the class. The destination plan or the published class identifies its predecessor. The group can advance a stage together.

**Continuidade bloqueada** groups active impediments to following that class. Each reason remains visible until its source changes. Insufficient grades, low attendance, a staff-reported impediment and an active departure risk block. Incomplete grades, missing attendance records, low health score and free-text observations are attention signals.

**Contrato pendente** is a warning, never a block. Contract coverage should include the entry and, for a student who continues, extend beyond the midpoint of the academic Period. Without it the student can still be published and enter; the publication warns first, and the pending contract stays visible before and after the entry. A continuing student with a pending contract is Pendente, not Pré-confirmado. Coverage shortened or lost after the publication does not hold the entry either: the student enters on the date and the warning appears on the board. A presumed renewal only reserves the place: nobody is enrolled until the team publishes. A transfer outside class formation, within the same Period, warns in the same way. Other enrollments made there still require a contract.

**Livro pendente** is a warning, never a block. It means the book of the coming stage has no purchase recorded as paid, and it applies to a student who follows their own class. The student can still be published and enter on the date; the publication warns first, and the book stays visible on the person page. Unlike the contract, it does not change the confirmation: a student who only lacks the book is Pré-confirmado.

**Continuidade assumida sem registro acadêmico**: missing academic records never stop a student from continuing. An advance into another class or a repeat normally requires the confirmed stage decision (approval or repetition). When the source stage has no grade and no decision, that requirement is waived and the board shows "Sem registro acadêmico: continuidade assumida". Attendance does not count as a record because it never yields a decision. Once any grade or a decision exists, the confirmed decision is required again. Stage progression still applies: an advance goes to the next stage of the same track, and a repeat keeps the stage.

**Confirmado na turma** means the membership was scheduled or took effect, and the student is not waiting for a contract since a publication without one. New entries and transfers can reach this state after selection of a valid destination.

**Rematrícula**:
At every semester turn, the school asks every student active at the end of the origin Period whether they will continue. The campaign is independent of contracts and is usually largest at year-end when annual contracts expire together. A confirmed placement or valid enrollment in the next Period counts as Confirmou, including entries without a proposal. A student published without a contract stays Pendente in that Period, even after changing classes, until a contract covers the entry date. The home page, the assistant and the formation board share this rule. The annual continuity count is different on purpose: it counts who entered a class, with or without a contract. Otherwise a refusal or scheduled or recorded departure counts as Não continua. Everyone else is Pendente at the cutoff. The rate is the share who confirmed among all eligible students.

**Contract Renewal**:
A new contractual agreement extending the student's commercial commitment. Confirming continuity for class planning does not renew the contract.
_Avoid_: Rematrícula (as a synonym for contract renewal)

**Lead Class Interest**:
A lead's proposed class while awaiting entry. Once the entry stage has been determined, a student can wait for a class in the current or next Period. An intention can wait for the next Period to be defined in the academic calendar.

## Pedagogical terms

**Pedagogical Appointment**:
A scheduled teaching encounter for an existing student, either as a guest in an existing Class
Session or at a separately scheduled time, with the explicit purpose of Makeup, PPT hour complement,
reinforcement or assessment. Its attendance and actual content are distinct from grades and
academic progression.

**Schedule Code**:
Weekdays in schedule codes use 1 = Sunday through 7 = Saturday. Schedule display codes number occupied one-hour blocks within each shift: M1 = 06:00–07:00, T1 = 12:00–13:00, N1 = 18:00–19:00. Partially occupied blocks are included; exact meeting times remain available. Equal time slots on multiple weekdays are grouped, e.g. Tuesday/Thursday 19:00–20:30 → `3N2-5N3`.

**Recurring Class Schedule**:
The weekdays and start/end times on which a class normally meets. A class may meet on one or more weekdays, and each meeting may have a different duration.

**Pedagogical Progress**:
A student's stage placement over time, separate from operational class membership.

**Class Plan**:
A proposed class within a Period, with its schedule, format and intended teacher.
Its students can be published in separate groups as their placements become ready.

**Period Placement**:
A student's proposed destination and academic step for a target Period: a new entry,
PPT continuation, stage advancement or repetition. Publication schedules the future membership
and any related departure without ending the current membership early.

**Learning Material**:
A book or supporting resource associated with a stage. The main book provides lesson references;
PPT supports belong to the school and are lent to the student without a separate charge.

**Track**:
An ordered path of Stages within a Product Line. Every track has a pedagogical Age Group.

**Track Age Group**:
The catalog classification Adult or Child. Teens belong to Adult; Child is reserved for the young children's tracks, independently of a student's legal age.

**Stage**:
One step in a Track, with its learning material and teaching programs. Its position is defined within its own track.

**Book Lesson** (lição):
A numbered content unit in a stage's book. One lesson can span several Teaching Hours, and one Teaching Hour can cover parts of several lessons.

**Teaching Modality**:
The weekly teaching load, currently two Teaching Hours by default and extensible to other weekly loads. It is independent of Regular/PPT scheduling and in-person/online delivery.

**Teaching Program**:
The externally supplied, undated curriculum for a stage and teaching modality, organized into Program Units, Teaching Hours and structured activities. A revision preserves the curriculum that earlier plans and records referenced.

**Program Unit** (unidade):
The consecutive portion of a Teaching Program ending with its assessment. Units can contain different numbers of Teaching Hours.

**Program Assessment** (prova da programação):
A planned assessment closing a Program Unit, possibly spanning more than one teaching-hour segment. It is distinct from a student's grade or an Assessment Block.

**Program Activity**:
A structured portion of a Teaching Hour belonging to a Program Unit, with a duration and references to book lessons or a program assessment. A source abbreviation is provenance, not a substitute for its meaning.

**Stage Plan**:
The planned dates and learning activities for completing a stage. Regular classes share a
period plan; personalized students each have an individual plan and duration limit. The individual
plan follows the same stage attempt across class transfers and pause/return. A new stage starts a
new plan. Planned activities and the target end date are intentions, separate from actual class
records, grades and stage completion. Attributed revisions preserve earlier versions.

**Competency**:
An individually assessed dimension of learning: oral, listening, written or participation.

**Assessment Block**:
One of the two assessment groups within a stage, containing one grade for each competency.

**Pedagogical Occurrence**:
A teacher's report of an atypical situation after a class, including the initial response.
Occurrences may relate to one another independently of an intervention.

**Pedagogical Intervention**:
A series of related occurrences that requires a teacher’s action. It groups the motivating
occurrences and identifies the responsible teacher, with follow-up and an outcome.

**Experimental Session**:
A lead's opportunity to experience a course modality, either as a guest in an existing Class Session
or in an individually scheduled meeting with a teacher.
_Avoid_: Introductory Session (as a separate kind of experience)

**Experimental Session Participation**:
Whether an Experimental Session takes place in an existing class or individually. This choice is
independent of the course modality and whether the meeting is online or in person.

## Lead terms

**Lead**:
An enrollment opportunity for a prospective learner or an existing student seeking a new placement.
The person contacted may be the learner or someone acting on their behalf.
_Avoid_: Student (as a synonym), interested person, candidate (in product language)

**Lead Source**:
How the contact found the school. Staff select an optional, fixed category and describe the origin
when they select “Outro”. Configurable options in Parâmetros remain outside this delivery.
See [issue #309](https://github.com/josiasrfreitas/lazuli/issues/309).

**Lead Contact**:
The person with whom the school discusses an enrollment opportunity, such as the learner or a parent.
A lead contact is not automatically the student's legal guardian or payer.

**Next Step**:
The next agreed action for an open lead, with a due date and an owner when assigned.
A scheduled Experimental Session remains a separate appointment with its own outcome.

## Curriculum and records

**Planned Program Activity**:
A Program Activity assigned a planned date within a class-wide or individual Stage Plan. It identifies the intended work; reaching the planned date does not establish completion.

**Performed Program Activity**:
The work actually reported by the teacher against a Program Activity, for the regular class or an individual PPT student. It may be partial, repeated or performed on another date; it is separate from attendance and grades.
