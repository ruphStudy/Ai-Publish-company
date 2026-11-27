import { AiResponseParser } from './ai-response-parser';
import { OpenAiClientService } from './openai-client.service';

describe('OpenAiClientService response safety', () => {
  const request = { prompt: 'health', model: 'gpt-5', apiKey: 'test-key', baseUrl: 'https://example.test/v1', timeoutMs: 5000 };
  const originalFetch = global.fetch;
  const originalAttempts = process.env.OPENAI_HTTP_MAX_ATTEMPTS;
  const response = (body: string, status: number, headers: Record<string, string>) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    text: jest.fn().mockResolvedValue(body),
  });

  beforeEach(() => { process.env.OPENAI_HTTP_MAX_ATTEMPTS = '3'; });
  afterEach(() => { global.fetch = originalFetch; process.env.OPENAI_HTTP_MAX_ATTEMPTS = originalAttempts; jest.restoreAllMocks(); });

  it('classifies gateway HTML without exposing the full response and recovers', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(response('<!DOCTYPE html><html><body>Bad gateway</body></html>', 502, { 'content-type': 'text/html', 'retry-after': '0', 'x-request-id': 'gateway-request' }))
      .mockResolvedValueOnce(response(JSON.stringify({ output_text: '{"ok":true}', usage: { input_tokens: 1, output_tokens: 1 } }), 200, { 'content-type': 'application/json', 'x-request-id': 'success-request' }));
    global.fetch = fetchMock;
    const result = await new OpenAiClientService(new AiResponseParser()).generate(request);
    expect(result.content).toBe('{"ok":true}');
    expect(result.requestId).toBe('success-request');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('respects Retry-After before retrying a rate limit', async () => {
    const timeout = jest.spyOn(global, 'setTimeout');
    global.fetch = jest.fn()
      .mockResolvedValueOnce(response(JSON.stringify({ error: { message: 'rate limit' } }), 429, { 'content-type': 'application/json', 'retry-after': '0' }))
      .mockResolvedValueOnce(response(JSON.stringify({ output_text: 'ok', usage: {} }), 200, { 'content-type': 'application/json' }));
    await new OpenAiClientService(new AiResponseParser()).generate(request);
    expect(timeout.mock.calls.some((call) => call[1] === 0)).toBe(true);
  });

  it('does not retry permanent provider failures', async () => {
    const fetchMock = jest.fn().mockResolvedValue(response(JSON.stringify({ error: { message: 'invalid request' } }), 400, { 'content-type': 'application/json' }));
    global.fetch = fetchMock;
    await expect(new OpenAiClientService(new AiResponseParser()).generate(request)).rejects.toThrow('PROVIDER_PERMANENT_FAILURE');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('classifies malformed successful JSON separately', async () => {
    global.fetch = jest.fn().mockResolvedValue(response('{broken', 200, { 'content-type': 'application/json' }));
    await expect(new OpenAiClientService(new AiResponseParser()).generate(request)).rejects.toThrow('MALFORMED_PROVIDER_RESPONSE');
  });
});
