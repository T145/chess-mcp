import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../errors.js';
import { formatReviewState } from '../../format.js';
import type { McpContext } from '../context.js';
import { textResult } from '../result.js';
import { GAME_ID } from '../schemas.js';

/** Stockfish review tool for a finished game. */
export function registerReviewTools(server: McpServer, ctx: Readonly<McpContext>): void {
  const { review } = ctx;

  server.registerTool(
    'review_game',
    {
      title: 'Review a finished game',
      description:
        'Review a finished game: run Stockfish over every move and return accuracy, move labels ' +
        '(ingenious/brilliant/great/best/excellent/tricky/good/inaccuracy/mistake/blunder), ' +
        'and key moments. ' +
        'Waits for the engine to finish installing if the first-run download is in progress.',
      inputSchema: z.object({
        game_id: GAME_ID,
        wait_seconds: z
          .number()
          .int()
          .min(1)
          .max(120)
          .default(30)
          .describe('How long to wait for the analysis to complete.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    async ({ game_id, wait_seconds }) => {
      if (!review) {
        throw new UserError('Engine review is not enabled on this server.');
      }

      let state = review.start(game_id);
      if (state.phase === 'queued' || state.phase === 'running') {
        state = await review.waitForCompletion(game_id, wait_seconds * 1_000);
      }
      return textResult(formatReviewState(state));
    }
  );
}
