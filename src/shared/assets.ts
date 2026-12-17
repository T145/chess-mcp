import { readFileSync } from 'node:fs';

/**
 * True when `file` holds a real PNG. Downloaders use it to tell a saved asset
 * from an error page or a truncated write, so a cached file is only trusted when
 * its bytes actually parse.
 */
export function isPngFile(file: string): boolean {
  try {
    const bytes = readFileSync(file);
    return (
      bytes.length > 8 && bytes[0] === 0x89 && bytes.subarray(1, 4).toString('latin1') === 'PNG'
    );
  } catch {
    return false;
  }
}

/** True when `file` holds an SVG document. */
export function isSvgFile(file: string): boolean {
  try {
    return readFileSync(file).includes('<svg');
  } catch {
    return false;
  }
}
