import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { aiWritingConfig } from '../config/ai-writing.config';

@Injectable()
export class AIWritingPromptTemplateManager {
  constructor(private readonly registry: PromptRegistryService) {}

  getVersion(): string {
    return this.registry.getPrompt('ai-writing.chapter.instructions', aiWritingConfig.generation.promptVersion).version;
  }

  getChapterInstructions(): string {
    return this.registry.render('ai-writing.chapter.instructions', {}, aiWritingConfig.generation.promptVersion).prompt;
  }

  getSectionInstructions(): string {
    return this.registry.render('ai-writing.section.instructions', {}, aiWritingConfig.generation.promptVersion).prompt;
  }
}
