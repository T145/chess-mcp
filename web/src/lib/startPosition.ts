import { normalizeStartFen, playableStartFen } from '../../../src/shared/startPosition';

/** The result of checking a FEN field: a normalised FEN or the reason it was refused. */
export interface StartFenCheck {
  /** The normalised FEN, or null when the field is blank (the standard start). */
  readonly fen: string | null;
  readonly error: string | null;
}

function check(input: string, normalize: (value: string) => string): StartFenCheck {
  if (input.trim().length === 0) return { fen: null, error: null };
  try {
    return { fen: normalize(input), error: null };
  } catch (failure) {
    return { fen: null, error: failure instanceof Error ? failure.message : 'Invalid FEN.' };
  }
}

/** Check a new game's starting FEN; a blank field means the standard start. */
export function checkGameStartFen(input: string): StartFenCheck {
  return check(input, playableStartFen);
}

/** Check an analysis board starting FEN; finished positions are allowed here. */
export function checkAnalysisStartFen(input: string): StartFenCheck {
  return check(input, normalizeStartFen);
}
