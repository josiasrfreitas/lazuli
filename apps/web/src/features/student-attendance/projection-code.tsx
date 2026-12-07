import type { ReactElement } from "react";
import { QRCodeSVG } from "qrcode.react";
import styles from "./projection.module.css";

/** Black modules on opaque white with a four-module quiet zone, legible on any projector. */
export function ProjectionCode({ url, title }: { url: string; title: string }): ReactElement {
  return (
    <div className={styles.code}>
      <QRCodeSVG value={url} size={320} marginSize={4} title={title} />
    </div>
  );
}
