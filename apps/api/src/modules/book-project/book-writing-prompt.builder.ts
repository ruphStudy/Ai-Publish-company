import { Injectable } from '@nestjs/common';
import { bookWritingConfig } from './config/book-writing.config';

@Injectable()
export class BookWritingPromptBuilder {
  chapter(input: Record<string, unknown>) {
    return [
      'Return valid JSON only. Do not include markdown fences.',
      `Prompt template: book-writing.chapter.${bookWritingConfig.promptVersion}.`,
      'Generate only the requested chapter, not the whole book.',
      `Context: ${JSON.stringify(input)}.`,
      'Required JSON schema: {"chapterKey":string,"chapterNumber":number,"title":string,"introduction":string,"body":string,"sections":[{"title":string,"content":string}],"examples":string[],"caseStudies":string[],"actionSteps":string[],"chapterSummary":string,"transitionToNextChapter":string,"estimatedWordCount":number,"actualWordCount":number}',
    ].join('\n');
  }

  review(input: Record<string, unknown>) {
    return [
      'Return valid JSON only. Do not include markdown fences.',
      `Prompt template: book-writing.self-review.${bookWritingConfig.promptVersion}.`,
      'Review the generated chapter for missing sections, duplicated paragraphs, repeated ideas, grammar, readability, tone consistency, objective completion, and markdown validity.',
      `Chapter review input: ${JSON.stringify(input)}.`,
      'Required JSON schema: {"passed":boolean,"recoverable":boolean,"issues":[{"category":string,"severity":string,"summary":string}],"recommendations":string[],"score":number}',
    ].join('\n');
  }
}
