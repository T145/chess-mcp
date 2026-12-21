import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createApp, type AppOptions } from '../src/server/app.js';
import { GameStore } from '../src/store.js';

export interface TestServer {
  base: string;
  close: () => Promise<void>;
}

/** Run the real Express app and its MCP handler on an ephemeral port. */
export async function startServer(options: AppOptions = {}): Promise<TestServer> {
  const store = new GameStore({});
  const { app, mcpHandler } = createApp(store, options);
  const server = createServer((req, res) => {
    app(req, res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  };
}

/** Extract the `name=value` pair from a single Set-Cookie response header. */
export function sessionCookie(response: Response): string {
  const header = response.headers.get('set-cookie');
  if (!header) throw new Error('Expected a session cookie');
  const pair = header.split(';')[0];
  if (!pair?.startsWith('chess_mcp_session=')) throw new Error('Unexpected cookie');
  return pair;
}
