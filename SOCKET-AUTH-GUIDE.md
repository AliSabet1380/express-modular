# Socket.IO Authentication Guide

## ✅ What's Implemented

JWT-based authentication for Socket.IO using **jose** library with:

- ✅ Token verification on connection
- ✅ Auto-population of user data
- ✅ Auto-join user rooms
- ✅ Event-level authorization
- ✅ Role-based access control
- ✅ Flexible configuration
- ✅ Persian error messages

---

## 🔧 Setup

### 1. Add JWT_SECRET to Environment

```bash
# .env
JWT_SECRET=your-super-secret-key-here
CLIENT_URL=http://localhost:3000
```

### 2. Server is Already Configured

```typescript
// src/server.ts (already done)
SocketService.getInstance().initialize(httpServer, {
  jwtSecret: process.env.JWT_SECRET,
  enabled: true, // Set to false to disable auth
});
```

---

## 📱 Client-Side Usage

### React/Vue/Angular Example

```typescript
import { io } from "socket.io-client";

// Get JWT token from your auth system
const token = localStorage.getItem("token"); // or from your auth context

// Connect with authentication
const socket = io("http://localhost:4000", {
  auth: {
    token: token, // ✅ Recommended way
  },
});

// Handle connection
socket.on("connect", () => {
  console.log("✅ Connected and authenticated!");
});

// Handle authentication errors
socket.on("connect_error", (error) => {
  console.error("❌ Connection failed:", error.message);
  // "احراز هویت الزامی است. لطفاً توکن خود را ارسال کنید."
  // "توکن نامعتبر یا منقضی شده است."
});

// Listen for events
socket.on("notification", (data) => {
  console.log("New notification:", data);
});

// Emit events (user is already authenticated)
socket.emit("send-message", { text: "Hello!" });
```

### Alternative: Authorization Header

```typescript
const socket = io("http://localhost:4000", {
  extraHeaders: {
    Authorization: `Bearer ${token}`,
  },
});
```

### Alternative: Query Parameter (Less Secure)

```typescript
const socket = io("http://localhost:4000", {
  query: {
    token: token,
  },
});
```

---

## 🎯 Server-Side Usage

### Access Authenticated User in Event Handlers

```typescript
// src/modules/chat/chat.socket.ts
import { SocketService } from "@/core/services/socket/socket.service";

export function setupChatHandlers() {
  const io = SocketService.getInstance().getIO();

  io.on("connection", (socket) => {
    // ✅ User is already authenticated
    const userId = socket.data.userId;
    const userRole = socket.data.role;
    const userEmail = socket.data.email;

    console.log(`User ${userId} connected`);

    // Handle send message
    socket.on("send-message", async (data) => {
      // ✅ userId is verified and safe to use
      const message = await saveMessage({
        userId: socket.data.userId, // From JWT, not from client!
        text: data.text,
      });

      // Broadcast to room
      io.to(data.roomId).emit("new-message", message);
    });
  });
}
```

### Using Auth Middleware for Specific Events

```typescript
import { SocketAuth } from "@/core/services/socket/socket.service";

io.on("connection", (socket) => {
  // Require authentication for this event
  socket.on(
    "admin-action",
    SocketAuth.requireAuth(async (socket, data) => {
      // This only runs if user is authenticated
      console.log("Authenticated user:", socket.data.userId);
    })
  );

  // Require specific role
  socket.on(
    "delete-user",
    SocketAuth.requireRole(["admin", "moderator"], async (socket, data) => {
      // This only runs if user has admin or moderator role
      console.log("Admin action by:", socket.data.userId);
    })
  );
});
```

---

## 🔐 JWT Token Structure

Your JWT token should include:

```typescript
{
  userId: "user-123",      // Required
  role: "admin",           // Optional
  email: "user@example.com", // Optional
  // ... any other claims
  iat: 1234567890,
  exp: 1234567890
}
```

### Creating Tokens (Example with jose)

```typescript
import { SignJWT } from "jose";

async function createToken(userId: string, role: string) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);

  const token = await new SignJWT({
    userId,
    role,
    email: "user@example.com",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(secret);

  return token;
}
```

---

## 🎨 Advanced Configuration

### Custom Token Extractor

```typescript
SocketService.getInstance().initialize(httpServer, {
  jwtSecret: process.env.JWT_SECRET,
  tokenExtractor: (socket) => {
    // Custom logic to extract token
    return socket.handshake.headers["x-custom-token"];
  },
});
```

### Custom Payload Validator

```typescript
SocketService.getInstance().initialize(httpServer, {
  jwtSecret: process.env.JWT_SECRET,
  payloadValidator: (payload) => {
    // Custom validation logic
    return payload.userId && payload.role === "premium";
  },
});
```

### Disable Authentication

```typescript
// For development or public sockets
SocketService.getInstance().initialize(httpServer, {
  jwtSecret: process.env.JWT_SECRET,
  enabled: false, // ⚠️ Disables authentication
});
```

---

## 🚀 Complete Example

### Backend: Chat Module

