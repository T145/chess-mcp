import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../../errors.js';
import { textResult } from '../../../mcp/result.js';
import type { WebReadResult, WebReaderRoutes } from '../../reader.js';

const DEFAULT_MAX_CHARS = 20_000;

function renderRead(result: Readonly<WebReadResult>, maxChars: number): string {
  const header = [
    `Title: ${result.title || '(untitled)'}`,
    ...(result.author ? [`Author: ${result.author}`] : []),
    ...(result.site ? [`Site: ${result.site}`] : []),
    ...(result.published ? [`Published: ${result.published}`] : []),
    `URL: ${result.url}`,
    result.cached ? 'Cached read.' : `Fetched (${result.wordCount} words).`,
    ''
  ];
  if (result.markdown.length <= maxChars) return [...header, result.markdown].join('\n');
  return [
    ...header,
    result.markdown.slice(0, maxChars),
    '',
    `[Truncated at ${maxChars} of ${result.markdown.length} characters; raise max_chars for more.]`
  ].join('\n');
}

/** The web-research tool, registered on every MCP endpoint that can reach the reader. */
export function registerResearchTools(
  server: McpServer,
  reader: Readonly<WebReaderRoutes> | null
): void {
  server.registerTool(
    'read_url',
    {
      title: 'Read a web page',
      description:
        'Read an http(s) page as clean Markdown with its title, author, site, and publish date. ' +
        'Use it to check a source before citing it or naming it in a lesson: it returns the ' +
        'article itself, not navigation and ads. Reads are cached locally for a day, so a ' +
        'second read of the same URL is instant; pass refresh to fetch the live page. Only ' +
        'readable pages work — images, PDFs, and archives are refused.',
      inputSchema: z.object({
        url: z.string().min(1).max(500).describe('Absolute http(s) URL of the page to read.'),
        refresh: z
          .boolean()
          .optional()
          .describe('Ignore the cached copy and fetch the page again.'),
        max_chars: z
          .number()
          .int()
          .min(500)
          .max(100_000)
          .optional()
          .describe('How much Markdown to return (default 20000, maximum 100000).')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ url, refresh, max_chars }) => {
      if (!reader) throw new UserError('Web research is not enabled on this server.');
      const result = await reader.read(url, { refresh: refresh ?? false });
      return textResult(renderRead(result, max_chars ?? DEFAULT_MAX_CHARS));
    }
  );
}
