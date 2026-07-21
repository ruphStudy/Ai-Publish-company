import { Injectable } from '@nestjs/common';
import { bookFinalizationConfig } from './config/book-finalization.config';
import { GenerationRequestStage } from './entities/generation-request.entity';

@Injectable()
export class BookFinalizationPromptBuilder {
  build(stage: GenerationRequestStage, input: Record<string, unknown>) {
    return [
      'Return valid JSON only. Do not include markdown fences.',
      `Prompt template: book-finalization.${stage.toLowerCase()}.${bookFinalizationConfig.promptVersion}.`,
      `Stage: ${stage}.`,
      `Input: ${JSON.stringify(input)}.`,
      this.schema(stage),
    ].join('\n');
  }

  private schema(stage: GenerationRequestStage) {
    if ([GenerationRequestStage.CONSISTENCY_REVIEW, GenerationRequestStage.DUPLICATION_REVIEW, GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW].includes(stage)) {
      return 'Required JSON schema: {"findings":[{"findingKey":string,"type":string,"severity":string,"affectedChapterKeys":string[],"affectedSectionKeys":string[],"summary":string,"recommendedAction":string,"autoFixEligible":boolean,"status":string}],"corrections":[{"targetType":string,"targetKey":string,"reason":string,"revisedContent":string,"findingReferences":string[]}],"blockingIssueCount":number,"warningCount":number}';
    }
    if (stage === GenerationRequestStage.FRONT_MATTER_GENERATION) return 'Required JSON schema: {"items":[{"type":string,"order":number,"title":string,"content":string,"required":boolean,"status":string}]}';
    if (stage === GenerationRequestStage.BACK_MATTER_GENERATION) return 'Required JSON schema: {"items":[{"type":string,"order":number,"title":string,"content":string,"required":boolean,"status":string}],"glossary":[{"term":string,"definition":string,"sourceChapterKeys":string[],"order":number}]}';
    if (stage === GenerationRequestStage.LANGUAGE_AND_STYLE_PASS) return 'Required JSON schema: {"revisions":[{"targetType":string,"targetKey":string,"reason":string,"revisedContent":string,"findingReferences":string[]}],"status":string}';
    if (stage === GenerationRequestStage.FINAL_QUALITY_EVALUATION) return 'Required JSON schema: {"metrics":{"completeness":{"score":number,"status":string,"summary":string,"issueCount":number},"structure":{"score":number,"status":string,"summary":string,"issueCount":number},"coherence":{"score":number,"status":string,"summary":string,"issueCount":number},"readability":{"score":number,"status":string,"summary":string,"issueCount":number},"toneConsistency":{"score":number,"status":string,"summary":string,"issueCount":number},"audienceAlignment":{"score":number,"status":string,"summary":string,"issueCount":number},"chapterObjectiveCoverage":{"score":number,"status":string,"summary":string,"issueCount":number},"duplication":{"score":number,"status":string,"summary":string,"issueCount":number},"factualConfidence":{"score":number,"status":string,"summary":string,"issueCount":number},"terminologyConsistency":{"score":number,"status":string,"summary":string,"issueCount":number},"transitionQuality":{"score":number,"status":string,"summary":string,"issueCount":number},"frontMatterCompleteness":{"score":number,"status":string,"summary":string,"issueCount":number},"backMatterCompleteness":{"score":number,"status":string,"summary":string,"issueCount":number},"lengthCompliance":{"score":number,"status":string,"summary":string,"issueCount":number}},"blockingIssues":string[],"warnings":string[]}';
    return 'Required JSON schema: {"status":string,"summary":string}';
  }
}
