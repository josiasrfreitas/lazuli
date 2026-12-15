"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ArrowLeft, ArrowRight, ExternalLink, FileText, LoaderCircle } from "lucide-react";
import { Button } from "@lazuli/ui";
import { usePdfDocument, usePdfHostSize, usePdfPage } from "./pdf-preview-hooks";
import styles from "./documents.module.css";

export function useFileUrl(file: File | null): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export function PdfPreview({
  src,
  title,
  showOpenLink = true,
  loading,
}: {
  src: string;
  title: string;
  showOpenLink?: boolean;
  /** Continues a loading state already on screen instead of replacing it with a spinner. */
  loading?: ReactNode;
}): ReactElement {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [rendering, setRendering] = useState(true);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = usePdfHostSize(host);
  usePdfDocument({ src, attempt, setPdf, setPage, setError, setRendering });
  usePdfPage({ pdf, page, size, canvas, setError, setRendering });
  return (
    <div className={styles.pdfPreview}>
      <PdfPage
        host={host}
        canvas={canvas}
        title={title}
        page={page}
        pages={pdf?.numPages}
        rendering={rendering}
        error={error}
        loading={loading}
        onRetry={() => setAttempt((value) => value + 1)}
      />
      <PdfControls
        pdf={pdf}
        page={page}
        rendering={rendering}
        showOpenLink={showOpenLink}
        src={src}
        setPage={setPage}
      />
    </div>
  );
}

function PdfPage({
  host,
  canvas,
  title,
  page,
  pages,
  rendering,
  error,
  loading,
  onRetry,
}: {
  host: RefObject<HTMLDivElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  title: string;
  page: number;
  pages: number | undefined;
  rendering: boolean;
  error: string;
  loading: ReactNode;
  onRetry: () => void;
}): ReactElement {
  return (
    <div ref={host} className={styles.pdfPage}>
      <canvas
        ref={canvas}
        data-visible={!rendering && !error}
        role="img"
        aria-label={formatMessage(copyPt.formatPageOf, title, page, pages ?? "…")}
      />
      {error && <PdfFailure error={error} onRetry={onRetry} />}
      {rendering && !error && <PdfLoading loading={loading} />}
    </div>
  );
}

function PdfFailure({ error, onRetry }: { error: string; onRetry: () => void }): ReactElement {
  return (
    <div className={styles.pdfFallback} role="alert">
      <FileText aria-hidden="true" />
      <p>{error}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {copyPt.tryAgain2}
      </Button>
    </div>
  );
}

function PdfLoading({ loading }: { loading: ReactNode }): ReactElement {
  if (loading) return <div className={styles.pdfLoading}>{loading}</div>;
  return (
    <div className={styles.pdfFallback} role="status">
      <LoaderCircle className={styles.processingSpinner} aria-hidden="true" />
      <p>{copyPt.loadingPdf}</p>
    </div>
  );
}

type PdfControlsProps = {
  pdf: PDFDocumentProxy | null;
  page: number;
  rendering: boolean;
  showOpenLink: boolean;
  src: string;
  setPage: (update: (page: number) => number) => void;
};
function PdfControls({
  pdf,
  page,
  rendering,
  showOpenLink,
  src,
  setPage,
}: PdfControlsProps): ReactElement {
  return (
    <div className={styles.pdfControls}>
      {pdf && (
        <div className={styles.actions}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copyPt.previousPdfPage}
            disabled={page <= 1 || rendering}
            onClick={() => setPage((value) => value - 1)}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <span role="status">
            {copyPt.page} {page} {copyPt.of} {pdf.numPages}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copyPt.nextPdfPage}
            disabled={page >= pdf.numPages || rendering}
            onClick={() => setPage((value) => value + 1)}
          >
            <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      )}
      {showOpenLink && (
        <a href={src} target="_blank" rel="noreferrer">
          <ExternalLink aria-hidden="true" />
          {copyPt.openPdf}
        </a>
      )}
    </div>
  );
}
