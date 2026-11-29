/**
 * Keep package.json and server.json on the same version as the release tag.
 *
 * The MCP Registry rejects a server.json whose npm package version does not
 * exist, so the publishing workflow runs this before `pnpm publish`.
 *
 * Run with `pnpm registry:version <semver>` (or `tsx scripts/set-version.ts`).
 */
import { readFile, writeFile } from 'node:fs/promises';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;
const version = process.argv[2];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((item: unknown) => isRecord(item));
}

if (!version || !SEMVER.test(version)) {
  console.error('usage: tsx scripts/set-version.ts <semver>');
  process.exit(1);
}

const files = ['package.json', 'server.json'] as const;

const documents = await Promise.all(
  files.map(async (file) => {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (!isRecord(parsed) || typeof parsed.version !== 'string') {
      throw new Error(`${file}: missing a string "version" field`);
    }

    parsed.version = version;
    if (isRecordArray(parsed.packages)) {
      for (const pkg of parsed.packages) {
        if ('version' in pkg) pkg.version = version;
      }
    }

    return { file, parsed };
  })
);

await Promise.all(
  documents.map(async ({ file, parsed }) => {
    await writeFile(file, `${JSON.stringify(parsed, null, 2)}\n`);
    console.log(`${file}: ${version}`);
  })
);
