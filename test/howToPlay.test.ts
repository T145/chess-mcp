import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { HOW_TO_PLAY_SECTIONS, type HowToPlayBlock } from '../src/shared/howToPlay.js';

type BlockOf<Type extends HowToPlayBlock['type']> = Extract<HowToPlayBlock, { type: Type }>;

function blocksOf<Type extends HowToPlayBlock['type']>(type: Type): BlockOf<Type>[] {
  return HOW_TO_PLAY_SECTIONS.flatMap((section) => section.blocks).filter(
    (block): block is BlockOf<Type> => block.type === type
  );
}

describe('the how-to-play guide', { tags: ['unit'] }, () => {
  it('has unique section ids with titles, intros, and content', () => {
    expect(HOW_TO_PLAY_SECTIONS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(HOW_TO_PLAY_SECTIONS.map((section) => section.id)).size).toBe(
      HOW_TO_PLAY_SECTIONS.length
    );
    for (const section of HOW_TO_PLAY_SECTIONS) {
      expect(section.id).toMatch(/^[a-z0-9-]+$/u);
      expect(section.title.trim().length).toBeGreaterThan(0);
      expect(section.intro.trim().length).toBeGreaterThan(20);
      expect(section.blocks.length).toBeGreaterThan(0);
    }
  });

  it('keeps every block filled in and every diagram a legal position', () => {
    const paragraphs = blocksOf('paragraph');
    expect(paragraphs.length).toBeGreaterThan(0);
    for (const block of paragraphs) {
      expect(block.text.trim().length).toBeGreaterThan(20);
    }

    const lists = blocksOf('list');
    expect(lists.length).toBeGreaterThan(0);
    for (const block of lists) {
      expect(block.items.length).toBeGreaterThan(0);
      for (const item of block.items) expect(item.trim().length).toBeGreaterThan(10);
    }

    const diagrams = blocksOf('diagram');
    expect(diagrams.length).toBeGreaterThan(0);
    for (const block of diagrams) {
      expect(block.caption.trim().length).toBeGreaterThan(20);
      expect(() => new Chess(block.fen)).not.toThrow();
    }
  });

  it('only links to in-app pages', () => {
    for (const section of HOW_TO_PLAY_SECTIONS) {
      for (const link of section.links ?? []) {
        expect(link.to.startsWith('/')).toBe(true);
        expect(link.label.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('covers the rules, special moves, notation, and playing here', () => {
    const titles = HOW_TO_PLAY_SECTIONS.map((section) => section.title).join(' | ');
    for (const topic of [
      'board',
      'pieces',
      'checkmate',
      'Special moves',
      'How games end',
      'notation',
      'Playing in this app'
    ]) {
      expect(titles.toLowerCase()).toContain(topic.toLowerCase());
    }
    const text = JSON.stringify(HOW_TO_PLAY_SECTIONS);
    for (const term of ['Castling', 'En passant', 'Promotion', 'stalemate', 'threefold']) {
      expect(text.toLowerCase()).toContain(term.toLowerCase());
    }
  });
});
