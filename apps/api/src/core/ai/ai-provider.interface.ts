export interface AiRequest {
  prompt: string;
  model: string;
  apiKey?: string;
  baseUrl: string;
  timeoutMs: number;
  stage?: string;
  operation?: string;
  bookId?: string;
  generationRequestId?: string;
  chapterKey?: string;
  attempt?: number;
}

export interface AiTokenUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiResponse {
  provider: 'openai';
  model: string;
  content: string;
  requestId?: string;
  usage: AiTokenUsage;
  estimatedCost?: {
    inputCost: number;
    cachedInputCost: number;
    outputCost: number;
    reasoningCost: number;
    totalEstimatedCost: number;
    pricingVersion: string;
    currency: string;
  };
}
