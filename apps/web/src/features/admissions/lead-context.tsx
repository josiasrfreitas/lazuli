"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { Mail, Phone, UserRound } from "lucide-react";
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
import { PendingAllocation } from "./pending-allocation";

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
  return (
    <aside className={styles.context} aria-label={copyPt.leadData}>
      <LeadFacts candidate={candidate} onEdit={onEdit} />
      <LeadContact candidate={candidate} />
      {candidate.notes && (
        <section className={styles.contextSection}>
          <h2>{copyPt.notes2}</h2>
          <p className={styles.notes}>{candidate.notes}</p>
        </section>
      )}
      <p className={styles.createdAt}>
        {copyPt.registeredIn} {dateLabel(candidate.createdAt)}
      </p>
    </aside>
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
    <section className={styles.contextSection}>
      <div className={styles.sectionHeading}>
        <h2>{copyPt.aboutTheLead}</h2>
        {candidate.status === "WAITING" && (
          <Button variant="ghost" size="compact-responsive" onClick={onEdit}>
            {copyPt.edit}
          </Button>
        )}
      </div>
      <dl className={styles.facts}>
        <div className={styles.experience}>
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
      {candidate.status === "WAITING" && <PendingAllocation candidate={candidate} />}
    </section>
  );
}

function LeadContact({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  return (
    <section className={styles.contextSection} aria-label={copyPt.contact}>
      <h2>{copyPt.contact}</h2>
      <LeadContactChannels candidate={candidate} />
      <LeadContactMeta candidate={candidate} />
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

function LeadContactMeta({ candidate }: { candidate: Candidate }): ReactJSX.Element | null {
  if (!candidate.birthDate && !candidate.source) return null;
  return (
    <dl className={styles.facts}>
      {candidate.birthDate && (
        <div>
          <dt>{copyPt.dateOfBirth}</dt>
          <dd>{dateLabel(candidate.birthDate)}</dd>
        </div>
      )}
      {candidate.source && (
        <div>
          <dt>{copyPt.source2}</dt>
          <dd>{leadSourceLabel(candidate)}</dd>
        </div>
      )}
    </dl>
  );
}
