import { Injectable } from '@nestjs/common';
import { bookPlanningConfig } from './config/book-planning.config';
import { bookGenerationReliabilityConfig } from './config/book-generation-reliability.config';
import { BookPlanningContext } from './book-planning.types';
import { GenerationRequestStage } from './entities/generation-request.entity';

@Injectable()
export class BookPlanningPromptBuilder {
  build(stage: GenerationRequestStage, context: BookPlanningContext, input: Record<string, unknown>): string {
    return [
      'Return valid JSON only. Do not include markdown or commentary.',
      `Prompt template: book-planning.${stage.toLowerCase()}.${bookPlanningConfig.promptVersion}.`,
      `Stage: ${stage}.`,
      `Book type profile: ${context.bookType}.`,
      `Book setup: ${this.boundedJson({
        title: context.bookTitle,
        language: context.language,
        lengthProfile: context.lengthProfile,
        targetAudience: context.targetAudience,
        writingStyle: context.writingStyle,
        additionalInstructions: context.additionalInstructions ?? null,
        categoryBreadcrumb: context.categoryBreadcrumb,
      })}.`,
      `Previous inputs: ${this.boundedJson(input)}.`,
      this.schema(stage),
    ].join('\n');
  }

  private boundedJson(value: unknown): string {
    const json = JSON.stringify(value);
    const max = bookGenerationReliabilityConfig.maxContextCharacters;
    if (!max || json.length <= max) return json;
    return JSON.stringify({ compacted: true, originalCharacters: json.length, excerpt: json.slice(0, max) });
  }

  private schema(stage: GenerationRequestStage): string {
    const schemas: Record<string, string> = {
      [GenerationRequestStage.RESEARCH]: '{"normalizedTopic":string,"primarySubject":string,"categoryContext":object,"targetReaderProblems":string[],"readerGoals":string[],"readerKnowledgeLevel":string,"keyThemes":string[],"importantConcepts":string[],"terminology":string[],"commonQuestions":string[],"commonMisconceptions":string[],"practicalUseCases":string[],"factualAreasRequiringCaution":string[],"suggestedAuthoritativeSourceTypes":string[],"contentOpportunities":string[],"contentGaps":string[],"exclusions":string[],"references":[{"title":string,"sourceType":string,"publisherOrOrganization":string|null,"url":string|null,"publicationDate":string|null,"relevanceSummary":string,"supportedClaimAreas":string[],"confidence":number,"verified":boolean}]}',
      [GenerationRequestStage.KNOWLEDGE_SYNTHESIS]: '{"coreKnowledgeSummary":string,"knowledgeDomains":string[],"items":[{"key":string,"type":string,"title":string,"summary":string,"detailedNotes":string,"sourceReferenceIds":string[],"confidence":number,"verificationStatus":string,"applicableChaptersOrThemes":string[]}],"questionsTheBookMustAnswer":string[],"claimVerificationRequirements":string[],"contradictionRisks":string[],"contentBoundaries":string[],"glossaryCandidates":string[],"referenceCandidates":string[]}',
      [GenerationRequestStage.BOOK_STRATEGY]: '{"originalTitle":string,"refinedTitle":string,"subtitle":string|null,"bookPromise":string,"readerTransformation":string,"primaryAudience":string,"secondaryAudience":string|null,"assumedReaderKnowledge":string,"uniquePositioning":string,"tone":string,"voice":string,"pointOfView":string,"complexityLevel":string,"practicalVersusTheoreticalBalance":string,"estimatedTotalWordCount":number,"estimatedChapterCount":number,"chapterWordCountRange":{"min":number,"max":number},"learningOrNarrativeProgression":string,"differentiationStrategy":string,"inclusionRules":string[],"exclusionRules":string[],"safetyOrSensitivityConsiderations":string[],"successCriteria":string[]}',
      [GenerationRequestStage.BOOK_BLUEPRINT]: '{"bookIdentity":object,"bookPromise":string,"openingStrategy":string,"progressionModel":string,"partStructure":array,"chapterSequenceStrategy":string,"teachingOrNarrativePattern":string,"exampleStrategy":string,"caseStudyStrategy":string,"summaryStrategy":string,"exerciseOrActionStepStrategy":string,"transitionStrategy":string,"conclusionStrategy":string,"frontMatterPlan":object,"backMatterPlan":object,"consistencyRules":string[],"terminologyRules":string[],"repetitionControlRules":string[],"writingConstraints":string[]}',
      [GenerationRequestStage.OUTLINE]: '{"nodes":[{"key":string,"parentKey":string|null,"level":number,"order":number,"title":string,"purpose":string,"summary":string,"targetWordCount":number,"knowledgeKeys":string[],"researchReferenceIds":string[],"dependencies":string[],"transitionIntent":string,"contentType":string,"requiredExamples":string[],"requiredWarningsOrDisclaimers":string[],"optional":boolean}],"totalPlannedWordCount":number}',
      [GenerationRequestStage.CHAPTER_PLANNING]: '{"chapters":[{"stableChapterKey":string,"chapterNumber":number,"partOrSectionNumber":number|null,"title":string,"purpose":string,"readerOutcome":string,"openingHook":string,"chapterThesis":string,"keyConcepts":string[],"requiredKnowledgeKeys":string[],"requiredSourceReferenceIds":string[],"detailedSectionPlan":array,"subsectionPlan":array,"examples":string[],"caseStudies":string[],"analogies":string[],"exercisesOrActionSteps":string[],"commonMistakes":string[],"misconceptionsToAddress":string[],"factualClaimsRequiringVerification":string[],"transitionFromPreviousChapter":string|null,"transitionToNextChapter":string|null,"summaryRequirements":string[],"targetWordCount":number,"minimumWordCount":number,"maximumWordCount":number,"toneInstructions":string,"styleInstructions":string,"prohibitedDuplicationTopics":string[],"generationStatus":"PLANNED"}]}',
    };
    return `Required JSON schema: ${schemas[stage] ?? '{}'}`;
  }
}
