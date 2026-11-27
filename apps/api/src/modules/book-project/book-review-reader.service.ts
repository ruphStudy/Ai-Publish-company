import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserRole } from '../auth/entities/user.entity';
import { BookProject, BookProjectStatus } from './entities/book-project.entity';
import {
  BackMatterItem,
  BookStrategyPlan,
  ChapterPlan,
  FrontMatterItem,
  GeneratedChapter,
  ManuscriptVersion,
  QualityEvaluation,
} from './entities/book-generation-artifacts.entity';

type ReviewItemType = 'front' | 'chapter' | 'back';

@Injectable()
export class BookReviewReaderService {
  constructor(
    @InjectModel(BookProject.name) private readonly books: Model<BookProject>,
    @InjectModel(BookStrategyPlan.name) private readonly strategies: Model<BookStrategyPlan>,
    @InjectModel(FrontMatterItem.name) private readonly frontMatter: Model<FrontMatterItem>,
    @InjectModel(GeneratedChapter.name) private readonly chapters: Model<GeneratedChapter>,
    @InjectModel(BackMatterItem.name) private readonly backMatter: Model<BackMatterItem>,
    @InjectModel(ChapterPlan.name) private readonly chapterPlans: Model<ChapterPlan>,
    @InjectModel(QualityEvaluation.name) private readonly evaluations: Model<QualityEvaluation>,
    @InjectModel(ManuscriptVersion.name) private readonly manuscriptVersions: Model<ManuscriptVersion>,
  ) {}

  async summary(bookId: string, user: User) {
    const book = await this.loadBook(bookId, user);
    const manuscript = await this.loadManuscript(book);
    const generationRequestId = manuscript.generationRequestId as Types.ObjectId;
    const [strategy, quality, frontMatter, chapters, backMatter] = await Promise.all([
      this.strategies.findOne({ bookId: book._id, generationRequestId, artifactKey: 'book-strategy', version: 1 }).lean(),
      this.evaluations.findOne({ bookId: book._id, generationRequestId, artifactKey: 'quality-evaluation', version: 1 }).lean(),
      this.frontMatter.find({ bookId: book._id, generationRequestId }).lean(),
      this.chapters.find({ bookId: book._id, generationRequestId }).sort({ chapterNumber: 1 }).lean(),
      this.backMatter.find({ bookId: book._id, generationRequestId }).lean(),
    ]);
    const front = frontMatter.sort((a, b) => Number(a.data?.order ?? 0) - Number(b.data?.order ?? 0));
    const back = backMatter.sort((a, b) => Number(a.data?.order ?? 0) - Number(b.data?.order ?? 0));
    const navigation = [
      ...front.map((item) => this.navItem('front', item.artifactKey, item.data)),
      ...chapters.map((chapter) => ({ key: chapter.chapterKey, type: 'chapter', order: chapter.chapterNumber, title: chapter.title })),
      ...back.map((item) => this.navItem('back', item.artifactKey, item.data)),
    ];
    const actualTotalWords = chapters.reduce((sum, chapter) => sum + Number(chapter.content?.actualWordCount ?? 0), 0);
    const strategyData = strategy?.data ?? {};
    const qualityData = quality?.data ?? {};

    await this.books.updateOne(
      { _id: book._id },
      { $set: { metadata: { ...book.metadata, reviewStartedAt: book.metadata?.reviewStartedAt ?? new Date().toISOString(), lastReviewedAt: new Date().toISOString() } } },
    );

    return {
      bookId: String(book._id),
      originalTitle: String(strategyData.originalTitle ?? book.title),
      refinedTitle: String(strategyData.refinedTitle ?? book.title),
      subtitle: typeof strategyData.subtitle === 'string' ? strategyData.subtitle : book.subtitle,
      authorDisplayName: null,
      language: book.language,
      publishingProfile: book.publishingProfile,
      categoryBreadcrumb: Array.isArray(book.metadata?.categoryHierarchy) ? book.metadata.categoryHierarchy : [],
      bookStatus: book.status,
      manuscriptVersion: manuscript.version,
      qualityStatus: qualityData.qualityStatus ?? null,
      estimatedTotalWords: Number(strategyData.estimatedTotalWordCount ?? 0),
      actualTotalWords,
      totalChapters: chapters.length,
      frontMatterSummary: front.map((item) => this.navItem('front', item.artifactKey, item.data)),
      orderedChapterSummaries: chapters.map((chapter) => ({
        key: chapter.chapterKey,
        chapterNumber: chapter.chapterNumber,
        title: chapter.title,
        actualWordCount: chapter.content?.actualWordCount ?? null,
        structuredBlockCount: chapter.contentBlocks?.length ?? (Array.isArray(chapter.content?.contentBlocks) ? chapter.content.contentBlocks.length : 0),
      })),
      backMatterSummary: back.map((item) => this.navItem('back', item.artifactKey, item.data)),
      navigation,
      createdAt: book.createdAt,
      reviewReadyAt: book.reviewReadyAt,
    };
  }

