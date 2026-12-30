/**
 * Maia-3 as the review's human oracle.
 *
 * Chess.com's tricky and brilliant rules both lean on the player, not just the
 * board: a move "most players at your rating wouldn't play" can be tricky at one
 * rating and ordinary at another, and "completely winning" means something
 * different at 500 Elo than at 2500. Maia-3 is conditioned on Elo, so one batch
 * of predictions over a game's positions answers both questions at the ratings
 * the game was actually played at:
 *
 * - the policy probability of each played move (the rarity clause), and
 * - the win probability for the mover before and after it (the brilliant frame).
 *
 * The model is the same pinned ONNX file the Maia bot seats use. When it is not
 * installed — or onnxruntime is missing — the reader is absent and the review
 * falls back to the engine's own numbers, exactly as it did before.
 */
import { existsSync } from 'node:fs';

import { Maia3, type PredictionResult } from 'maia3-js';

import { botCachePath } from '../bots/cache.js';
import { BOT_PRESETS } from '../shared/bots.js';
import type { HumanRead } from '../shared/classify.js';
import type { Color, MoveRecord } from '../shared/protocol.js';

/** Maia's trained band; the model is not conditioned outside it. */
const MAIA_MIN_RATING = 600;
const MAIA_MAX_RATING = 2600;

/** Positions of a game the reader is asked about, with the ratings they were played at. */
export interface MaiaGameInput {
  readonly fens: readonly string[];
  readonly moves: readonly MoveRecord[];
  readonly ratings: Readonly<Record<Color, number | null>>;
}

/** Something the review service can ask for a game's rating-conditioned reads. */
export interface MaiaReader {
  /** One read per move, aligned with `moves`; null where Maia cannot answer. */
  read(input: Readonly<MaiaGameInput>): Promise<readonly (HumanRead | null)[] | null>;
  dispose(): Promise<void>;
}

/**
 * Maia is conditioned on Elo, and the ladder is coarse: round the rating the
 * game records up to the next hundred, then clamp it into the trained band.
 */
export function maiaRating(rating: number): number {
  const rounded = Math.ceil(rating / 100) * 100;
  return Math.max(MAIA_MIN_RATING, Math.min(MAIA_MAX_RATING, rounded));
}

/** The Maia-3 preset's model file, or null when the catalog has no ONNX bot. */
function maiaModelFile(): string | null {
  const preset = BOT_PRESETS.find((entry) => entry.kind === 'onnx');
  return preset?.assets[0]?.file ?? null;
}

/**
 * Open the reader, or return null when Maia cannot run here (no model file, no
 * ONNX runtime). Reviews never fail over a missing human model.
 */
export async function openMaiaReader(options: {
  readonly dataDir: string;
  readonly log: (message: string) => void;
}): Promise<MaiaReader | null> {
  const file = maiaModelFile();
  if (file === null) return null;
  const modelPath = botCachePath(options.dataDir, file);
  if (!existsSync(modelPath)) {
    options.log(`Maia model not installed (${file}); reviews skip the rating clause.`);
    return null;
  }

  let client: Maia3;
  try {
    client = new Maia3({ variant: '79m', modelPath, executionProviders: ['cpu'] });
    await client.load();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options.log(`Maia unavailable for reviews: ${message}`);
    return null;
  }

  return new MaiaBatchReader(client);
}

class MaiaBatchReader implements MaiaReader {
  private readonly client: Readonly<Maia3>;

  constructor(client: Readonly<Maia3>) {
    this.client = client;
  }

  async read(input: Readonly<MaiaGameInput>): Promise<readonly (HumanRead | null)[] | null> {
    const { white, black } = input.ratings;
    if (white === null || black === null) return null;

    const predictions = await this.predict(input, white, black);
    return input.moves.map((move, index) => {
      const before = predictions[index];
      const after = predictions[index + 1];
      if (before === undefined || after === undefined) return null;
      if (before instanceof Error || after instanceof Error) return null;
      return {
        winBefore: before.winProbability * 100,
        // The position after the move has the opponent to move, so their win
        // probability is one minus the mover's.
        winAfter: (1 - after.winProbability) * 100,
        played: before.moves.get(`${move.from}${move.to}${move.promotion ?? ''}`) ?? 0
      };
    });
  }

  async dispose(): Promise<void> {
    await this.client.close();
  }

  private predict(
    input: Readonly<MaiaGameInput>,
    white: number,
    black: number
  ): Promise<readonly (PredictionResult | Error)[]> {
    const inputs = input.fens.map((fen, index) => {
      const mover = fen.split(' ')[1] === 'b' ? 'black' : 'white';
      const selfElo = maiaRating(mover === 'white' ? white : black);
      const oppoElo = maiaRating(mover === 'white' ? black : white);
      const priorFens = input.fens.slice(Math.max(0, index - 8), index);
      return {
        fen,
        selfElo,
        oppoElo,
        temperature: 0,
        ...(priorFens.length > 0 ? { priorFens } : {})
      };
    });
    // `collect` keeps one unusable position (a checkmate, say) from discarding
    // the whole game's reads.
    return this.client.predictBatch(inputs, { onError: 'collect' });
  }
}
