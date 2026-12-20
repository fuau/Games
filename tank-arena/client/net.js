export class NetClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.connected = false;
    this.pingMs = 0;
    this.pingTimer = null;
    this.reconnectTimer = null;
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.ws = new WebSocket(url);

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.handlers.onConnectionChange?.(true);
      this._startPingLoop();
    });

    this.ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        this.handlers.onPing?.(this.pingMs, msg.stats);
        return;
      }

      this.handlers.onMessage?.(msg);
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this._stopPingLoop();
      this.handlers.onConnectionChange?.(false);
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(), 1500);
    });

    this.ws.addEventListener('error', () => {
      // Close event handles reconnect
    });
  }

  _startPingLoop() {
    this._stopPingLoop();
    const doPing = () => {
      if (this.connected) {
        this.send({ type: 'ping', t: performance.now() });
      }
    };
    doPing();
    this.pingTimer = setInterval(doPing, 2500);
  }

  _stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  join(profile) {
    this.send({ type: 'join', ...profile });
  }

  playAgain(profile) {
    this.send({ type: 'play_again', ...profile });
  }

  leave() {
    this.send({ type: 'leave' });
  }

  sendInput(input) {
    this.send({ type: 'input', ...input });
  }
}
