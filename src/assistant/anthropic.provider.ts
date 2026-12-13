import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import type { MessageParam, Tool as AnthropicTool } from '@anthropic-ai/sdk/resources/messages';
import { LlmChatInput, LlmEvent, LlmProvider, ProviderContentBlock } from './llm-provider';

@Injectable()
export class AnthropicProvider implements LlmProvider {
  private client: Anthropic | null = null;

  private getClient(): Anthropic {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) throw new ServiceUnavailableException('Assistant provider is not configured');
    if (!this.client) this.client = new Anthropic({ apiKey });
    return this.client;
  }

  async *chat(input: LlmChatInput): AsyncIterable<LlmEvent> {
    const stream = this.getClient().messages.stream({
      model: input.model,
      max_tokens: 1024,
      system: input.system,
      messages: input.messages as MessageParam[],
      tools: input.tools as AnthropicTool[],
    }, { signal: input.signal });

    for await (const event of stream) {
      if (event.type !== 'content_block_delta') continue;
      if (event.delta.type === 'text_delta' && event.delta.text) {
        yield { type: 'text_delta', text: event.delta.text };
      }
    }

    const message = await stream.finalMessage();
    const blocks = message.content.flatMap((block): ProviderContentBlock[] => {
      if (block.type === 'text') return [{ type: 'text', text: block.text }];
      if (block.type === 'tool_use') return [{ type: 'tool_use', id: block.id, name: block.name, input: block.input }];
      return [];
    });
    yield {
      type: 'turn',
      blocks,
      stopReason: message.stop_reason,
      inputTokens: message.usage.input_tokens + (message.usage.cache_read_input_tokens || 0) + (message.usage.cache_creation_input_tokens || 0),
      outputTokens: message.usage.output_tokens,
    };
  }

  async countTokens(input: Omit<LlmChatInput, 'signal'>): Promise<number> {
    const result = await this.getClient().messages.countTokens({
      model: input.model,
      system: input.system,
      messages: input.messages as MessageParam[],
      tools: input.tools as AnthropicTool[],
    });
    return result.input_tokens;
  }
}
