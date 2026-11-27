import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  BackMatterItem,
  BookBlueprintPlan,
  BookOutlinePlan,
  BookStrategyPlan,
  ChapterGenerationStatus,
  ChapterPlan,
  ChapterReviewStatus,
  FrontMatterItem,
  GeneratedChapter,
  GlossaryItem,
  KnowledgeBase,
  ManuscriptAssembly,
  ManuscriptFinding,
  ManuscriptRevision,
  ManuscriptVersion,
  QualityEvaluation,
  ResearchReference,
} from './entities/book-generation-artifacts.entity';
import { withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';

@Injectable()
export class BookFinalizationRepository {
  private readonly logger = new Logger(BookFinalizationRepository.name);

  constructor(
    @InjectModel(BookStrategyPlan.name) private readonly strategies: Model<BookStrategyPlan>,
    @InjectModel(BookBlueprintPlan.name) private readonly blueprints: Model<BookBlueprintPlan>,
    @InjectModel(BookOutlinePlan.name) private readonly outlines: Model<BookOutlinePlan>,
    @InjectModel(ChapterPlan.name) private readonly chapterPlans: Model<ChapterPlan>,
    @InjectModel(GeneratedChapter.name) private readonly chapters: Model<GeneratedChapter>,
    @InjectModel(ResearchReference.name) private readonly references: Model<ResearchReference>,
    @InjectModel(KnowledgeBase.name) private readonly knowledgeBases: Model<KnowledgeBase>,
    @InjectModel(ManuscriptAssembly.name) private readonly assemblies: Model<ManuscriptAssembly>,
    @InjectModel(ManuscriptFinding.name) private readonly findings: Model<ManuscriptFinding>,
    @InjectModel(ManuscriptRevision.name) private readonly revisions: Model<ManuscriptRevision>,
    @InjectModel(FrontMatterItem.name) private readonly frontMatter: Model<FrontMatterItem>,
    @InjectModel(BackMatterItem.name) private readonly backMatter: Model<BackMatterItem>,
    @InjectModel(GlossaryItem.name) private readonly glossary: Model<GlossaryItem>,
    @InjectModel(QualityEvaluation.name) private readonly evaluations: Model<QualityEvaluation>,
    @InjectModel(ManuscriptVersion.name) private readonly manuscriptVersions: Model<ManuscriptVersion>,
  ) {}

  async loadFinalizationInputs(generationRequestId: Types.ObjectId, maxChaptersLimit: number | null = null) {
    const [strategy, blueprint, outline, chapterPlans, chapters, references, knowledgeBase] = await Promise.all([
      this.strategies.findOne({ generationRequestId, artifactKey: 'book-strategy', version: 1 }).lean(),
      this.blueprints.findOne({ generationRequestId, artifactKey: 'book-blueprint', version: 1 }).lean(),
      this.outlines.findOne({ generationRequestId, artifactKey: 'book-outline', version: 1 }).lean(),
      this.chapterPlans.find({ generationRequestId }).sort({ 'data.chapterNumber': 1 }).lean(),
      this.chapters.find({ generationRequestId, generationStatus: ChapterGenerationStatus.REVIEWED, reviewStatus: ChapterReviewStatus.PASSED }).sort({ chapterNumber: 1 }).lean(),
      this.references.find({ generationRequestId }).lean(),
      this.knowledgeBases.findOne({ generationRequestId, artifactKey: 'knowledge-base', version: 1 }).lean(),
    ]);
    if (!strategy || !blueprint || !outline || !knowledgeBase) throw new ServiceUnavailableException('Finalization inputs are incomplete');
    const selectedPlans = maxChaptersLimit === null ? chapterPlans : chapterPlans.slice(0, maxChaptersLimit);
    const selectedKeys = new Set(selectedPlans.map((plan) => String(plan.data?.stableChapterKey ?? plan.artifactKey)));
    const selectedChapters = chapters.filter((chapter) => selectedKeys.has(String(chapter.chapterKey)));
    this.validateChapters(selectedPlans, selectedChapters);
    return { strategy, blueprint, outline, chapterPlans: selectedPlans, chapters: selectedChapters, references, knowledgeBase };
  }

  async completedArtifact(modelKey: string, generationRequestId: Types.ObjectId, artifactKey: string) {
    return this.model(modelKey).findOne({ generationRequestId, artifactKey, version: 1 }).lean();
  }

  async hasArtifacts(modelKey: string, generationRequestId: Types.ObjectId, artifactKeyPrefix: string) {
    return this.model(modelKey).exists({ generationRequestId, artifactKey: { $regex: `^${this.escapeRegex(artifactKeyPrefix)}` }, version: 1, isDeleted: { $ne: true } });
  }

  async saveAssembly(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.save(this.assemblies, bookId, generationRequestId, 'manuscript-assembly', data);
  }

  async saveFindings(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, stageKey: string, items: Array<Record<string, unknown>>) {
    const docs = [];
    for (const [index, item] of items.entries()) {
      docs.push(await this.save(this.findings, bookId, generationRequestId, `${stageKey}-${String(item.findingKey ?? index + 1)}`, item));
    }
    return docs;
  }

  async saveRevisions(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, stageKey: string, items: Array<Record<string, unknown>>, provider: string, model: string) {
    const docs = [];
    for (const [index, item] of items.entries()) {
      docs.push(await this.save(this.revisions, bookId, generationRequestId, `${stageKey}-revision-${index + 1}`, { ...item, provider, model, sourceVersion: 1, revisedVersion: 2, revisedAt: new Date().toISOString() }));
    }
    return docs;
  }

  async saveFrontMatter(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, items: Array<Record<string, unknown>>) {
    const docs = [];
    for (const item of items) docs.push(await this.save(this.frontMatter, bookId, generationRequestId, String(item.type ?? `front-${docs.length + 1}`), { ...item, generatedAt: new Date().toISOString(), version: 1 }));
    return docs;
  }

  async saveBackMatter(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, items: Array<Record<string, unknown>>) {
    const docs = [];
    for (const item of items) docs.push(await this.save(this.backMatter, bookId, generationRequestId, String(item.type ?? `back-${docs.length + 1}`), { ...item, generatedAt: new Date().toISOString(), version: 1 }));
    return docs;
  }

  async saveGlossary(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, items: Array<Record<string, unknown>>) {
    const docs = [];
    for (const item of items) docs.push(await this.save(this.glossary, bookId, generationRequestId, String(item.term ?? `term-${docs.length + 1}`).toLowerCase(), { ...item, version: 1 }));
    return docs;
  }

  async saveQualityEvaluation(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.save(this.evaluations, bookId, generationRequestId, 'quality-evaluation', data);
  }

  async saveManuscriptVersion(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.save(this.manuscriptVersions, bookId, generationRequestId, 'manuscript-version-1', data);
  }

  private validateChapters(plans: Array<Record<string, any>>, chapters: Array<Record<string, any>>) {
    if (!plans.length || plans.length !== chapters.length) throw new ServiceUnavailableException('Required chapters are incomplete');
    const planNumbers = new Set(plans.map((plan) => Number(plan.data?.chapterNumber)));
    const chapterNumbers = new Set(chapters.map((chapter) => Number(chapter.chapterNumber)));
    if (planNumbers.size !== plans.length || chapterNumbers.size !== chapters.length) throw new ServiceUnavailableException('Duplicate chapter numbers detected');
    for (const plan of plans) {
      const key = String(plan.data?.stableChapterKey ?? plan.artifactKey);
      const chapter = chapters.find((item) => item.chapterKey === key);
      if (!chapter || !chapter.content || !Object.keys(chapter.content).length) throw new ServiceUnavailableException('Generated chapter content is missing');
    }
  }

  private async save(model: Model<any>, bookId: Types.ObjectId, generationRequestId: Types.ObjectId, artifactKey: string, data: Record<string, unknown>) {
    const startedAt = Date.now();
    this.logger.log(`BOOK-005 repository save START model=${model.modelName} artifactKey=${artifactKey} generationRequestId=${String(generationRequestId)}`);
    try {
      const doc = await withMongoPersistenceRetry({ operation: `finalization.save.${artifactKey}`, generationRequestId: String(generationRequestId), stage: 'FINALIZING' }, () => model.findOneAndUpdate(
        { generationRequestId, artifactKey, version: 1 },
        { $setOnInsert: { bookId, generationRequestId, artifactKey, version: 1, data, isDeleted: false } },
        { upsert: true, new: true, runValidators: true },
      ).exec());
      if (!doc) throw new ServiceUnavailableException(`Unable to persist finalization artifact model=${model.modelName} artifactKey=${artifactKey}`);
      this.logger.log(`BOOK-005 repository save SUCCESS model=${model.modelName} artifactKey=${artifactKey} generationRequestId=${String(generationRequestId)} elapsedMs=${Date.now() - startedAt}`);
      return doc;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      const stack = error instanceof Error ? error.stack : undefined;
      this.logger.error(`BOOK-005 repository save FAIL model=${model.modelName} artifactKey=${artifactKey} generationRequestId=${String(generationRequestId)} elapsedMs=${Date.now() - startedAt} error=${message}`, stack);
      throw new ServiceUnavailableException(`DATABASE_PERSISTENCE_FAILED: finalization.save.${artifactKey}: ${message}`);
    }
  }

  private model(key: string): Model<any> {
    const models: Record<string, Model<any>> = {
      assembly: this.assemblies,
      findings: this.findings,
      revisions: this.revisions,
      frontMatter: this.frontMatter,
      backMatter: this.backMatter,
      glossary: this.glossary,
      quality: this.evaluations,
      manuscriptVersion: this.manuscriptVersions,
    };
    return models[key] ?? this.assemblies;
  }

  private escapeRegex(value: string) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
