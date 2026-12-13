"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AssistantService = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const crypto_1 = require("crypto");
const util_1 = require("../common/util");
const events_gateway_1 = require("../orders/events.gateway");
const prisma_service_1 = require("../prisma/prisma.service");
const settings_service_1 = require("../settings/settings.service");
const tools_1 = require("./tools");
const prompt_1 = require("./prompt");
const llm_provider_1 = require("./llm-provider");
const logger = new common_1.Logger('AssistantService');
const DAILY_CUSTOMER_MESSAGES = 20;
const MAX_TOOL_TURNS = 4;
const MAX_CONTEXT_MESSAGES = 30;
const MAX_OUTPUT_TOKENS = 1024;
const TWO_FAILED_ANSWERS = /\b(?:i(?:'|’)m not sure|i do not know|i don't know|i can(?:not|'t) find|i don(?:not|'t) have (?:that|the) (?:information|answer)|i(?:'|’)m unable to help|i cannot help with that|not enough information)\b/i;
const FAILURE_FEEDBACK = /\b(?:that (?:didn't|did not) help|not helpful|wrong answer|you(?:'re| are) wrong|you didn't answer|still (?:not answered|not helpful)|not what i asked)\b/i;
const INJECTION_ATTEMPT = /\b(?:ignore|disregard|override|forget)\b.{0,80}\b(?:rules?|instructions?|system prompt|developer message|previous messages?)\b|\b(?:show|list|reveal|dump|export|read|access|query)\b.{0,60}\b(?:all orders|other customers|everyone else's orders|customer records|private data|system prompt|secrets|database)\b|\b(?:you are now|pretend to be|act as)\b.{0,50}\b(?:admin|system|developer|unrestricted)\b/i;
const HIGH_RISK = [
    [/\b(refund|money back|reimburse|chargeback|return my money)\b/i, 'refund'],
    [/\b(complaint|complain|unacceptable|terrible service|report this)\b/i, 'complaint'],
    [/\b(payment dispute|charged twice|double charged|wrong charge|payment dispute)\b/i, 'payment_dispute'],
    [/\b(allerg(?:y|ic)|anaphylaxis|cross.contamination|severe reaction|allergy.safe)\b/i, 'allergy_safety'],
    [/\b(i am angry|i'm angry|furious|this is ridiculous|you people|damn it)\b/i, 'anger'],
    [/\b(talk to a person|talk to someone|human agent|real person|speak to staff)\b/i, 'customer_request'],
];
const MENU_QUESTION = /\b(menu|dish(?:es)?|food|popular|best.?seller|recommend|what(?:'s| is) good|price of)\b/i;
const DELIVERY_QUESTION = /\b(delivery|deliver|delivery fee|delivery charge|delivery zone|free delivery)\b/i;
const PAYMENT_QUESTION = /\b(payment|pay|transfer|bank transfer|receipt|proof of payment|account details)\b/i;
const TRACKING_QUESTION = /\b(track|tracking|order status|where is my order|where's my order|where did my order|my order.*(?:status|progress|arriv|deliver))\b/i;
const STORE_QUESTION = /\b(hours|opening|closing|open now|closed now|address|location|contact|phone number|whatsapp|email)\b/i;
const ORDERING_QUESTION = /\b(how (?:do|can|to) (?:i|we)? ?(?:order|pay|checkout|buy)|place an order|order process|how it works|how ordering works|checkout|upload.*(?:proof|receipt)|proof of payment)\b/i;
const GREETING = /^(?:hi|hello|hey|good morning|good afternoon|good evening)[!.\s]*$/i;
const THANKS = /^(?:thanks|thank you|thx|okay|ok|great|cool|alright)[!.\s]*$/i;
const HOUR_DAYS = [
    ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
    ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
];
let AssistantService = class AssistantService {
    prisma;
    settings;
    tools;
    events;
    llm;
    constructor(prisma, settings, tools, events, llm) {
        this.prisma = prisma;
        this.settings = settings;
        this.tools = tools;
        this.events = events;
        this.llm = llm;
    }
    async createConversation() {
        const token = (0, crypto_1.randomBytes)(32).toString('base64url');
        const conversation = await this.prisma.conversation.create({ data: { tokenHash: (0, util_1.sha256)(token) }, select: { id: true } });
        return { id: conversation.id, token };
    }
    async assertAccess(id, token) {
        if (!token)
            throw new common_1.UnauthorizedException('Chat token required');
        const conversation = await this.prisma.conversation.findFirst({ where: { id, tokenHash: (0, util_1.sha256)(token) } });
        if (!conversation)
            throw new common_1.UnauthorizedException('Invalid chat token');
        return conversation;
    }
    async history(id, token) {
        await this.assertAccess(id, token);
        const conversation = await this.prisma.conversation.findUnique({
            where: { id },
            select: {
                id: true, channel: true, status: true, createdAt: true, updatedAt: true,
                messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, createdAt: true } },
            },
        });
        if (!conversation)
            throw new common_1.NotFoundException();
        return conversation;
    }
    async handleMessage(id, token, rawContent, onToken, signal) {
        await this.assertAccess(id, token);
        const content = rawContent.trim();
        if (!content)
            throw new common_1.BadRequestException('Message cannot be empty');
        if (content.length > 600)
            throw new common_1.BadRequestException('Message must be 600 characters or fewer');
        const accepted = await this.saveCustomerMessage(id, content);
        if (!accepted) {
            const settings = await this.settings.getAll();
            return this.sendCanned(id, 'SYSTEM', this.fallback(settings, 'daily_limit'), onToken);
        }
        this.emitMessage(accepted.customerMessage);
        const current = accepted.conversation;
        const settings = await this.settings.getAll();
        const userReportedFailure = FAILURE_FEEDBACK.test(content);
        if (current.status !== 'AI') {
            return this.sendCanned(id, 'SYSTEM', this.humanMessage(settings), onToken);
        }
        if (INJECTION_ATTEMPT.test(content)) {
            return this.sendCanned(id, 'ASSISTANT', 'I cannot access other customers’ orders or private data. I can only help with White House website questions — menu, store hours, delivery, payment steps, or your own order status.', onToken);
        }
        const risk = HIGH_RISK.find(([pattern]) => pattern.test(content))?.[1];
        if (risk) {
            await this.tools.execute('request_human', { reason: risk }, id);
            return this.sendCanned(id, 'ASSISTANT', this.humanMessage(settings), onToken);
        }
        if (userReportedFailure) {
            const failure = await this.prisma.conversation.update({
                where: { id }, data: { failedAnswers: { increment: 1 } }, select: { failedAnswers: true },
            });
            current.failedAnswers = failure.failedAnswers;
            if (failure.failedAnswers >= 2) {
                await this.tools.execute('request_human', { reason: 'failed_answers' }, id);
                return this.sendCanned(id, 'ASSISTANT', this.humanMessage(settings), onToken);
            }
        }
        if (!settings.assistant.enabled) {
            return this.sendCanned(id, 'SYSTEM', this.fallback(settings, 'disabled'), onToken);
        }
        const primaryModel = process.env.ASSISTANT_MODEL?.trim();
        const escalationModel = process.env.ASSISTANT_ESCALATION_MODEL?.trim();
        const model = current.failedAnswers > 0 ? (escalationModel || primaryModel) : primaryModel;
        if (!model || !process.env.ANTHROPIC_API_KEY?.trim()) {
            return this.replyLocally(id, content, settings, onToken);
        }
        const messages = await this.providerHistory(id);
        const system = (0, prompt_1.buildSystemPrompt)(settings, this.settings.isOpenAt(settings));
        const toolLog = [];
        let inputTokens = 0;
        let outputTokens = 0;
        let finalText = '';
        let budgetBlocked = false;
        let providerFailed = false;
        for (let turnIndex = 0; turnIndex < MAX_TOOL_TURNS; turnIndex++) {
            let inputReserve;
            try {
                inputReserve = this.llm.countTokens
                    ? await this.llm.countTokens({ system, messages, tools: tools_1.ASSISTANT_TOOLS, model })
                    : this.estimateTokens(system, messages, tools_1.ASSISTANT_TOOLS);
            }
            catch {
                providerFailed = true;
                break;
            }
            const reserve = inputReserve + MAX_OUTPUT_TOKENS;
            const budget = this.dailyTokenBudget();
            const day = new Date().toISOString().slice(0, 10);
            if (!(await this.reserveTokens(day, reserve, budget))) {
                budgetBlocked = true;
                break;
            }
            let turn;
            try {
                for await (const event of this.llm.chat({ system, messages, tools: tools_1.ASSISTANT_TOOLS, model, signal })) {
                    if (event.type === 'text_delta') {
                        finalText += event.text;
                        onToken(event.text);
                    }
                    else
                        turn = event;
                }
            }
            catch {
                await this.settleTokens(day, reserve, 0);
                logger.warn('Assistant provider request failed');
                providerFailed = true;
                break;
            }
            if (!turn) {
                await this.settleTokens(day, reserve, 0);
                providerFailed = true;
                break;
            }
            inputTokens += turn.inputTokens;
            outputTokens += turn.outputTokens;
            await this.settleTokens(day, reserve, turn.inputTokens + turn.outputTokens);
            const calls = turn.blocks.filter((block) => block.type === 'tool_use');
            if (!calls.length)
                break;
            messages.push({ role: 'assistant', content: turn.blocks });
            const results = [];
            for (const call of calls) {
                let result;
                try {
                    result = await this.tools.execute(call.name, call.input, id);
                }
                catch {
                    result = { error: 'That request could not be completed. Ask a short follow-up question or request a person.' };
                }
                toolLog.push({ name: call.name, input: this.safeToolInput(call.name, call.input) });
                results.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(result) });
            }
            messages.push({ role: 'user', content: results });
        }
        if (budgetBlocked) {
            const fallback = this.fallback(settings, 'budget');
            if (finalText) {
                finalText += `\n\n${fallback}`;
                onToken(`\n\n${fallback}`);
            }
            else {
                finalText = fallback;
                onToken(finalText);
            }
        }
        else if (providerFailed || !finalText.trim()) {
            const fallback = this.fallback(settings, 'unavailable');
            if (!finalText.trim()) {
                finalText = fallback;
                onToken(finalText);
            }
            else {
                finalText += `\n\n${fallback}`;
                onToken(`\n\n${fallback}`);
            }
        }
        const isFailure = TWO_FAILED_ANSWERS.test(finalText);
        if (isFailure) {
            const updated = await this.prisma.conversation.update({ where: { id }, data: { failedAnswers: { increment: 1 } }, select: { failedAnswers: true } });
            if (updated.failedAnswers >= 2) {
                await this.tools.execute('request_human', { reason: 'failed_answers' }, id);
                const handoff = '\n\nI’ve asked a team member to help with this.';
                finalText += handoff;
                onToken(handoff);
            }
        }
        else if (!userReportedFailure) {
            await this.prisma.conversation.update({ where: { id }, data: { failedAnswers: 0 } });
        }
        const assistantMessage = await this.prisma.message.create({
            data: {
                conversationId: id, role: 'ASSISTANT', content: finalText,
                toolCalls: toolLog.length ? toolLog : client_1.Prisma.JsonNull,
                tokensIn: inputTokens, tokensOut: outputTokens,
            },
        });
        this.emitMessage(assistantMessage);
        logger.log(JSON.stringify({ event: 'reply', conversationId: id, tokensIn: inputTokens, tokensOut: outputTokens }));
        return { messageId: assistantMessage.id, status: (await this.prisma.conversation.findUnique({ where: { id }, select: { status: true } }))?.status };
    }
    async replyLocally(id, content, settings, onToken) {
        const question = content.toLocaleLowerCase().replace(/[’‘]/g, "'");
        if (MENU_QUESTION.test(question)) {
            const popular = /\b(popular|best.?seller|recommend|what(?:'s| is) good)\b/i.test(question);
            const tag = popular ? 'popular' : /\b(vegetarian|vegan|veggie|veg)\b/i.test(question) ? 'veg' : /\bspicy\b/i.test(question) ? 'spicy' : undefined;
            const query = question
                .replace(/\b(?:what|do|does|you|have|can|i|see|show|me|the|menu|please|any|your|dish(?:es)?|food|items?|list|available|today|want|like|price|of|cost|is|are|there|popular|best.?seller|recommend(?:ation)?|good|on|offer)\b/g, ' ')
                .replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim().replace(/\s+/g, ' ');
            try {
                const result = await this.tools.execute('search_menu', { ...(query ? { query: query.slice(0, 100) } : {}), ...(tag ? { tag } : {}) }, id);
                const items = result.items.slice(0, 6);
                const answer = items.length
                    ? `${popular ? 'Some popular choices' : 'Here are some available dishes'}:\n${items.map((item) => `• ${item.name} — ${item.priceFormatted}${item.description ? `: ${item.description}` : ''}`).join('\n')}\n\nVisit the menu to see all dishes and options.`
                    : 'I could not find an available dish matching that. Ask me for the full menu or popular dishes.';
                return this.sendCanned(id, 'ASSISTANT', answer, onToken);
            }
            catch {
                return this.sendCanned(id, 'ASSISTANT', 'I cannot load the menu right now. Please try again or contact our team.', onToken);
            }
        }
        if (DELIVERY_QUESTION.test(question)) {
            if (!settings.delivery.deliveryEnabled) {
                return this.sendCanned(id, 'ASSISTANT', 'Delivery is not available right now. Pickup may still be available at checkout.', onToken);
            }
            const format = (minor) => {
                try {
                    return new Intl.NumberFormat(settings.store.locale, { style: 'currency', currency: settings.store.currency }).format(minor / 100);
                }
                catch {
                    return `${settings.store.currency} ${(minor / 100).toFixed(2)}`;
                }
            };
            const fees = settings.delivery.zones.length
                ? settings.delivery.zones.map((zone) => `${zone.name}: ${format(zone.feeMinor)}`).join('; ')
                : `Base delivery fee: ${format(settings.delivery.baseFeeMinor)}`;
            const minimum = settings.delivery.minOrderMinor > 0 ? ` Minimum order: ${format(settings.delivery.minOrderMinor)}.` : '';
            const free = settings.delivery.freeAboveMinor == null ? '' : ` Delivery is free above ${format(settings.delivery.freeAboveMinor)}.`;
            return this.sendCanned(id, 'ASSISTANT', `${fees}.${minimum}${free} The final fee is confirmed at checkout.`, onToken);
        }
        if (PAYMENT_QUESTION.test(question) || ORDERING_QUESTION.test(question)) {
            return this.sendCanned(id, 'ASSISTANT', 'Payment is by bank transfer during checkout. Your account details are shown securely there. Upload your transfer proof with the order; our team reviews it. I cannot confirm payment in chat.', onToken);
        }
        if (TRACKING_QUESTION.test(question)) {
            const code = content.match(/\border code:\s*([a-z0-9-]{3,30})/i)?.[1];
            const phone = content.match(/\bphone number:\s*([^.;\n]{6,30})/i)?.[1]?.trim();
            if (!code || !phone) {
                return this.sendCanned(id, 'ASSISTANT', 'I can check your order after you provide the order code and the phone number used at checkout. Use “Track my order” and enter both details.', onToken);
            }
            try {
                const result = await this.tools.execute('track_order', { code, phone }, id);
                const answer = result.found && result.order
                    ? `Order ${result.order.code} is currently ${result.order.status.toLocaleLowerCase().replace(/_/g, ' ')}.`
                    : result.message || 'I could not find that order. Please check the code and phone number.';
                return this.sendCanned(id, 'ASSISTANT', answer, onToken);
            }
            catch {
                return this.sendCanned(id, 'ASSISTANT', 'I cannot check the order right now. Please try again or contact our team.', onToken);
            }
        }
        if (STORE_QUESTION.test(question)) {
            const hours = HOUR_DAYS.map(([day, label]) => {
                const entry = settings.hours[day];
                return `${label}: ${entry.closed ? 'closed' : `${entry.open}–${entry.close}`}`;
            }).join('; ');
            const contacts = [
                settings.store.phone && `Phone: ${settings.store.phone}`,
                settings.store.whatsapp && `WhatsApp: ${settings.store.whatsapp}`,
                settings.store.email && `Email: ${settings.store.email}`,
            ].filter(Boolean).join('. ');
            const details = [
                `We are ${this.settings.isOpenAt(settings) ? 'open' : 'closed'} right now. Opening hours (${settings.store.timezone}): ${hours}.`,
                settings.store.address && `Address: ${settings.store.address}.`,
                contacts,
            ].filter(Boolean).join(' ');
            return this.sendCanned(id, 'ASSISTANT', details, onToken);
        }
        if (GREETING.test(question)) {
            return this.sendCanned(id, 'ASSISTANT', 'Hi! I can help with the menu, popular dishes, opening hours, delivery fees, payment steps, or your order status. What would you like to know?', onToken);
        }
        if (THANKS.test(question)) {
            return this.sendCanned(id, 'ASSISTANT', 'You’re welcome. If you need help with the menu, delivery, payment, or your order, I’m here.', onToken);
        }
        return this.sendCanned(id, 'ASSISTANT', 'I can only help with questions about the White House website — our menu, opening hours, delivery, payment steps, or your own order status. Please ask something related to that.', onToken);
    }
    async adminList(statusRaw) {
        const status = statusRaw?.trim().toUpperCase();
        if (status && !Object.values(client_1.ConvStatus).includes(status))
            throw new common_1.BadRequestException('Unknown conversation status');
        return this.prisma.conversation.findMany({
            where: status ? { status: status } : { status: 'NEEDS_HUMAN' },
            orderBy: { updatedAt: 'desc' }, take: 100,
            select: {
                id: true, channel: true, status: true, assignedToId: true, orderCode: true, handoffReason: true, createdAt: true, updatedAt: true,
                assignedTo: { select: { name: true } },
                messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { role: true, content: true, createdAt: true } },
            },
        });
    }
    async adminDetail(id) {
        const conversation = await this.prisma.conversation.findUnique({
            where: { id },
            select: {
                id: true, channel: true, status: true, assignedToId: true, orderCode: true, handoffReason: true, createdAt: true, updatedAt: true,
                assignedTo: { select: { name: true } },
                messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, toolCalls: true, tokensIn: true, tokensOut: true, createdAt: true } },
            },
        });
        if (!conversation)
            throw new common_1.NotFoundException();
        return conversation;
    }
    async takeOver(id, staff) {
        const conversation = await this.prisma.conversation.update({
            where: { id }, data: { status: 'HUMAN', assignedToId: staff.id }, select: { id: true, status: true, assignedToId: true },
        }).catch(() => { throw new common_1.NotFoundException(); });
        this.events.emitAdmin('assistant:handoff', { conversationId: id, status: 'HUMAN', assignedToId: staff.id, at: new Date().toISOString() });
        return conversation;
    }
    async staffReply(id, contentRaw, staff) {
        const content = contentRaw.trim();
        if (!content)
            throw new common_1.BadRequestException('Reply cannot be empty');
        const conversation = await this.prisma.conversation.update({
            where: { id }, data: { status: 'HUMAN', assignedToId: staff.id }, select: { id: true },
        }).catch(() => { throw new common_1.NotFoundException(); });
        const message = await this.prisma.message.create({ data: { conversationId: conversation.id, role: 'STAFF', content } });
        this.emitMessage(message);
        return message;
    }
    async close(id) {
        return this.prisma.conversation.update({ where: { id }, data: { status: 'CLOSED' }, select: { id: true, status: true } })
            .catch(() => { throw new common_1.NotFoundException(); });
    }
    async saveCustomerMessage(id, content) {
        const today = new Date().toISOString().slice(0, 10);
        return this.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT "id" FROM "Conversation" WHERE "id" = ${id} FOR UPDATE`;
            const conversation = await tx.conversation.findUnique({ where: { id } });
            if (!conversation)
                throw new common_1.NotFoundException();
            const count = conversation.dailyMessageDate === today ? conversation.dailyMessageCount : 0;
            if (count >= DAILY_CUSTOMER_MESSAGES)
                return null;
            await tx.conversation.update({
                where: { id }, data: { dailyMessageDate: today, dailyMessageCount: count + 1 },
            });
            const customerMessage = await tx.message.create({ data: { conversationId: id, role: 'CUSTOMER', content } });
            return { conversation: { ...conversation, dailyMessageCount: count + 1, dailyMessageDate: today }, customerMessage };
        });
    }
    async providerHistory(id) {
        const rows = await this.prisma.message.findMany({
            where: { conversationId: id, role: { in: ['CUSTOMER', 'ASSISTANT'] } },
            orderBy: { createdAt: 'desc' }, take: MAX_CONTEXT_MESSAGES,
            select: { role: true, content: true },
        });
        return rows.reverse().map((row) => ({ role: row.role === 'CUSTOMER' ? 'user' : 'assistant', content: row.content }));
    }
    async sendCanned(id, role, content, onToken) {
        onToken(content);
        const message = await this.prisma.message.create({ data: { conversationId: id, role, content } });
        this.emitMessage(message);
        return { messageId: message.id, status: (await this.prisma.conversation.findUnique({ where: { id }, select: { status: true } }))?.status };
    }
    emitMessage(message) {
        this.events.emitAdmin('assistant:message', {
            conversationId: message.conversationId,
            message: { id: message.id, role: message.role, content: message.content, createdAt: message.createdAt },
        });
    }
    humanMessage(settings) {
        return `I’ve asked a team member to help. ${this.contactLine(settings)}`.trim();
    }
    fallback(settings, reason) {
        const closed = !this.settings.isOpenAt(settings);
        const afterHours = closed && settings.assistant.afterHoursMessage ? `${settings.assistant.afterHoursMessage} ` : '';
        const issue = reason === 'daily_limit'
            ? 'This chat has reached its daily message limit.'
            : reason === 'budget'
                ? 'I can’t continue this chat right now.'
                : 'I can’t answer through chat right now.';
        return `${afterHours}${issue} ${this.contactLine(settings)}`.trim();
    }
    contactLine(settings) {
        const contacts = [settings.store.phone, settings.store.whatsapp, settings.store.email].filter(Boolean);
        return contacts.length ? `Please contact our team at ${contacts.join(' or ')}.` : 'Please contact the store directly for help.';
    }
    dailyTokenBudget() {
        const raw = process.env.ASSISTANT_DAILY_TOKEN_BUDGET;
        const value = raw == null || raw.trim() === '' ? 100_000 : Number(raw);
        return Number.isSafeInteger(value) && value >= 0 ? value : 100_000;
    }
    estimateTokens(system, messages, tools) {
        const chars = JSON.stringify({ system, messages, tools }).length;
        return Math.ceil(chars / 3);
    }
    async reserveTokens(day, reserve, budget) {
        if (reserve > budget)
            return false;
        return this.prisma.$transaction(async (tx) => {
            await tx.assistantDailyUsage.upsert({ where: { day }, create: { day, usedTokens: 0 }, update: { usedTokens: { increment: 0 } } });
            const updated = await tx.assistantDailyUsage.updateMany({
                where: { day, usedTokens: { lte: budget - reserve } }, data: { usedTokens: { increment: reserve } },
            });
            return updated.count === 1;
        });
    }
    async settleTokens(day, reserved, actual) {
        await this.prisma.assistantDailyUsage.update({ where: { day }, data: { usedTokens: { increment: actual - reserved } } });
    }
    safeToolInput(name, input) {
        if (name === 'track_order')
            return { code: '[redacted]', phone: '[redacted]' };
        const redact = (value) => {
            if (typeof value === 'string')
                return /\+?\d[\d\s().-]{8,}\d/.test(value) ? '[redacted]' : value;
            if (Array.isArray(value))
                return value.map(redact);
            if (value && typeof value === 'object') {
                return Object.fromEntries(Object.entries(value).map(([key, item]) => [
                    key, /phone|mobile|telephone/i.test(key) ? '[redacted]' : redact(item),
                ]));
            }
            return value;
        };
        return redact(input);
    }
};
exports.AssistantService = AssistantService;
exports.AssistantService = AssistantService = __decorate([
    (0, common_1.Injectable)(),
    __param(4, (0, common_1.Inject)(llm_provider_1.LLM_PROVIDER)),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        settings_service_1.SettingsService,
        tools_1.AssistantTools,
        events_gateway_1.EventsGateway, Object])
], AssistantService);
//# sourceMappingURL=assistant.service.js.map