import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { ChapterPromptTemplateManager } from './chapter-prompt-template.manager';

@Injectable()
export class ChapterPromptBuilder {
  constructor(
    private readonly templateManager: ChapterPromptTemplateManager,
    private readonly registry: PromptRegistryService,
  ) {}

  build(
    blueprint: Record<string, unknown>,
    outline: Record<string, unknown>,
    chapterOutline: Record<string, unknown>,
  ): string {
    return this.registry.render('chapter.blueprint.generate', {
      instructions: this.templateManager.getInstructions(),
      blueprint: JSON.stringify({
        projectId: blueprint.projectId, title: blueprint.title, objective: blueprint.objective, genre: blueprint.genre,
        niche: blueprint.niche, microNiche: blueprint.microNiche, targetAudience: blueprint.targetAudience,
        writingStyle: blueprint.writingStyle, tone: blueprint.tone, language: blueprint.language,
      }),
      outline: JSON.stringify({ outlineId: outline._id ?? outline.id, title: outline.title, outlineSummary: outline.outlineSummary }),
      chapterOutline: JSON.stringify(chapterOutline),
    }, this.templateManager.getVersion()).prompt;
  }
}
