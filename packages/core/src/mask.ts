import type { ProjectUse } from "./summaryData.js";

export type Place = Pick<ProjectUse, "project" | "folder">;

export interface Mask {
  readonly project: (name: string) => string;
  /** Masks names and paths in text from a session of this project. */
  readonly text: (text: string, project: string) => string;
}

/** Folder names that nearly everyone has, so they give nothing away. */
const COMMON_FOLDERS = new Set(
  "users home documents desktop downloads github gitlab projects project repos repo code work dev src var opt tmp mnt onedrive".split(
    " ",
  ),
);
/** Shorter names also occur inside normal words, so those must stand alone. */
const DISTINCT_LENGTH = 6;

const SLASH = String.raw`[\\/]+`;
const PART = String.raw`[^\s\\/"'\x60<>|:*?()[\]{},;]+`;
/** "C:", and "/c" or "/mnt/c" as Git Bash and WSL write it. */
const DRIVE = String.raw`(?:[a-z]:|[\\/](?:mnt[\\/])?[a-z](?=[\\/]))`;
/** A word can also begin after an escaped newline or tab. */
const WORD_START = String.raw`(?:(?<![\p{L}\p{N}])|(?<=\\[nrt]))`;
const WORD_END = String.raw`(?![\p{L}\p{N}])`;
const LINK = String.raw`[a-z][a-z+.-]{0,20}:\/\/[^\s"'\x60<>]+`;
/** User names on Windows often have a space, also when no project tells which ones they are. */
const WINDOWS_HOME = String.raw`${DRIVE}${SLASH}users${SLASH}[^\\/:*?"<>|\r\n]{1,60}(?=[\\/])`;
/** Titles already show long paths as "…/src/cart.ts". */
const OTHER_PATH = String.raw`(?<![\p{L}\p{N}_.:\\/])…?(?:(?:~|${WINDOWS_HOME}|[a-z]:)(?:${SLASH}${PART})+|(?:${SLASH}${PART}){2,})`;

/** As it is, or as `showHidden` writes it. */
const HIDDEN_IN_WORD =
  /(?<=[\p{L}\p{N}])(?:[\p{Cf}\p{Default_Ignorable_Code_Point}]|\[U\+[0-9A-F]{4,6}(?: and \d{1,9} more)?\])+(?=[\p{L}\p{N}])/gu;

const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const partsOf = (path: string): string[] =>
  path
    .replace(new RegExp(`^${DRIVE}`, "i"), "")
    .split(/[\\/]+/)
    .filter(Boolean);

const keyOfPath = (path: string): string =>
  partsOf(path).join("/").toLowerCase();

/** "my-app", "my app", "my_app" and "MyApp" are the same name. */
const keyOfWord = (word: string): string =>
  word.replace(/[-_\s]+/g, "").toLowerCase();

function wordPattern(word: string): string {
  const pattern = word
    .split(/[-_\s]+/)
    .map(escape)
    .join(String.raw`[-_\s]?`);
  return keyOfWord(word).length >= DISTINCT_LENGTH
    ? pattern
    : `${WORD_START}${pattern}${WORD_END}`;
}

const longestFirst = (texts: Iterable<string>): string[] =>
  [...texts].sort((a, b) => b.length - a.length);

/** A, B, ... Z, AA, AB, ... */
function letters(index: number): string {
  const last = String.fromCharCode(65 + (index % 26));
  return index < 26 ? last : letters(Math.floor(index / 26) - 1) + last;
}

