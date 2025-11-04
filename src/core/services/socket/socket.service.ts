import type { Server as HTTPServer } from "http";
import { Server, Socket } from "socket.io";
import { SocketAuth, type SocketAuthConfig } from "./socket-auth";

interface SocketUser {
  socketId: string;
  userId?: string;
  connectedAt: Date;
  lastPing?: Date;
}

class SocketService {
  private static instance: SocketService;
  private io: Server | null = null;
  private connectedUsers: Map<string, SocketUser> = new Map();
  private cleanupInterval: NodeJS.Timeout | null = null;
  private socketAuth: SocketAuth | null = null;
  private readonly STALE_CONNECTION_TIMEOUT = 5 * 60 * 1000; // 5 minutes
  private readonly CLEANUP_INTERVAL = 60 * 1000; // 1 minute

  private constructor() {}

  static getInstance(): SocketService {
    if (!SocketService.instance) {
      SocketService.instance = new SocketService();
    }
    return SocketService.instance;
  }

  /**
   * Initialize Socket.IO server with optional authentication
   * @param httpServer - HTTP server instance
   * @param authConfig - Optional authentication configuration
   */
  initialize(
    httpServer: HTTPServer,
    authConfig?: Partial<SocketAuthConfig>
  ): void {
    this.io = new Server(httpServer, {
      cors: {
        origin: process.env.CLIENT_URL || "*",
        methods: ["GET", "POST"],
        credentials: true,
      },
      pingTimeout: 60000,
      pingInterval: 25000,
    });

    // Setup authentication if JWT_SECRET is provided
    if (authConfig?.jwtSecret || process.env.JWT_SECRET) {
      try {
        this.socketAuth = new SocketAuth({
          jwtSecret: authConfig?.jwtSecret || process.env.JWT_SECRET!,
          enabled: authConfig?.enabled ?? true,
          ...authConfig,
        });

        // Apply authentication middleware
        this.io.use(this.socketAuth.createMiddleware());
        console.log("✓ Socket.IO authentication enabled");
      } catch (error) {
        console.warn(
          "⚠ Socket.IO authentication disabled:",
          error instanceof Error ? error.message : error
        );
      }
    } else {
      console.warn("⚠ Socket.IO authentication disabled: JWT_SECRET not found");
    }

    this.setupEventHandlers();
    this.startCleanupTask();
    console.log("✓ Socket.IO server initialized");
  }

  private setupEventHandlers(): void {
    if (!this.io) return;

    this.io.on("connection", (socket: Socket) => {
      // Get authenticated user ID from socket.data (set by auth middleware)
      const userId = socket.data.userId;

      console.log(
        `✓ Client connected: ${socket.id}${userId ? ` - User: ${userId}` : ""}`
      );

      // Track connected user
      this.connectedUsers.set(socket.id, {
        socketId: socket.id,
        userId: userId, // Auto-populated from JWT
        connectedAt: new Date(),
        lastPing: new Date(),
      });

      // Auto-join user room if authenticated
      if (userId) {
        socket.join(`user:${userId}`);
        console.log(`✓ User ${userId} auto-joined room on socket ${socket.id}`);
      }

      // Update last ping on any activity
      socket.onAny(() => {
        const user = this.connectedUsers.get(socket.id);
        if (user) {
          user.lastPing = new Date();
        }
      });

      // Handle joining rooms (with auth check)
      socket.on("join-room", (room: string) => {
        if (!socket.data.userId) {
          socket.emit("error", {
            message: "برای پیوستن به اتاق باید احراز هویت شوید.",
          });
          return;
        }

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

  /**
   * Handle socket disconnect with proper cleanup
   * @private
   */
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

  /**
   * Start periodic cleanup task to remove stale connections
   * @private
   */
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

  /**
   * Remove stale connections that haven't pinged recently
   * @private
   */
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

  getIO(): Server {
    if (!this.io) {
      throw new Error("Socket.IO not initialized. Call initialize() first.");
    }
    return this.io;
  }

  emit(event: string, data: any): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    this.io.emit(event, data);
  }

  emitToRoom(room: string, event: string, data: any): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    this.io.to(room).emit(event, data);
  }

  emitToUser(userId: string, event: string, data: any): void {
    this.emitToRoom(`user:${userId}`, event, data);
  }

  emitToSocket(socketId: string, event: string, data: any): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    this.io.to(socketId).emit(event, data);
  }

  async getConnectedSockets(): Promise<string[]> {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    const sockets = await this.io.fetchSockets();
    return sockets.map((s) => s.id);
  }

  async getSocketsInRoom(room: string): Promise<string[]> {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    const sockets = await this.io.in(room).fetchSockets();
    return sockets.map((s) => s.id);
  }

  getConnectedUsersCount(): number {
    return this.connectedUsers.size;
  }

  getConnectedUsers(): SocketUser[] {
    return Array.from(this.connectedUsers.values());
  }

  isUserConnected(userId: string): boolean {
    return Array.from(this.connectedUsers.values()).some(
      (user) => user.userId === userId
    );
  }

  disconnectSocket(socketId: string): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    const socket = this.io.sockets.sockets.get(socketId);
    if (socket) {
      socket.disconnect(true);
      // Ensure cleanup happens
      this.connectedUsers.delete(socketId);
    }
  }

  disconnectUser(userId: string): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }

    // Find all sockets for this user and clean them up
    const userSockets = Array.from(this.connectedUsers.entries())
      .filter(([_, user]) => user.userId === userId)
      .map(([socketId]) => socketId);

    // Disconnect from socket.io
    this.io.in(`user:${userId}`).disconnectSockets(true);

    // Clean up from our map
    userSockets.forEach((socketId) => {
      this.connectedUsers.delete(socketId);
    });
  }

  /**
   * Shutdown the socket service and cleanup resources
   * Call this during graceful shutdown
   */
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

  /**
   * Get memory usage statistics
   */
  getMemoryStats(): {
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
}

export { SocketService };
export { SocketAuth } from "./socket-auth";
