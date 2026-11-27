import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { bookMetadataConfig } from '../config/book-metadata.config';

@Injectable()
export class BookMetadataPromptTemplateManager {
  constructor(private readonly registry: PromptRegistryService) {}

  getVersion(): string {
    return this.registry.getPrompt('book-metadata.instructions', bookMetadataConfig.generation.promptVersion).version;
  }

  getInstructions(): string {
    return this.registry.render('book-metadata.instructions', {}, bookMetadataConfig.generation.promptVersion).prompt;
  }
}
