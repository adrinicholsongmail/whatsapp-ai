# Revive WhatsApp assistant

## Human handoff

The assistant stores the conversation in Supabase and pauses AI replies when a case needs a person. Configure these Railway variables before relying on phone alerts:

- `HANDOFF_NOTIFICATION_TO`: one or more coordinator mobile numbers in E.164 format, comma-separated. These receive SMS alerts.
- `TWILIO_SMS_FROM`: an SMS-capable Twilio sender in E.164 format.
- `HANDOFF_STAFF_WHATSAPP`: coordinator WhatsApp number(s) allowed to issue staff commands, comma-separated. Use the coordinator's separate personal/work number, not the Twilio API sender number.

Staff commands are sent from an allowlisted WhatsApp number to the Twilio WhatsApp sender:

- `!reply +966XXXXXXXXX | Your message` sends a message to that customer using the Revive Twilio sender and keeps AI paused.
- `!return +966XXXXXXXXX` returns that saved conversation to AI. The current booking state is preserved.

The customer-service window is limited by WhatsApp: free-form replies are available for 24 hours after the customer's last message. If a staff reply cannot be sent, the command chat reports that a template or a new customer message may be needed.

For Sandbox testing, the coordinator's command number must also join the Twilio Sandbox. A staff command from a number outside `HANDOFF_STAFF_WHATSAPP` is rejected.

## Local checks

Run `npm test` for the local automated tests. The mock transport verifies command routing without sending actual WhatsApp messages or SMS. A real handoff test also requires the Railway variables above and a Twilio Sandbox participant.

Keep credentials in Railway variables or a local `.env` file. Never commit `.env` or Twilio/Supabase credentials.
