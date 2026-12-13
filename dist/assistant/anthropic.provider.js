"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnthropicProvider = void 0;
const common_1 = require("@nestjs/common");
const sdk_1 = __importDefault(require("@anthropic-ai/sdk"));
let AnthropicProvider = class AnthropicProvider {
    client = null;
    getClient() {
        const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
        if (!apiKey)
            throw new common_1.ServiceUnavailableException('Assistant provider is not configured');
        if (!this.client)
            this.client = new sdk_1.default({ apiKey });
        return this.client;
    }
    async *chat(input) {
        const stream = this.getClient().messages.stream({
            model: input.model,
            max_tokens: 1024,
            system: input.system,
            messages: input.messages,
            tools: input.tools,
        }, { signal: input.signal });
        for await (const event of stream) {
            if (event.type !== 'content_block_delta')
                continue;
            if (event.delta.type === 'text_delta' && event.delta.text) {
                yield { type: 'text_delta', text: event.delta.text };
            }
        }
        const message = await stream.finalMessage();
        const blocks = message.content.flatMap((block) => {
            if (block.type === 'text')
                return [{ type: 'text', text: block.text }];
            if (block.type === 'tool_use')
                return [{ type: 'tool_use', id: block.id, name: block.name, input: block.input }];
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
    async countTokens(input) {
        const result = await this.getClient().messages.countTokens({
            model: input.model,
            system: input.system,
            messages: input.messages,
            tools: input.tools,
        });
        return result.input_tokens;
    }
};
exports.AnthropicProvider = AnthropicProvider;
exports.AnthropicProvider = AnthropicProvider = __decorate([
    (0, common_1.Injectable)()
], AnthropicProvider);
//# sourceMappingURL=anthropic.provider.js.map