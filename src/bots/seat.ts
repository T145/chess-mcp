/**
 * Bot seat validation shared by the HTTP API and the MCP tools.
 *
 * A bot seat is requested by preset id and optional rating; both layers must
 * reject the same things (unknown preset, uninstalled build, a rating the
 * preset does not offer) and seat the bot under the same display name.
 */
import { UserError } from '../errors.js';
import { BOT_PRESETS, botDisplayName, findBotPreset, resolveBotRating } from '../shared/bots.js';

/** The slice of the bot installer the API and MCP tools need (easy to fake). */
export interface BotInstallStatus {
  installed(presetId: string): boolean;
}

/** A validated bot request, ready for GameStore.fillBotSeat. */
export interface ResolvedBotSeat {
  readonly presetId: string;
  readonly rating: number;
  /** Display name for the seat, e.g. "Maia-3 1600". */
  readonly name: string;
}

/**
 * Validate a bot request into a seatable bot. `bots` is null when the server
 * runs with `--no-bots`, which disables bot seats everywhere.
 */
export function resolveBotSeat(
  bots: Readonly<BotInstallStatus> | null,
  request: Readonly<{ presetId: string; rating?: number }>
): ResolvedBotSeat {
  if (!bots) throw new UserError('Bots are disabled on this server (--no-bots).');

  const preset = findBotPreset(request.presetId);
  if (!preset) {
    throw new UserError(
      `Unknown bot "${request.presetId}". Use one of: ${BOT_PRESETS.map((entry) => entry.id).join(', ')}.`
    );
  }
  if (!bots.installed(preset.id)) {
    throw new UserError(`${preset.name} is not installed. Run: pnpm bots install ${preset.id}`);
  }

  let rating: number;
  try {
    rating = resolveBotRating(preset, request.rating ?? null);
  } catch (error) {
    throw new UserError(error instanceof Error ? error.message : String(error));
  }
  return { presetId: preset.id, rating, name: botDisplayName(preset, rating) };
}
