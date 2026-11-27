import { PromptCategory, PromptDefinition, PromptStatus, PromptVariableDefinition } from './prompt-registry.types';

const CREATED_DATE = '2026-08-02T00:00:00.000Z';
const JSON_ONLY_RULES = ['Return only the requested format.', 'Follow the declared output schema.', 'Do not add unsupported claims.'];
const APC_PROMPT_DOCS = ['APC-A-001', 'APC-Q-001', 'APC-Q-002', 'APC-Q-003'];

const variable = (name: string, description = name, required = true, defaultValue?: string): PromptVariableDefinition => ({ name, description, required, ...(defaultValue !== undefined ? { defaultValue } : {}) });
const objectSchema = (properties: Record<string, unknown> = {}): Record<string, unknown> => ({ type: 'object', properties, additionalProperties: true });
const OUTLINE_CONTRACT = `{
  "title": "string",
  "subtitle": "string",
  "outlineSummary": "string",
  "confidenceScore": 0,
  "chapters": [{"partNumber":1,"partTitle":"string","chapterNumber":1,"chapterTitle":"string","objective":"string","summary":"string","estimatedWordCount":1000,"keyTopics":["string"],"learningOutcomes":["string"],"writingInstructions":"string","references":["string"]}]
}`;
const CHAPTER_BLUEPRINT_CONTRACT = `{
  "chapterTitle":"string","objective":"string","summary":"string","introduction":"string","conclusion":"string","estimatedWordCount":1000,"writingInstructions":"string","keyConcepts":["string"],"examples":["string"],"references":["string"],"dependencies":[1],"confidenceScore":0,
  "sections":[{"sectionNumber":"1.1","title":"string","objective":"string","summary":"string","estimatedWordCount":500,"writingInstructions":"string","order":1,"subsections":[{"sectionNumber":"1.1.1","title":"string","objective":"string","summary":"string","estimatedWordCount":250,"writingInstructions":"string","order":1}]}]
}`;
const METADATA_CONTRACT = `{
  "title":"string","subtitle":"string","shortDescription":"string","longDescription":"string","seoDescription":"string","amazonDescription":"string","googleDescription":"string","draft2digitalDescription":"string","keywords":["string"],"backendKeywords":["string"],"bisacCategories":["string"],"amazonCategories":["string"],"googleCategories":["string"],"language":"string","readingLevel":"string","ageGroup":"string","edition":"string","authorName":"string","authorBiography":"string","publisherName":"string","copyrightText":"string","isbn":"string","confidenceScore":0,"publishingRecommendations":["string"]
}`;
const CATEGORY_DISCOVERY_CONTRACT = '{"categories":[{"name":"string","description":"string","rank":1,"trendScore":0-100,"demandScore":0-100,"competitionScore":0-100,"opportunityScore":0-100,"confidence":0-100,"source":"brief provenance"}]}';

function define(input: Pick<PromptDefinition, 'promptId' | 'name' | 'category' | 'description' | 'promptTemplate' | 'variables'> & Partial<PromptDefinition>): PromptDefinition {
  return {
    version: 'v1',
    status: PromptStatus.ACTIVE,
    supportedAiProviders: ['openai', 'mock'],
    supportedModels: ['*'],
    owner: 'APC Editorial Engineering',
    createdDate: CREATED_DATE,
    updatedDate: CREATED_DATE,
    tags: [],
    expectedOutputSchema: objectSchema(),
    temperature: 0.2,
    maxTokens: 16_000,
    topP: 1,
    frequencyPenalty: 0,
    presencePenalty: 0,
    qualityRules: JSON_ONLY_RULES,
    relatedApcDocuments: APC_PROMPT_DOCS,
    ...input,
  };
}

