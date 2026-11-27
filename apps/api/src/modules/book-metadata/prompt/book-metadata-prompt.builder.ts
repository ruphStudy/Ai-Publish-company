import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { BookMetadataPromptTemplateManager } from './book-metadata-prompt-template.manager';

@Injectable()
export class BookMetadataPromptBuilder {
  constructor(
    private readonly templateManager: BookMetadataPromptTemplateManager,
    private readonly registry: PromptRegistryService,
  ) {}

  build(
    project: Record<string, unknown>,
    blueprint: Record<string, unknown>,
    outline: Record<string, unknown>,
    contents: Record<string, unknown>[],
    instruction?: string,
  ): string {
    return this.registry.render('book-metadata.generate', {
      instructions: this.templateManager.getInstructions(),
      project: JSON.stringify({ projectCode: project.projectCode, title: project.title, language: project.language, targetMarket: project.targetMarket, targetAudience: project.targetAudience, tags: project.tags }),
      blueprint: JSON.stringify({ title: blueprint.title, subtitle: blueprint.subtitle, objective: blueprint.objective, usp: blueprint.usp, genre: blueprint.genre, niche: blueprint.niche, targetAudience: blueprint.targetAudience, language: blueprint.language, seoKeywords: blueprint.seoKeywords, primaryCategory: blueprint.primaryCategory, secondaryCategory: blueprint.secondaryCategory }),
      outline: JSON.stringify({ title: outline.title, outlineSummary: outline.outlineSummary, totalChapters: outline.totalChapters }),
      manuscript: JSON.stringify(contents.map((content) => ({ chapterNumber: content.chapterNumber, chapterTitle: content.chapterTitle, plainTextContent: content.plainTextContent }))),
      additionalInstruction: instruction,
    }, this.templateManager.getVersion()).prompt;
  }
}