/** Every name to hide, with what is shown in its place. */
function wordLabels(
  places: readonly Place[],
  projects: ReadonlyMap<string, string>,
): Map<string, string> {
  const words = new Map<string, string>();
  for (const { folder } of places) {
    const parts = partsOf(folder ?? "");
    for (const part of parts)
      if (part.length > 2 && !COMMON_FOLDERS.has(part.toLowerCase()))
        words.set(part, "[folder]");
    const [root = "", user] = parts;
    if (user !== undefined && /^(?:home|users)$/i.test(root))
      for (const name of [user, ...user.split(/[-_.\s]+/)])
        if (name.length > 2) words.set(name, "[user]");
  }
  for (const [name, label] of projects) {
    words.set(name.split("/").at(-1) ?? name, label);
    words.set(name, label);
  }
  words.delete("");
  return words;
}

/** The project folders, and the users' own folders, which belong to no project. */
function rootLabels(
  places: readonly Place[],
  projects: ReadonlyMap<string, string>,
): Map<string, string | null> {
  const roots = new Map<string, string | null>();
  for (const { folder } of places) {
    const [root = "", user] = partsOf(folder ?? "");
    if (user !== undefined && /^(?:home|users)$/i.test(root))
      roots.set(`${root}/${user}`.toLowerCase(), null);
  }
  for (const { folder, project } of places)
    if (folder !== null && keyOfPath(folder) !== "")
      roots.set(keyOfPath(folder), projects.get(project) ?? null);
  return roots;
}

export function maskNames(places: readonly Place[]): Mask {
  const projects = new Map(
    [...new Set(places.map(({ project }) => project))]
      .sort()
      .map((name, index) => [name, `Project ${letters(index)}`]),
  );
  const words = wordLabels(places, projects);
  const labels = new Map(
    [...words].map(([word, label]) => [keyOfWord(word), label]),
  );
  const roots = rootLabels(places, projects);

  const anyWord = longestFirst(words.keys()).map(wordPattern).join("|");
  const anyRoot = longestFirst(roots.keys())
    .map((key) => key.split("/").map(escape).join(SLASH))
    .join("|");
  // One pass over the text, so a replacement is never searched again. "(?!)" never matches.
  const everything = new RegExp(
    String.raw`(?<root>(?<![\\/])${DRIVE}?${SLASH}(?:${anyRoot || "(?!)"})(?![\p{L}\p{N}_-]))(?<rest>(?:${SLASH}${PART})*)|(?<link>${LINK})|(?<path>${OTHER_PATH})|(?<word>${anyWord || "(?!)"})`,
    "giu",
  );
  const onlyWords = new RegExp(anyWord || "(?!)", "giu");
  const labelOf = (word: string): string =>
    labels.get(keyOfWord(word)) ?? "[folder]";
  const maskWords = (text: string): string => text.replace(onlyWords, labelOf);

  /** Keeps only the last part of a path outside every project. */
  const shortPath = (path: string): string => {
    const parts = partsOf(path);
    const isUser = /^(?:home|users)$/i.test(parts.at(-2) ?? "");
    const last = isUser ? undefined : parts.at(-1);
    return last === undefined ? "…" : `…/${maskWords(last)}`;
  };

  const mask = (text: string): string =>
    text
      // An invisible character inside a name would keep it from being found.
      .replace(HIDDEN_IN_WORD, "")
      // A name that was cut off can no longer be recognized.
      .replace(/(?<!\S)\S+\.\.\.$/gm, "…")
      .replace(everything, (...found: unknown[]) => {
        const { root, rest, link, path, word } = found.at(-1) as Partial<
          Record<"root" | "rest" | "link" | "path" | "word", string>
        >;
        if (word !== undefined) return labelOf(word);
        if (link !== undefined) return "[link]";
        if (path !== undefined) return shortPath(path);
        const label = roots.get(keyOfPath(root ?? ""));
        if (!label) return rest ? shortPath(rest) : "…";
        return `…/${label}${maskWords((rest ?? "").replace(/[\\/]+/g, "/"))}`;
      });

  return {
    project: (name) => projects.get(name) ?? "Project ?",
    // Until a project is known its name cannot be found in the text.
    text: (text, project) => (projects.has(project) ? mask(text) : "Hidden"),
  };
}
