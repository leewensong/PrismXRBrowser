export interface RemoteTabStateMessage {
  type: 'state';
  tabId: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  viewportWidth: number;
  viewportHeight: number;
  error?: string;
}

export interface RemoteBrowserCallbacks {
  onFrame: (bitmap: ImageBitmap) => void;
  onState: (state: RemoteTabStateMessage) => void;
  onConnectionChange: (status: 'connecting' | 'connected' | 'disconnected') => void;
}

/**
 * WebSocket client connecting a 3D WebXR SpatialWebViewport directly to its
 * dedicated server-side Chromium tab session (`/ws/browser`).
 * Streams raw binary JPEG screencast frames and sends 3D raycast pointer,
 * wheel scroll, navigation, and 3D keyboard events back to Chromium.
 */
export class RemoteBrowserClient {
  private readonly callbacks: RemoteBrowserCallbacks;
  private ws: WebSocket | null = null;
  private tabId = '';
  private incognito = false;
  private pendingUrl: string | null = null;
  private lastNavigatedUrl = '';
  private reconnectTimer: number | null = null;
  private decoding = false;
  private queuedBlob: Blob | null = null;
  private disposed = false;

  constructor(callbacks: RemoteBrowserCallbacks) {
    this.callbacks = callbacks;
  }

  connect(tabId: string, incognito: boolean, initialUrl?: string): void {
    if (this.disposed) return;

    const needsReconnect =
      !this.ws ||
      this.tabId !== tabId ||
      this.incognito !== incognito ||
      this.ws.readyState === WebSocket.CLOSED ||
      this.ws.readyState === WebSocket.CLOSING;

    this.tabId = tabId;
    this.incognito = incognito;

    if (initialUrl) {
      this.pendingUrl = initialUrl;
    }

    if (!needsReconnect) {
      if (initialUrl && initialUrl !== this.lastNavigatedUrl) {
        this.navigate(initialUrl);
      }
      return;
    }

    this.teardownSocket();
    this.openSocket();
  }

  disconnect(): void {
    this.pendingUrl = null;
    this.lastNavigatedUrl = '';
    this.teardownSocket();
    this.callbacks.onConnectionChange('disconnected');
  }

  navigate(url: string): void {
    this.pendingUrl = url;
    this.lastNavigatedUrl = url;
    this.sendJson({type: 'navigate', url});
  }

  goBack(): void {
    this.sendJson({type: 'back'});
  }

  goForward(): void {
    this.sendJson({type: 'forward'});
  }

  reload(): void {
    this.sendJson({type: 'reload'});
  }

  pointerMove(x: number, y: number): void {
    this.sendJson({type: 'move', x, y});
  }

  click(x: number, y: number): void {
    this.sendJson({type: 'click', x, y});
  }

  wheel(x: number, y: number, deltaX: number, deltaY: number): void {
    this.sendJson({type: 'wheel', x, y, deltaX, deltaY});
  }

  typeText(text: string): void {
    this.sendJson({type: 'type', text});
  }

  pressKey(key: string): void {
    this.sendJson({type: 'key', key});
  }

  closeRemoteTab(): void {
    this.sendJson({type: 'close'});
  }

  private openSocket(): void {
    if (this.disposed || !this.tabId) return;
    this.callbacks.onConnectionChange('connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/browser?tabId=${encodeURIComponent(this.tabId)}&incognito=${this.incognito ? '1' : '0'}`;

    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.disposed) return;
      this.callbacks.onConnectionChange('connected');
      if (this.pendingUrl) {
        const urlToLoad = this.pendingUrl;
        this.lastNavigatedUrl = urlToLoad;
        this.sendJson({type: 'navigate', url: urlToLoad});
      }
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.disposed) return;
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data) as RemoteTabStateMessage;
          if (msg.type === 'state') {
            if (msg.url) {
              this.lastNavigatedUrl = msg.url;
            }
            this.callbacks.onState(msg);
          }
        } catch {
          // Ignore malformed JSON frames
        }
        return;
      }

      if (event.data instanceof ArrayBuffer) {
        const blob = new Blob([event.data], {type: 'image/jpeg'});
        this.enqueueFrame(blob);
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.callbacks.onConnectionChange('disconnected');
      if (!this.disposed && this.tabId && this.pendingUrl) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose will trigger clean reconnect
    };
  }

  private enqueueFrame(blob: Blob): void {
    if (this.decoding) {
      // Keep only the latest frame so WebXR texture latency stays minimal
      this.queuedBlob = blob;
      return;
    }
    void this.decodeFrame(blob);
  }

  private async decodeFrame(blob: Blob): Promise<void> {
    this.decoding = true;
    try {
      const bitmap = await createImageBitmap(blob);
      if (this.disposed) {
        bitmap.close();
        return;
      }
      this.callbacks.onFrame(bitmap);
    } catch {
      // Ignore corrupt frame
    } finally {
      this.decoding = false;
      if (this.queuedBlob && !this.disposed) {
        const next = this.queuedBlob;
        this.queuedBlob = null;
        void this.decodeFrame(next);
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.disposed) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.disposed && this.tabId && this.pendingUrl) {
        this.openSocket();
      }
    }, 1500);
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private teardownSocket(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.queuedBlob = null;
    this.teardownSocket();
  }
}
