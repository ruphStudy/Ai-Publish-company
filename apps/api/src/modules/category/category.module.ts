import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { BackgroundJobModule } from '../background-jobs/background-job.module';
import { SettingsModule } from '../settings/settings.module';
import { Category, CategorySchema } from './entities/category.entity';
import { Subcategory, SubcategorySchema } from './entities/subcategory.entity';
import { CategoryController } from './category.controller';
import { CategoryService } from './category.service';
import { CategoryRepository } from './category.repository';
import { CategoryDiscoveryService } from './category-discovery.service';
import { CategoryDiscoveryJobHandler } from './category-discovery-job.handler';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Category.name, schema: CategorySchema },
      { name: Subcategory.name, schema: SubcategorySchema },
    ]),
    SettingsModule,
    BackgroundJobModule,
  ],
  controllers: [CategoryController],
  providers: [CategoryService, CategoryRepository, CategoryDiscoveryService, CategoryDiscoveryJobHandler],
  exports: [CategoryService, CategoryRepository, CategoryDiscoveryService, MongooseModule],
})
export class CategoryModule {}
