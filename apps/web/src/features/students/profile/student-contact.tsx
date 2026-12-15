"use client";
import { maskRgBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import type { ReactElement, ReactNode } from "react";
import { ExternalLink, MapPin, Pencil, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import { formatDateOnlyBR, toWhatsAppUrl } from "~/lib/format";
import { registrationDocuments } from "../registration-documents";
import type { StudentProfile } from "./logic";
import type { RegistrationEditTarget } from "./registration-editor";
import styles from "./student-registration.module.css";

const NOT_INFORMED = copyPt.notReported;

/**
 * One tree for both states. Sections whose size depends on the record (guardian data, addresses)
 * arrive below what is already on screen, so nothing above them moves.
 */
export function RegistrationFactsSections({
  profile,
  onEdit,
}: {
  profile: StudentProfile | undefined;
  onEdit?: ((target: RegistrationEditTarget) => void) | undefined;
}): ReactElement {
  const arrival = useArrival(Boolean(profile));
  const edit = profile ? onEdit : undefined;
  return (
    <>
      <section className={styles.section}>
        <SectionHeading
          title={copyPt.studentData}
          icon={UserRound}
          target="student"
          onEdit={edit}
        />
        <StudentContactFacts contact={profile?.contact} arrival={arrival} />
      </section>
      <section className={styles.section}>
        <SectionHeading
          title={copyPt.academicStatus}
          icon={UserRound}
          target="status"
          onEdit={edit}
        />
        <p className={arrival}>
          {profile ? (
            STUDENT_STATUS_LABELS[profile.contact.status]
          ) : (
            <InlineSkeleton className="w-16" />
          )}
        </p>
      </section>
      <section className={styles.section}>
        <SectionHeading title={copyPt.guardian} icon={UsersRound} target="guardian" onEdit={edit} />
        {profile ? (
          <GuardianDetails guardian={profile.guardian} arrival={arrival} />
        ) : (
          <div className={styles.guardianName}>
            <p>
              <InlineSkeleton className="w-40 max-w-full" />
            </p>
          </div>
        )}
      </section>
      {profile && (
        <section className={cn(styles.section, arrival)}>
          <SectionHeading
            title={copyPt.studentAddress}
            icon={MapPin}
            target="address"
            onEdit={edit}
          />
          <StudentAddress address={profile.address} />
        </section>
      )}
      {profile?.guardian && (
        <section className={cn(styles.section, arrival)}>
          <SectionHeading
            title={copyPt.guardiansAddress}
            icon={MapPin}
            target="guardianAddress"
            onEdit={edit}
          />
          <StudentAddress address={profile.guardian.address} />
        </section>
      )}
    </>
  );
}

function GuardianDetails({
  guardian,
  arrival,
}: {
  guardian: StudentProfile["guardian"];
  arrival: string | undefined;
}): ReactElement {
  if (!guardian)
    return <p className={cn(styles.supporting, arrival)}>{copyPt.noResponsiblePersonsReported}</p>;
  return <GuardianContact guardian={guardian} arrival={arrival} />;
}

function DocumentFacts({
  person,
  arrival,
}: {
  person: StudentProfile["contact"] | StudentProfile["guardian"];
  arrival?: string | undefined;
}): ReactElement {
  const { cpf, rg } = registrationDocuments(person);
  return (
    <>
      <ProfileFact label={copyPt.cpf} arrival={arrival}>
        {cpf || NOT_INFORMED}
      </ProfileFact>
      <ProfileFact label={copyPt.rg} arrival={arrival}>
        {maskRgBR(rg) || NOT_INFORMED}
      </ProfileFact>
    </>
  );
}

function StudentContactFacts({
  contact,
  arrival,
}: {
  contact: StudentProfile["contact"] | undefined;
  arrival: string | undefined;
}): ReactElement {
  if (!contact) return <StudentContactFactsLoading />;
  return (
    <dl className={styles.facts}>
      <ProfileFact label={copyPt.fullName} wide arrival={arrival}>
        {contact.fullName}
      </ProfileFact>
      <DocumentFacts person={contact} arrival={arrival} />
      <ProfileFact label={copyPt.dateOfBirth} arrival={arrival}>
        {contact.birthDate ? formatDateOnlyBR(contact.birthDate) : NOT_INFORMED}
      </ProfileFact>
      <ProfileFact label={copyPt.phone} arrival={arrival}>
        <PhoneLink phone={contact.phone} />
      </ProfileFact>
      <ProfileFact label={copyPt.email} wide arrival={arrival}>
        <EmailLink email={contact.email} />
      </ProfileFact>
    </dl>
  );
}

function StudentContactFactsLoading(): ReactElement {
  return (
    <dl className={styles.facts}>
      <ProfileFact label={copyPt.fullName} wide>
        <InlineSkeleton className="w-48 max-w-full" />
      </ProfileFact>
      <ProfileFact label={copyPt.cpf}>
        <InlineSkeleton className="w-28 max-w-full" />
      </ProfileFact>
      <ProfileFact label={copyPt.rg}>
        <InlineSkeleton className="w-24 max-w-full" />
      </ProfileFact>
      <ProfileFact label={copyPt.dateOfBirth}>
        <InlineSkeleton className="w-20 max-w-full" />
      </ProfileFact>
      <ProfileFact label={copyPt.phone}>
        <InlineSkeleton className="w-32 max-w-full" />
      </ProfileFact>
      <ProfileFact label={copyPt.email} wide>
        <InlineSkeleton className="w-48 max-w-full" />
      </ProfileFact>
    </dl>
  );
}

function GuardianContact({
  guardian,
  arrival,
}: {
  guardian: NonNullable<StudentProfile["guardian"]>;
  arrival: string | undefined;
}): ReactElement {
  return (
    <>
      <div className={cn(styles.guardianName, arrival)}>
        <p>{guardian.fullName}</p>
        {guardian.relationship && <span>{guardian.relationship}</span>}
      </div>
      <dl className={cn(styles.facts, arrival)}>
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
  arrival,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean | undefined;
  arrival?: string | undefined;
}): ReactElement {
  return (
    <div className={styles.fact} data-wide={wide || undefined}>
      <dt>{label}</dt>
      <dd className={arrival}>{children}</dd>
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
  onEdit: ((target: RegistrationEditTarget) => void) | undefined;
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
