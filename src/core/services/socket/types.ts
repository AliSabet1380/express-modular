import type { JWTPayload } from "jose";
import type { Socket } from "socket.io";

export interface SocketUser {
  socketId: string;
  userId: string;
  connectedAt: Date;
  lastPing: Date;
}

export interface TokenPayload extends JWTPayload {
  userId: string;
  role?: string;
  email?: string;
  [key: string]: any;
}

export interface SocketAuthConfig {
  jwtSecret: string;
  tokenExtractor?: (socket: Socket) => string | null;
  payloadValidator?: (payload: TokenPayload) => boolean;
}

export interface SocketData {
  userId: string;
  role?: string;
  email?: string;
  [key: string]: any;
}
