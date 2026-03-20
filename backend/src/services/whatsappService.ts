import twilio from 'twilio';

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

export const whatsappService = {
  async send(to: string, body: string): Promise<void> {
    const toNumber = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`;
    const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER!;

    await client.messages.create({
      from: `whatsapp:${fromNumber}`,
      to: toNumber,
      body,
    });
  },
};
