import { describe, expect, it } from 'vitest';

import { courseAuthorPrompt } from '../src/lib/courseAuth';

function prompt(context?: string): string {
  return courseAuthorPrompt(
    'http://127.0.0.1:6464',
    '3f9c2a1b',
    'deadbeef',
    'Caro-Kann Defence',
    context
  );
}

describe('the course author prompt', { tags: ['unit'] }, () => {
  it('hands the agent the course endpoint, id, and token', () => {
    const text = prompt();

    expect(text).toContain('Use the chess course MCP server at http://127.0.0.1:6464/mcp/courses.');
    expect(text).toContain(
      'Author course 3f9c2a1b ("Caro-Kann Defence") with the author token deadbeef.'
    );
  });

  it('tells the author to write quiz questions that cannot be gamed', () => {
    for (const text of [prompt(), prompt('1. e4 c6 2. d4 d5')]) {
      expect(text).toContain('the app shuffles its options');
      expect(text).toContain('about the same length and shape');
      expect(text).toContain('never name, quote or describe the correct answer');
      expect(text).toMatch(/Bloom taxonomy\s+1–2/u);
      expect(text).toMatch(/Bloom taxonomy\s+3/u);
    }
  });

  it('documents the academic citation criteria for readings', () => {
    for (const text of [prompt(), prompt('1. e4 c6 2. d4 d5')]) {
      expect(text).toContain('Citations:');
      expect(text).toContain('Surname, Initial.');
      expect(text).toContain('DOI');
      expect(text).toContain('Internet Archive');
      expect(text).toContain('read_url');
      expect(text).toContain('Italicise the title of a work');
      expect(text).toContain('an English translation in');
    }
  });

  it('asks for the played line when seeded and catalog theory otherwise', () => {
    const seeded = prompt('1. e4 c6');
    expect(seeded).toContain('1. e4 c6');
    expect(seeded).toContain('follow the whole literal line');

    const theory = prompt();
    expect(theory).not.toContain('follow the whole literal line');
    expect(theory).toContain('no source game');
  });
});