const planningDefinitions = ([
  {
    stage: 'research', category: PromptCategory.RESEARCH, name: 'Book Research', schema: '{"normalizedTopic":string,"primarySubject":string,"categoryContext":object,"targetReaderProblems":string[],"readerGoals":string[],"readerKnowledgeLevel":string,"keyThemes":string[],"importantConcepts":string[],"terminology":string[],"commonQuestions":string[],"commonMisconceptions":string[],"practicalUseCases":string[],"factualAreasRequiringCaution":string[],"suggestedAuthoritativeSourceTypes":string[],"contentOpportunities":string[],"contentGaps":string[],"exclusions":string[],"references":[{"title":string,"sourceType":string,"publisherOrOrganization":string|null,"url":string|null,"publicationDate":string|null,"relevanceSummary":string,"supportedClaimAreas":string[],"confidence":number,"verified":boolean}]}' },
  { stage: 'knowledge_synthesis', category: PromptCategory.RESEARCH, name: 'Knowledge Synthesis', schema: '{"coreKnowledgeSummary":string,"knowledgeDomains":string[],"items":[{"key":string,"type":string,"title":string,"summary":string,"detailedNotes":string,"sourceReferenceIds":string[],"confidence":number,"verificationStatus":string,"applicableChaptersOrThemes":string[]}],"questionsTheBookMustAnswer":string[],"claimVerificationRequirements":string[],"contradictionRisks":string[],"contentBoundaries":string[],"glossaryCandidates":string[],"referenceCandidates":string[]}' },
  { stage: 'book_strategy', category: PromptCategory.BOOK_PLANNING, name: 'Book Strategy', schema: '{"originalTitle":string,"refinedTitle":string,"subtitle":string|null,"bookPromise":string,"readerTransformation":string,"primaryAudience":string,"secondaryAudience":string|null,"assumedReaderKnowledge":string,"uniquePositioning":string,"tone":string,"voice":string,"pointOfView":string,"complexityLevel":string,"practicalVersusTheoreticalBalance":string,"estimatedTotalWordCount":number,"estimatedChapterCount":number,"chapterWordCountRange":{"min":number,"max":number},"learningOrNarrativeProgression":string,"differentiationStrategy":string,"inclusionRules":string[],"exclusionRules":string[],"safetyOrSensitivityConsiderations":string[],"successCriteria":string[]}' },
  { stage: 'book_blueprint', category: PromptCategory.BOOK_PLANNING, name: 'Book Blueprint', schema: '{"bookIdentity":object,"bookPromise":string,"openingStrategy":string,"progressionModel":string,"partStructure":array,"chapterSequenceStrategy":string,"teachingOrNarrativePattern":string,"exampleStrategy":string,"caseStudyStrategy":string,"summaryStrategy":string,"exerciseOrActionStepStrategy":string,"transitionStrategy":string,"conclusionStrategy":string,"frontMatterPlan":object,"backMatterPlan":object,"consistencyRules":string[],"terminologyRules":string[],"repetitionControlRules":string[],"writingConstraints":string[]}' },
  { stage: 'outline', category: PromptCategory.OUTLINE, name: 'Canonical Book Outline', schema: '{"nodes":[{"key":string,"parentKey":string|null,"level":number,"order":number,"title":string,"purpose":string,"summary":string,"targetWordCount":number,"knowledgeKeys":string[],"researchReferenceIds":string[],"dependencies":string[],"transitionIntent":string,"contentType":string,"requiredExamples":string[],"requiredWarningsOrDisclaimers":string[],"optional":boolean}],"totalPlannedWordCount":number}' },
  { stage: 'chapter_planning', category: PromptCategory.CHAPTER_PLANNING, name: 'Canonical Chapter Planning', schema: '{"chapters":[{"stableChapterKey":string,"chapterNumber":number,"partOrSectionNumber":number|null,"title":string,"purpose":string,"readerOutcome":string,"openingHook":string,"chapterThesis":string,"keyConcepts":string[],"requiredKnowledgeKeys":string[],"requiredSourceReferenceIds":string[],"detailedSectionPlan":array,"subsectionPlan":array,"examples":string[],"caseStudies":string[],"analogies":string[],"exercisesOrActionSteps":string[],"commonMistakes":string[],"misconceptionsToAddress":string[],"factualClaimsRequiringVerification":string[],"transitionFromPreviousChapter":string|null,"transitionToNextChapter":string|null,"summaryRequirements":string[],"targetWordCount":number,"minimumWordCount":number,"maximumWordCount":number,"toneInstructions":string,"styleInstructions":string,"prohibitedDuplicationTopics":string[],"readerExperiencePlan":{"openingHookType":string,"orderedBlockSequence":string[],"storyPlacements":number[],"examples":array,"visualIntents":array,"reflectionOrExercisePlacement":number|null,"chapterEnding":string,"retentionElements":string[]},"generationStatus":"PLANNED"}]}' },
] satisfies Array<{ stage: string; category: PromptCategory; name: string; schema: string }>).map((item) => define({
  promptId: `book-planning.${item.stage.replaceAll('_', '-')}`,
  name: item.name,
  category: item.category,
  description: `${item.name} structured generation prompt.`,
  tags: ['book-generation', 'planning', item.stage],
  promptTemplate: `Return valid JSON only. Do not include markdown or commentary.\nPrompt template: book-planning.${item.stage}.{{promptVersion}}.\nStage: {{stage}}.\nBook type profile: {{bookType}}.\nBook setup: {{bookSetup}}.\nPrevious inputs: {{previousInputs}}.\nRequired JSON schema: ${item.schema}`,
  variables: [variable('promptVersion'), variable('stage'), variable('bookType'), variable('bookSetup'), variable('previousInputs')],
  expectedOutputSchema: objectSchema(),
}));

