import { useEffect, useRef } from "react";

const SHORTCUTS = [
  [["/"], "Search sessions"],
  [["g", "o"], "Go to Overview"],
  [["g", "s"], "Go to Sessions"],
  [["g", "p"], "Go to Plan and limits"],
  [["g", "x"], "Go to Secret Shield"],
  [["h"], "Hide or show names"],
  [["?"], "Show this list"],
  [["Esc"], "Close this list, the search or a replay"],
] as const;

const REPLAY_SHORTCUTS = [
  [["j"], "Next step"],
  [["k"], "Previous step"],
  [["Space"], "Play or pause"],
  [["e"], "Next error"],
  [["f"], "Choose which steps to show"],
  [["← →"], "One step, on the timeline"],
  [["Home End"], "First or last step, on the timeline"],
] as const;

interface ShortcutListProps {
  readonly shortcuts: typeof SHORTCUTS | typeof REPLAY_SHORTCUTS;
}

const ShortcutList = ({ shortcuts }: ShortcutListProps) => (
  <dl>
    {shortcuts.map(([keys, action]) => (
      <div key={action}>
        <dt>{action}</dt>
        <dd>
          {keys.map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
        </dd>
      </div>
    ))}
  </dl>
);

interface ShortcutsDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog ref={dialog} aria-labelledby="shortcuts-title" onClose={onClose}>
      <h2 id="shortcuts-title">Keyboard shortcuts</h2>
      <ShortcutList shortcuts={SHORTCUTS} />
      <h3>In a replay</h3>
      <ShortcutList shortcuts={REPLAY_SHORTCUTS} />
      <button type="button" onClick={onClose}>
        Close
      </button>
    </dialog>
  );
}
