import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../core/ai/prompt-registry/prompt-registry.service';
import { bookFinalizationConfig } from './config/book-finalization.config';
import { GenerationRequestStage } from './entities/generation-request.entity';

@Injectable()
export class BookFinalizationPromptBuilder {
  constructor(private readonly registry: PromptRegistryService) {}

  build(stage: GenerationRequestStage, input: Record<string, unknown>) {
    return this.registry.render(`book-finalization.${stage.toLowerCase()}`, {
      promptVersion: bookFinalizationConfig.promptVersion,
      stage,
      input: JSON.stringify(input),
    }, bookFinalizationConfig.promptVersion).prompt;
  }
}
