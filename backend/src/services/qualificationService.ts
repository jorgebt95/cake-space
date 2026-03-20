import { db } from '../models/db';

export const qualificationService = {
  /**
   * Returns the prompt for the next unanswered qualifying question,
   * or null if all questions have been answered.
   */
  async getNextQuestion(conversationId: string): Promise<string | null> {
    const conv = await db.getConversation(conversationId);
    const agent = await db.getAgent(conv.agent_id);

    if (!agent.business_type_id) return null;

    const businessType = await db.getBusinessType(agent.business_type_id);
    if (!businessType?.qualifying_questions?.length) return null;

    const answered = conv.qualification_state ?? {};
    const next = businessType.qualifying_questions.find(q => !(q.key in answered));
    return next ? next.prompt : null;
  },

  /**
   * Record the answer to a specific qualifying question key.
   */
  async recordAnswer(conversationId: string, questionKey: string, answer: string): Promise<void> {
    const conv = await db.getConversation(conversationId);
    const updated = { ...(conv.qualification_state ?? {}), [questionKey]: answer };
    await db.updateConversation(conversationId, { qualificationState: updated });
  },

  /**
   * Infer which question the user just answered (the first unanswered one
   * is the one we most recently asked) and persist their reply.
   */
  async inferAndRecord(conversationId: string, userMessage: string): Promise<void> {
    const conv = await db.getConversation(conversationId);
    const agent = await db.getAgent(conv.agent_id);

    if (!agent.business_type_id) return;

    const businessType = await db.getBusinessType(agent.business_type_id);
    if (!businessType?.qualifying_questions?.length) return;

    const answered = conv.qualification_state ?? {};
    const unanswered = businessType.qualifying_questions.filter(q => !(q.key in answered));
    if (!unanswered.length) return;

    // The first unanswered question is the one we last sent — map the reply to it
    await this.recordAnswer(conversationId, unanswered[0].key, userMessage);
  },

  /**
   * Returns true if all qualifying questions have been answered.
   */
  async isComplete(conversationId: string): Promise<boolean> {
    return (await this.getNextQuestion(conversationId)) === null;
  },

  /**
   * Build a human-readable summary of collected qualification answers.
   */
  async buildContextString(conversationId: string): Promise<string> {
    const conv = await db.getConversation(conversationId);
    const state = conv.qualification_state ?? {};
    if (!Object.keys(state).length) return '';
    return Object.entries(state).map(([k, v]) => `${k}: ${v}`).join(', ');
  },
};
