// Base Service Class
export { BaseService } from "@/core/base-service";

// Database
export { prisma } from "@/core/db";

// Middlewares
export { globalErrorHandler } from "@/core/middlewares/error/global-error-handler";
export { validate } from "@/core/middlewares/validate/request-validate";
export type {
  ValidateOptions,
  RequestHandlerValidate,
} from "@/core/middlewares/validate/request-validate-types";

// Services
export { socketService } from "@/core/services/socket/socket.service";

// Utils
export { catchAsync } from "@/core/utils/catch-async";
export { formatPrismaError } from "@/core/utils/errors/format-prisma-error";
export { AppError } from "@/core/utils/errors/app-error";
