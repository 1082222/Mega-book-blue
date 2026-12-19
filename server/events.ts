import type { Response } from 'express';

interface SseClient {
  res: Response;
  userId: number | null;
  role: string | null;
  heartbeat: ReturnType<typeof setInterval>;
}

const clients = new Set<SseClient>();

export function addClient(res: Response, userId: number | null, role: string | null): void {
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      removeClient(client);
    }
  }, 25_000);
  const client: SseClient = { res, userId, role, heartbeat };
  clients.add(client);
  res.on('close', () => removeClient(client));
}

function removeClient(client: SseClient): void {
  clearInterval(client.heartbeat);
  clients.delete(client);
}

function send(client: SseClient, payload: Record<string, unknown>): void {
  try {
    client.res.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch {
    removeClient(client);
  }
}

/** Broadcast a public event to every connected client. */
export function broadcastPublic(payload: Record<string, unknown>): void {
  for (const client of clients) send(client, payload);
}

/** Broadcast an event only to the given user and to admins. */
export function broadcastToUser(userId: number, payload: Record<string, unknown>): void {
  for (const client of clients) {
    if (client.userId === userId || client.role === 'admin') {
      send(client, { ...payload, userId });
    }
  }
}
