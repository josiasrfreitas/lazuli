import { useState, type ReactElement } from "react";
import Link from "next/link";
import { parseAsString, useQueryStates } from "nuqs";
import {
  CalendarDays,
  ChevronRight,
  Copy,
  Plus,
  Settings2,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { SelectControl } from "~/features/classes/form-controls";
import { academicPeriodsUrl } from "./links";
import { dateOnly } from "./shared";
import { OrganizationAgenda, WeekControls } from "./agenda";
import { FormationDetailBreadcrumb } from "./formation-detail-breadcrumb";
import { OrganizationReview } from "./review";
import { reviewParsers, type ChangeCriteria, type ReviewCriteria } from "./review-filters";
import { useFormationReviewHref, useOpenReviewFormationDetail } from "./review-navigation";
import { usePlanRosterFilters } from "./plan-roster";
import { OrganizationDialogs } from "./dialogs";
import type { OrganizationPageModel } from "./page-model";
import { OrganizationLoading, FormationProgress } from "./page-loading";
import { trpc } from "~/lib/trpc";
import styles from "./formation.module.css";
import reviewStyles from "./review.module.css";
import { guideAnchor } from "~/features/guidance/model";
import { reviewAnchors } from "./review-guide";
import { TourButton } from "~/features/guidance/tour";
import { linkReviewTour } from "./review-guide";

type ModelProps = { model: OrganizationPageModel };
type FilterProps = {
  scope: string;
  weekSearch: string;
  clearFilters: () => void;
};
export function OrganizationPageView({ model }: ModelProps): ReactElement {
  const { board, semesterId, action, setAction } = model;
  const [criteria, setCriteria] = useQueryStates(reviewParsers);
  const [, setReviewFocus] = useQueryStates({
    turmasAbertas: parseAsString,
    grupoVinculo: parseAsString,
    vinculo: parseAsString,
    leadFormacao: parseAsString,
    alunoFormacao: parseAsString,
    retornoFormacao: parseAsString,
    origemGradeFormacao: parseAsString,
  });
  const [publishing, setPublishing] = useState(false);
  const [scope, setScope] = useState("all");
  const [weekSearch, setWeekSearch] = useState("");
  const clearFilters = (): void => {
    setScope("all");
    setWeekSearch("");
    void setCriteria(null);
    void setReviewFocus(null);
  };
  const switching = Boolean(board && board.semester.id !== semesterId);
  return (
    <section className={styles.page} data-page-scroll="internal" aria-label="Formação de turmas">
      <FormationHeader
        model={model}
        publishing={publishing}
        scope={scope}
        weekSearch={weekSearch}
        clearFilters={clearFilters}
        setScope={setScope}
        setWeekSearch={setWeekSearch}
        switching={switching}
      />
      <FormationError model={model} />
      {switching && <FormationProgress label="Atualizando o período" />}
      <PeriodContent
        key={board?.semester.id}
        model={model}
        criteria={criteria}
        changeCriteria={(next) => void setCriteria(next)}
        onPublishing={setPublishing}
        scope={scope}
        weekSearch={weekSearch}
        clearFilters={clearFilters}
        switching={switching}
      />
      {model.feedback && (
        <div className={styles.feedback} role="status">
          {model.feedback}
          <Button
            size="sm"
            variant="ghost"
            aria-label="Dispensar mensagem"
            onClick={() => model.setFeedback("")}
          >
            <X size={14} />
          </Button>
        </div>
      )}
      {action && board && (
        <OrganizationDialogs
          key={action.kind}
          action={action}
          board={board}
          onAction={setAction}
          onClose={() => setAction(null)}
          onPlan={model.setPlanId}
          onFeedback={model.setFeedback}
        />
      )}
    </section>
  );
}
function FormationHeader({
  model,
  publishing,
  scope,
  weekSearch,
  clearFilters,
  setScope,
  setWeekSearch,
  switching,
}: ModelProps &
  FilterProps & {
    publishing: boolean;
    setScope: (scope: string) => void;
    setWeekSearch: (query: string) => void;
    switching: boolean;
  }): ReactElement {
  const { board, ended } = model;
  const review = model.tab === "review";
  const reviewHref = useFormationReviewHref(model.semesterId);
  return (
    <header className={review ? reviewStyles.header : styles.header} inert={publishing}>
      {review && (
        <FormationDetailBreadcrumb
          name="Revisão de vínculos"
          parent={{ label: "Grade semanal", planId: model.planId, agenda: true }}
          onBack={() => {
            if (!publishing) model.setTab("agenda");
          }}
        />
      )}
      <FormationPageHeading review={review} ended={ended} />
      <PeriodSelect
        model={model}
        onChange={(id) => {
          clearFilters();
          model.selectPeriod(id);
        }}
      />
      {board && model.tab !== "review" && board.plans.length > 0 && (
        <WeekControls
          board={board}
          scope={scope}
          query={weekSearch}
          onScope={setScope}
          onQuery={setWeekSearch}
        />
      )}
      <div className={styles.headerActions} inert={switching}>
        {board && !review && (
          <Button size="sm" nativeButton={false} render={<Link href={reviewHref} scroll={false} />}>
            {ended ? "Consultar vínculos" : "Revisar vínculos"} <ChevronRight size={15} />
          </Button>
        )}
        {review && <TourButton tour={linkReviewTour} />}
        <OptionsMenu model={model} />
      </div>
    </header>
  );
}
function FormationPageHeading({
  review,
  ended,
}: {
  review: boolean;
  ended: boolean;
}): ReactElement {
  return (
    <div className={styles.heading} {...(review ? guideAnchor(reviewAnchors.heading) : {})}>
      <h1 id="formation-page-heading" tabIndex={-1}>
        {review ? "Revisão de vínculos" : "Grade semanal"}
      </h1>
      {review && (
        <p className={reviewStyles.description}>
          {ended
            ? "Consulte os alunos e as vigências de cada turma neste período encerrado."
            : "Selecione os alunos para confirmar o vínculo na turma."}
        </p>
      )}
    </div>
  );
}

function PeriodSelect({
  model,
  onChange,
}: ModelProps & { onChange: (id: string) => void }): ReactElement {
  const { periods, semesterId } = model;
  const selected = semesterId || "proximo";
  const choices = (periods.data ?? []).map((period) => ({ value: period.id, label: period.name }));
  if (periods.data && !periods.data.some((period) => dateOnly(period.startDate) > model.today))
    choices.unshift({ value: "proximo", label: "Próximo período" });
  return periods.isPending ? (
    <Button size="sm" variant="secondary" disabled>
      Período letivo
    </Button>
  ) : (
    <SelectControl
      name="formation-period"
      label="Período letivo"
      hideLabel
      value={selected}
      onChange={onChange}
      choices={choices}
    />
  );
}
function OptionsMenu({ model }: ModelProps): ReactElement {
  const { board, ended, prepare, semesterId, setAction } = model;
  return (
    <Popover open={model.setupOpen} onOpenChange={model.setSetupOpen}>
      <PopoverTrigger
        {...guideAnchor(reviewAnchors.options)}
        render={<Button size="sm" variant="ghost" aria-label="Opções da formação" />}
      >
        <Settings2 size={16} />
      </PopoverTrigger>
      <PopoverContent align="end" size="menu">
        <div className={styles.menuItems}>
          <Button
            size="sm"
            variant="ghost"
            nativeButton={false}
            render={<Link href={academicPeriodsUrl} />}
          >
            <CalendarDays /> Calendário acadêmico
          </Button>
          {board && !ended && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  model.setSetupOpen(false);
                  setAction({ kind: "plan" });
                }}
              >
                <Plus /> Nova turma
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={prepare.isPending}
                onClick={() => {
                  model.setSetupOpen(false);
                  prepare.mutate({ semesterId });
                }}
              >
                <Copy /> Atualizar turmas de origem
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  model.setSetupOpen(false);
                  setAction({ kind: "riskLimit" });
                }}
              >
                <TriangleAlert /> Limite de alunos para alerta
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  model.setSetupOpen(false);
                  setAction({ kind: "resetFormation" });
                }}
              >
                <RotateCcw /> Reiniciar formação…
              </Button>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
