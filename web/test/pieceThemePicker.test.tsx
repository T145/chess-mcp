import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PieceThemePicker } from '../src/components/PieceThemePicker';
import type { PieceThemeCatalogEntry } from '../src/lib/pieceThemes';

function entry(id: string, name: string, variantOf?: string): PieceThemeCatalogEntry {
  return {
    id,
    name,
    author: 'author',
    license: 'license',
    licenseUrl: 'licenseUrl',
    source: 'source',
    sourceUrl: 'sourceUrl',
    kind: 'local',
    baseUrl: `/piece-theme-assets/${id}`,
    extension: 'svg',
    ...(variantOf === undefined ? {} : { variantOf })
  };
}

const THEMES: readonly PieceThemeCatalogEntry[] = [
  entry('alpha', 'Alpha'),
  entry('alpha_mint', 'Alpha Mint', 'alpha'),
  entry('alpha_wood', 'Alpha Wood', 'alpha'),
  entry('plain', 'Plain')
];

function rect(left: number, right: number): DOMRect {
  return {
    left,
    right,
    top: 0,
    bottom: 0,
    width: right - left,
    height: 0,
    x: left,
    y: 0,
    toJSON: () => ({})
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the piece-theme picker', { tags: ['component'] }, () => {
  it('opens the colour variants of a set that has them and reports the pick', () => {
    const onSelect = vi.fn<(id: string) => void>();
    render(
      <PieceThemePicker themes={THEMES} selectedId="alpha" onSelect={onSelect} onHover={() => {}} />
    );

    // Variants are folded into their base tile, so Plain is the only other tile.
    expect(screen.getAllByRole('button', { name: 'Alpha — 3 colours' })).toHaveLength(1);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Alpha — 3 colours' }));

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(3);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Alpha Mint/u }));

    expect(onSelect).toHaveBeenCalledWith('alpha_mint');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('previews a hovered variant and selects a set without variants directly', () => {
    const onSelect = vi.fn<(id: string) => void>();
    const onHover = vi.fn<(id: string | null) => void>();
    render(
      <PieceThemePicker themes={THEMES} selectedId="alpha" onSelect={onSelect} onHover={onHover} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Alpha — 3 colours' }));
    const wood = screen.getByRole('menuitemradio', { name: /Alpha Wood/u });
    fireEvent.mouseEnter(wood);
    expect(onHover).toHaveBeenCalledWith('alpha_wood');

    // Clicking elsewhere closes the popup, so the next tile is reachable.
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Plain' }));
    expect(onSelect).toHaveBeenCalledWith('plain');
  });

  it('sorts families and colour variants alphabetically', () => {
    const themes = [
      entry('zebra', 'Zebra'),
      entry('alpha', 'Alpha'),
      entry('alpha_wood', 'Alpha Wood', 'alpha'),
      entry('alpha_ink', 'Alpha Ink', 'alpha'),
      entry('middle', 'Middle')
    ];
    render(
      <PieceThemePicker
        themes={themes}
        selectedId="middle"
        onSelect={() => {}}
        onHover={() => {}}
      />
    );

    expect(screen.getAllByRole('button').map((button) => button.getAttribute('title'))).toEqual([
      'Alpha',
      'Middle',
      'Zebra'
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Alpha — 3 colours' }));
    expect(screen.getAllByRole('menuitemradio').map((item) => item.getAttribute('title'))).toEqual([
      'Alpha',
      'Alpha Ink',
      'Alpha Wood'
    ]);
  });

  it('keeps the variant popup inside the picker column', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValueOnce(rect(100, 700))
      .mockReturnValueOnce(rect(600, 680));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400);

    render(
      <PieceThemePicker themes={THEMES} selectedId="alpha" onSelect={() => {}} onHover={() => {}} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Alpha — 3 colours' }));

    // The tile starts at 600, but the 400 px popup ends at the 700 px column edge.
    expect(screen.getByRole('menu').style.left).toBe('-300px');
  });
});
