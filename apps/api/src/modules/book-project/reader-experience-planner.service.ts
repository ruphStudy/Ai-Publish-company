import { Injectable } from '@nestjs/common';
import { PublishingProfileRegistry } from './publishing-profile.registry';
import { ContentBlockType as B, ReaderExperiencePlan } from './structured-content.types';

@Injectable()
export class ReaderExperiencePlannerService {
  constructor(private readonly profiles: PublishingProfileRegistry) {}

  plan(chapterPlan: Record<string, unknown>, planningContext: Record<string, unknown>): ReaderExperiencePlan {
    const setup = this.object(planningContext.bookSetup);
    const strategy = this.object(planningContext.strategy);
    const profile = this.profiles.get(chapterPlan.publishingProfile ?? planningContext.publishingProfile ?? setup.publishingProfile ?? setup.bookType ?? strategy.publishingProfile ?? strategy.bookType ?? JSON.stringify(planningContext.categoryHierarchy ?? ''));
    const instructional = this.isInstructional(chapterPlan);
    const hook = profile.storytellingIntensity >= 4 ? B.STORY : profile.key === 'technical' ? B.EXAMPLE : B.PARAGRAPH;
    const sequence = [hook, B.HEADING, B.PARAGRAPH, ...profile.requiredChapterElements];
    if (instructional && !sequence.includes(B.ACTION_PLAN)) sequence.splice(-1, 0, B.ACTION_PLAN);
    return {
      openingHookType: hook,
      orderedBlockSequence: this.collapse(sequence),
      storyPlacements: profile.storytellingIntensity >= 3 ? [0] : [],
      examples: [{ placement: Math.min(2, sequence.length - 1), purpose: 'Make the chapter concept concrete' }],
      visualIntents: profile.visualDensity >= 3 ? [{ placement: Math.max(2, sequence.length - 2), intent: 'Clarify the most complex relationship in the chapter' }] : [],
      reflectionOrExercisePlacement: sequence.findIndex((type) => type === B.REFLECTION || type === B.EXERCISE),
      chapterEnding: B.CHAPTER_SUMMARY,
      retentionElements: [B.KEY_TAKEAWAY, ...(instructional ? [B.EXERCISE] : [])],
      publishingProfile: profile.key,
    };
  }

  private isInstructional(plan: Record<string, unknown>) {
    return /learn|apply|understand|practice|implement|guide/i.test(String(plan.chapterObjective ?? plan.purpose ?? plan.summary ?? ''));
  }

  private collapse(items: B[]) {
    return items.filter((item, index) => index === 0 || item !== items[index - 1]);
  }

  private object(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }
}
