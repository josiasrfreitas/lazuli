"use client";
import { maskRgBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import type { ReactElement, ReactNode } from "react";
import { ExternalLink, MapPin, Pencil, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { formatDateOnlyBR, toWhatsAppUrl } from "~/lib/format";
import { registrationDocuments } from "../registration-documents";
import type { StudentProfile } from "./logic";
import type { RegistrationEditTarget } from "./registration-editor";
import styles from "./student-registration.module.css";

const NOT_INFORMED = copyPt.notReported;

export function RegistrationFactsSections({
  profile,
  onEdit,
}: {
  profile: StudentProfile;
  onEdit: (target: RegistrationEditTarget) => void;
}): ReactElement {
  return (
    <>
      <section className={styles.section}>
        <SectionHeading
          title={copyPt.studentData}
          icon={UserRound}
          target="student"
          onEdit={onEdit}
        />
        <StudentContactFacts profile={profile} />
      </section>
      <section className={styles.section}>
        <SectionHeading
          title={copyPt.academicStatus}
          icon={UserRound}
          target="status"
          onEdit={onEdit}
        />
        <p>{STUDENT_STATUS_LABELS[profile.contact.status]}</p>
      </section>
      <section className={styles.section}>
        <SectionHeading
          title={copyPt.guardian}
          icon={UsersRound}
          target="guardian"
          onEdit={onEdit}
        />
        {profile.guardian ? (
          <GuardianContact guardian={profile.guardian} />
        ) : (
          <p className={styles.supporting}>{copyPt.noResponsiblePersonsReported}</p>
        )}
      </section>
      <section className={styles.section}>
        <SectionHeading
          title={copyPt.studentAddress}
          icon={MapPin}
          target="address"
          onEdit={onEdit}
        />
        <StudentAddress address={profile.address} />
      </section>
      {profile.guardian && (
        <section className={styles.section}>
          <SectionHeading
            title={copyPt.guardiansAddress}
            icon={MapPin}
            target="guardianAddress"
            onEdit={onEdit}
          />
          <StudentAddress address={profile.guardian.address} />
        </section>
      )}
    </>
  );
}

export function RegistrationFactsLoading(): ReactElement {
  return (
    <>
      <section className={styles.section}>
        <SectionHeading title={copyPt.studentData} icon={UserRound} target="student" />
        <dl className={styles.facts}>
          <ProfileFact label={copyPt.fullName} wide>
            <InlineSkeleton className="w-48 max-w-full" />
          </ProfileFact>
          <ProfileFact label={copyPt.document}>
            <InlineSkeleton className="w-24 max-w-full" />
          </ProfileFact>
          <ProfileFact label={copyPt.dateOfBirth}>
            <InlineSkeleton className="w-20 max-w-full" />
          </ProfileFact>
          <ProfileFact label={copyPt.phone}>
            <InlineSkeleton className="w-24 max-w-full" />
          </ProfileFact>
          <ProfileFact label={copyPt.email} wide>
            <InlineSkeleton className="w-48 max-w-full" />
          </ProfileFact>
        </dl>
      </section>
      <section className={styles.section}>
        <SectionHeading title={copyPt.guardian} icon={UsersRound} target="guardian" />
        <div className={styles.guardianName}>
          <InlineSkeleton className="w-40 max-w-full" />
        </div>
      </section>
      <section className={styles.section}>
        <SectionHeading title={copyPt.address} icon={MapPin} target="address" />
        <div className={styles.addressText}>
          <p>
            <InlineSkeleton className="w-56 max-w-full" />
          </p>
          <p className={styles.supporting}>
            <InlineSkeleton className="w-40 max-w-full" />
          </p>
        </div>
      </section>
    </>
  );
}

function DocumentFacts({
  person,
}: {
  person: StudentProfile["contact"] | StudentProfile["guardian"];
}): ReactElement {
  const { cpf, rg } = registrationDocuments(person);
  return (
    <>
      <ProfileFact label={copyPt.cpf}>{cpf || NOT_INFORMED}</ProfileFact>
      <ProfileFact label={copyPt.rg}>{maskRgBR(rg) || NOT_INFORMED}</ProfileFact>
    </>
  );
}

function StudentContactFacts({ profile }: { profile: StudentProfile }): ReactElement {
  return (
    <dl className={styles.facts}>
      <ProfileFact label={copyPt.fullName} wide>
        {profile.contact.fullName}
      </ProfileFact>
      <DocumentFacts person={profile.contact} />
      <ProfileFact label={copyPt.dateOfBirth}>
        {profile.contact.birthDate ? formatDateOnlyBR(profile.contact.birthDate) : NOT_INFORMED}
      </ProfileFact>
      <ProfileFact label={copyPt.phone}>
        <PhoneLink phone={profile.contact.phone} />
      </ProfileFact>
      <ProfileFact label={copyPt.email} wide>
        <EmailLink email={profile.contact.email} />
      </ProfileFact>
    </dl>
  );
}

function GuardianContact({
  guardian,
}: {
  guardian: NonNullable<StudentProfile["guardian"]>;
}): ReactElement {
  return (
    <>
      <div className={styles.guardianName}>
        <p>{guardian.fullName}</p>
        {guardian.relationship && <span>{guardian.relationship}</span>}
      </div>
      <dl className={styles.facts}>
        <DocumentFacts person={guardian} />
        <ProfileFact label={copyPt.dateOfBirth}>
          {guardian.birthDate ? formatDateOnlyBR(guardian.birthDate) : NOT_INFORMED}
        </ProfileFact>
        <ProfileFact label={copyPt.phone}>
          <PhoneLink phone={guardian.phone} />
        </ProfileFact>
        <ProfileFact label={copyPt.email} wide>
          <EmailLink email={guardian.email} />
        </ProfileFact>
      </dl>
    </>
  );
}

function StudentAddress({ address }: { address: StudentProfile["address"] }): ReactElement {
  const street = addressStreetLine(address);
  const city = addressCityLine(address);
  return (
    <div className={styles.addressText}>
      <p>{street || NOT_INFORMED}</p>
      {city && <p className={styles.supporting}>{city}</p>}
      {address?.postalCode && (
        <p className={styles.supporting}>
          {copyPt.postalCodeCep} {address.postalCode}
        </p>
      )}
    </div>
  );
}

function addressStreetLine(address: StudentProfile["address"]): string {
  return [address?.street, address?.number, address?.complement].filter(Boolean).join(", ");
}

function addressCityLine(address: StudentProfile["address"]): string {
  return [address?.neighborhood, [address?.city, address?.state].filter(Boolean).join(" / ")]
    .filter(Boolean)
    .join(" · ");
}

function ProfileFact({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}): ReactElement {
  return (
    <div className={styles.fact} data-wide={wide || undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SectionHeading({
  title,
  icon: Icon,
  target,
  onEdit,
}: {
  title: string;
  icon: LucideIcon;
  target: RegistrationEditTarget;
  onEdit?: (target: RegistrationEditTarget) => void;
}): ReactElement {
  return (
    <div className={styles.sectionHeading}>
      <h3 className={styles.sectionTitle}>
        <Icon aria-hidden="true" />
        {title}
      </h3>
      <Button
        size="icon-compact-responsive"
        variant="ghost"
        data-edit-section={target}
        aria-label={formatMessage(copyPt.formatEdit, title.toLocaleLowerCase("pt-BR"))}
        title={formatMessage(copyPt.formatEdit, title.toLocaleLowerCase("pt-BR"))}
        disabled={!onEdit}
        onClick={() => onEdit?.(target)}
      >
        <Pencil aria-hidden="true" />
      </Button>
    </div>
  );
}

function EmailLink({ email }: { email: string | null }): ReactElement {
  return (
    <>
      {email ? (
        <a className={styles.contactLink} href={`mailto:${email}`}>
          {email}
        </a>
      ) : (
        NOT_INFORMED
      )}
    </>
  );
}

function PhoneLink({ phone }: { phone: string | null }): ReactElement {
  const url = toWhatsAppUrl(phone);
  return (
    <span className={styles.phoneContact}>
      {phone?.trim() || NOT_INFORMED}
      {url ? (
        <a
          className={styles.contactLink}
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={formatMessage(copyPt.formatOpenWhatsappChatWith, phone)}
          title={copyPt.openChatInWhatsapp}
        >
          <ExternalLink aria-hidden="true" />
        </a>
      ) : null}
    </span>
  );
}
