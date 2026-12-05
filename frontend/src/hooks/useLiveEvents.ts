import { useEffect, useRef, useState } from 'react';

export interface LiveEventMessage {
  event: string;
  timestamp: string;
  payload?: Record<string, unknown>;
}

/**
 * Authenticated WebSocket hook connecting to /ws/live?token=<JWT> with
 * automatic exponential-backoff reconnection and event dispatching.
 */
export function useLiveEvents(onEvent?: (msg: LiveEventMessage) => void) {
  const [connected, setConnected] = useState(false);
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    const token = localStorage.getItem('chargesync_token');
    if (!token) return;

    const base = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/^http/, 'ws');
    let ws: WebSocket | null = null;
    let timer: number | null = null;
    let closedByCleanup = false;
    let attempt = 0;

    const connect = () => {
      if (closedByCleanup) return;
      try {
        ws = new WebSocket(`${base}/ws/live?token=${encodeURIComponent(token)}`);
        ws.onopen = () => {
          attempt = 0;
          setConnected(true);
        };
        ws.onmessage = (ev) => {
          try {
            const parsed = JSON.parse(ev.data) as LiveEventMessage;
            cbRef.current?.(parsed);
          } catch {
            // ignore non-JSON frames
          }
        };
        ws.onclose = () => {
          setConnected(false);
          if (!closedByCleanup) {
            const delay = Math.min(15000, 1500 * Math.pow(1.6, attempt++));
            timer = window.setTimeout(connect, delay);
          }
        };
        ws.onerror = () => {
          setConnected(false);
        };
      } catch {
        setConnected(false);
      }
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (timer !== null) window.clearTimeout(timer);
      ws?.close();
    };
  }, []);

  return { connected };
}
