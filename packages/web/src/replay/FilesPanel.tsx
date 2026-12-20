import type { SessionReplay } from "@tracedeck/server";
import { count } from "../format.js";
import { PlaceName, useNames } from "../names.js";
import { Empty, Section } from "../ui.js";
import { fileName, type ChangedFile, type StepFilter } from "./steps.js";

interface FilesPanelProps {
  readonly files: readonly ChangedFile[];
  readonly replay: SessionReplay;
  readonly filter: StepFilter;
  readonly setFilter: (filter: StepFilter) => void;
}

export function FilesPanel(props: FilesPanelProps) {
  const { files, replay, filter, setFilter } = props;
  const names = useNames();
  const chosen = typeof filter === "string" ? null : filter.file;
  return (
    <Section
      title="Files"
      note={`${count(files.length)} changed`}
      className="files"
    >
      {files.length === 0 && <Empty>This session changed no files.</Empty>}
      <ul>
        {files.map(({ file, added, removed }) => (
          <li key={file}>
            <button
              type="button"
              aria-pressed={file === chosen}
              onClick={() => {
                setFilter(file === chosen ? "all" : { file });
              }}
            >
              <span className="path">
                <PlaceName name={fileName(file, replay, names)} />
              </span>
              <span className="added">+{count(added)}</span>
              <span className="removed">-{count(removed)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
