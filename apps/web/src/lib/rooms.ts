import type { Socket } from 'socket.io-client';
import type { GameSettings } from '@ramy/engine';

/** Right after login the live connection may still be opening: wait for it instead of failing. */
export async function connected(socket: Socket | null): Promise<boolean> {
  if (!socket) return false;
  if (socket.connected) return true;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/** Creates a room and returns its code (null when the server can't be reached). */
export async function createRoom(socket: Socket | null, settings: Partial<GameSettings> & { isPublic?: boolean }): Promise<string | null> {
  if (!(await connected(socket))) return null;
  return new Promise((resolve) => socket!.emit('room:create', settings, (r: { code?: string }) => resolve(r?.code ?? null)));
}

/** Starts or resumes today's daily deal; returns the room code or an error code. */
export async function startDaily(socket: Socket | null): Promise<{ code?: string; error?: string }> {
  if (!(await connected(socket))) return { error: 'NETWORK' };
  return new Promise((resolve) => socket!.emit('daily:start', (r: { code?: string; error?: string }) => resolve(r ?? { error: 'ERROR' })));
}
