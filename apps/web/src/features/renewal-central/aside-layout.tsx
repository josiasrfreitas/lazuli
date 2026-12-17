import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "@lazuli/ui";

import { useKeptScroll } from "./memory";

const PAGE_SHARE = 0.85;
const SLACK = 8;

const steps = (box: HTMLElement): Map<string, number> =>
  new Map([
    ["PageDown", box.clientHeight * PAGE_SHARE],
    ["PageUp", -box.clientHeight * PAGE_SHARE],
    ["Home", -box.scrollHeight],
    ["End", box.scrollHeight],
  ]);

/** Nothing else scrolls on the page, so the page keys mean this list when no field has the focus. */
function usePageKeys(box: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const { activeElement } = document;
      const idle = activeElement === document.body || activeElement?.tagName === "H1";
      const step = box.current && idle ? steps(box.current).get(event.key) : undefined;
      if (step === undefined || event.defaultPrevented) return;
      event.preventDefault();
      box.current?.scrollBy({ top: step });
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, [box]);
}

/** Whether the list scrolls by itself, and whether there is more of it below. */
function useOverflow(
  list: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
): { scrolls: boolean; more: boolean; look: () => void } {
  const [state, setState] = useState({ scrolls: false, more: false });
  const look = useCallback(() => {
    const box = list.current;
    if (!box) return;
    const hidden = box.scrollHeight - box.clientHeight;
    const own = getComputedStyle(box).overflowY === "auto";
    const next = { scrolls: own && hidden > 0, more: own && hidden - box.scrollTop > SLACK };
    setState((now) => (now.scrolls === next.scrolls && now.more === next.more ? now : next));
  }, [list]);
  useEffect(() => {
    const watch = new ResizeObserver(look);
    for (const { current } of [list, content]) if (current) watch.observe(current);
    return () => watch.disconnect();
  }, [content, list, look]);
  return { ...state, look };
}

/**
 * From three columns on, only `children` scroll and `aside` stays. With fewer columns they stack
 * and the page scrolls as usual.
 */
export function AsideLayout({
  id,
  label,
  ready,
  aside,
  children,
}: {
  /** Which position to keep. */
  id: string;
  label: string;
  ready: boolean;
  aside: ReactNode;
  children: ReactNode;
}): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const keepPage = useKeptScroll(page, { id: `${id}:page`, ready });
  const keepList = useKeptScroll(list, { id: `${id}:list`, ready });
  const { scrolls, more, look } = useOverflow(list, content);
  usePageKeys(list);
  return (
    <div
      ref={page}
      className="scrollbar-subtle -mx-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6 sm:-mx-6 sm:px-6 lg:grid lg:grid-cols-3 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden lg:pb-0 xl:grid-cols-4"
      onScroll={(event) => {
        if (event.target === event.currentTarget) keepPage();
      }}
    >
      {/* The scrollbar lives in the gap between the columns: the cards keep their width. */}
      <div className="relative lg:@container lg:col-span-2 lg:min-h-0 xl:col-span-3">
        <div
          ref={list}
          aria-label={label}
          className="scrollbar-subtle outline-none lg:-mx-4 lg:-mt-1 lg:h-[calc(100%+0.25rem)] lg:scroll-pt-1 lg:scroll-pb-14 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:pt-1 lg:pl-4"
          onScroll={() => {
            look();
            keepList();
          }}
          role="region"
          {...(scrolls ? { tabIndex: 0 } : {})}
        >
          <div ref={content} className="grid gap-4 lg:w-[100cqw] lg:pb-6">
            {children}
          </div>
        </div>
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -inset-x-1 bottom-0 hidden h-12 bg-linear-to-t from-background to-transparent transition-opacity duration-base lg:block",
            !more && "opacity-0",
          )}
        />
      </div>
      <aside
        className="grid gap-4 sm:grid-cols-2 lg:flex lg:min-h-0 lg:flex-col lg:pb-6"
        data-beside
      >
        {aside}
      </aside>
    </div>
  );
}
