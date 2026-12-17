"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui/components/popover";
import { useId, type CSSProperties, type ReactElement } from "react";

import type {
  DrawnChart,
  DrawnLayer,
  Origin,
} from "../../../../../packages/api/scripts/lapis-criativo/layers-drawn";
import motion from "../catalog-blocks/motion.module.css";
import answer from "../inicio/answer/answer.module.css";
import styles from "./layers.module.css";
import { isSeries, layerColors, notesOf, placeText, valueText } from "./layers-model";
import { LayersPlot } from "./layers-plot";

/* The card of a chart made of layers: title, what each mark is, the panels, and where it came from. */

const FEW_PLACES = 8;

function shapeOf(layer: DrawnLayer): string {
  if (!isSeries(layer)) return layer.mark;
  return layer.shifted && layer.mark === "line" ? "dashed" : layer.mark;
}
function Key({
  layer,
  color,
  kind,
}: {
  layer: DrawnLayer;
  color: string;
  kind: DrawnChart["panels"][number]["kind"];
}): ReactElement {
  return (
    <li className={styles.key}>
      <span
        aria-hidden="true"
        className={styles.sign}
        data-shape={shapeOf(layer)}
        style={{ "--mark": color } as CSSProperties}
      />
      {layer.name}
      {"value" in layer ? <strong>{valueText(layer.value, kind)}</strong> : null}
      {layer.mark === "goal" ? <span>informada por você</span> : null}
    </li>
  );
}

function period({ from, to }: Origin): string {
  if (from && to) return `${placeText(from, true)} a ${placeText(to, true)}`;
  if (from) return `desde ${placeText(from, true)}`;
  return to ? `até ${placeText(to, true)}` : "todo o período";
}
function Sources({ chart }: { chart: DrawnChart }): ReactElement {
  const layers = chart.panels.flatMap((panel) => panel.layers);
  return (
    <Popover>
      <PopoverTrigger className={styles.sourcesButton}>De onde vêm os dados</PopoverTrigger>
      <PopoverContent align="end" size="lg">
        <dl className={styles.sources}>
          {layers.map((layer, index) => (
            <div key={`${String(index)}-${layer.name}`}>
              <dt>{layer.name}</dt>
              {layer.origins.length === 0 ? <dd>Valor informado por você na conversa</dd> : null}
              {layer.origins.map((origin, at) => (
                <dd key={String(at)}>
                  {[origin.subject, period(origin), ...origin.filters].join(" · ")}
                </dd>
              ))}
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

export function LayersChart({ chart }: { chart: DrawnChart }): ReactElement {
  const group = useId();
  const notes = notesOf(chart);
  const wide = chart.axis === "number" || chart.places.length > FEW_PLACES;
  return (
    <section
      aria-label={chart.title}
      className={cn(answer.card, styles.card)}
      data-span={wide ? "column" : "medium"}
    >
      <header className={answer.header}>
        <h3 className={answer.title}>{chart.title}</h3>
        <Sources chart={chart} />
      </header>
      {chart.panels.map((panel, index) => {
        const colors = layerColors(panel.layers);
        return (
          <div className={cn(styles.panel, motion.fade)} key={String(index)}>
            {panel.title ? <h4 className={answer.blockTitle}>{panel.title}</h4> : null}
            {panel.layers.length > 1 ? (
              <ul className={styles.keys}>
                {panel.layers.map((layer, at) => (
                  <Key
                    color={colors[at] ?? ""}
                    key={`${String(at)}-${layer.name}`}
                    kind={panel.kind}
                    layer={layer}
                  />
                ))}
              </ul>
            ) : null}
            <LayersPlot
              chart={chart}
              group={group}
              last={index === chart.panels.length - 1}
              panel={panel}
            />
          </div>
        );
      })}
      {notes.length > 0 ? <p className={styles.notes}>{notes.join(" ")}</p> : null}
    </section>
  );
}
