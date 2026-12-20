import http from 'http';
import path from 'path';
import fs from 'fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import { Matchmaker } from './matchmaker.js';

export function createTankServer({ port = Number(process.env.PORT) || 3000 } = {}) {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const matchmaker = new Matchmaker();
  matchmaker.start();

  let clientSeq = 1;

  app.get('/api/stats', (_req, res) => {
    res.json(matchmaker.getStats());
  });

  const distDir = path.resolve('dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('text/plain').send('Tank Arena server running. Run `npm run build` to serve client.');
    });
  }

  wss.on('connection', (ws) => {
    const clientId = `p_${clientSeq++}`;
    let lastProfile = {};

    const send = (obj) => {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(obj));
      }
    };

    send({
      type: 'welcome',
      clientId,
      stats: matchmaker.getStats(),
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        send({ type: 'pong', t: msg.t, stats: matchmaker.getStats() });
        return;
      }

      if (msg.type === 'join' || msg.type === 'play_again') {
        lastProfile = {
          name: msg.name ?? lastProfile.name,
          color: msg.color ?? lastProfile.color,
          cosmetic: msg.cosmetic ?? lastProfile.cosmetic,
        };
        const { room, tank } = matchmaker.joinQuickPlay(clientId, ws, lastProfile);
        send({
          type: 'joined',
          playerId: tank.id,
          roomId: room.id,
          phase: room.phase,
          stats: matchmaker.getStats(),
        });
        // Send an immediate snapshot so client renders right away
        send(room.buildSnapshot());
        return;
      }

      if (msg.type === 'leave') {
        matchmaker.leave(clientId);
        send({ type: 'left', stats: matchmaker.getStats() });
        return;
      }

      if (msg.type === 'input') {
        matchmaker.handleInput(clientId, msg);
      }
    });

    ws.on('close', () => {
      matchmaker.leave(clientId);
    });

    ws.on('error', () => {
      matchmaker.leave(clientId);
    });
  });

  return {
    app,
    server,
    wss,
    matchmaker,
    start() {
      return new Promise((resolve) => {
        server.listen(port, '0.0.0.0', () => {
          resolve(server.address());
        });
      });
    },
    close() {
      matchmaker.stop();
      wss.close();
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

// Run directly when invoked via `node server/index.js`
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isDirectRun) {
  const port = Number(process.env.PORT) || 3000;
  const instance = createTankServer({ port });
  instance.start().then(() => {
    console.log(`Tank Arena Multiplayer Server listening on http://localhost:${port}`);
  });
}