function FormationError({ model }: ModelProps): ReactElement | null {
  const failure = failedOperation(model);
  if (!failure) return null;
  return (
    <div role="alert" className={styles.notice}>
      {failure.message}
      <Button variant="ghost" size="sm" disabled={failure.pending} onClick={failure.retry}>
        Tentar novamente
      </Button>
    </div>
  );
}
function failedOperation({
  periods,
  query,
  prepare,
  semesterId,
}: OrganizationPageModel): { message: string; pending: boolean; retry: () => void } | null {
  if (periods.error)
    return {
      message: periods.error.data
        ? periods.error.message
        : "Não foi possível carregar os períodos letivos.",
      pending: periods.isFetching,
      retry: () => void periods.refetch(),
    };
  if (query.error)
    return {
      message: query.error.data
        ? query.error.message
        : "Não foi possível carregar as turmas deste período.",
      pending: query.isFetching,
      retry: () => void query.refetch(),
    };
  if (prepare.error && prepare.variables?.semesterId === semesterId)
    return {
      message: prepare.error.data
        ? prepare.error.message
        : "Não foi possível atualizar as turmas de origem.",
      pending: prepare.isPending,
      retry: () => prepare.mutate({ semesterId }),
    };
  return null;
}
function PeriodContent({
  model,
  criteria,
  changeCriteria,
  onPublishing,
  scope,
  weekSearch,
  clearFilters,
  switching,
}: ModelProps &
  FilterProps & {
    criteria: ReviewCriteria;
    changeCriteria: ChangeCriteria;
    onPublishing: (value: boolean) => void;
    switching: boolean;
  }): ReactElement | null {
  const { periods, board, semesterId, query, setAction, prepare } = model;
  const [versions, setVersions] = useState(() => new Map<string, number>());
  const [viewBatch, setViewBatch] = useState(false);
  const { openPlan, openLead } = useOpenReviewFormationDetail();
  const rosterFilters = usePlanRosterFilters();
  if (periods.isPending || (semesterId && query.isPending))
    return <OrganizationLoading review={model.tab === "review"} />;
  if (!semesterId && !periods.error) return <CalendarGate />;
  if (!board) return null;
  return (
    <div className={styles.board} inert={switching} aria-busy={switching}>
      {model.tab === "review" ? (
        <OrganizationReview
          key={board.semester.id}
          board={board}
          ended={model.ended}
          criteria={criteria}
          changeCriteria={changeCriteria}
          versions={versions}
          setVersions={setVersions}
          viewBatch={viewBatch}
          setViewBatch={setViewBatch}
          onOpenPlan={(plan) => openPlan(plan.id)}
          onLead={openLead}
          onPublishing={onPublishing}
          onAction={setAction}
          onFeedback={model.setFeedback}
        />
      ) : (
        <OrganizationAgenda
          rosterFilters={rosterFilters}
          scope={scope}
          query={weekSearch}
          clearFilters={clearFilters}
          key={board.semester.id}
          board={board}
          today={model.today}
          selected={model.planId}
          onSelect={model.setPlanId}
          onAction={setAction}
          prepare={() => prepare.mutate({ semesterId })}
          preparing={prepare.isPending}
        />
      )}
    </div>
  );
}
function CalendarGate(): ReactElement {
  const waiting = trpc.semesterOrganization.undatedIntakes.useQuery();
  return (
    <div className={styles.gate}>
      <CalendarDays size={28} />
      <h2>Quando começa o próximo período?</h2>
      <p>
        Defina as datas no calendário acadêmico para preparar as turmas e oficializar os vínculos.
      </p>
      <Button size="sm" nativeButton={false} render={<Link href={academicPeriodsUrl} />}>
        Definir período no calendário
      </Button>
      {waiting.error && <p role="alert">{waiting.error.message}</p>}
      {waiting.isPending && <FormationProgress label="Buscando alunos que aguardam o período" />}
      {!!waiting.data?.length && (
        <section>
          <h3>Aguardando o período · {waiting.data.length}</h3>
          <ul>
            {waiting.data.map((row) => (
              <li key={row.studentId}>
                <Link href={`/alunos/${row.studentId}`}>{row.student.fullName}</Link> ·{" "}
                {row.stage?.internalCode ?? "Estágio a definir"}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
