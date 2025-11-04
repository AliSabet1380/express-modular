# Socket.IO Service

A singleton service for managing WebSocket connections using Socket.IO with dependency injection pattern similar to NestJS.

## Features

- Singleton pattern for global access
- Dependency injection support
- User authentication and tracking
- Room management
- Targeted messaging (broadcast, room, user, socket)
- Connection monitoring
- Auto-reconnection support

## Installation

Socket.IO is already installed. The service initializes automatically when the HTTP server starts.

## Usage

### 1. In Controllers (Dependency Injection)

```typescript
import type { Request, Response } from "express";
import { SocketService } from "@/core/services/socket/socket.service";

export class NotificationController {
  constructor(private readonly socketService: SocketService) {}

  async sendNotification(req: Request, res: Response) {
    const { message } = req.body;

    // Emit to all connected clients
    this.socketService.emit("notification", { message });

    res.json({ success: true });
  }

  async sendToUser(req: Request, res: Response) {
    const { userId, message } = req.body;

    // Emit to specific user
    this.socketService.emitToUser(userId, "private-message", { message });

    res.json({ success: true });
  }
}
```

### 2. In Routes (Initialize Controller)

```typescript
import { Router } from "express";
import { NotificationController } from "./notification.controller";
import { SocketService } from "@/core/services/socket/socket.service";

const router = Router();

// Initialize controller with socket service
const controller = new NotificationController(SocketService.getInstance());

// Define routes
router.post("/notify", (req, res) => controller.sendNotification(req, res));
router.post("/send", (req, res) => controller.sendToUser(req, res));

export default router;
```

## API Reference

### Emitting Events

#### `emit(event: string, data: any)`

Broadcast to all connected clients.

```typescript
this.socketService.emit("global-announcement", { message: "Hello everyone!" });
```

#### `emitToRoom(room: string, event: string, data: any)`

Emit to all clients in a specific room.

```typescript
this.socketService.emitToRoom("chat:123", "new-message", { text: "Hi!" });
```

#### `emitToUser(userId: string, event: string, data: any)`

Emit to a specific user (uses `user:${userId}` room).

```typescript
this.socketService.emitToUser("user123", "notification", { type: "info" });
```

#### `emitToSocket(socketId: string, event: string, data: any)`

Emit to a specific socket connection.

```typescript
this.socketService.emitToSocket("socket123", "private-data", { data: "..." });
```

### Connection Management

#### `getConnectedSockets(): Promise<string[]>`

Get all connected socket IDs.

```typescript
const sockets = await this.socketService.getConnectedSockets();
console.log(`${sockets.length} clients connected`);
```

#### `getSocketsInRoom(room: string): Promise<string[]>`

Get all socket IDs in a specific room.

```typescript
const sockets = await this.socketService.getSocketsInRoom("chat:123");
```

#### `getConnectedUsersCount(): number`

Get the count of connected users.

```typescript
const count = this.socketService.getConnectedUsersCount();
```

#### `getConnectedUsers(): SocketUser[]`

Get all connected users with their details.

```typescript
const users = this.socketService.getConnectedUsers();
// Returns: [{ socketId, userId?, connectedAt }]
```

#### `isUserConnected(userId: string): boolean`

Check if a specific user is connected.

```typescript
if (this.socketService.isUserConnected("user123")) {
  // User is online
}
```

### Disconnection

#### `disconnectSocket(socketId: string)`

Forcefully disconnect a specific socket.

```typescript
this.socketService.disconnectSocket("socket123");
```

#### `disconnectUser(userId: string)`

Disconnect all sockets for a specific user.

```typescript
this.socketService.disconnectUser("user123");
```

### Advanced Usage

#### `getIO(): Server`

Get the raw Socket.IO server instance for advanced operations.

```typescript
const io = this.socketService.getIO();
io.use((socket, next) => {
  // Custom middleware
  next();
});
```

## Client-Side Events

Your client should emit these events to interact with the server:

### `authenticate`

Authenticate a user and join their personal room.

```javascript
socket.emit("authenticate", "user123");
```

### `join-room`

Join a specific room.

```javascript
socket.emit("join-room", "chat:123");
```

### `leave-room`

Leave a specific room.

```javascript
socket.emit("leave-room", "chat:123");
```

## Client Example

```javascript
import { io } from "socket.io-client";

const socket = io("http://localhost:4000");

socket.on("connect", () => {
  console.log("Connected:", socket.id);

  // Authenticate user
  socket.emit("authenticate", "user123");

  // Join a room
  socket.emit("join-room", "chat:123");
});

// Listen for events
socket.on("notification", (data) => {
  console.log("Notification:", data);
});

socket.on("private-message", (data) => {
  console.log("Private message:", data);
});

socket.on("disconnect", () => {
  console.log("Disconnected");
});
```

## Configuration

The service is configured in `src/index.ts` and initializes with these default settings:

- CORS: Allows all origins (configure via `CLIENT_URL` env variable)
- Ping Timeout: 60 seconds
- Ping Interval: 25 seconds

To customize, edit `src/core/services/socket/socket.service.ts`:

```typescript
this.io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "*",
    methods: ["GET", "POST"],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});
```

## Common Use Cases

### Real-time Notifications

```typescript
async createPost(req: Request, res: Response) {
  const post = await this.postService.create(req.body);

  // Notify all users
  this.socketService.emit("new-post", post);

  res.json(post);
}
```

### Chat Application

```typescript
async sendMessage(req: Request, res: Response) {
  const { roomId, message } = req.body;
  const msg = await this.chatService.create(roomId, message);

  // Send to room
  this.socketService.emitToRoom(`chat:${roomId}`, "new-message", msg);

  res.json(msg);
}
```

### User-Specific Updates

```typescript
async updateProfile(req: Request, res: Response) {
  const userId = req.user.id;
  const profile = await this.userService.update(userId, req.body);

  // Notify the user on all their devices
  this.socketService.emitToUser(userId, "profile-updated", profile);

  res.json(profile);
}
```

### Online Status

```typescript
async getOnlineUsers(req: Request, res: Response) {
  const users = this.socketService.getConnectedUsers();
  const onlineUserIds = users
    .filter(u => u.userId)
    .map(u => u.userId);

  res.json({ online: onlineUserIds });
}
```

## Troubleshooting

### Socket not connecting

- Check CORS configuration
- Verify client URL matches server
- Check firewall/network settings

### Events not received

- Ensure client is listening for the correct event name
- Verify user is authenticated if using `emitToUser`
- Check if user is in the room if using `emitToRoom`

### Multiple connections for same user

- This is normal if user has multiple tabs/devices
- Use `disconnectUser()` to disconnect all user sessions if needed
