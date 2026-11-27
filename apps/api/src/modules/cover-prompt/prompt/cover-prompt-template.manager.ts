import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { coverPromptConfig } from '../config/cover-prompt.config';

@Injectable()
export class CoverPromptTemplateManager {
  constructor(private readonly registry: PromptRegistryService) {}

  getVersion(): string {
    return this.registry.getPrompt('cover.front', coverPromptConfig.promptVersion).version;
  }

  getNegativePrompt(): string {
    return this.registry.render('cover.negative', {}, coverPromptConfig.promptVersion).prompt;
  }
}
