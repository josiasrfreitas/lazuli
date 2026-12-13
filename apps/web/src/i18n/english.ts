import { indexTemplates } from "./templates";
import en from "./en";
import pt from "./pt";
import { translateDynamic } from "./dynamic";

// The DOM also contains server-rendered labels. Resolve them through the same
// stable keys as the components, preserving unknown text and user data.
const messages = new Map((Object.keys(pt) as (keyof typeof pt)[]).map((key) => [pt[key], en[key]]));

const translateTemplate = indexTemplates(messages);

function lookup(key: string): string {
  return messages.get(key) ?? key;
}

export function translate(source: string): string {
  const trimmed = source.trim();
  if (!trimmed) return source;
  const key = trimmed.replaceAll(/\s+/gu, " ");
  const label = lookup(key);
  const result = label === key ? (translateTemplate(key) ?? translateDynamic(key, lookup)) : label;
  return result === key ? source : source.replace(trimmed, () => result);
}

const attributes = [
  "aria-label",
  "aria-description",
  "aria-valuetext",
  "placeholder",
  "title",
  "alt",
];
const skip =
  'script,style,noscript,textarea,code,pre,[contenteditable],[translate="no"],nextjs-portal';
type Entry = { source: string; translated: string };

function write(node: Node, { key, value: next }: { key: string; value: string }): void {
  if (node instanceof Element) node.setAttribute(key, next);
  else node.nodeValue = next;
}

// Bridge existing server-rendered copy, client updates and portalled UI to the same
// catalog. Keep React's node identities and never write form values or HTML.
export function localizeDocument(): () => void {
  const originals = new WeakMap<Node, Map<string, Entry>>();
  let restoring = false;
  function update(node: Node, key: string): void {
    const value = node instanceof Element ? node.getAttribute(key) : node.nodeValue;
    if (!value) return;
    const previous = originals.get(node)?.get(key);
    const unchanged = previous?.translated === value;
    if (restoring) {
      if (unchanged) write(node, { key, value: previous.source });
      return;
    }
    if (unchanged) return;
    const translated = translate(value);
    if (translated === value) return;
    const entries = originals.get(node) ?? new Map<string, Entry>();
    entries.set(key, { source: value, translated });
    originals.set(node, entries);
    write(node, { key, value: translated });
  }

  function scan(root: Node): void {
    const parent = root instanceof Element ? root : root.parentElement;
    if (parent?.closest(skip)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node instanceof Element && node.matches(skip)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      },
    });
    let current: Node | null = root;
    while (current) {
      if (current instanceof Element) {
        for (const key of attributes) if (current.hasAttribute(key)) update(current, key);
      } else if (current.nodeType === Node.TEXT_NODE) update(current, "");
      current = walker.nextNode();
    }
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") {
        for (const node of record.addedNodes) scan(node);
      } else if (record.type === "characterData") scan(record.target);
      else if (
        record.attributeName &&
        record.target instanceof Element &&
        !record.target.closest(skip)
      )
        update(record.target, record.attributeName);
    }
  });
  document.documentElement.lang = "en";
  scan(document.documentElement);
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: attributes,
  });
  return () => {
    observer.disconnect();
    document.documentElement.lang = "pt-BR";
    restoring = true;
    scan(document.documentElement);
  };
}
