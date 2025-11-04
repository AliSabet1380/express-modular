import type { Server as HTTPServer } from "http";
import { Server, Socket } from "socket.io";

interface SocketUser {
  socketId: string;
  userId?: string;
  connectedAt: Date;
}

class SocketService {
  private static instance: SocketService;
  private io: Server | null = null;
  private connectedUsers: Map<string, SocketUser> = new Map();

  private constructor() {}

  static getInstance(): SocketService {
    if (!SocketService.instance) {
      SocketService.instance = new SocketService();
    }
    return SocketService.instance;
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

    this.setupEventHandlers();
    console.log("✓ Socket.IO server initialized");
  }

  private setupEventHandlers(): void {
    if (!this.io) return;

    this.io.on("connection", (socket: Socket) => {
      console.log(`✓ Client connected: ${socket.id}`);

      // Track connected user
      this.connectedUsers.set(socket.id, {
        socketId: socket.id,
        connectedAt: new Date(),
      });

      // Handle user authentication/identification
      socket.on("authenticate", (userId: string) => {
        const user = this.connectedUsers.get(socket.id);
        if (user) {
          user.userId = userId;
          socket.join(`user:${userId}`);
          console.log(`✓ User ${userId} authenticated on socket ${socket.id}`);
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

      socket.on("disconnect", () => {
        this.connectedUsers.delete(socket.id);
        console.log(`✗ Client disconnected: ${socket.id}`);
      });
    });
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
    }
  }

  disconnectUser(userId: string): void {
    if (!this.io) {
      throw new Error("Socket.IO not initialized.");
    }
    this.io.in(`user:${userId}`).disconnectSockets(true);
  }
}

export { SocketService };
