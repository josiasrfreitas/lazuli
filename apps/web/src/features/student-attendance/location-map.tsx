"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Crosshair, Minus, Plus } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { useLocationMap } from "./use-location-map";
import type { SchoolPoint } from "./settings-values";
import "maplibre-gl/dist/maplibre-gl.css";
import styles from "./settings.module.css";

type Props = {
  point: SchoolPoint | null;
  radius: number | null;
  disabled: boolean;
  onPoint: (point: SchoolPoint) => void;
  focusVersion: number;
};

export function SchoolLocationMap(props: Props): ReactElement | null {
  const map = useLocationMap(props);
  if (map.state === "error") return null;
  const ready = map.state === "ready";
  const locked = props.disabled || !ready;
  return (
    <section className={styles.mapFrame} aria-label={copyPt.mapAndAreaOfSchoolAttendance}>
      <div ref={map.container} className={styles.mapCanvas} />
      {map.state === "loading" && (
        <div className={styles.mapNotice} role="status">
          <InlineSkeleton shape="block" className="h-4 w-4" />
          <span>{copyPt.loadingMap}</span>
        </div>
      )}
      {ready && <p className={styles.mapHint}>{copyPt.clickMapOrDragPinAdjustInput}</p>}
      <div className={styles.mapControls} aria-label={copyPt.mapControls}>
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          aria-label={copyPt.zoomInMap}
          disabled={locked}
          onClick={map.zoomIn}
        >
          <Plus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          aria-label={copyPt.zoomOutMap}
          disabled={locked}
          onClick={map.zoomOut}
        >
          <Minus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          aria-label={copyPt.centeringInSchool}
          disabled={locked || !props.point}
          onClick={map.recenter}
        >
          <Crosshair aria-hidden="true" />
        </Button>
      </div>
      {props.point && props.radius && ready && (
        <div className={styles.mapLegend}>
          <span aria-hidden="true" />
          <span>
            {copyPt.areaAccepted}{" "}
            <strong>
              {props.radius} {copyPt.m}
            </strong>
          </span>
        </div>
      )}
    </section>
  );
}
