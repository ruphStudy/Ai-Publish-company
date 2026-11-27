import { Injectable } from '@nestjs/common';
import { PromptRegistryService } from '../../core/ai/prompt-registry/prompt-registry.service';
import type { InsightGenerationContext } from './interfaces/ai-insights.interface';

@Injectable()
export class InsightPromptBuilder {
  constructor(private readonly registry: PromptRegistryService) {}

  build(context: InsightGenerationContext): { prompt: string; promptVersion: string } {
    const rendered = this.registry.render('ai-insights.advisory', {
      context: JSON.stringify({ ...context, analytics: context.analytics.slice(0, 5), opportunities: context.opportunities.slice(0, 10) }),
    });
    return { prompt: rendered.prompt, promptVersion: rendered.definition.version };
  }
}
