/** A run of reading text: plain, or italicised between `*asterisks*`. */
export interface EmphasisRun {
  readonly text: string;
  readonly italic: boolean;
}

/**
 * Split reading text on `*…*` emphasis, the way an author italicises the title
 * of a work: `his 1750 treatise *Sopra il giuoco degli Scacchi* (On the game of
 * chess)`. An asterisk left without its partner stays literal, so prose that is
 * not meant as emphasis is never swallowed.
 */
export function emphasisRuns(text: string): EmphasisRun[] {
  const runs: EmphasisRun[] = [];
  let cursor = 0;
  let open = -1;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '*') continue;
    if (open < 0) {
      open = index;
      continue;
    }
    if (open > cursor) runs.push({ text: text.slice(cursor, open), italic: false });
    const italic = text.slice(open + 1, index);
    if (italic.length > 0) runs.push({ text: italic, italic: true });
    cursor = index + 1;
    open = -1;
  }
  if (cursor < text.length) runs.push({ text: text.slice(cursor), italic: false });
  return runs;
}
