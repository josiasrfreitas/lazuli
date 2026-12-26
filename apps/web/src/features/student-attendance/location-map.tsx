"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Crosshair, Minus, Plus } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { useQuery } from "@tanstack/react-query";
import { useGoogleMap } from "./use-google-map";
import { useLocationMap } from "./use-location-map";
import type { SchoolPoint } from "./settings-values";
import "maplibre-gl/dist/maplibre-gl.css";
import styles from "./settings.module.css";

export type MapProps = {
  preview: SchoolPoint | null;
  point: SchoolPoint | null;
  radius: number | null;
  disabled: boolean;
  onPoint: (point: SchoolPoint) => void;
  focusVersion: number;
};

export function SchoolLocationMap(props: MapProps): ReactElement | null {
  const config = useQuery({
    queryKey: ["school-map", "config"],
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/school-map/config", { signal });
      if (!response.ok) throw new Error("Map configuration unavailable");
      const value = (await response.json()) as { provider?: string; browserKey?: string };
      if (value.provider === "aws") return { provider: "aws" as const };
      if (value.provider === "google" && value.browserKey)
        return { provider: "google" as const, browserKey: value.browserKey };
      throw new Error("Map configuration unavailable");
    },
  });
  if (config.isError) return null;
  if (!config.data)
    return (
      <section className={styles.mapFrame} aria-label={copyPt.mapAndAreaOfSchoolAttendance}>
        <div className={styles.mapNotice} role="status">
          {copyPt.loadingMap}
        </div>
      </section>
    );
  return config.data.provider === "google" ? (
    <GoogleMap {...props} browserKey={config.data.browserKey} />
  ) : (
    <AwsMap {...props} />
  );
}

function GoogleMap(props: MapProps & { browserKey: string }): ReactElement {
  const map = useGoogleMap(props);
  return <MapFrame {...props} map={map} />;
}

function AwsMap(props: MapProps): ReactElement {
  const map = useLocationMap(props);
  return <MapFrame {...props} map={map} />;
}

function MapFrame(
  props: MapProps & { map: ReturnType<typeof useLocationMap> },
): ReactElement | null {
  const { map } = props;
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
