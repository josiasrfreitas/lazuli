"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { Mail, Pencil, Phone, UserRound } from "lucide-react";
import { Button } from "@lazuli/ui";
import { toWhatsAppUrl } from "~/lib/format";
import {
  leadSourceLabel,
  dateLabel,
  formatLabel,
  leadInterestLabels,
  type Candidate,
} from "./labels";
import styles from "./lead-workspace.module.css";

const experienceLabels: Record<string, string> = {
  NONE: copyPt.beginner,
  SOME: copyPt.youveStudiedEnglish,
  UNKNOWN: copyPt.notInformed,
};

export function LeadContext({
  candidate,
  onEdit,
}: {
  candidate: Candidate;
  onEdit: () => void;
}): ReactJSX.Element {
  // The lead's record comes first: the page exists to collect who they are and how they arrived.
  return (
    <section className={styles.record} aria-label={copyPt.leadData}>
      <LeadFacts candidate={candidate} onEdit={onEdit} />
      <LeadArrival candidate={candidate} />
      <LeadContact candidate={candidate} />
      {candidate.notes && (
        <section className={styles.recordSection}>
          <h2>{copyPt.notes2}</h2>
          <p className={styles.notes}>{candidate.notes}</p>
        </section>
      )}
    </section>
  );
}

function LeadFacts({
  candidate,
  onEdit,
}: {
  candidate: Candidate;
  onEdit: () => void;
}): ReactJSX.Element {
  return (
    <section className={styles.recordSection}>
      <div className={styles.sectionHeading}>
        <h2>{copyPt.leadProfileAndInterest}</h2>
        {candidate.status === "WAITING" && (
          <Button variant="ghost" size="compact-responsive" onClick={onEdit}>
            <Pencil />
            {copyPt.edit}
          </Button>
        )}
      </div>
      <dl className={styles.facts}>
        <div>
          <dt>{copyPt.experienceWithEnglish}</dt>
          <dd>{experienceLabels[candidate.englishExperience] ?? copyPt.notInformed}</dd>
        </div>
        <div>
          <dt>{copyPt.stage}</dt>
          <dd>
            {candidate.stage?.name ??
              (candidate.englishExperience === "SOME" ? copyPt.waitForPlacementTest : copyPt.tbd)}
          </dd>
        </div>
        <div>
          <dt>{copyPt.interest2}</dt>
          <dd>{leadInterestLabels[candidate.interest]}</dd>
        </div>
        <div>
          <dt>{copyPt.favoriteFormat}</dt>
          <dd>{candidate.format ? formatLabel(candidate.format) : copyPt.noPreference}</dd>
        </div>
      </dl>
      {candidate.studentId && candidate.status === "WAITING" && (
        <p className={styles.contextNote}>
          {copyPt.registerStartedContinueClassContractOpenStudent}
        </p>
      )}
    </section>
  );
}

function LeadArrival({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  return (
    <section className={styles.recordSection}>
      <h2>{copyPt.howTheyHeardAboutTheSchool}</h2>
      <dl className={styles.facts}>
        <div>
          <dt>{copyPt.source2}</dt>
          <dd data-empty={!candidate.source || undefined}>
            {candidate.source ? leadSourceLabel(candidate) : copyPt.notInformed}
          </dd>
        </div>
        <div>
          <dt>{copyPt.registeredIn}</dt>
          <dd>{dateLabel(candidate.createdAt)}</dd>
        </div>
      </dl>
    </section>
  );
}

function LeadContact({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  return (
    <section className={styles.recordSection} aria-label={copyPt.contact}>
      <h2>{copyPt.contact}</h2>
      <div className={styles.contactLayout}>
        <LeadContactChannels candidate={candidate} />
        {candidate.birthDate && (
          <dl className={styles.facts}>
            <div>
              <dt>{copyPt.dateOfBirth}</dt>
              <dd>{dateLabel(candidate.birthDate)}</dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}

function LeadContactChannels({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  const whatsapp = toWhatsAppUrl(candidate.phone);
  return (
    <div className={styles.contacts}>
      <LeadContactName candidate={candidate} />
      {candidate.phone && (
        <div className={styles.contact}>
          <Phone aria-hidden="true" />
          <div>
            <span>
              {candidate.contactOwner === "GUARDIAN" ? copyPt.telephoneOfTheGuardian : copyPt.phone}
            </span>
            <a
              href={whatsapp ?? `tel:${candidate.phone}`}
              target={whatsapp ? "_blank" : undefined}
              rel="noreferrer"
            >
              {candidate.phone}
            </a>
          </div>
        </div>
      )}
      {candidate.email && (
        <div className={styles.contact}>
          <Mail aria-hidden="true" />
          <div>
            <span>
              {candidate.contactOwner === "GUARDIAN" ? copyPt.eMailFromTheGuardian : copyPt.email}
            </span>
            <a href={`mailto:${candidate.email}`}>{candidate.email}</a>
          </div>
        </div>
      )}
      {!candidate.phone && !candidate.email && (
        <p className={styles.contextNote}>{copyPt.noPhoneOrEmailInformed}</p>
      )}
    </div>
  );
}

function LeadContactName({ candidate }: { candidate: Candidate }): ReactJSX.Element | null {
  if (!candidate.contactName) return null;
  return (
    <div className={styles.contact}>
      <UserRound aria-hidden="true" />
      <div>
        <span>{candidate.contactRole === "GUARDIAN" ? copyPt.guardian : copyPt.contactPerson}</span>
        <p>{candidate.contactName}</p>
      </div>
    </div>
  );
}
