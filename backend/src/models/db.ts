import { Pool } from 'pg';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BusinessType {
  id: string;
  slug: string;
  name: string;
  qualifying_questions: Array<{ key: string; prompt: string }>;
}

export interface Agent {
  id: string;
  name: string;
  business_type_id: string;
  system_prompt: string;
  model: string;
  created_at: Date;
}

export interface Channel {
  id: string;
  agent_id: string;
  type: 'whatsapp' | 'voice_inbound' | 'voice_outbound';
  config: Record<string, unknown>;
}

export interface Conversation {
  id: string;
  channel_id: string;
  agent_id: string;
  contact_id: string;
  external_id: string;
  status: string;
  qualification_state: Record<string, string>;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: Date;
}

export interface Contact {
  id: string;
  phone: string | null;
  email: string | null;
  name: string | null;
  preferred_channel: 'whatsapp' | 'email' | 'call' | null;
  last_conversation_id: string | null;
}

export interface FollowUp {
  id: string;
  conversation_id: string;
  channel: 'whatsapp' | 'email' | 'call';
  status: 'pending' | 'sent' | 'failed';
  content: string;
  scheduled_at: Date;
  sent_at: Date | null;
  created_by: 'agent' | 'owner';
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

export const db = {
  // Business types
  async getBusinessType(id: string): Promise<BusinessType> {
    const { rows } = await pool.query('SELECT * FROM business_types WHERE id = $1', [id]);
    return rows[0];
  },
  async getBusinessTypeBySlug(slug: string): Promise<BusinessType> {
    const { rows } = await pool.query('SELECT * FROM business_types WHERE slug = $1', [slug]);
    return rows[0];
  },
  async listBusinessTypes(): Promise<BusinessType[]> {
    const { rows } = await pool.query('SELECT * FROM business_types ORDER BY name');
    return rows;
  },
  async upsertBusinessType(data: Omit<BusinessType, 'id'>): Promise<BusinessType> {
    const { rows } = await pool.query(
      `INSERT INTO business_types (slug, name, qualifying_questions)
       VALUES ($1, $2, $3)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, qualifying_questions = EXCLUDED.qualifying_questions
       RETURNING *`,
      [data.slug, data.name, JSON.stringify(data.qualifying_questions)]
    );
    return rows[0];
  },

  // Agents
  async getAgent(id: string): Promise<Agent> {
    const { rows } = await pool.query('SELECT * FROM agents WHERE id = $1', [id]);
    return rows[0];
  },
  async listAgents(): Promise<Agent[]> {
    const { rows } = await pool.query('SELECT * FROM agents ORDER BY created_at DESC');
    return rows;
  },
  async createAgent(data: Omit<Agent, 'id' | 'created_at'>): Promise<Agent> {
    const { rows } = await pool.query(
      `INSERT INTO agents (name, business_type_id, system_prompt, model)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [data.name, data.business_type_id, data.system_prompt, data.model]
    );
    return rows[0];
  },
  async updateAgent(id: string, data: Partial<Omit<Agent, 'id' | 'created_at'>>): Promise<Agent> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (data.name !== undefined) { sets.push(`name = $${i++}`); vals.push(data.name); }
    if (data.system_prompt !== undefined) { sets.push(`system_prompt = $${i++}`); vals.push(data.system_prompt); }
    if (data.model !== undefined) { sets.push(`model = $${i++}`); vals.push(data.model); }
    if (data.business_type_id !== undefined) { sets.push(`business_type_id = $${i++}`); vals.push(data.business_type_id); }
    vals.push(id);
    const { rows } = await pool.query(`UPDATE agents SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`, vals);
    return rows[0];
  },
  async deleteAgent(id: string): Promise<void> {
    await pool.query('DELETE FROM agents WHERE id = $1', [id]);
  },

  // Channels
  async getChannel(id: string): Promise<Channel> {
    const { rows } = await pool.query('SELECT * FROM channels WHERE id = $1', [id]);
    return rows[0];
  },
  async getChannelByExternalId(agentId: string, type: string): Promise<Channel | null> {
    const { rows } = await pool.query(
      'SELECT * FROM channels WHERE agent_id = $1 AND type = $2 LIMIT 1',
      [agentId, type]
    );
    return rows[0] ?? null;
  },
  async listChannelsByAgent(agentId: string): Promise<Channel[]> {
    const { rows } = await pool.query('SELECT * FROM channels WHERE agent_id = $1', [agentId]);
    return rows;
  },
  async createChannel(data: Omit<Channel, 'id'>): Promise<Channel> {
    const { rows } = await pool.query(
      `INSERT INTO channels (agent_id, type, config) VALUES ($1, $2, $3) RETURNING *`,
      [data.agent_id, data.type, JSON.stringify(data.config)]
    );
    return rows[0];
  },
  async deleteChannel(id: string): Promise<void> {
    await pool.query('DELETE FROM channels WHERE id = $1', [id]);
  },

  // Contacts
  async upsertContact(phone: string | null, email?: string | null): Promise<Contact> {
    const { rows } = await pool.query(
      `INSERT INTO contacts (phone, email)
       VALUES ($1, $2)
       ON CONFLICT (phone) WHERE phone IS NOT NULL
       DO UPDATE SET email = COALESCE(EXCLUDED.email, contacts.email)
       RETURNING *`,
      [phone, email ?? null]
    );
    return rows[0];
  },
  async getContact(id: string): Promise<Contact> {
    const { rows } = await pool.query('SELECT * FROM contacts WHERE id = $1', [id]);
    return rows[0];
  },
  async updateContact(id: string, data: Partial<Omit<Contact, 'id'>>): Promise<Contact> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (data.name !== undefined) { sets.push(`name = $${i++}`); vals.push(data.name); }
    if (data.email !== undefined) { sets.push(`email = $${i++}`); vals.push(data.email); }
    if (data.preferred_channel !== undefined) { sets.push(`preferred_channel = $${i++}`); vals.push(data.preferred_channel); }
    if (data.last_conversation_id !== undefined) { sets.push(`last_conversation_id = $${i++}`); vals.push(data.last_conversation_id); }
    vals.push(id);
    const { rows } = await pool.query(`UPDATE contacts SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`, vals);
    return rows[0];
  },

  // Conversations
  async upsertConversation(data: {
    channelId: string;
    agentId: string;
    contactId: string;
    externalId: string;
  }): Promise<Conversation> {
    const { rows } = await pool.query(
      `INSERT INTO conversations (channel_id, agent_id, contact_id, external_id, status, qualification_state)
       VALUES ($1, $2, $3, $4, 'active', '{}')
       ON CONFLICT (external_id) DO UPDATE SET status = 'active'
       RETURNING *`,
      [data.channelId, data.agentId, data.contactId, data.externalId]
    );
    return rows[0];
  },
  async getConversation(id: string): Promise<Conversation> {
    const { rows } = await pool.query('SELECT * FROM conversations WHERE id = $1', [id]);
    return rows[0];
  },
  async getConversationByExternalId(externalId: string): Promise<Conversation | null> {
    const { rows } = await pool.query('SELECT * FROM conversations WHERE external_id = $1', [externalId]);
    return rows[0] ?? null;
  },
  async listConversations(filters: { status?: string; agentId?: string } = {}): Promise<Conversation[]> {
    const conditions: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (filters.status) { conditions.push(`status = $${i++}`); vals.push(filters.status); }
    if (filters.agentId) { conditions.push(`agent_id = $${i++}`); vals.push(filters.agentId); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(`SELECT * FROM conversations ${where} ORDER BY created_at DESC`, vals);
    return rows;
  },
  async updateConversation(id: string, data: { qualificationState?: Record<string, string>; status?: string }): Promise<void> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (data.qualificationState !== undefined) { sets.push(`qualification_state = $${i++}`); vals.push(JSON.stringify(data.qualificationState)); }
    if (data.status !== undefined) { sets.push(`status = $${i++}`); vals.push(data.status); }
    vals.push(id);
    if (sets.length > 0) {
      await pool.query(`UPDATE conversations SET ${sets.join(', ')} WHERE id = $${i}`, vals);
    }
  },
  async getConversationWithHistory(id: string): Promise<Conversation & { messages: Message[] }> {
    const conv = await db.getConversation(id);
    const messages = await db.getRecentMessages(id, 20);
    return { ...conv, messages };
  },

  // Messages
  async saveMessage(conversationId: string, role: 'user' | 'assistant', content: string): Promise<Message> {
    const { rows } = await pool.query(
      `INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3) RETURNING *`,
      [conversationId, role, content]
    );
    return rows[0];
  },
  async getRecentMessages(conversationId: string, limit: number): Promise<Message[]> {
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT $2
       ) sub ORDER BY created_at ASC`,
      [conversationId, limit]
    );
    return rows;
  },

