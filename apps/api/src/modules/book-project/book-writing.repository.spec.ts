import { Types } from 'mongoose';
import { BookWritingRepository } from './book-writing.repository';

describe('BookWritingRepository structured chapter persistence', () => {
  it('stores structured blocks and quality data while retaining the legacy content envelope', async () => {
    const exec = jest.fn().mockResolvedValue({ acknowledged: true });
    const updateOne = jest.fn().mockReturnValue({ exec });
    const model = { updateOne };
    const repository = new BookWritingRepository({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, model as never);
    const generationRequestId = new Types.ObjectId();
    const content = {
      chapterKey: 'chapter-1', body: 'Legacy-compatible body', publishingProfile: 'technical',
      contentBlocks: [{ id: 'b1', type: 'paragraph', content: 'Structured content', metadata: {}, order: 1, purpose: 'Explain', audienceLevel: 'all' }],
      qualityScores: { structure: 90, engagement: 80, readability: 90, blockVariety: 70, actionability: 75, learningRetention: 80, visualIntent: 50, genreFit: 90, total: 78 },
    };

    await repository.persistGenerated({ generationRequestId, chapterKey: 'chapter-1', content, provider: 'mock', model: 'mock' });

    expect(updateOne).toHaveBeenCalledWith(
      { generationRequestId, chapterKey: 'chapter-1', version: 1 },
      expect.objectContaining({ $set: expect.objectContaining({ content, contentBlocks: content.contentBlocks, publishingProfile: 'technical', structuredQualityScores: content.qualityScores }) }),
    );
  });
});
