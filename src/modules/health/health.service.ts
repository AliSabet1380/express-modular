import { prisma } from "@/core";

export class HealthService {
  public check() {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }

  public async getDetail() {
    const healthCheck = {
      status: "ok",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      services: {
        database: "unknown",
      },
    };

    try {
      // Check database connection
      await prisma.$queryRaw`SELECT 1`;
      healthCheck.services.database = "ok";
    } catch (error) {
      healthCheck.status = "degraded";
      healthCheck.services.database = "error";
    }

    const statusCode = healthCheck.status === "ok" ? 200 : 503;
    return {
      statusCode,
      healthCheck,
    };
  }
}
