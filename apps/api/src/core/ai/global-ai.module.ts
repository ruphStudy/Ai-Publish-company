import { Global, Module } from '@nestjs/common';
import { AiProviderFactory } from './ai-provider.factory';
import { AiResponseParser } from './ai-response-parser';
import { OpenAiClientService } from './openai-client.service';
import { PromptRegistryModule } from './prompt-registry/prompt-registry.module';

@Global()
@Module({
  imports: [PromptRegistryModule],
  providers: [AiResponseParser, OpenAiClientService, AiProviderFactory],
  exports: [AiResponseParser, OpenAiClientService, AiProviderFactory, PromptRegistryModule],
})
export class GlobalAiModule {}
