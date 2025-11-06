import type { Server as HTTPServer } from "http";
import { Server, Socket } from "socket.io";

import { SocketAuth } from "@core/services/socket/socket.auth";

import type { SocketUser } from "@core/services/socket/types";

class SocketService {
  private io: Server | null = null;
  private connectedUsers: Map<string, SocketUser> = new Map();
  private cleanupInterval: NodeJS.Timeout | null = null;
  private socketAuth: SocketAuth;
  private readonly STALE_CONNECTION_TIMEOUT = 5 * 60 * 1000; // 5 minutes
  private readonly CLEANUP_INTERVAL = 60 * 1000; // 1 minute

  constructor() {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error(
        "JWT_SECRET is required for Socket.IO. Set it in your environment variables."
      );
    }

    this.socketAuth = new SocketAuth({ jwtSecret });
  }

  initialize(httpServer: HTTPServer): void {
    this.io = new Server(httpServer, {
      cors: {
        origin: process.env.CLIENT_URL || "*",
        methods: ["GET", "POST"],
        credentials: true,
      },
      pingTimeout: 60000,
      pingInterval: 25000,
    });

    // Apply authentication middleware (always required)
    this.io.use(this.socketAuth.createMiddleware());

    this.setupEventHandlers();
    this.startCleanupTask();
    console.log("✓ Socket.IO server initialized with authentication");
  }

  private setupEventHandlers(): void {
    if (!this.io) return;

    this.io.on("connection", (socket: Socket) => {
      // Get authenticated user ID from socket.data (always present due to auth middleware)
      const userId = socket.data.userId as string;

      console.log(`✓ Client connected: ${socket.id} - User: ${userId}`);

      // Track connected user
      this.connectedUsers.set(socket.id, {
        socketId: socket.id,
        userId: userId,
        connectedAt: new Date(),
        lastPing: new Date(),
      });

      // Auto-join user room
      socket.join(`user:${userId}`);
      console.log(`✓ User ${userId} auto-joined room on socket ${socket.id}`);

      // Update last ping on any activity
      socket.onAny(() => {
        const user = this.connectedUsers.get(socket.id);
        if (user) {
          user.lastPing = new Date();
        }
      });

      // Handle joining rooms
      socket.on("join-room", (room: string) => {
        socket.join(room);
        console.log(`✓ Socket ${socket.id} joined room: ${room}`);
      });

      // Handle leaving rooms
      socket.on("leave-room", (room: string) => {
        socket.leave(room);
        console.log(`✓ Socket ${socket.id} left room: ${room}`);
      });

      // Handle disconnect - CRITICAL for preventing memory leak
      socket.on("disconnect", (reason: string) => {
        this.handleDisconnect(socket.id, reason);
      });

      // Handle disconnect error - backup cleanup
      socket.on("error", (error: Error) => {
        console.error(`✗ Socket error for ${socket.id}:`, error);
        this.handleDisconnect(socket.id, "error");
      });
    });

    // Handle server-level disconnect - additional safety
    this.io.engine.on("connection_error", (err: any) => {
      console.error("✗ Connection error:", err);
    });
  }

  private handleDisconnect(socketId: string, reason: string): void {
    const user = this.connectedUsers.get(socketId);
    const deleted = this.connectedUsers.delete(socketId);

    if (deleted) {
      console.log(
        `✗ Client disconnected: ${socketId} (reason: ${reason})${
          user?.userId ? ` - User: ${user.userId}` : ""
        }`
      );
    } else {
      console.warn(
        `⚠ Attempted to disconnect non-existent socket: ${socketId}`
      );
    }
  }

  private startCleanupTask(): void {
    // Clear existing interval if any
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    this.cleanupInterval = setInterval(() => {
      this.cleanupStaleConnections();
    }, this.CLEANUP_INTERVAL);

    console.log(
      `✓ Socket cleanup task started (runs every ${
        this.CLEANUP_INTERVAL / 1000
      }s)`
    );
  }

  private async cleanupStaleConnections(): Promise<void> {
    if (!this.io) return;

    const now = Date.now();
    const staleSocketIds: string[] = [];

    // Find stale connections
    for (const [socketId, user] of this.connectedUsers.entries()) {
      const lastActivity =
        user.lastPing?.getTime() || user.connectedAt.getTime();
      const timeSinceLastActivity = now - lastActivity;

      if (timeSinceLastActivity > this.STALE_CONNECTION_TIMEOUT) {
        staleSocketIds.push(socketId);
      }
    }

    // Verify with actual socket.io state and clean up
    if (staleSocketIds.length > 0) {
      const actualSockets = await this.io.fetchSockets();
      const actualSocketIds = new Set(actualSockets.map((s) => s.id));

      let cleanedCount = 0;

      for (const socketId of staleSocketIds) {
        // If socket doesn't exist in socket.io but exists in our map, remove it
        if (!actualSocketIds.has(socketId)) {
          this.connectedUsers.delete(socketId);
          cleanedCount++;
        }
      }

      if (cleanedCount > 0) {
        console.log(
          `🧹 Cleaned up ${cleanedCount} stale socket connection(s) from memory`
        );
      }
    }

    // Additional safety: Remove any sockets in our map that don't exist in socket.io
    const actualSockets = await this.io.fetchSockets();
    const actualSocketIds = new Set(actualSockets.map((s) => s.id));
    let orphanedCount = 0;

    for (const socketId of this.connectedUsers.keys()) {
      if (!actualSocketIds.has(socketId)) {
        this.connectedUsers.delete(socketId);
        orphanedCount++;
      }
    }

    if (orphanedCount > 0) {
      console.log(`🧹 Removed ${orphanedCount} orphaned socket(s) from memory`);
    }
  }

  server(): Server {
    if (!this.io) {
      throw new Error("Socket.IO not initialized. Call initialize() first.");
    }
    return this.io;
  }

  emit(event: string, data: unknown): void {
    this.ensureInitialized();
    this.io!.emit(event, data);
  }

  emitToRoom(room: string, event: string, data: unknown): void {
    this.ensureInitialized();
    this.io!.to(room).emit(event, data);
  }

  emitToUser(userId: string, event: string, data: unknown): void {
    this.emitToRoom(`user:${userId}`, event, data);
  }

  emitToSocket(socketId: string, event: string, data: unknown): void {
    this.ensureInitialized();
    this.io!.to(socketId).emit(event, data);
  }

  async connectedSockets(): Promise<string[]> {
    this.ensureInitialized();
    const sockets = await this.io!.fetchSockets();
    return sockets.map((s) => s.id);
  }

  async socketsInRoom(room: string): Promise<string[]> {
    this.ensureInitialized();
    const sockets = await this.io!.in(room).fetchSockets();
    return sockets.map((s) => s.id);
  }

  connectedUsersCount(): number {
    return this.connectedUsers.size;
  }

  connectedUsersList(): SocketUser[] {
    return Array.from(this.connectedUsers.values());
  }

  isUserOnline(userId: string): boolean {
    return Array.from(this.connectedUsers.values()).some(
      (user) => user.userId === userId
    );
  }

  userSockets(userId: string): string[] {
    return Array.from(this.connectedUsers.entries())
      .filter(([_, user]) => user.userId === userId)
      .map(([socketId]) => socketId);
  }

  disconnectSocket(socketId: string): void {
    this.ensureInitialized();
    const socket = this.io!.sockets.sockets.get(socketId);
    if (socket) {
      socket.disconnect(true);
      this.connectedUsers.delete(socketId);
    }
  }

  disconnectUser(userId: string): void {
    this.ensureInitialized();

    // Find all sockets for this user
    const userSocketIds = this.userSockets(userId);

    // Disconnect from socket.io
    this.io!.in(`user:${userId}`).disconnectSockets(true);

    // Clean up from our map
    userSocketIds.forEach((socketId) => {
      this.connectedUsers.delete(socketId);
    });
  }

  private ensureInitialized(): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized. Call initialize() first.");
    }
  }

  async shutdown(): Promise<void> {
    console.log("🔌 Shutting down Socket.IO service...");

    // Stop cleanup task
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
      console.log("✓ Cleanup task stopped");
    }

    // Disconnect all clients
    if (this.io) {
      const sockets = await this.io.fetchSockets();
      console.log(`✓ Disconnecting ${sockets.length} active socket(s)...`);

      for (const socket of sockets) {
        socket.disconnect(true);
      }

      // Close the server
      this.io.close();
      console.log("✓ Socket.IO server closed");
    }

    // Clear the map
    this.connectedUsers.clear();
    console.log("✓ Socket users map cleared");

    this.io = null;
  }

  memoryStats(): {
    connectedUsersInMap: number;
    actualConnectedSockets: number;
    mapSizeBytes: number;
  } {
    const mapSizeBytes = JSON.stringify(
      Array.from(this.connectedUsers.entries())
    ).length;

    return {
      connectedUsersInMap: this.connectedUsers.size,
      actualConnectedSockets: this.io?.sockets.sockets.size || 0,
      mapSizeBytes,
    };
  }

  auth(): SocketAuth {
    return this.socketAuth;
  }
}

export const socketService = new SocketService();
