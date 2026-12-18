"use client";

import { useCallback, useEffect, useState, type ReactElement } from "react";

import copyPt from "../../i18n/pt.json";
import { AttachmentList } from "../attachments";
import { Button } from "../button";
import { InlineSkeleton } from "../inline-skeleton";
import { NoteBody } from "./body";
import { moment, type Note, type NoteSubject, type NoteVersion } from "./model";

const LINE =
  "flex flex-wrap justify-between gap-x-3 text-caption tabular-nums text-muted-foreground";

function Version({
  version,
  subject,
}: {
  version: NoteVersion;
  /** Only when it was another one. */
  subject: string | undefined;
}): ReactElement {
  return (
    <li className="lz-arrive grid gap-1.5" data-slot="note-version">
      <p className={LINE}>
        <span>
          <span translate="no">{version.author}</span>
          {subject && `, ${subject}`}
        </span>
        <time dateTime={version.at}>{moment(version.at)}</time>
      </p>
      <NoteBody body={version.body} />
      <AttachmentList files={version.files} />
    </li>
  );
}

/** What the note said before, under it and only when asked for. */
export function NoteVersions({
  note,
  subjects,
  load,
}: {
  note: Note;
  subjects: readonly NoteSubject[];
  load: (id: string) => Promise<readonly NoteVersion[]>;
}): ReactElement {
  const [versions, setVersions] = useState<readonly NoteVersion[] | "failed">();
  const fetchVersions = useCallback(async (): Promise<readonly NoteVersion[] | "failed"> => {
    try {
      return await load(note.id);
    } catch {
      return "failed";
    }
  }, [load, note.id]);
  useEffect(() => {
    let left = false;
    void fetchVersions().then((found) => {
      if (!left) setVersions(found);
    });
    return () => {
      left = true;
    };
  }, [fetchVersions]);
  return (
    <div className="lz-arrive grid gap-3 rounded-lg bg-background p-3" id={`versions-${note.id}`}>
      {note.edited && (
        <p className={LINE}>
          <span>
            {copyPt.noteEditedBy} <span translate="no">{note.edited.by}</span>
          </span>
          <time dateTime={note.edited.at}>{moment(note.edited.at)}</time>
        </p>
      )}
      {versions === undefined && <InlineSkeleton className="w-48" />}
      {versions === "failed" && (
        <p className="flex flex-wrap items-center gap-3 text-control" role="alert">
          {copyPt.versionsDidNotLoad}
          <Button
            onClick={() => {
              setVersions(undefined);
              void fetchVersions().then(setVersions);
            }}
            size="sm"
            variant="secondary"
          >
            {copyPt.tryAgain}
          </Button>
        </p>
      )}
      {Array.isArray(versions) && (
        <ol aria-label={copyPt.previousVersions} className="grid gap-3">
          {versions.map((version: NoteVersion) => (
            <Version
              key={version.at}
              subject={
                version.subject === note.subject
                  ? undefined
                  : subjects.find(({ id }) => id === version.subject)?.label
              }
              version={version}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
