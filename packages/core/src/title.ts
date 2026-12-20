import { oneLine } from "./excerpt.js";

const MAX_LENGTH = 90;
/** Far more than a title needs, because paths get shorter. */
const MAX_READ = 2000;

const PART = String.raw`[^\s\\/:*?"'\x60<>|,;()[\]{}]+`;
/** Folders on Windows often have spaces in their names. */
const FOLDER = String.raw`[^\\/:*?"<>|]{1,60}(?=[\\/])`;
const LINKS_AND_PATHS = new RegExp(
  [
    String.raw`(?<link>[a-z][a-z+.-]{0,20}:\/\/\S+)`,
    String.raw`(?<![\w:./\\-])(?:[a-z]:(?:[\\/]${FOLDER})*[\\/]${PART}`,
    String.raw`~?(?:[\\/]${PART}){3,}`,
    // Without a file ending it could be text, such as "yes/no/maybe".
    String.raw`[\w.@-]+(?:[\\/]${PART}){2,}(?<=\.[a-z]{1,5}))`,
  ].join("|"),
  "giu",
);

const lastTwo = (path: string): string => {
  const parts = path
    .split(/[\\/]+/)
    .filter((part) => !/^(?:[a-z]:)?$/i.test(part));
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : path;
};

/** Ends at a full stop, but not after "1." or "e.g.". */
const SENTENCE = /^.+?(?<!\b\w)[.!?](?=\s|$)/u;

/** The first sentence of a prompt as a short, redacted title. */
export function titleOf(prompt: string): string {
  const line = oneLine(prompt, MAX_READ).replace(
    LINKS_AND_PATHS,
    (found: string, link: string | undefined) => link ?? lastTwo(found),
  );
  const sentence = SENTENCE.exec(line)?.[0] ?? line;
  if (sentence.length <= MAX_LENGTH) return sentence;
  // Ends between words, so a name is never cut in half.
  return `${sentence.slice(0, MAX_LENGTH - 3).replace(/\s+\S*$/, "")}...`;
}
