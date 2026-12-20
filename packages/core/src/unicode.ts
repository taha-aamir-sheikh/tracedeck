/** Runs in the browser too, so nothing here may need Node. */

/** Every character that takes no space, including those that reverse the text around them. */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** Control characters, except tabs and line ends. They could drive a terminal. */
const CONTROL = /[^\P{Cc}\t\n\r]/gu;

/**
 * Invisible characters that have no honest use in logs. Joiners and direction marks belong
 * to normal text in many languages and in emoji, so those count only between ASCII letters.
 */
const MISLEADING = new RegExp(
  [
    String.raw`(?<flag>\u{1F3F4}[\u{E0020}-\u{E007F}]+)`,
    String.raw`[\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\u{E0000}-\u{E0FFF}]+`,
    String.raw`(?<=[A-Za-z0-9])[\u061C\u200C-\u200F]+(?=[A-Za-z0-9])`,
  ].join("|"),
  "gu",
);

export const withoutInvisible = (text: string): string =>
  text.replace(INVISIBLE, "");

const nameOf = (character: string): string =>
  `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;

/** Removes control characters, and shows invisible ones that could mislead, as "[U+202E]". */
export const showHidden = (text: string): string =>
  text
    // Many files begin with this mark, where it means nothing.
    .replace(/^\uFEFF/, "")
    .replace(CONTROL, "")
    .replace(MISLEADING, (found, flag: string | undefined) => {
      if (flag !== undefined) return flag;
      const more = Array.from(found).length - 1;
      return more === 0
        ? `[${nameOf(found)}]`
        : `[${nameOf(found)} and ${more} more]`;
    });

/** One line for a terminal or a table cell. Nothing in it can move the cursor or hide. */
export const plainLine = (text: string): string =>
  withoutInvisible(showHidden(text)).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, "");

/** Cyrillic and Greek letters that look like Latin ones. */
const LOOK_ALIKE = "асеорхуѵіјѕһԁԛԝӏАВСЕНІЈКМОРЅТХҮԌԚԜοανρυιΑΒΕΖΗΙΚΜΝΟΡΤΥΧ";
const WORD = /[\p{L}\p{M}]+/gu;

/** Whether a name mixes in letters that pass for Latin ones, such as a Cyrillic "а". */
export const hasLookAlikes = (name: string): boolean =>
  /[a-z]/i.test(name) &&
  (name.match(WORD) ?? []).some((word) => {
    const letters = Array.from(word);
    const isFake = (letter: string): boolean => LOOK_ALIKE.includes(letter);
    return (
      letters.some(isFake) && (/[a-z]/i.test(word) || letters.every(isFake))
    );
  });
