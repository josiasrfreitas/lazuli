import copyPt from "../i18n/pt.json";
import type { ReactElement } from "react";

export type TypewriterLoaderProps = { label?: string };

export function TypewriterLoader({ label = copyPt.loading }: TypewriterLoaderProps): ReactElement {
  return (
    <div className="lz-typewriter-loader-wrapper" role="status" aria-label={label}>
      <div className="lz-typewriter-loader-typewriter" aria-hidden="true">
        <div className="lz-typewriter-loader-slide">
          <i />
        </div>
        <div className="lz-typewriter-loader-paper" />
        <div className="lz-typewriter-loader-keyboard" />
      </div>
    </div>
  );
}
