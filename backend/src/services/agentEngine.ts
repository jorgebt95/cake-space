import Anthropic from '@anthropic-ai/sdk';
import { db } from '../models/db';
import { qualificationService } from './qualificationService';
import { ragService } from './ragService';
import { followUpService } from './followUpService';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export interface IncomingMessage {
  channelType: 'whatsapp' | 'voice_inbound' | 'voice_outbound';
  /** Call SID (voice) or "whatsapp:+1234567890" */
  externalId: string;
  userMessage: string;
  /** Phone number for contact upsert */
  fromPhone?: string;
  /** Agent ID — required for new conversations */
  agentId?: string;
  channelId?: string;
}

export const agentEngine = {
  /**
   * Core message handler: qualification → RAG → Claude reply → proactive follow-up scheduling.
   */
  async handleMessage(params: IncomingMessage): Promise<{ text: string }> {
    // 1. Resolve or create contact
    const contact = await db.upsertContact(params.fromPhone ?? params.externalId);

    // 2. Resolve or create conversation
    let conversation = await db.getConversationByExternalId(params.externalId);
    if (!conversation) {
      if (!params.agentId) throw new Error('agentId required for new conversations');
      conversation = await db.upsertConversation({
        channelId: params.channelId ?? '',
        agentId: params.agentId,
        contactId: contact.id,
        externalId: params.externalId,
      });
    }

    // 3. Record the user's reply to the most recent qualifying question
    await qualificationService.inferAndRecord(conversation.id, params.userMessage);
    await db.saveMessage(conversation.id, 'user', params.userMessage);

    // 4. If qualification is still in progress, ask the next question
    const nextQuestion = await qualificationService.getNextQuestion(conversation.id);
    if (nextQuestion) {
      await db.saveMessage(conversation.id, 'assistant', nextQuestion);
      // Schedule a follow-up check after the qualifying question too
      setImmediate(() => followUpService.scheduleIfNeeded(conversation!.id).catch(console.error));
      return { text: nextQuestion };
    }

    // 5. Build qualification context string for enriched RAG query
    const qualCtx = await qualificationService.buildContextString(conversation.id);
    const enrichedQuery = qualCtx
      ? `${params.userMessage} [customer profile: ${qualCtx}]`
      : params.userMessage;

    // 6. Retrieve relevant document chunks from vector DB
    const docContext = await ragService.retrieve(enrichedQuery, conversation.agent_id);

    // 7. Load conversation history (last 10 turns)
    const history = await db.getRecentMessages(conversation.id, 10);
    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [
      ...history.map(m => ({ role: m.role, content: m.content })),
    ];
    // Avoid duplicating the user message we just saved
    if (!messages.length || messages[messages.length - 1].content !== params.userMessage) {
      messages.push({ role: 'user', content: params.userMessage });
    }

    // 8. Build system prompt
    const agent = await db.getAgent(conversation.agent_id);
    const systemParts = [agent.system_prompt];
    if (qualCtx) systemParts.push(`Customer profile: ${qualCtx}`);
    if (docContext) systemParts.push(`Relevant knowledge base:\n${docContext}`);

    // 9. Call Claude
    const response = await anthropic.messages.create({
      model: agent.model ?? 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: systemParts.join('\n\n'),
      messages,
    });

    const replyText =
      response.content[0].type === 'text' ? response.content[0].text : 'I could not generate a response.';

    // 10. Persist assistant reply
    await db.saveMessage(conversation.id, 'assistant', replyText);

    // 11. Proactively schedule follow-up (non-blocking)
    setImmediate(() => followUpService.scheduleIfNeeded(conversation!.id).catch(console.error));

    return { text: replyText };
  },

  /**
   * Generate an opening script for outbound prospecting calls.
   */
  async getOpeningScript(agentId: string, contactContext?: string): Promise<string> {
    const agent = await db.getAgent(agentId);
    const systemParts = [agent.system_prompt];
    if (contactContext) systemParts.push(`Contact context: ${contactContext}`);

    const response = await anthropic.messages.create({
      model: agent.model ?? 'claude-sonnet-4-6',
      max_tokens: 256,
      system: systemParts.join('\n\n'),
      messages: [
        {
          role: 'user',
          content:
            'Generate a natural, concise opening greeting for a prospecting phone call. Be friendly and briefly explain who you are and why you are calling.',
        },
      ],
    });
    return response.content[0].type === 'text' ? response.content[0].text : 'Hello, how are you today?';
  },

  /**
   * Generate an AI-suggested follow-up message draft for a given channel.
   */
  async suggestFollowUp(
    conversationId: string,
    channel: 'email' | 'whatsapp' | 'call'
  ): Promise<string> {
    const conv = await db.getConversationWithHistory(conversationId);
    const qualCtx = await qualificationService.buildContextString(conversationId);
    const lastMessages = conv.messages
      .slice(-6)
      .map(m => `${m.role}: ${m.content}`)
      .join('\n');

    const channelTone: Record<string, string> = {
      email: 'formal and structured, suitable for an email',
      whatsapp: 'casual and concise, suitable for a WhatsApp message',
      call: 'conversational talking points for a phone call',
    };

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 300,
      system: 'You write concise follow-up messages on behalf of a business. Match the tone to the channel specified.',
      messages: [
        {
          role: 'user',
          content: [
            `Channel: ${channel} (tone: ${channelTone[channel]})`,
            qualCtx ? `Customer profile: ${qualCtx}` : '',
            `Recent conversation:\n${lastMessages}`,
            'Write a follow-up message. Only output the message text, no explanations.',
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
      ],
    });
    return response.content[0].type === 'text' ? response.content[0].text : '';
  },
};
