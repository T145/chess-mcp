import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { isAssetFile, isPngBytes, isPngFile } from '../src/shared/assets.js';

const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-assets-'));
  createdDirs.push(dir);
  return dir;
}

function writeAsset(dir: string, name: string, content: string | Readonly<Uint8Array>): string {
  const file = path.join(dir, name);
  writeFileSync(file, content);
  return file;
}

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_BYTES = new Uint8Array([...PNG_SIGNATURE, 0]);

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('asset signature checks', { tags: ['integration'] }, () => {
  it('trusts only bytes that carry a PNG signature', () => {
    const dir = tempDir();
    expect(isPngFile(writeAsset(dir, 'piece.png', PNG_BYTES))).toBe(true);
    // The bare signature is not an image: the check needs a byte past it.
    expect(isPngFile(writeAsset(dir, 'short.png', PNG_SIGNATURE))).toBe(false);
    // Every signature byte counts, not just the leading ones.
    const tampered = new Uint8Array([...PNG_SIGNATURE.slice(0, 7), 0x00, 0x00]);
    expect(isPngFile(writeAsset(dir, 'tampered.png', tampered))).toBe(false);
    expect(isPngFile(writeAsset(dir, 'page.png', '<html>404</html>'))).toBe(false);
    expect(isPngFile(path.join(dir, 'missing.png'))).toBe(false);

    expect(isPngBytes(PNG_BYTES)).toBe(true);
    expect(isPngBytes(PNG_SIGNATURE)).toBe(false);
    expect(isPngBytes(tampered)).toBe(false);
  });

  it('finds an SVG opening tag at the head or later in the file', () => {
    const dir = tempDir();
    const near = writeAsset(dir, 'near.svg', '<svg viewBox="0 0 1 1"></svg>');
    expect(isAssetFile(near, 'svg')).toBe(true);
    // A long prolog is legal XML, so the whole file is scanned when the head misses.
    const prolog = `<?xml version="1.0"?><!-- ${'x'.repeat(2048)} -->`;
    expect(isAssetFile(writeAsset(dir, 'far.svg', `${prolog}<svg></svg>`), 'svg')).toBe(true);
    expect(isAssetFile(writeAsset(dir, 'page.svg', '<html>404</html>'), 'svg')).toBe(false);
    expect(isAssetFile(path.join(dir, 'missing.svg'), 'svg')).toBe(false);
  });

  it('dispatches on the asset kind', () => {
    const dir = tempDir();
    const png = writeAsset(dir, 'piece.png', PNG_BYTES);
    const svg = writeAsset(dir, 'piece.svg', '<svg></svg>');
    expect(isAssetFile(png, 'png')).toBe(true);
    expect(isAssetFile(png, 'svg')).toBe(false);
    expect(isAssetFile(svg, 'svg')).toBe(true);
    expect(isAssetFile(svg, 'png')).toBe(false);
  });
});
