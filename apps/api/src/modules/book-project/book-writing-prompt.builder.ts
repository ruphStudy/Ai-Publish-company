import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../core/ai/prompt-registry/prompt-registry.service';
import { bookWritingConfig } from './config/book-writing.config';

@Injectable()
export class BookWritingPromptBuilder {
  constructor(private readonly registry: PromptRegistryService) {}

  chapter(input: Record<string, unknown>) {
    return this.registry.render('book-writing.chapter', { promptVersion: bookWritingConfig.promptVersion, input: JSON.stringify(input) }, bookWritingConfig.promptVersion).prompt;
  }

  review(input: Record<string, unknown>) {
    return this.registry.render('book-writing.self-review', { promptVersion: bookWritingConfig.promptVersion, input: JSON.stringify(input) }, bookWritingConfig.promptVersion).prompt;
  }

  correction(input: { validationError: string; publishingProfile: unknown; readerExperiencePlan: unknown; invalidOutput: unknown }) {
    return this.registry.render('book-writing.chapter-correction', {
      validationError: input.validationError,
      publishingProfile: input.publishingProfile,
      readerExperiencePlan: input.readerExperiencePlan,
      invalidOutput: input.invalidOutput,
    }).prompt;
  }
}
