import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { chapterGeneratorConfig } from '../config/chapter-generator.config';

@Injectable()
export class ChapterPromptTemplateManager {
  constructor(private readonly registry: PromptRegistryService) {}

  getVersion(): string {
    return this.registry.getPrompt('chapter.blueprint.instructions', chapterGeneratorConfig.generation.promptVersion).version;
  }

  getInstructions(): string {
    return this.registry.render('chapter.blueprint.instructions', {}, chapterGeneratorConfig.generation.promptVersion).prompt;
  }
}