const finalizationSchemas = {
  consistency_review: '{"findings":[{"findingKey":string,"type":string,"severity":string,"affectedChapterKeys":string[],"affectedSectionKeys":string[],"summary":string,"recommendedAction":string,"autoFixEligible":boolean,"status":string}],"corrections":[{"targetType":string,"targetKey":string,"reason":string,"revisedContent":string,"findingReferences":string[]}],"blockingIssueCount":number,"warningCount":number}',
  duplication_review: '{"findings":[{"findingKey":string,"type":string,"severity":string,"affectedChapterKeys":string[],"affectedSectionKeys":string[],"summary":string,"recommendedAction":string,"autoFixEligible":boolean,"status":string}],"corrections":[{"targetType":string,"targetKey":string,"reason":string,"revisedContent":string,"findingReferences":string[]}],"blockingIssueCount":number,"warningCount":number}',
  factual_confidence_review: '{"findings":[{"findingKey":string,"type":string,"severity":string,"affectedChapterKeys":string[],"affectedSectionKeys":string[],"summary":string,"recommendedAction":string,"autoFixEligible":boolean,"status":string}],"corrections":[{"targetType":string,"targetKey":string,"reason":string,"revisedContent":string,"findingReferences":string[]}],"blockingIssueCount":number,"warningCount":number}',
  front_matter_generation: '{"items":[{"type":string,"order":number,"title":string,"content":string,"required":boolean,"status":string}]}',
  back_matter_generation: '{"items":[{"type":string,"order":number,"title":string,"content":string,"required":boolean,"status":string}],"glossary":[{"term":string,"definition":string,"sourceChapterKeys":string[],"order":number}]}',
  language_and_style_pass: '{"revisions":[{"targetType":string,"targetKey":string,"reason":string,"revisedContent":string,"findingReferences":string[]}],"status":string}',
  final_quality_evaluation: '{"metrics":{"completeness":{"score":number,"status":string,"summary":string,"issueCount":number},"structure":{"score":number,"status":string,"summary":string,"issueCount":number},"coherence":{"score":number,"status":string,"summary":string,"issueCount":number},"readability":{"score":number,"status":string,"summary":string,"issueCount":number},"toneConsistency":{"score":number,"status":string,"summary":string,"issueCount":number},"audienceAlignment":{"score":number,"status":string,"summary":string,"issueCount":number},"chapterObjectiveCoverage":{"score":number,"status":string,"summary":string,"issueCount":number},"duplication":{"score":number,"status":string,"summary":string,"issueCount":number},"factualConfidence":{"score":number,"status":string,"summary":string,"issueCount":number},"terminologyConsistency":{"score":number,"status":string,"summary":string,"issueCount":number},"transitionQuality":{"score":number,"status":string,"summary":string,"issueCount":number},"frontMatterCompleteness":{"score":number,"status":string,"summary":string,"issueCount":number},"backMatterCompleteness":{"score":number,"status":string,"summary":string,"issueCount":number},"lengthCompliance":{"score":number,"status":string,"summary":string,"issueCount":number}},"blockingIssues":string[],"warnings":string[]}',
} as const;

