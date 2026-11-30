/**
 * Maia-3 through ONNX Runtime, with no Python in the loop.
 *
 * The model file is a pinned ONNX conversion of the official checkpoint
 * (`maia3_79m.onnx`, cached beside the engines). `maia3-js` handles the
 * Chessformer preprocessing — board tokenisation, history, Elo conditioning, the
 * legal-move mask — and returns the masked policy. The seat's seed is applied
 * here, by sampling that policy ourselves.
 *
 * The ORT session owns the 79M weights, so it is shared by every game that uses
 * the same file and reference-counted; a per-game session is otherwise just a
 * rating plus a seed.
 */
import type { Maia3, PredictionResult } from 'maia3-js';

import type { BotPreset } from '../shared/bots.js';
import { botCachePath } from './cache.js';
import { samplePolicy } from './policy.js';
import { seededRandom } from './random.js';
import type { BotMoveContext, BotSession } from './runtime.js';

export interface MaiaOnnxOptions {
  readonly preset: Readonly<BotPreset>;
  readonly rating: number;
  readonly seed: number;
  readonly dataDir: string;
  /** Explicit ONNX file, overriding the cached model (used by --engine). */
  readonly modelPath?: string | null;
}

interface SharedClient {
  readonly client: Maia3;
  refs: number;
}

const clients = new Map<string, SharedClient>();
const loading = new Map<string, Promise<SharedClient>>();

/** One loaded model per file, shared by every seat that needs it. */
async function acquireClient(modelPath: string): Promise<SharedClient> {
  const existing = clients.get(modelPath);
  if (existing) {
    existing.refs += 1;
    return existing;
  }

  let pending = loading.get(modelPath);
  if (!pending) {
    pending = (async () => {
      const { Maia3 } = await import('maia3-js');
      const client = new Maia3({ variant: '79m', modelPath, executionProviders: ['cpu'] });
      await client.load();
      const entry: SharedClient = { client, refs: 0 };
      clients.set(modelPath, entry);
      return entry;
    })();
    loading.set(modelPath, pending);
  }

  try {
    const entry = await pending;
    entry.refs += 1;
    return entry;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not load the Maia-3 ONNX model (${message}). ` +
        'Check that onnxruntime-node is installed and the model is downloaded: ' +
        'pnpm bots install maia3',
      { cause: error }
    );
  } finally {
    if (loading.get(modelPath) === pending) loading.delete(modelPath);
  }
}

async function releaseClient(modelPath: string): Promise<void> {
  const entry = clients.get(modelPath);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs > 0) return;

  clients.delete(modelPath);
  await entry.client.close();
}

/** Close every shared model. Used by tests and shutdown hooks. */
export async function closeMaiaClients(): Promise<void> {
  const entries = [...clients.values()];
  clients.clear();
  loading.clear();
  await Promise.all(entries.map((entry) => entry.client.close()));
}

export class MaiaOnnxSession implements BotSession {
  readonly engineName = 'Maia-3 79M (ONNX)';

  private readonly options: MaiaOnnxOptions;
  private readonly modelPath: string;
  private entry: SharedClient | null = null;

  constructor(options: Readonly<MaiaOnnxOptions>) {
    this.options = options;
    const modelFile = options.preset.assets[0]?.file;
    if (!modelFile && !options.modelPath) {
      throw new Error(`${options.preset.id} has no ONNX asset.`);
    }
    this.modelPath = options.modelPath ?? botCachePath(options.dataDir, modelFile ?? '');
  }

  async load(): Promise<void> {
    this.entry = await acquireClient(this.modelPath);
  }

  /** The graph is stateless; every position arrives in full. */
  newGame(): Promise<void> {
    return Promise.resolve();
  }

  async move(
    fen: string,
    _go: readonly string[],
    timeoutMs: number,
    context?: Readonly<BotMoveContext>
  ): Promise<string> {
    const result = await this.predict(fen, timeoutMs, context?.history);
    // temperature 0 makes bestMove the argmax; `moves` is still the masked
    // policy, so the seat's seed decides between near-equal moves. Deriving the
    // stream from the ply keeps a retried move reproducible too.
    const random = seededRandom((this.options.seed + (context?.ply ?? 0) * 0x9e3779b1) >>> 0);
    return samplePolicy(result.moves, random) ?? result.bestMove;
  }

  async dispose(): Promise<void> {
    const entry = this.entry;
    this.entry = null;
    if (entry) await releaseClient(this.modelPath);
  }

  private async predict(
    fen: string,
    timeoutMs: number,
    history?: readonly string[]
  ): Promise<PredictionResult> {
    const entry = this.entry;
    if (!entry) throw new Error('The Maia-3 ONNX session is not loaded.');

    const priorFens = history && history.length > 0 ? [...history].slice(-8) : null;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        entry.client.predict({
          fen,
          selfElo: this.options.rating,
          oppoElo: this.options.rating,
          temperature: 0,
          ...(priorFens ? { priorFens } : {})
        }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Maia-3 did not answer within ${timeoutMs} ms.`));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export async function openMaiaOnnx(
  preset: Readonly<BotPreset>,
  rating: number,
  seed: number,
  dataDir: string,
  modelPath?: string | null
): Promise<BotSession> {
  const session = new MaiaOnnxSession({ preset, rating, seed, dataDir, modelPath });
  await session.load();
  return session;
}
