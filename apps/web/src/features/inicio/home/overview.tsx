"use client";

import type { ReactElement } from "react";

import copyPt from "../../../i18n/pt";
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

/** Stages drawn: two columns under the money, one tall column where the block is half the page. */
const STAGES_WIDE = 6;
const STAGES_TALL = 9;

function AdministrationBlocks({ today }: { today: string }): ReactElement {
  const money = useMoneySeries(HOME_MONTHS);
  const overdue = useOverdueBlock(today, { enabled: true, compact: true });
  const reenrollment = useReenrollmentBlock({ limit: STAGES_WIDE });
  const ages = useAgesBlock();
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

function PeopleBlocks(): ReactElement {
  const reenrollment = useReenrollmentBlock({ limit: STAGES_TALL });
  const places = usePlacesBlock({ limit: STAGES_TALL });
  return <BlockGrid fill rows={[{ blocks: [reenrollment, places] }]} />;
}

export function Overview({ kit }: { kit: HomeKit }): ReactElement {
  const pinned = kit.editing || shownPins(kit.handle.preferences.pins, kit.offered).length > 0;
  return (
    <div className={styles.scroll}>
      <div className={styles.page}>
        {kit.bar}
        <div className={styles.columns}>
          <div className={styles.main}>
            {readsSchoolMoney(kit.role) ? (
              <AdministrationBlocks today={kit.pinContext.today} />
            ) : (
              <PeopleBlocks />
            )}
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
          <aside aria-labelledby="inicio-atalhos" className={styles.rail}>
            <SectionHeading id="inicio-atalhos" title={copyPt.inicioShortcuts} />
            <Shortcuts role={kit.role} />
          </aside>
        </div>
      </div>
    </div>
  );
}
