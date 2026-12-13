import { Module } from '@nestjs/common';
import { MenuModule } from '../menu/menu.service';
import { OrdersModule } from '../orders/orders.module';
import { SettingsModule } from '../settings/settings.service';
import { AnthropicProvider } from './anthropic.provider';
import { AdminAssistantController, AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { LLM_PROVIDER } from './llm-provider';
import { AssistantTools } from './tools';

@Module({
  imports: [MenuModule, OrdersModule, SettingsModule],
  providers: [AssistantService, AssistantTools, AnthropicProvider, { provide: LLM_PROVIDER, useExisting: AnthropicProvider }],
  controllers: [AssistantController, AdminAssistantController],
})
export class AssistantModule {}
