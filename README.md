# Revive WhatsApp assistant

## Human handoff

The assistant stores the conversation in Supabase and pauses AI replies when a case needs a person. Handoff alerts are sent through the configured WhatsApp provider (WAIA Connect in production). Configure these Railway variables:

- `HANDOFF_NOTIFICATION_TO`: one or more coordinator WhatsApp numbers in E.164 format, comma-separated. These receive WhatsApp alerts.
- `HANDOFF_STAFF_WHATSAPP`: coordinator WhatsApp number(s) allowed to issue staff commands, comma-separated. Use the coordinator's separate personal/work number, not the Twilio API sender number.

Once each day, staff should send `READY` from an allowlisted WhatsApp number to the WAIA-connected business number. This opens the 24-hour WhatsApp service window for that staff recipient; the app ignores the ping and does not treat it as a customer inquiry. The window is per staff recipient and must be reopened before it expires.

Staff commands are sent from an allowlisted WhatsApp number to the WAIA-connected business number:

- `!reply +966XXXXXXXXX | Your message` sends a message to that customer using the Revive business number and keeps AI paused.
- `!return +966XXXXXXXXX` returns that saved conversation to AI. The current booking state is preserved.

The customer-service window is per recipient. A staff `READY` message opens the window only for alerts to that staff number; it does not open a window for customers. If an alert cannot be sent because the staff window expired, check WAIA delivery status and have staff send `READY` again.

A staff command from a number outside `HANDOFF_STAFF_WHATSAPP` is rejected.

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

Run `npm test` for the local automated tests. The mock transport verifies command routing without sending actual WhatsApp messages.

Keep credentials in Railway variables or a local `.env` file. Never commit `.env` or Twilio/Supabase credentials.


## Analytics and staff controls

The system stores customer conversations and booking records in Supabase. Every inbound message opens or updates a 24-hour contact session, with WAIA Connect click-to-WhatsApp referral details saved when the provider supplies them. New booking records link to that session so contact-to-booking reports can be calculated.

The booking flow's calculated total is a **quoted amount**, not proof of payment. Staff must record collections separately. Therapist assignment is also explicit; requested therapist gender does not count as an actual assignment.

From an authorized staff WhatsApp number, send:

- `!bookings today` — list today's bookings with their IDs.
- `!assign <booking-id> | Daisy` — record the therapist who was actually assigned. Use comma-separated names for a shared booking.
- `!paid <booking-id> | 150 | cash` — record money confirmed as collected. Use the actual amount and method.
- `!done <booking-id>` — mark a service as completed.
- `!report today`, `!report week`, or `!report month` — summarize contacts, bookings, conversion, quoted value, popular services, and assigned therapist bookings.
- `!campaign <Meta source ID> | Campaign name | YYYY-MM-DD | YYYY-MM-DD | Spend SAR` — connect campaign name/spend to the source ID that WAIA sends in ad referral events.

Reports use Saudi time for contact and booking-creation dates. Service and therapist sales use the scheduled appointment date. Shared booking revenue is divided evenly among assigned therapists in the therapist report. Payment totals include only staff-entered confirmed collections.

Supabase reporting views include daily funnel, service sales, therapist sales, campaign performance, customer lifetime history, non-booking contacts, and an operations booking list. They are private to the server service role; the app has no public analytics dashboard yet.

This tracking starts when the new app version is deployed. Historical chat exports are not automatically imported. Campaign attribution works only when WhatsApp provides a referral source; other ad activity and spend need a matching campaign record. Do not use customer messages or assistant estimates as proof of payment.
