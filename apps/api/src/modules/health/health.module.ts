import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { RedisHealthIndicator } from './indicators/redis.health';
import { CacheInfrastructureModule } from '../../infrastructure/cache/cache.module';
import { MongoLifecycleLoggerService } from './mongo-lifecycle-logger.service';

@Module({
  imports: [TerminusModule, CacheInfrastructureModule],
  controllers: [HealthController],
  providers: [HealthService, RedisHealthIndicator, MongoLifecycleLoggerService],
})
export class HealthModule {}
