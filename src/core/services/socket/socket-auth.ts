import { jwtVerify, type JWTPayload } from "jose";
import type { Socket } from "socket.io";

/**
 * Extended socket data with user information
 */
export interface SocketData {
  userId: string;
  role?: string;
  email?: string;
  [key: string]: any;
}

/**
 * JWT payload structure
 */
export interface TokenPayload extends JWTPayload {
  userId: string;
  role?: string;
  email?: string;
  [key: string]: any;
}

/**
 * Socket authentication configuration
 */
export interface SocketAuthConfig {
  /**
   * JWT secret key (from environment variable)
   */
  jwtSecret: string;

  /**
   * Enable authentication (default: true)
   */
  enabled?: boolean;

  /**
   * Custom token extractor
   */
  tokenExtractor?: (socket: Socket) => string | null;

  /**
   * Custom payload validator
   */
  payloadValidator?: (payload: TokenPayload) => boolean;
}

/**
 * Socket.IO authentication middleware
 */
export class SocketAuth {
  private config: Required<SocketAuthConfig>;

  constructor(config: SocketAuthConfig) {
    this.config = {
      enabled: true,
      tokenExtractor: this.defaultTokenExtractor,
      payloadValidator: this.defaultPayloadValidator,
      ...config,
    };

    if (!this.config.jwtSecret) {
      throw new Error(
        "JWT_SECRET is required for Socket.IO authentication. Set it in your environment variables."
      );
    }
  }

  /**
   * Default token extractor - gets token from handshake auth
   */
  private defaultTokenExtractor(socket: Socket): string | null {
    // Try auth.token first (recommended)
    if (socket.handshake.auth?.token) {
      return socket.handshake.auth.token;
    }

    // Try Authorization header as fallback
    const authHeader = socket.handshake.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      return authHeader.substring(7);
    }

    // Try query parameter as last resort (less secure)
    if (socket.handshake.query?.token) {
      return socket.handshake.query.token as string;
    }

    return null;
  }

  /**
   * Default payload validator - checks if userId exists
   */
  private defaultPayloadValidator(payload: TokenPayload): boolean {
    return !!payload.userId;
  }

  /**
   * Verify JWT token using jose
   */
  private async verifyToken(token: string): Promise<TokenPayload> {
    try {
      const secret = new TextEncoder().encode(this.config.jwtSecret);
      const { payload } = await jwtVerify(token, secret);

      return payload as TokenPayload;
    } catch (error) {
      throw new Error("توکن نامعتبر یا منقضی شده است.");
    }
  }

  /**
   * Create authentication middleware for Socket.IO
   */
  createMiddleware() {
    return async (socket: Socket, next: (err?: Error) => void) => {
      // Skip authentication if disabled
      if (!this.config.enabled) {
        return next();
      }

      try {
        // Extract token
        const token = this.config.tokenExtractor(socket);

        if (!token) {
          return next(
            new Error("احراز هویت الزامی است. لطفاً توکن خود را ارسال کنید.")
          );
        }

        // Verify token
        const payload = await this.verifyToken(token);

        // Validate payload
        if (!this.config.payloadValidator(payload)) {
          return next(new Error("اطلاعات توکن نامعتبر است."));
        }

        // Store user data in socket
        socket.data.userId = payload.userId;
        socket.data.role = payload.role;
        socket.data.email = payload.email;

        // Store any additional payload data
        Object.keys(payload).forEach((key) => {
          if (!["userId", "role", "email", "iat", "exp", "nbf"].includes(key)) {
            socket.data[key] = payload[key];
          }
        });

        console.log(
          `✓ Socket authenticated: ${socket.id} - User: ${payload.userId}`
        );

        next();
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "خطا در احراز هویت رخ داده است.";
        console.error(`✗ Socket authentication failed: ${socket.id}`, message);
        next(new Error(message));
      }
    };
  }

  /**
   * Middleware to check if socket is authenticated
   * Use this for individual event handlers
   */
  static requireAuth(
    handler: (socket: Socket, ...args: any[]) => void | Promise<void>
  ) {
    return async (socket: Socket, ...args: any[]) => {
      if (!socket.data.userId) {
        socket.emit("error", {
          message: "برای انجام این عملیات باید احراز هویت شوید.",
        });
        return;
      }

      return handler(socket, ...args);
    };
  }

  /**
   * Middleware to check user role
   */
  static requireRole(
    roles: string[],
    handler: (socket: Socket, ...args: any[]) => void | Promise<void>
  ) {
    return async (socket: Socket, ...args: any[]) => {
      if (!socket.data.userId) {
        socket.emit("error", {
          message: "برای انجام این عملیات باید احراز هویت شوید.",
        });
        return;
      }

      if (!socket.data.role || !roles.includes(socket.data.role)) {
        socket.emit("error", {
          message: "شما اجازه انجام این عملیات را ندارید.",
        });
        return;
      }

      return handler(socket, ...args);
    };
  }
}
