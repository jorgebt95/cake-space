import twilio from 'twilio';
import { db } from '../models/db';

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

export const twilioVoiceService = {
  async makeOutboundCall(toNumber: string, agentId: string): Promise<string> {
    const call = await client.calls.create({
      to: toNumber,
      from: process.env.TWILIO_PHONE_NUMBER!,
      url: `${process.env.BASE_URL}/webhooks/twilio/voice/outbound-start?agentId=${agentId}`,
      statusCallback: `${process.env.BASE_URL}/webhooks/twilio/voice/status`,
      statusCallbackMethod: 'POST',
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
    });
    return call.sid;
  },
};
