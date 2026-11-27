import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { AIWritingPromptTemplateManager } from './ai-writing-prompt-template.manager';

@Injectable()
export class AIWritingPromptBuilder {
  constructor(
    private readonly templateManager: AIWritingPromptTemplateManager,
    private readonly registry: PromptRegistryService,
  ) {}

  buildChapterPrompt(
    blueprint: Record<string, unknown>,
    outline: Record<string, unknown>,
    chapter: Record<string, unknown>,
    instruction?: string,
  ): string {
    return this.registry.render('ai-writing.chapter', {
      instructions: this.templateManager.getChapterInstructions(),
      blueprint: JSON.stringify({ title: blueprint.title, objective: blueprint.objective, targetAudience: blueprint.targetAudience, language: blueprint.language, writingStyle: blueprint.writingStyle, tone: blueprint.tone, niche: blueprint.niche }),
      outline: JSON.stringify({ title: outline.title, outlineSummary: outline.outlineSummary }),
      chapter: JSON.stringify({ chapterNumber: chapter.chapterNumber, chapterTitle: chapter.chapterTitle, objective: chapter.objective, summary: chapter.summary, writingInstructions: chapter.writingInstructions, keyConcepts: chapter.keyConcepts, examples: chapter.examples, references: chapter.references, dependencies: chapter.dependencies, sections: chapter.sections }),
      additionalInstruction: instruction,
    }, this.templateManager.getVersion()).prompt;
  }

  buildSectionPrompt(
    content: Record<string, unknown>,
    section: Record<string, unknown>,
    instruction?: string,
  ): string {
    return this.registry.render('ai-writing.section', {
      instructions: this.templateManager.getSectionInstructions(),
      chapterContext: JSON.stringify({ chapterTitle: content.chapterTitle, generatedContent: content.generatedContent, metadata: content.metadata }),
      section: JSON.stringify(section),
      additionalInstruction: instruction,
    }, this.templateManager.getVersion()).prompt;
  }
}