  // Documents
  async createDocument(agentId: string, filename: string, s3Key: string): Promise<{ id: string }> {
    const { rows } = await pool.query(
      `INSERT INTO documents (agent_id, filename, s3_key) VALUES ($1, $2, $3) RETURNING id`,
      [agentId, filename, s3Key]
    );
    return rows[0];
  },
  async markDocumentIndexed(id: string): Promise<void> {
    await pool.query('UPDATE documents SET vector_indexed_at = NOW() WHERE id = $1', [id]);
  },
  async listDocuments(agentId: string): Promise<{ id: string; filename: string; vector_indexed_at: Date | null }[]> {
    const { rows } = await pool.query(
      'SELECT id, filename, vector_indexed_at FROM documents WHERE agent_id = $1 ORDER BY created_at DESC',
      [agentId]
    );
    return rows;
  },

  // Follow-ups
  async createFollowUp(data: Omit<FollowUp, 'id' | 'sent_at'>): Promise<FollowUp> {
    const { rows } = await pool.query(
      `INSERT INTO follow_ups (conversation_id, channel, status, content, scheduled_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [data.conversation_id, data.channel, data.status, data.content, data.scheduled_at, data.created_by]
    );
    return rows[0];
  },
  async getFollowUp(id: string): Promise<FollowUp> {
    const { rows } = await pool.query('SELECT * FROM follow_ups WHERE id = $1', [id]);
    return rows[0];
  },
  async updateFollowUp(id: string, data: Partial<Pick<FollowUp, 'status' | 'sent_at' | 'content' | 'scheduled_at'>>): Promise<FollowUp> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (data.status !== undefined) { sets.push(`status = $${i++}`); vals.push(data.status); }
    if (data.sent_at !== undefined) { sets.push(`sent_at = $${i++}`); vals.push(data.sent_at); }
    if (data.content !== undefined) { sets.push(`content = $${i++}`); vals.push(data.content); }
    if (data.scheduled_at !== undefined) { sets.push(`scheduled_at = $${i++}`); vals.push(data.scheduled_at); }
    vals.push(id);
    const { rows } = await pool.query(`UPDATE follow_ups SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`, vals);
    return rows[0];
  },
  async listFollowUps(conversationId: string): Promise<FollowUp[]> {
    const { rows } = await pool.query(
      'SELECT * FROM follow_ups WHERE conversation_id = $1 ORDER BY scheduled_at ASC',
      [conversationId]
    );
    return rows;
  },

  // Call campaigns
  async createCampaign(agentId: string, prospectList: string[], scheduledAt: Date) {
    const { rows } = await pool.query(
      `INSERT INTO call_campaigns (agent_id, prospect_list, status, scheduled_at)
       VALUES ($1, $2, 'pending', $3) RETURNING *`,
      [agentId, JSON.stringify(prospectList), scheduledAt]
    );
    return rows[0];
  },
  async listCampaigns(agentId?: string) {
    const { rows } = await pool.query(
      agentId
        ? 'SELECT * FROM call_campaigns WHERE agent_id = $1 ORDER BY scheduled_at DESC'
        : 'SELECT * FROM call_campaigns ORDER BY scheduled_at DESC',
      agentId ? [agentId] : []
    );
    return rows;
  },
};
