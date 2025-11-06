import { catchAsync } from "@/core";

import { HealthService } from "@/modules/health/health.service";

class HealthController {
  healthService: HealthService;
  constructor() {
    this.healthService = new HealthService();
  }

  check = catchAsync(async (req, res, next) => {
    const details = this.healthService.check();

    res.status(details.status === "ok" ? 200 : 503).json(details);
  });

  getDetail = catchAsync(async (req, res, next) => {
    const details = await this.healthService.getDetail();

    res.status(details.healthCheck.status === "ok" ? 200 : 503).json(details);
  });
}

export const healthController = new HealthController();
