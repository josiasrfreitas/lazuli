"use client";

import type { ReactElement } from "react";

import copyPt from "../../../i18n/pt";
import { useOpenClassesBlock } from "../../analytics/blocks/classes-block";
import { useLeadsBlock } from "../../analytics/blocks/leads-block";
import { BlockGrid } from "../../analytics/blocks/block";
import { useOverdueBlock } from "../../analytics/blocks/balance-blocks";
import { HOME_MONTHS, monthMoneyBlock } from "../../analytics/blocks/money-blocks";
import {
  useAgesBlock,
  usePlacesBlock,
  useReenrollmentBlock,
} from "../../analytics/blocks/school-blocks";
import { useMoneySeries } from "../../analytics/blocks/use-money";
import type { HomeKit } from "../../inicio-alternativas/compositions";
import { SectionHeading, Shortcuts } from "./home-parts";
import { PinnedGrid, shownPins } from "./pinned-grid";
import { readsSchoolMoney } from "./profile-blocks";
import styles from "./overview.module.css";

/*
 * Visão geral, the Início of a person without chat (issue #365). One screen at 1440x800 with the
 * answers of the role and nothing to choose: the school's money for who may read its totals, the
 * people side for coordination and the office. Shortcuts stay fixed on the right. What a person
 * pins comes under the blocks and never moves them.
 */

/** Stages drawn: two columns where the block is wide, one where it is half of the page. */
const STAGES_WIDE = 6;
const STAGES_HALF = 5;

function AdministrationBlocks({ today }: { today: string }): ReactElement {
  const money = useMoneySeries(HOME_MONTHS);
  const overdue = useOverdueBlock(today, { enabled: true, compact: true });
  const reenrollment = useReenrollmentBlock({ limit: STAGES_WIDE });
  const ages = useAgesBlock({ stacked: true });
  return (
    <BlockGrid
      fill
      rows={[
        { weight: "lead", blocks: [monthMoneyBlock(money), overdue] },
        { weight: "lead", blocks: [reenrollment, ages] },
      ]}
    />
  );
}

/** Coordination: the classes that do not fill, beside who waits for one. */
function CoordinationBlocks(): ReactElement {
  const reenrollment = useReenrollmentBlock({ limit: STAGES_WIDE });
  const places = usePlacesBlock({ limit: STAGES_HALF });
  const classes = useOpenClassesBlock({ limit: STAGES_HALF });
  return <BlockGrid fill rows={[{ blocks: [reenrollment] }, { blocks: [places, classes] }]} />;
}

/** The office: where the people who arrive come from, beside who waits for a class. */
function OfficeBlocks(): ReactElement {
  const reenrollment = useReenrollmentBlock({ limit: STAGES_WIDE });
  const places = usePlacesBlock({ limit: STAGES_HALF });
  const leads = useLeadsBlock({ limit: STAGES_HALF });
  return <BlockGrid fill rows={[{ blocks: [reenrollment] }, { blocks: [places, leads] }]} />;
}

function RoleBlocks({ role, today }: { role: HomeKit["role"]; today: string }): ReactElement {
  if (readsSchoolMoney(role)) return <AdministrationBlocks today={today} />;
  return role === "COORDINATOR" ? <CoordinationBlocks /> : <OfficeBlocks />;
}

export function Overview({ kit }: { kit: HomeKit }): ReactElement {
  const pinned = kit.editing || shownPins(kit.handle.preferences.pins, kit.offered).length > 0;
  return (
    <div className={styles.scroll}>
      <div className={styles.page}>
        {kit.bar}
        <div className={styles.columns}>
          <div className={styles.main}>
            <RoleBlocks role={kit.role} today={kit.pinContext.today} />
          </div>
          <aside aria-labelledby="inicio-atalhos" className={styles.rail}>
            <h2 className={styles.railTitle} id="inicio-atalhos">
              {copyPt.inicioShortcuts}
            </h2>
            <Shortcuts role={kit.role} variant="tiles" />
          </aside>
        </div>
        {pinned ? (
          <section aria-labelledby="inicio-fixados" className={styles.pinned}>
            <SectionHeading id="inicio-fixados" title={copyPt.homePinnedByYou} />
            <PinnedGrid
              context={kit.pinContext}
              editing={kit.editing}
              handle={kit.handle}
              offered={kit.offered}
            />
          </section>
        ) : null}
      </div>
    </div>
  );
}
