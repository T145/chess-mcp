import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../errors.js';
import {
  moveOutcome,
  sideToMoveOutcome,
  tablebaseTurn,
  type TablebaseProbe
} from '../../shared/tablebase.js';
import type { McpContext } from '../context.js';
import { textResult } from '../result.js';

function distances(dtz: number | null, dtm: number | null): string {
  const parts: string[] = [];
  if (dtz !== null) parts.push(`DTZ ${dtz}`);
  if (dtm !== null) parts.push(`DTM ${dtm}`);
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

/** Render one probe: the side-to-move verdict and every legal move. */
export function formatTablebaseProbe(probe: Readonly<TablebaseProbe>): string {
  const turn = tablebaseTurn(probe.fen);
  const lines = [
    `Tablebase: ${probe.pieces} pieces; ${turn} to move.`,
    `Result for ${turn}: ${sideToMoveOutcome(probe.category)} (category: ${probe.category})${distances(probe.dtz, probe.dtm)}.`
  ];
  const flags = [
    ...(probe.checkmate ? ['checkmate'] : []),
    ...(probe.stalemate ? ['stalemate'] : []),
    ...(probe.insufficientMaterial ? ['insufficient material'] : [])
  ];
  if (flags.length > 0) lines.push(`Position: ${flags.join(', ')}.`);
  if (probe.moves.length === 0) {
    lines.push('No legal moves.');
    return lines.join('\n');
  }
  lines.push("Moves (from the mover's view):");
  probe.moves.forEach((move, index) => {
    const parts = [
      moveOutcome(move.category),
      ...(move.dtz === null ? [] : [`DTZ ${Math.abs(move.dtz)}`]),
      ...(move.dtm === null ? [] : [`DTM ${Math.abs(move.dtm)}`]),
      ...(move.zeroing ? ['zeroing'] : []),
      ...(move.checkmate ? ['checkmate'] : [])
    ];
    lines.push(`  ${index + 1}. ${move.san} (${move.uci}) — ${parts.join(', ')}`);
  });
  return lines.join('\n');
}

/** Endgame tablebase probe tool (seven pieces or fewer). */
export function registerTablebaseTools(server: McpServer, ctx: Readonly<McpContext>): void {
  server.registerTool(
    'probe_tablebase',
    {
      title: 'Probe the endgame tablebase',
      description:
        'Look up an endgame position in the Syzygy tablebase: win/draw/loss for the side to move, ' +
        'DTZ and DTM distances, and every legal move with its result. Covers positions with seven ' +
        'pieces or fewer; more pieces return a plain message instead of a probe.',
      inputSchema: z.object({
        fen: z
          .string()
          .min(1)
          .describe('FEN of the position to probe, for example "8/8/8/8/8/2K5/4P3/7k w - - 0 1".')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ fen }) => {
      const tablebase = ctx.tablebase;
      if (!tablebase) throw new UserError('The tablebase is not enabled on this server.');
      const probe = await tablebase.probe(fen);
      if (probe === null) {
        return textResult(
          'More than seven pieces: the tablebase only covers positions with seven pieces or fewer.'
        );
      }
      return textResult(formatTablebaseProbe(probe));
    }
  );
}
