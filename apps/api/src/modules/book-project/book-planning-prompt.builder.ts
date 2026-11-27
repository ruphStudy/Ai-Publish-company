import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../core/ai/prompt-registry/prompt-registry.service';
import { bookPlanningConfig } from './config/book-planning.config';
import { bookGenerationReliabilityConfig } from './config/book-generation-reliability.config';
import { BookPlanningContext } from './book-planning.types';
import { GenerationRequestStage } from './entities/generation-request.entity';

@Injectable()
export class BookPlanningPromptBuilder {
  constructor(private readonly registry: PromptRegistryService) {}

  build(stage: GenerationRequestStage, context: BookPlanningContext, input: Record<string, unknown>): string {
    return this.registry.render(`book-planning.${stage.toLowerCase().replaceAll('_', '-')}`, {
      promptVersion: bookPlanningConfig.promptVersion,
      stage,
      bookType: context.bookType,
      bookSetup: this.boundedJson({
        title: context.bookTitle,
        language: context.language,
        lengthProfile: context.lengthProfile,
        targetAudience: context.targetAudience,
        writingStyle: context.writingStyle,
        additionalInstructions: context.additionalInstructions ?? null,
        categoryBreadcrumb: context.categoryBreadcrumb,
      }),
      previousInputs: this.boundedJson(input),
    }, bookPlanningConfig.promptVersion).prompt;
  }

  private boundedJson(value: unknown): string {
    const json = JSON.stringify(value);
    const max = bookGenerationReliabilityConfig.maxContextCharacters;
    if (!max || json.length <= max) return json;
    return JSON.stringify({ compacted: true, originalCharacters: json.length, excerpt: json.slice(0, max) });
  }

}
