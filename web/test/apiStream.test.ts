import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PositionAnalysis } from '../../src/shared/analysis';
import { START_FEN, positionAnalysis } from '../../test/web/fixtures.js';
import { api } from '../src/lib/api';

/** A response body fed one byte-chunk at a time, the way a stream arrives. */
function chunkedResponse(chunks: readonly string[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  return new Response(body, { status, headers: { 'Content-Type': 'application/x-ndjson' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the analysis stream client', { tags: ['unit'] }, () => {
  it('emits each NDJSON snapshot, even across chunk boundaries', async () => {
    const snapshots = [positionAnalysis({ depth: 4, lines: [] }), positionAnalysis({ depth: 12 })];
    const first = JSON.stringify({ analysis: snapshots[0] });
    const second = JSON.stringify({ analysis: snapshots[1] });
    // The split falls in the middle of the second line, as a network read can.
    const chunks = [`${first}\n${second.slice(0, 20)}`, `${second.slice(20)}\n`];
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(chunkedResponse(chunks)));

    const seen: PositionAnalysis[] = [];
    await api.analyzePosition(
      { fen: START_FEN },
      (analysis) => {
        seen.push(analysis);
      },
      new AbortController().signal
    );

    expect(seen).toEqual(snapshots);
  });

  it('turns a failed response into the server’s error message', async () => {
    const response = new Response(JSON.stringify({ error: 'Position analysis is not enabled.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    });
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response));

    await expect(
      api.analyzePosition({ fen: START_FEN }, () => {}, new AbortController().signal)
    ).rejects.toThrow('Position analysis is not enabled.');
  });
});
