import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';

import { serveStdioMcp } from '../src/stdio.js';
import { GameStore } from '../src/store.js';
import { VERSION } from '../src/version.js';
import { textOf } from './mcpResult.js';

describe('stdio MCP transport', { tags: ['unit'] }, () => {
  it('serves the game tools against the same store as the web app', async () => {
    const store = new GameStore();
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    const handle = serveStdioMcp({ store, transport: serverSide });
    const client = new Client(
      { name: 'vitest', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );

    try {
      await client.connect(clientSide);

      // The MCP server info reports the package version, not a stale copy.
      expect(client.getServerVersion()?.version).toBe(VERSION);

      const tools = await client.listTools();
      const names = tools.tools.map((tool) => tool.name);
      expect(names).toContain('create_game');
      expect(names).toContain('make_move');
      expect(names).toContain('wait_for_move');
      // Course authoring stays on its own endpoint, never on stdio.
      expect(names).not.toContain('create_course');

      const created = await client.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Alice' }
      });
      expect(created.isError).toBeFalsy();
      expect(textOf(created)).toMatch(/Created game [a-f0-9]{8}/u);

      // The launch-style process serves the web app from the same GameStore.
      expect(store.list()).toHaveLength(1);
      expect(store.list().at(0)?.seats.white.name).toBe('Alice');
    } finally {
      await client.close();
      await handle.close();
    }
  });
});
