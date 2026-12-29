"use client";
import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Button, InlineSkeleton } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import styles from "./student-finance.module.css";

/** Where the list and the panel stand side by side, and the page itself does not scroll. */
const WIDE = "(min-width: 64.0625rem)";
/** Beside the name; undefined where there is no page around, null while it is not there yet. */
const Place = createContext<HTMLElement | null | undefined>(undefined);

/**
 * The figures and the actions stand on the line of the name while they fit there, and on one of
 * their own when they do not. On a small screen they scroll with the page, so they stay in it.
 */
export function HeaderPlace({
  children,
}: {
  children: (place: ReactElement | null) => ReactNode;
}): ReactElement {
  const [node, setNode] = useState<HTMLElement | null>(null);
  return (
    <Place value={node}>
      {children(
        <div className={styles.place} ref={setNode}>
          <HeaderWaiting />
        </div>,
      )}
    </Place>
  );
}

function subscribe(changed: () => void): () => void {
  const list = globalThis.matchMedia(WIDE);
  list.addEventListener("change", changed);
  return () => list.removeEventListener("change", changed);
}
/** Unknown on the server, which draws it waiting in both places and lets the screen hide one. */
const useWide = (): boolean | null =>
  useSyncExternalStore<boolean | null>(
    subscribe,
    () => globalThis.matchMedia(WIDE).matches,
    () => null,
  );

export function InPlace({ children }: { children: ReactElement }): ReactNode {
  const place = useContext(Place);
  return place === undefined ? children : <Placed place={place}>{children}</Placed>;
}

function Placed({
  place,
  children,
}: {
  place: HTMLElement | null;
  children: ReactElement;
}): ReactNode {
  const wide = useWide();
  if (wide === false) return children;
  return wide && place ? createPortal(children, place) : <HeaderWaiting inPage />;
}

/** The same frame before anything is known, so nothing moves when it is. */
export function HeaderWaiting({ inPage = false }: { inPage?: boolean }): ReactElement {
  return (
    <div aria-hidden className={styles.header} data-in-page={inPage || undefined} data-waiting>
      <dl>
        {[copyPt.overdue3, copyPt.next, copyPt.received].map((label) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <InlineSkeleton className="w-16" shape="block" />
            </dd>
          </div>
        ))}
      </dl>
      <div className={styles.actions}>
        <Button disabled size="sm" variant="secondary">
          {copyPt.ledgerNewEnrollment}
        </Button>
        <ReceiveRoom />
        <span className="size-control-sm" />
      </div>
    </div>
  );
}

/** Nearly everybody has something to receive: the others make room for its button from the start. */
export function ReceiveRoom(): ReactElement {
  return (
    <Button aria-hidden className="invisible" disabled size="sm">
      {copyPt.receive}
    </Button>
  );
}
