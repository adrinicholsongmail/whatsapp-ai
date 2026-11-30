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

## WAIA Connect preparation

The app has an opt-in WAIA Connect transport. It is intentionally disabled by default: keep `WHATSAPP_PROVIDER=twilio` until a WAIA connection has been created, its webhook secret and connection ID are installed privately, and the database migration below has been applied.

After the provider trial is connected, configure these Railway service variables without posting their values in chat:

- `WHATSAPP_PROVIDER=waia_connect`
- `WAIA_CONNECT_API_KEY`
- `WAIA_CONNECT_CONNECTION_ID`
- `WAIA_CONNECT_WEBHOOK_SECRET`
- `WAIA_CONNECT_API_BASE_URL=https://api.waiaconnect.com`

Set the WAIA webhook URL to `https://<Railway-domain>/waia/webhook`. Apply `migrations/20261130_waia_webhook_events.sql` to the Revive Supabase project before enabling the provider; it gives WAIA event delivery durable deduplication and retry tracking. `/ready` reports whether the selected WhatsApp provider has its required configuration.

WAIA Connect device echoes save staff replies and pause AI for that customer, so staff can continue in the WhatsApp Business app. Staff can resume AI using the existing allowlisted `!return +966...` command sent to the connected business number. Real provider and Meta onboarding still requires the account owner to authorize the connection and configure the account's webhook in the provider dashboard.

## Local checks

Run `npm test` for the local automated tests. The mock transport verifies command routing without sending actual WhatsApp messages or SMS. A real handoff test also requires the Railway variables above and a Twilio Sandbox participant.

Keep credentials in Railway variables or a local `.env` file. Never commit `.env` or Twilio/Supabase credentials.
