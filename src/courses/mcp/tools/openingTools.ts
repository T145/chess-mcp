import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../../errors.js';
import { textResult } from '../../../mcp/result.js';
import { formatSanLine, openingSide } from '../../../shared/openings.js';
import { analyzePosition } from '../../analysis.js';
import { resolveOpening, searchOpenings } from '../../catalog.js';
import { requireCatalog } from '../catalog.js';
import type { CourseMcpContext } from '../context.js';
import { describeOpening } from '../format.js';

/** Opening-catalog search plus the read-only Stockfish position analyzer. */
export function registerOpeningTools(server: McpServer, ctx: Readonly<CourseMcpContext>): void {
  const { openings, engine } = ctx;

  server.registerTool(
    'list_openings',
    {
      title: 'Search the opening catalog',
      description:
        'Course authoring only. Search the downloaded opening dataset by ECO code or name. ' +
        'Returns the named line (SAN moves) so a course can be seeded from real theory.',
      inputSchema: z.object({
        query: z
          .string()
          .optional()
          .describe('ECO code (e.g. "B90") or part of an opening name (e.g. "Najdorf").'),
        limit: z.number().int().min(1).max(100).default(25)
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ query, limit }) => {
      const catalog = requireCatalog(openings);
      const matches = searchOpenings(catalog, query, limit);

      const text =
        matches.length === 0
          ? `No openings matched "${query ?? ''}". Try a broader name or an ECO code.`
          : matches.map((match) => describeOpening(match)).join('\n');
      return textResult(text);
    }
  );

  server.registerTool(
    'get_opening_line',
    {
      title: 'Get one opening line',
      description:
        'Course authoring only. Resolve an ECO code or opening name to its SAN move line.',
      inputSchema: z.object({
        opening: z.string().min(1).describe('ECO code or opening name.')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ opening }) => {
      const line = resolveOpening(requireCatalog(openings), opening);
      return textResult(
        [
          `${line.name} (${line.eco})`,
          formatSanLine(line.moves),
          '',
          `Moves (${line.moves.length} plies): ${line.moves.join(' ')}`,
          `Main perspective: ${openingSide(line.name, line.moves)}`
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'analyze_position',
    {
      title: 'Analyse a position',
      description:
        'Course authoring only. Analyse one position, not a finished game: run Stockfish on a FEN ' +
        '(optionally after a SAN continuation) and return the evaluation, the best move in SAN, and ' +
        'the principal variation. Read-only: it cannot move pieces in a live game. Use it to check ' +
        'what a move was worth before writing a step explanation, a variation comment, or quiz ' +
        'feedback.',
      inputSchema: z.object({
        fen: z.string().min(1).describe('Position to analyse, as a FEN.'),
        moves: z
          .array(z.string())
          .max(20)
          .optional()
          .describe(
            'Optional algebraic (SAN) moves to play from that FEN before analysing, e.g. ["Ngf6"].'
          ),
        depth: z
          .number()
          .int()
          .min(6)
          .max(24)
          .optional()
          .describe("Search depth; defaults to the server's configured depth (14)."),
        multipv: z
          .number()
          .int()
          .min(1)
          .max(3)
          .optional()
          .describe('How many candidate lines to return (default 1).'),
        wait_seconds: z
          .number()
          .int()
          .min(1)
          .max(120)
          .optional()
          .describe('How long to wait for Stockfish to finish installing (default 20).')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ fen, moves, depth, multipv, wait_seconds }) => {
      if (!engine) {
        throw new UserError(
          'Stockfish is not enabled on this server, so analyze_position is unavailable. ' +
            'Start the server with engine downloads enabled or pass --engine <path>.'
        );
      }
      const text = await analyzePosition(engine, {
        fen,
        ...(moves === undefined ? {} : { moves }),
        ...(depth === undefined ? {} : { depth }),
        ...(multipv === undefined ? {} : { multipv }),
        ...(wait_seconds === undefined ? {} : { waitSeconds: wait_seconds })
      });
      return textResult(text);
    }
  );
}
