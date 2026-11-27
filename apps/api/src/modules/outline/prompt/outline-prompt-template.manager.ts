import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { outlineConfig } from '../config/outline.config';

@Injectable()
export class OutlinePromptTemplateManager {
  constructor(private readonly registry: PromptRegistryService) {}

  getVersion(): string {
    return this.registry.getPrompt('outline.instructions', outlineConfig.generation.promptVersion).version;
  }

  getInstructions(): string {
    return this.registry.render('outline.instructions', {}, outlineConfig.generation.promptVersion).prompt;
  }
}
