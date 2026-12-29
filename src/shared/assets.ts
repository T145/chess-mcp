import { closeSync, openSync, readFileSync, readSync } from 'node:fs';

/** Bytes read from the front of an asset to find its signature. */
const HEAD_BYTES = 1024;
/** The eight bytes every PNG opens with. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
/** A PNG must carry its signature plus at least one byte past it. */
const PNG_HEAD_BYTES = PNG_SIGNATURE.length + 1;

/**
 * True when `bytes` open with the PNG signature and carry at least one byte
 * beyond it. Downloaders use it to tell a saved asset from an error page or a
 * truncated write, so a cached file is only trusted when its bytes actually
 * parse.
 */
export function isPngBytes(bytes: Readonly<Uint8Array>): boolean {
  return (
    bytes.length >= PNG_HEAD_BYTES && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  );
}

/** Reads at most `length` leading bytes of `file`, or null when it cannot be read. */
function readHead(file: string, length: number): Buffer | null {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const head = Buffer.alloc(length);
    return head.subarray(0, readSync(fd, head, 0, length, 0));
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/**
 * True when `file` holds a real PNG. Only the signature is read, so checking a
 * cached set costs a header read instead of the whole image.
 */
export function isPngFile(file: string): boolean {
  const head = readHead(file, PNG_HEAD_BYTES);
  return head !== null && isPngBytes(head);
}

/**
 * True when `file` holds an SVG. `<svg` opens the document, so the head is
 * enough for every real set; a file whose head has no tag is still read whole,
 * because a long prolog is legal XML rather than proof of a bad download.
 */
function isSvgFile(file: string): boolean {
  const head = readHead(file, HEAD_BYTES);
  if (head === null) return false;
  if (head.includes('<svg')) return true;
  try {
    return readFileSync(file).includes('<svg');
  } catch {
    return false;
  }
}

/** True when `file` holds a real asset of the named kind, not an error page. */
export function isAssetFile(file: string, extension: 'png' | 'svg'): boolean {
  return extension === 'png' ? isPngFile(file) : isSvgFile(file);
}