const finalizationDefinitions = Object.entries(finalizationSchemas).map(([stage, schema]) => define({
    promptId: `book-finalization.${stage}`,
  name: `Book Finalization ${stage.replaceAll('_', ' ')}`,
  category: stage === 'final_quality_evaluation' ? PromptCategory.QUALITY : PromptCategory.EDITORIAL,
  description: `Structured ${stage.replaceAll('_', ' ')} prompt for whole-book finalization.`,
  tags: ['book-generation', 'finalization', stage],
  promptTemplate: `Return valid JSON only. Do not include markdown fences.\nPrompt template: book-finalization.${stage}.{{promptVersion}}.\nStage: {{stage}}.\nInput: {{input}}.\nRequired JSON schema: ${schema}`,
  variables: [variable('promptVersion'), variable('stage'), variable('input')],
}));

export const PROMPT_DEFINITIONS: readonly PromptDefinition[] = [
  ...planningDefinitions,
  define({
    promptId: 'book-writing.chapter', name: 'Canonical Chapter Writing', category: PromptCategory.CHAPTER_WRITING,
    description: 'Generates one complete chapter from its persisted plan and continuity context.', tags: ['book-generation', 'chapter', 'writing'],
    promptTemplate: 'Return one valid JSON object only. Do not return markdown fences or a plain-markdown chapter.\nPrompt template: book-writing.chapter.{{promptVersion}}.\nGenerate only the requested chapter, not the whole book. Follow the supplied publishingProfile and readerExperiencePlan.\nEach content block type must be one of: paragraph, heading, story, quote, key_takeaway, tip, warning, example, case_study, checklist, action_plan, framework, exercise, reflection, faq, comparison, tool_recommendation, resource, cross_reference, expert_profile, chapter_summary, visual_placeholder.\nUse type-specific block fields: content is required only for paragraph, story, key_takeaway, tip, warning, and example; checklist uses items; action_plan uses steps/items; framework uses steps/components; quote uses quoteText; reflection uses prompts/questions; visual_placeholder uses visualIntent/description. Do not add empty content merely to satisfy another block type.\nContext: {{input}}.\nRequired JSON schema: {"chapterKey":string,"chapterNumber":number,"title":string,"contentBlocks":[{"id":string,"type":string,"title":string|null,"content":string|null,"metadata":object,"order":number,"purpose":string,"audienceLevel":"beginner|intermediate|advanced|all","visualIntent":string|null,"sourceReferences":string[],"qualityScore":number|null,"quoteText":string|null,"items":array,"steps":array,"components":array,"questions":array,"prompts":array,"rows":array,"options":array,"summaryItems":array}],"chapterSummary":string,"transitionToNextChapter":string,"estimatedWordCount":number,"actualWordCount":number,"keyFactsIntroduced":string[],"terminologyIntroduced":string[],"unresolvedThreads":string[],"entitiesOrExamplesRequiringConsistency":string[]}',
    variables: [variable('promptVersion'), variable('input')],
  }),
  define({
    promptId: 'book-writing.self-review', name: 'Chapter Self Review', category: PromptCategory.QUALITY,
    description: 'Reviews a generated chapter before durable approval.', tags: ['book-generation', 'chapter', 'review'],
    promptTemplate: 'Return valid JSON only. Do not include markdown fences.\nPrompt template: book-writing.self-review.{{promptVersion}}.\nReview the structured chapter blocks for missing elements, duplicated paragraphs, repeated ideas or block sequences, grammar, readability, tone consistency, objective completion, paragraph density, opening-hook quality, practical takeaways, chapter ending, and supported rich-text validity.\nDecision must be exactly ACCEPT, REVISE, REGENERATE, or FAIL. ACCEPT means publishable at the configured quality threshold. REVISE means targeted corrections can resolve the feedback. REGENERATE means the chapter requires a fresh generation. FAIL means review cannot produce a safe actionable outcome.\nChapter review input: {{input}}.\nRequired JSON schema: {"decision":"ACCEPT|REVISE|REGENERATE|FAIL","score":number|null,"issues":[{"category":string,"severity":string,"summary":string}],"recommendations":string[]}',
    variables: [variable('promptVersion'), variable('input')],
  }),
  define({
    promptId: 'book-writing.chapter-correction', name: 'Structured Chapter Output Correction', category: PromptCategory.CHAPTER_WRITING,
    description: 'Corrects an invalid structured chapter response without changing its substantive chapter intent.', tags: ['book-generation', 'chapter', 'validation', 'correction'],
    promptTemplate: 'Return one corrected JSON object only. Do not include markdown fences or commentary. Preserve factual meaning and chapter intent.\nValidation error: {{validationError}}.\nPublishing profile: {{publishingProfile}}.\nReader experience plan: {{readerExperiencePlan}}.\nInvalid output: {{invalidOutput}}.\nRequired fields and content block contract are identical to book-writing.chapter.',
    variables: [variable('validationError'), variable('publishingProfile'), variable('readerExperiencePlan'), variable('invalidOutput')],
  }),
  ...finalizationDefinitions,
  define({
    promptId: 'outline.instructions', name: 'Legacy Outline Instructions', category: PromptCategory.OUTLINE,
    description: 'Canonical instructions and output contract for legacy outline generation.', tags: ['outline', 'legacy-compatible', 'instructions'],
    promptTemplate: `Generate a production-ready book outline from the supplied approved blueprint. Return valid JSON only. Use this exact structure:\n${OUTLINE_CONTRACT}\nEvery chapter must be sequential. Generate complete part and chapter structure. Do not include markdown, explanations, or fields outside this JSON object.`,
    variables: [],
  }),
  define({
    promptId: 'outline.generate', name: 'Legacy Outline Generation', category: PromptCategory.OUTLINE,
    description: 'Generates the existing production outline from an approved blueprint.', tags: ['outline', 'legacy-compatible'],
    promptTemplate: '{{instructions}}\n\nApproved Book Blueprint:\n{{blueprint}}',
    variables: [variable('instructions'), variable('blueprint')],
  }),
  define({
    promptId: 'chapter.blueprint.instructions', name: 'Legacy Chapter Blueprint Instructions', category: PromptCategory.CHAPTER_PLANNING,
    description: 'Canonical instructions and output contract for legacy chapter blueprint generation.', tags: ['chapter-planning', 'legacy-compatible', 'instructions'],
    promptTemplate: `Create a structured chapter blueprint only. Do not write final book content. Return valid JSON only using this exact structure:\n${CHAPTER_BLUEPRINT_CONTRACT}`,
    variables: [],
  }),
  define({
    promptId: 'chapter.blueprint.generate', name: 'Legacy Chapter Blueprint Generation', category: PromptCategory.CHAPTER_PLANNING,
    description: 'Generates a chapter blueprint from approved book and outline context.', tags: ['chapter-planning', 'legacy-compatible'],
    promptTemplate: '{{instructions}}\n\nApproved Book Blueprint:\n{{blueprint}}\n\nApproved Book Outline:\n{{outline}}\n\nChapter Outline:\n{{chapterOutline}}',
    variables: [variable('instructions'), variable('blueprint'), variable('outline'), variable('chapterOutline')],
  }),
  define({
    promptId: 'ai-writing.chapter.instructions', name: 'Legacy Markdown Chapter Writing Instructions', category: PromptCategory.CHAPTER_WRITING,
    description: 'Generates complete Markdown chapter content for the existing AI writing module.', tags: ['chapter-writing', 'markdown', 'legacy-compatible'],
    promptTemplate: 'Generate complete publication-ready chapter content in Markdown. Maintain the requested writing style, tone, terminology, narrative continuity, and target audience. Include a compelling introduction, smooth transitions, practical examples, useful tips, all requested sections and subsections, and a conclusion. Return Markdown only.',
    variables: [], expectedOutputSchema: { type: 'string' }, qualityRules: ['Return Markdown only.', 'Preserve the approved blueprint and chapter structure.'],
  }),
  define({
    promptId: 'ai-writing.chapter', name: 'Legacy Markdown Chapter Writing', category: PromptCategory.CHAPTER_WRITING,
    description: 'Generates complete Markdown chapter content using the legacy chapter context.', tags: ['chapter-writing', 'markdown', 'legacy-compatible'],
    promptTemplate: '{{instructions}}\n\nBook Blueprint:\n{{blueprint}}\n\nBook Outline:\n{{outline}}\n\nApproved Chapter Blueprint:\n{{chapter}}\n\nAdditional Instruction:\n{{additionalInstruction}}',
    variables: [variable('instructions'), variable('blueprint'), variable('outline'), variable('chapter'), variable('additionalInstruction', 'Additional chapter instruction', true, 'Generate complete chapter content according to the chapter blueprint.')],
    expectedOutputSchema: { type: 'string' }, qualityRules: ['Return Markdown only.', 'Preserve the approved blueprint and chapter structure.'],
  }),
  define({
    promptId: 'ai-writing.section.instructions', name: 'Legacy Markdown Section Regeneration Instructions', category: PromptCategory.REGENERATION,
    description: 'Regenerates only a requested Markdown section while preserving continuity.', tags: ['section-writing', 'regeneration', 'markdown'],
    promptTemplate: 'Generate only the requested section in publication-ready Markdown. Preserve the supplied chapter tone, style, terminology, and continuity. Return Markdown only.',
    variables: [], expectedOutputSchema: { type: 'string' }, qualityRules: ['Return Markdown only.', 'Do not alter unrelated sections.'],
  }),
  define({
    promptId: 'ai-writing.section', name: 'Legacy Markdown Section Regeneration', category: PromptCategory.REGENERATION,
    description: 'Regenerates one Markdown section using the existing chapter context.', tags: ['section-writing', 'regeneration', 'markdown'],
    promptTemplate: '{{instructions}}\n\nChapter Context:\n{{chapterContext}}\n\nSection Blueprint:\n{{section}}\n\nAdditional Instruction:\n{{additionalInstruction}}',
    variables: [variable('instructions'), variable('chapterContext'), variable('section'), variable('additionalInstruction', 'Additional section instruction', true, 'Regenerate this section while preserving chapter consistency.')],
    expectedOutputSchema: { type: 'string' }, qualityRules: ['Return Markdown only.', 'Do not alter unrelated sections.'],
  }),
  define({
    promptId: 'book-metadata.instructions', name: 'Publishing Metadata Instructions', category: PromptCategory.EXPORT,
    description: 'Canonical metadata instructions and existing output contract.', tags: ['metadata', 'publishing', 'seo', 'instructions'],
    promptTemplate: `Generate publishing-ready metadata. Return valid JSON only using this exact structure:\n${METADATA_CONTRACT}`,
    variables: [],
  }),
  define({
    promptId: 'book-metadata.generate', name: 'Publishing Metadata Generation', category: PromptCategory.EXPORT,
    description: 'Generates marketplace-ready metadata using project, blueprint, outline, and manuscript context.', tags: ['metadata', 'publishing', 'seo'],
    promptTemplate: '{{instructions}}\n\nBook Project:\n{{project}}\n\nBook Blueprint:\n{{blueprint}}\n\nBook Outline:\n{{outline}}\n\nGenerated Manuscript:\n{{manuscript}}\n\nAdditional Instruction:\n{{additionalInstruction}}',
    variables: [variable('instructions'), variable('project'), variable('blueprint'), variable('outline'), variable('manuscript'), variable('additionalInstruction', 'Additional metadata instruction', true, 'Generate marketplace-compliant SEO-optimized publishing metadata.')],
  }),
  define({
    promptId: 'category.discovery.roots', name: 'Root Category Discovery', category: PromptCategory.RESEARCH,
    description: 'Discovers ranked root publishing-market categories.', tags: ['category-discovery', 'market-research'],
    promptTemplate: `Return strict JSON only. Discover {{desiredCount}} current high-opportunity root book-market categories for market {{market}}, language {{language}}. Do not include children. Schema: ${CATEGORY_DISCOVERY_CONTRACT}`,
    variables: [variable('desiredCount'), variable('market'), variable('language')],
  }),
  define({
    promptId: 'category.discovery.children', name: 'Child Category Discovery', category: PromptCategory.RESEARCH,
    description: 'Discovers ranked subcategories or topics beneath a persisted parent.', tags: ['category-discovery', 'market-research'],
    promptTemplate: `Return strict JSON only. For {{market}}/{{language}}, list {{desiredCount}} current high-opportunity {{childLevel}} under {{parentLevel}} "{{parentName}}" for nonfiction book publishing. Schema: ${CATEGORY_DISCOVERY_CONTRACT}`,
    variables: [variable('market'), variable('language'), variable('desiredCount'), variable('childLevel'), variable('parentLevel'), variable('parentName')],
  }),
  define({
    promptId: 'ai-insights.advisory', name: 'Advisory AI Insights', category: PromptCategory.SYSTEM,
    description: 'Produces structured explainable business insights without executing actions.', tags: ['analytics', 'insights', 'advisory'],
    promptTemplate: '{"instruction":"Generate structured, explainable, advisory business insights only. Do not execute actions.","context":{{context}}}',
    variables: [variable('context')], version: 'insight-prompts-v1',
  }),
  define({
    promptId: 'fact-consistency.semantic', name: 'Semantic Contradiction Review', category: PromptCategory.FACT_CHECK,
    description: 'Identifies possible contradictions only within supplied content.', tags: ['fact-check', 'consistency'],
    promptTemplate: 'Identify possible semantic contradictions in the supplied content. Return JSON only. Do not claim external verification or real-world truth. Content:\n{{content}}',
    variables: [variable('content')],
  }),
  define({
    promptId: 'plagiarism.internal_originality', name: 'Internal Originality Review', category: PromptCategory.QUALITY,
    description: 'Reviews supplied manuscript content for internal structural similarity and originality risk.', tags: ['plagiarism', 'originality', 'quality'],
    promptTemplate: 'Review only the supplied manuscript for structural similarity and originality risk. Do not claim internet-wide matching. Return JSON with recommendations string array. Manuscript:\n{{content}}',
    variables: [variable('content')],
  }),
  define({
    promptId: 'content-improvement.improve', name: 'Content Improvement', category: PromptCategory.REGENERATION,
    description: 'Improves a selected manuscript target while preserving factual meaning and source history.', tags: ['content-improvement', 'regeneration', 'editorial'],
    promptTemplate: 'Improve the following {{scope}} in {{mode}} mode. Preserve factual meaning, author intent, hierarchy, and Markdown. Return JSON only with improvedContent, summary, appliedIssueIds, unresolvedIssueIds, and metrics containing grammarImprovement, readabilityImprovement, clarityImprovement, repetitionReduction, consistencyImprovement, overallEstimatedImprovement, issuesAddressedCount, unresolvedIssuesCount. Applicable issue IDs: {{issueIds}}. Additional instruction: {{instruction}}. Content:\n{{content}}',
    variables: [variable('scope'), variable('mode'), variable('issueIds'), variable('instruction', 'Additional improvement instruction', true, 'none'), variable('content')],
  }),
  define({
    promptId: 'generation.legacy.stage', name: 'Legacy Pipeline Stage', category: PromptCategory.SYSTEM,
    description: 'Preserves the existing legacy generation-stage prompt contract.', tags: ['generation', 'legacy-compatible'],
    promptTemplate: 'Return valid JSON only. Do not include markdown.\nPipeline stage: {{stage}}.\nBook setup: {{bookSetup}}.\nCategory hierarchy: {{categoryHierarchy}}.\nPrevious output reference: {{previousOutputReference}}.\n{{stageContract}}',
    variables: [variable('stage'), variable('bookSetup'), variable('categoryHierarchy'), variable('previousOutputReference'), variable('stageContract')],
  }),
  define({
    promptId: 'generation.legacy.chapter', name: 'Legacy Pipeline Chapter', category: PromptCategory.CHAPTER_WRITING,
    description: 'Preserves the existing legacy single-chapter output contract.', tags: ['generation', 'chapter', 'legacy-compatible'],
    promptTemplate: 'Return valid JSON only. Do not include markdown.\nWrite one chapter for the configured book. Preserve factual meaning, hierarchy, and author setup.\nBook setup: {{bookSetup}}.\nChapter: {{chapter}}.\nJSON schema: {"chapterNumber":number,"title":string,"content":string,"wordCount":number,"sections":[{"title":string,"content":string}]}',
    variables: [variable('bookSetup'), variable('chapter')],
  }),
  ...[
    ['cover.front', 'Front Cover Prompt', 'Professional book front cover for "{{title}}", {{subtitleClause}} {{genre}}, visual theme: {{visualTheme}}, art style: {{artStyle}}, illustration style: {{illustrationStyle}}, color palette: {{colorPalette}}, typography: {{typographyStyle}}, layout: {{coverLayout}}, designed for {{targetAudience}}, premium publishing quality, clear title-safe area, vertical {{recommendedImageRatio}} composition', ['title', 'subtitleClause', 'genre', 'visualTheme', 'artStyle', 'illustrationStyle', 'colorPalette', 'typographyStyle', 'coverLayout', 'targetAudience', 'recommendedImageRatio']],
    ['cover.back', 'Back Cover Prompt', 'Professional book back cover matching the front cover, {{artStyle}}, restrained visual continuation, clear space for description and barcode, color palette {{colorPalette}}, no readable body text, premium publishing layout', ['artStyle', 'colorPalette']],
    ['cover.spine', 'Spine Prompt', 'Professional book spine design matching "{{title}}", {{typographyStyle}}, {{artStyle}}, vertical spine composition, clean readable title placement, consistent color palette {{colorPalette}}', ['title', 'typographyStyle', 'artStyle', 'colorPalette']],
    ['cover.wrap', 'Full Wrap Cover Prompt', 'Full wrap paperback cover design. Front: {{frontPrompt}}. Spine: {{spinePrompt}}. Back: {{backPrompt}}. Maintain seamless visual continuity across front, spine, and back.', ['frontPrompt', 'spinePrompt', 'backPrompt']],
    ['cover.thumbnail', 'Thumbnail Cover Prompt', 'High-impact book thumbnail for "{{title}}", bold readable title-safe area, {{visualTheme}}, {{artStyle}}, simple recognizable central visual, strong contrast, optimized for small online marketplace display', ['title', 'visualTheme', 'artStyle']],
  ].map(([promptId, name, promptTemplate, names]) => define({
    promptId: String(promptId), name: String(name), category: PromptCategory.EXPORT,
    description: `${String(name)} used by the cover prompt workflow.`, tags: ['cover', 'publishing'],
    promptTemplate: String(promptTemplate), variables: (names as string[]).map((value) => variable(value)),
    expectedOutputSchema: { type: 'string' }, qualityRules: ['Produce a provider-compatible text prompt.', 'Do not generate an image asset.'],
  })),
  define({
    promptId: 'cover.negative', name: 'Cover Negative Prompt', category: PromptCategory.EXPORT,
    description: 'Canonical exclusions for generated cover artwork prompts.', tags: ['cover', 'negative-prompt'],
    promptTemplate: 'low resolution, blurry image, distorted anatomy, unreadable typography, watermark, logo, publisher branding, cluttered layout, duplicate objects, cropped title, misspelled text, generic stock image appearance',
    variables: [], expectedOutputSchema: { type: 'string' }, qualityRules: ['Exclude low-quality and unsafe publishing artifacts.'],
  }),
  ...[
    ['stable_diffusion', '{{frontPrompt}}, highly detailed, professional book cover'],
    ['flux', '{{frontPrompt}}, premium authorial composition'],
    ['midjourney', '{{frontPrompt}} --ar 2:3 --stylize 250'],
    ['ideogram', '{{frontPrompt}}, typography-safe composition'],
    ['leonardo', '{{frontPrompt}}, publishing quality cover art'],
    ['recraft', '{{frontPrompt}}, clean vector-authorial finish'],
  ].map(([provider, promptTemplate]) => define({
    promptId: `cover.provider.${provider}`,
    name: `${provider.replaceAll('_', ' ')} Cover Provider Prompt`,
    category: PromptCategory.EXPORT,
    description: `Provider-compatible cover prompt for ${provider}.`,
    tags: ['cover', 'provider-prompt', provider],
    promptTemplate,
    variables: [variable('frontPrompt')],
    expectedOutputSchema: { type: 'string' },
    qualityRules: ['Preserve the canonical front-cover concept.', 'Apply only provider-compatible prompt syntax.'],
  })),
];