  async item(bookId: string, type: ReviewItemType, key: string, user: User) {
    if (!['front', 'chapter', 'back'].includes(type)) throw new NotFoundException('Review content not found');
    const book = await this.loadBook(bookId, user);
    const manuscript = await this.loadManuscript(book);
    const generationRequestId = manuscript.generationRequestId as Types.ObjectId;
    if (type === 'chapter') {
      const chapter = await this.chapters.findOne({ bookId: book._id, generationRequestId, chapterKey: key }).lean();
      if (!chapter) throw new NotFoundException('Review content not found');
      const plan = await this.chapterPlans.findOne({ bookId: book._id, generationRequestId, artifactKey: key }).lean();
      return {
        type,
        key,
        order: chapter.chapterNumber,
        title: chapter.title,
        partTitle: plan?.data?.partOrSectionNumber ? `Part ${plan.data.partOrSectionNumber}` : null,
        content: {
          ...chapter.content,
          contentBlocks: chapter.contentBlocks?.length ? chapter.contentBlocks : chapter.content?.contentBlocks,
          qualityScores: chapter.structuredQualityScores ?? chapter.content?.qualityScores,
          publishingProfile: chapter.publishingProfile ?? chapter.content?.publishingProfile,
        },
      };
    }
    const item = type === 'front'
      ? await this.frontMatter.findOne({ bookId: book._id, generationRequestId, artifactKey: key }).lean()
      : await this.backMatter.findOne({ bookId: book._id, generationRequestId, artifactKey: key }).lean();
    if (!item) throw new NotFoundException('Review content not found');
    return {
      type,
      key,
      order: Number(item.data?.order ?? 0),
      title: String(item.data?.title ?? key),
      content: item.data,
    };
  }

  private async loadBook(bookId: string, user: User) {
    if (!Types.ObjectId.isValid(bookId)) throw new NotFoundException('Book not found');
    const book = await this.books.findById(bookId).lean();
    if (!book) throw new NotFoundException('Book not found');
    const isAdmin = user.roles?.includes(UserRole.ADMIN) ?? false;
    if (!isAdmin && String(book.ownerId) !== user.id) throw new ForbiddenException('Access denied');
    if (book.status !== BookProjectStatus.REVIEW_READY || !book.activeManuscriptVersion) throw new NotFoundException('Review-ready manuscript not found');
    return book;
  }

  private async loadManuscript(book: BookProject) {
    const manuscript = await this.manuscriptVersions.findOne({
      bookId: book._id,
      version: book.activeManuscriptVersion,
      artifactKey: `manuscript-version-${book.activeManuscriptVersion}`,
      'data.status': 'REVIEW_READY',
    }).lean();
    if (!manuscript) throw new NotFoundException('Review-ready manuscript not found');
    return manuscript;
  }

  private navItem(type: ReviewItemType, key: string, data: Record<string, unknown>) {
    return {
      key,
      type,
      order: Number(data.order ?? 0),
      title: String(data.title ?? key),
    };
  }
}
