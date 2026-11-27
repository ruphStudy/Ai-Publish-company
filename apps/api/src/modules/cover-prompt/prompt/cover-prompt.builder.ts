import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../../core/ai/prompt-registry/prompt-registry.service';
import { CoverPromptTemplateManager } from './cover-prompt-template.manager';

@Injectable()
export class CoverPromptBuilder {
  constructor(
    private readonly templateManager: CoverPromptTemplateManager,
    private readonly registry: PromptRegistryService,
  ) {}

  buildFrontPrompt(style: Record<string, unknown>): string {
    return this.registry.render('cover.front', {
      ...style,
      subtitleClause: style.subtitle ? `subtitle "${style.subtitle}",` : '',
      colorPalette: (style.colorPalette as string[]).join(', '),
    }, this.templateManager.getVersion()).prompt;
  }

  buildBackPrompt(style: Record<string, unknown>): string {
    return this.registry.render('cover.back', { ...style, colorPalette: (style.colorPalette as string[]).join(', ') }, this.templateManager.getVersion()).prompt;
  }

  buildSpinePrompt(style: Record<string, unknown>): string {
    return this.registry.render('cover.spine', { ...style, colorPalette: (style.colorPalette as string[]).join(', ') }, this.templateManager.getVersion()).prompt;
  }

  buildWrapPrompt(
    frontPrompt: string,
    backPrompt: string,
    spinePrompt: string,
  ): string {
    return this.registry.render('cover.wrap', { frontPrompt, backPrompt, spinePrompt }, this.templateManager.getVersion()).prompt;
  }

  buildThumbnailPrompt(style: Record<string, unknown>): string {
    return this.registry.render('cover.thumbnail', style, this.templateManager.getVersion()).prompt;
  }

  getNegativePrompt(): string {
    return this.templateManager.getNegativePrompt();
  }

  buildProviderPrompt(provider: string, frontPrompt: string): string {
    return this.registry.render(`cover.provider.${provider}`, { frontPrompt }, this.templateManager.getVersion()).prompt;
  }
}