```typescript
// src/modules/chat/chat.socket.ts
import {
  SocketService,
  SocketAuth,
} from "@/core/services/socket/socket.service";
import { prisma } from "@/core";

export function setupChatSocket() {
  const io = SocketService.getInstance().getIO();

  io.on("connection", (socket) => {
    const userId = socket.data.userId;
    console.log(`User ${userId} connected to chat`);

    // Join chat room
    socket.on(
      "join-chat",
      SocketAuth.requireAuth(async (socket, roomId: string) => {
        // Verify user has access to room
        const member = await prisma.chatMember.findFirst({
          where: {
            userId: socket.data.userId,
            roomId: roomId,
          },
        });

        if (!member) {
          socket.emit("error", { message: "شما عضو این اتاق نیستید." });
          return;
        }

        socket.join(`chat:${roomId}`);
        socket.emit("joined-chat", { roomId });
      })
    );

    // Send message
    socket.on(
      "send-message",
      SocketAuth.requireAuth(async (socket, data) => {
        const message = await prisma.message.create({
          data: {
            text: data.text,
            userId: socket.data.userId, // ✅ From JWT
            roomId: data.roomId,
          },
          include: {
            user: {
              select: { id: true, name: true, avatar: true },
            },
          },
        });

        // Broadcast to room
        io.to(`chat:${data.roomId}`).emit("new-message", message);
      })
    );

    // Admin: Delete message
    socket.on(
      "delete-message",
      SocketAuth.requireRole(
        ["admin", "moderator"],
        async (socket, messageId) => {
          await prisma.message.delete({
            where: { id: messageId },
          });

          socket.emit("message-deleted", { messageId });
        }
      )
    );
  });
}
```

### Frontend: React Hook

```typescript
// useSocket.ts
import { useEffect, useState } from "react";
import { io, Socket } from "socket.io-client";
import { useAuth } from "./useAuth"; // Your auth hook

export function useSocket() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const { token } = useAuth();

  useEffect(() => {
    if (!token) return;

    const newSocket = io("http://localhost:4000", {
      auth: { token },
    });

    newSocket.on("connect", () => {
      console.log("✅ Connected");
    });

    newSocket.on("connect_error", (error) => {
      console.error("❌ Connection error:", error.message);
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, [token]);

  return socket;
}

// ChatComponent.tsx
function ChatComponent() {
  const socket = useSocket();

  useEffect(() => {
    if (!socket) return;

    socket.emit("join-chat", "room-123");

    socket.on("new-message", (message) => {
      console.log("New message:", message);
    });

    return () => {
      socket.off("new-message");
    };
  }, [socket]);

  const sendMessage = (text: string) => {
    socket?.emit("send-message", { text, roomId: "room-123" });
  };

  return <div>...</div>;
}
```

---

## 🧪 Testing

### Test 1: Valid Token

```bash
# Install wscat
npm install -g wscat

# Connect with valid token
wscat -c "ws://localhost:4000" -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### Test 2: Invalid Token

```bash
# Should fail with error
wscat -c "ws://localhost:4000" -H "Authorization: Bearer invalid-token"
# Error: "توکن نامعتبر یا منقضی شده است."
```

### Test 3: No Token

```bash
# Should fail with error
wscat -c "ws://localhost:4000"
# Error: "احراز هویت الزامی است. لطفاً توکن خود را ارسال کنید."
```

---

## 🔍 Debugging

### Check Socket Data

```typescript
io.on("connection", (socket) => {
  console.log("Socket data:", socket.data);
  // {
  //   userId: 'user-123',
  //   role: 'admin',
  //   email: 'user@example.com'
  // }
});
```

### Log Authentication Events

```typescript
// Already logged automatically:
// "✓ Socket authenticated: abc123 - User: user-123"
// "✗ Socket authentication failed: abc123 توکن نامعتبر یا منقضی شده است."
```

---

## ⚠️ Security Best Practices

### ✅ DO:

1. **Always use HTTPS in production**
2. **Set short token expiration** (1-24 hours)
3. **Validate user permissions** in event handlers
4. **Use socket.data.userId** (from JWT), never trust client data
5. **Implement rate limiting** for events

```typescript
// ✅ Good - Use verified userId
socket.on("send-message", async (socket, data) => {
  const userId = socket.data.userId; // From JWT
  await saveMessage({ userId, text: data.text });
});
```

### ❌ DON'T:

1. **Don't trust client-provided userId**
2. **Don't use query params for tokens** (visible in logs)
3. **Don't disable auth in production**
4. **Don't expose JWT_SECRET**

```typescript
// ❌ Bad - Client can fake userId
socket.on("send-message", async (socket, data) => {
  const userId = data.userId; // ⚠️ Can be faked!
  await saveMessage({ userId, text: data.text });
});
```

---

## 📊 Error Messages

| Error                                                  | Meaning                         |
| ------------------------------------------------------ | ------------------------------- |
| `احراز هویت الزامی است. لطفاً توکن خود را ارسال کنید.` | No token provided               |
| `توکن نامعتبر یا منقضی شده است.`                       | Invalid or expired token        |
| `اطلاعات توکن نامعتبر است.`                            | Token payload validation failed |
| `برای انجام این عملیات باید احراز هویت شوید.`          | Event requires authentication   |
| `شما اجازه انجام این عملیات را ندارید.`                | Insufficient role permissions   |

---

## ✅ Summary

- ✅ **Automatic authentication** on connection
- ✅ **JWT verification** using jose
- ✅ **User data** auto-populated in socket.data
- ✅ **Auto-join** user rooms
- ✅ **Event-level** authorization
- ✅ **Role-based** access control
- ✅ **Flexible** configuration
- ✅ **Secure** by default

**Result:** Your Socket.IO connections are now fully authenticated and secure!
