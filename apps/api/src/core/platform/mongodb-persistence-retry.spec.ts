import { isTransientMongoError, withMongoPersistenceRetry } from './mongodb-persistence-retry';

describe('MongoDB persistence retry', () => {
  it.each([
    'MongoNetworkError',
    'MongoNetworkTimeoutError',
    'MongoServerSelectionError',
    'MongoTopologyClosedError',
    'MongoNotConnectedError',
    'PoolClearedOnNetworkError',
  ])('classifies %s as transient', (name) => {
    expect(isTransientMongoError(Object.assign(new Error('database unavailable'), { name }))).toBe(true);
  });

  it('retries a transient persistence failure and succeeds', async () => {
    const operation = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(Object.assign(new Error('connection pool cleared'), { name: 'PoolClearedOnNetworkError' }))
      .mockResolvedValue('persisted');

    await expect(withMongoPersistenceRetry({ operation: 'failStage' }, operation, { baseDelayMs: 0 })).resolves.toBe('persisted');
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('throws after bounded transient persistence attempts', async () => {
    const persistenceError = Object.assign(new Error('server monitor timeout'), { name: 'MongoNetworkTimeoutError' });
    const operation = jest.fn<Promise<void>, []>().mockRejectedValue(persistenceError);

    await expect(withMongoPersistenceRetry({ operation: 'markFailure' }, operation, { baseDelayMs: 0 })).rejects.toBe(persistenceError);
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it.each([
    Object.assign(new Error('duplicate key'), { name: 'MongoServerError', code: 11000 }),
    Object.assign(new Error('validation failed'), { name: 'ValidationError' }),
    Object.assign(new Error('cast failed'), { name: 'CastError' }),
  ])('does not retry non-transient persistence errors', async (persistenceError) => {
    const operation = jest.fn<Promise<void>, []>().mockRejectedValue(persistenceError);

    await expect(withMongoPersistenceRetry({ operation: 'update' }, operation, { baseDelayMs: 0 })).rejects.toBe(persistenceError);
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
