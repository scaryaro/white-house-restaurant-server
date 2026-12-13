export interface PromptBlock {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

export type ProviderContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string };

export interface ProviderMessage {
  role: 'user' | 'assistant';
  content: string | ProviderContentBlock[];
}

export interface ProviderTool {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export type LlmEvent =
  | { type: 'text_delta'; text: string }
  | {
      type: 'turn';
      blocks: ProviderContentBlock[];
      stopReason: string | null;
      inputTokens: number;
      outputTokens: number;
    };

export interface LlmChatInput {
  system: PromptBlock[];
  messages: ProviderMessage[];
  tools: ProviderTool[];
  model: string;
  signal?: AbortSignal;
}

export interface LlmProvider {
  chat(input: LlmChatInput): AsyncIterable<LlmEvent>;
  countTokens?(input: Omit<LlmChatInput, 'signal'>): Promise<number>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
