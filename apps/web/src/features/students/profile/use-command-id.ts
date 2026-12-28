"use client";
import { useRef } from "react";

/** One identity per set of values: a retry keeps it, anything changed takes a new one. */
export function useCommandId(): (values: object) => string {
  const command = useRef({ id: "", of: "" });
  return (values) => {
    const of = JSON.stringify(values);
    if (command.current.of !== of) command.current = { id: crypto.randomUUID(), of };
    return command.current.id;
  };
}
