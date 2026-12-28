import {
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type SyntheticEvent,
} from "react";

const NEGATIVE = /^\s*(?:R\$)?\s*[-\u2212\u2013]/iu;
const DIGIT = /^\d$/u;

type Refused = {
  text: string;
  /** What the form has since it was refused; another amount after that came from outside. */
  over: number | null;
};
type RefusedSign = {
  /** The negative amount as it was typed; null when there is none. */
  refused: string | null;
  /** Typing after arriving at the field replaces what is there. */
  enter: () => void;
  onChangeCapture: (event: FormEvent) => void;
  onKeyDownCapture: (event: KeyboardEvent) => void;
  onPasteCapture: (event: ClipboardEvent) => void;
};

/** The field does not get it. */
function keep(event: SyntheticEvent): void {
  event.preventDefault();
  event.stopPropagation();
}
const isErasing = ({ key }: KeyboardEvent): boolean => key === "Backspace" || key === "Delete";
const isShortcut = ({ ctrlKey, metaKey, altKey }: KeyboardEvent): boolean =>
  ctrlKey || metaKey || altKey;

/** Holds a negative amount on the screen, before the field reads its digits without the sign. */
export function useRefusedSign({
  value,
  onChange,
  disabled = false,
}: {
  value: number | null;
  onChange: (cents: number | null) => void;
  disabled?: boolean | undefined;
}): RefusedSign {
  const arrived = useRef(false);
  const [text, setText] = useState<string | null>(null);
  const [held, setHeld] = useState<Refused | null>(null);
  // Refused just now: whatever the form answers with is what it stays over.
  if (text !== null && held?.text !== text)
    setHeld({ text, over: held === null ? value : held.over });
  else if (held !== null && (text === null || held.over !== value)) {
    setHeld(null);
    setText(null);
  }
  const write = (next: string): void => setText(next === "" ? null : next);
  /** Whether the text was held back. */
  const holds = (next: string): boolean => {
    const goesOn = text !== null && !arrived.current && DIGIT.test(next);
    arrived.current = false;
    if (goesOn) write(text + next);
    else if (NEGATIVE.test(next)) {
      write(next.trim());
      onChange(null);
    } else {
      setText(null);
      return false;
    }
    return true;
  };
  return {
    refused: text,
    enter: () => {
      arrived.current = true;
    },
    onChangeCapture: (event) => {
      if (event.target instanceof HTMLInputElement && holds(event.target.value))
        event.stopPropagation();
    },
    onKeyDownCapture: (event) => {
      if (text === null || isShortcut(event)) return;
      if (DIGIT.test(event.key) && holds(event.key)) keep(event);
      else if (isErasing(event)) {
        keep(event);
        write(arrived.current || event.key === "Delete" ? "" : text.slice(0, -1));
        arrived.current = false;
      }
    },
    onPasteCapture: (event) => {
      if (!disabled && holds(event.clipboardData.getData("text"))) keep(event);
    },
  };
}
