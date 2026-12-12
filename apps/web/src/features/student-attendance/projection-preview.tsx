"use client";

import type { JSX as ReactJSX } from "react";
import { useEffect, useState } from "react";
import { LanguageToggle } from "~/i18n/language-toggle";
import { ProjectionCode } from "./projection-code";
import styles from "./projection.module.css";

export function AttendanceProjectionPreview(): ReactJSX.Element {
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(`${globalThis.location.origin}/presenca/previa${globalThis.location.search}`);
  }, []);
  return (
    <main className={styles.page}>
      <div className={styles.layout}>
        <div className={styles.copy}>
          <LanguageToggle />
          <p className={styles.className}>Essentials 1 · prévia</p>
          <h1 className={styles.title}>Confirme sua presença</h1>
          <p className={styles.instruction}>
            Aponte a câmera do celular, encontre seu nome e confirme.
          </p>
          <p className={styles.footnote}>
            Prévia com dados fictícios. Nenhuma presença real será registrada.
          </p>
        </div>
        {url && <ProjectionCode url={url} title="QR Code de demonstração da presença" />}
      </div>
    </main>
  );
}
