"use client";

import { useState, type ComponentProps, type ReactElement } from "react";
import { AssistantHome } from "./assistant-home";
import { httpEngine } from "./http-engine";

export default function LapisHome(
  props: Omit<ComponentProps<typeof AssistantHome>, "engine">,
): ReactElement {
  const [engine] = useState(() => httpEngine("/api/assistente"));
  return <AssistantHome {...props} engine={engine} />;
}
