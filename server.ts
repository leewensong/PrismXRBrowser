import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {WebSocket, WebSocketServer} from 'ws';
import {RemoteChromiumEngine, type SessionListener} from './src/server/browserEngine.ts';
import {
  sanitizeTabId,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from './src/server/urlSecurity.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveListenPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  const envPort = Number(process.env.PORT ?? 3000);
  return Number.isInteger(envPort) && envPort > 0 ? envPort : 3000;
}

const PORT = resolveListenPort();
const DIST_DIR = path.resolve(__dirname, 'dist');
const DIST_INDEX = path.join(DIST_DIR, 'index.html');
const IS_DEV = process.env.NODE_ENV === 'development';

function isAllowedUpgradeOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = (req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .toString()
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!host) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    return originHost === host;
  } catch {
    return false;
  }
}

interface ClientCommand {
  type:
    | 'navigate'
    | 'back'
    | 'forward'
    | 'reload'
    | 'move'
    | 'click'
    | 'wheel'
    | 'type'
    | 'key'
    | 'close';
  url?: string;
  x?: number;
  y?: number;
  deltaX?: number;
  deltaY?: number;
  text?: string;
  key?: string;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({limit: '64kb'}));

  const engine = new RemoteChromiumEngine();

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ok: true});
  });

  app.get('/api/browser/health', (_req, res) => {
    res.json({
      ok: true,
      engine: 'chromium-cdp-screencast',
      viewport: {width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT},
    });
  });

  const serveStaticDist = !IS_DEV && fs.existsSync(DIST_INDEX);
  if (serveStaticDist) {
    app.use(express.static(DIST_DIR));
    app.use((req, res, next) => {
      if (
        req.method !== 'GET' ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/ws/')
      ) {
        next();
        return;
      }
      res.sendFile(DIST_INDEX);
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({noServer: true, maxPayload: 32 * 1024});

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/ws/browser') {
      socket.destroy();
      return;
    }

    if (!isAllowedUpgradeOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    const tabId = sanitizeTabId(parsedUrl.searchParams.get('tabId'));
    const incognito = parsedUrl.searchParams.get('incognito') === '1';

    let closed = false;
    let sessionReady = false;
    const pendingCommands: ClientCommand[] = [];

    const dispatchCommand = (cmd: ClientCommand) => {
      switch (cmd.type) {
        case 'navigate':
          if (typeof cmd.url === 'string') {
            void engine.navigate(tabId, cmd.url);
          }
          break;
        case 'back':
          void engine.goBack(tabId);
          break;
        case 'forward':
          void engine.goForward(tabId);
          break;
        case 'reload':
          void engine.reload(tabId);
          break;
        case 'move':
          void engine.pointerMove(tabId, cmd.x, cmd.y);
          break;
        case 'click':
          void engine.click(tabId, cmd.x, cmd.y);
          break;
        case 'wheel':
          void engine.wheel(tabId, cmd.x, cmd.y, cmd.deltaX ?? 0, cmd.deltaY ?? 0);
          break;
        case 'type':
          void engine.typeText(tabId, cmd.text);
          break;
        case 'key':
          void engine.pressKey(tabId, cmd.key);
          break;
        case 'close':
          void engine.closeSession(tabId);
          break;
      }
    };

    const listener: SessionListener = {
      onFrame: (jpegBuffer) => {
        if (closed || ws.readyState !== WebSocket.OPEN) return;
        // Drop frames if client socket is backpressured so WebXR stays real-time
        if (ws.bufferedAmount > 512 * 1024) return;
        ws.send(jpegBuffer, {binary: true});
      },
      onState: (state) => {
        if (closed || ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify(state));
      },
    };

    // Register listeners synchronously so messages arriving during Chromium startup are never lost
    ws.on('message', (raw, isBinary) => {
      if (isBinary || closed) return;
      let cmd: ClientCommand;
      try {
        cmd = JSON.parse(raw.toString('utf8')) as ClientCommand;
      } catch {
        return;
      }
      if (!sessionReady) {
        if (pendingCommands.length < 32) {
          pendingCommands.push(cmd);
        }
        return;
      }
      dispatchCommand(cmd);
    });

    ws.on('close', () => {
      closed = true;
      pendingCommands.length = 0;
      engine.detachListener(tabId, listener);
    });

    ws.on('error', () => {
      closed = true;
      pendingCommands.length = 0;
      engine.detachListener(tabId, listener);
    });

    void (async () => {
      try {
        await engine.attachListener(tabId, incognito, listener);
        if (closed) {
          engine.detachListener(tabId, listener);
          return;
        }
        sessionReady = true;
        while (pendingCommands.length > 0 && !closed) {
          const next = pendingCommands.shift()!;
          dispatchCommand(next);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to start Chromium session';
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'state',
              tabId,
              url: '',
              title: 'Browser Engine Error',
              loading: false,
              canGoBack: false,
              canGoForward: false,
              viewportWidth: VIEWPORT_WIDTH,
              viewportHeight: VIEWPORT_HEIGHT,
              error: message,
            }),
          );
        }
        ws.close();
      }
    })();
  });

  const shutdown = async () => {
    await engine.shutdown();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PrismXR Immersive Browser server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
