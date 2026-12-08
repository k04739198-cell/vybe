import { io, Socket } from 'socket.io-client';
import { getReferralAuth } from './referral';

const RAW_SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5000';

export function getSocketServerUrl(): string {
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    !RAW_SOCKET_URL.includes('localhost') &&
    !RAW_SOCKET_URL.includes('127.0.0.1')
  ) {
    return RAW_SOCKET_URL.replace(/^http:/, 'https:');
  }
  return RAW_SOCKET_URL;
}

export const SOCKET_SERVER_URL = getSocketServerUrl();

let sharedSocket: Socket | null = null;

export function getSharedSocket(): Socket {
  if (!sharedSocket) {
    sharedSocket = io(SOCKET_SERVER_URL, {
      autoConnect: false,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      transports: ['websocket', 'polling'],
      auth: (cb) => {
        cb(getReferralAuth());
      },
    });
  }
  return sharedSocket;
}
