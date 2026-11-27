import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

@Injectable()
export class MongoLifecycleLoggerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MongoLifecycleLoggerService.name);
  private readonly connected = () => this.logger.log('MongoDB lifecycle event=connected');
  private readonly disconnected = () => this.logger.warn('MongoDB lifecycle event=disconnected');
  private readonly reconnected = () => this.logger.log('MongoDB lifecycle event=reconnected');
  private readonly close = () => this.logger.warn('MongoDB lifecycle event=closed');
  private readonly error = (error: Error) => this.logger.error(`MongoDB lifecycle event=error classification=${/pool cleared/i.test(error.message) ? 'POOL_CLEARED' : 'CONNECTION_ERROR'} error=${error.name}: ${error.message.slice(0, 300)}`);

  constructor(@InjectConnection() private readonly connection: Connection) {}

  onModuleInit() {
    this.connection.on('connected', this.connected);
    this.connection.on('disconnected', this.disconnected);
    this.connection.on('reconnected', this.reconnected);
    this.connection.on('close', this.close);
    this.connection.on('error', this.error);
  }

  onModuleDestroy() {
    this.connection.off('connected', this.connected);
    this.connection.off('disconnected', this.disconnected);
    this.connection.off('reconnected', this.reconnected);
    this.connection.off('close', this.close);
    this.connection.off('error', this.error);
  }
}
