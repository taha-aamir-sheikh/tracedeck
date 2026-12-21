import type { SessionReplay } from "@tracedeck/server";
import { count } from "../format.js";
import { PlaceName, useNames } from "../names.js";
import { Empty, Section, useTip } from "../ui.js";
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
          <FileItem
            key={file}
            name={fileName(file, replay, names)}
            added={added}
            removed={removed}
            chosen={file === chosen}
            toggle={() => {
              setFilter(file === chosen ? "all" : { file });
            }}
          />
        ))}
      </ul>
    </Section>
  );
}

interface FileItemProps {
  readonly name: string;
  readonly added: number;
  readonly removed: number;
  readonly chosen: boolean;
  readonly toggle: () => void;
}

function FileItem({ name, added, removed, chosen, toggle }: FileItemProps) {
  const { handlers, tip } = useTip(name, true);
  return (
    <li>
      <button
        type="button"
        aria-pressed={chosen}
        onClick={toggle}
        {...handlers}
      >
        <span className="path cut">
          <PlaceName name={name} />
        </span>
        <span className="added">+{count(added)}</span>
        <span className="removed">-{count(removed)}</span>
      </button>
      {tip}
    </li>
  );
}
