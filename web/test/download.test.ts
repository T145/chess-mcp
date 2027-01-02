import { afterEach, describe, expect, it, vi } from 'vitest';

import { downloadText } from '../src/lib/download';

describe('downloadText', { tags: ['unit'] }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('clicks a download link carrying the text as a blob', async () => {
    const createObjectURL = vi.fn<(blob: Readonly<Blob>) => string>(() => 'blob:test');
    const revokeObjectURL = vi.fn<(url: string) => void>();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const clicked = vi.fn<() => void>();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(clicked);
    const anchors: HTMLAnchorElement[] = [];
    vi.spyOn(document.body, 'append').mockImplementation((node: unknown) => {
      if (node instanceof HTMLAnchorElement) anchors.push(node);
    });

    downloadText('line.pgn', '1. e4 *', 'application/x-chess-pgn');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob?.type).toBe('application/x-chess-pgn');
    expect(await blob?.text()).toBe('1. e4 *');
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.href).toBe('blob:test');
    expect(anchors[0]?.download).toBe('line.pgn');
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
