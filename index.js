import express from "express";
import bodyParser from "body-parser";
import { handleIncomingMessage } from "./modules/bookingEngine.js";
import { validateTwilioWebhook } from "./modules/twilioSecurity.js";

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.get("/ready", (_req, res) => {
  const checks = {
    supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
    twilio: Boolean(
      process.env.USE_TWILIO === "true" &&
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_NUMBER &&
      process.env.TWILIO_WEBHOOK_URL
    ),
    humanHandoff: Boolean(
      process.env.HANDOFF_NOTIFICATION_TO &&
      process.env.TWILIO_SMS_FROM &&
      process.env.HANDOFF_STAFF_WHATSAPP
    )
  };
  const ready = Object.values(checks).every(Boolean);
  res.status(ready ? 200 : 503).json({ ready, checks });
});

app.post("/whatsapp/webhook", async (req, res) => {
  const from = req.body.From;
  if (!from) return res.sendStatus(400);

  if (process.env.NODE_ENV === "production") {
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const webhookUrl = process.env.TWILIO_WEBHOOK_URL;
    if (!authToken || !webhookUrl) return res.sendStatus(503);
    if (!validateTwilioWebhook(req, authToken, webhookUrl)) {
      return res.sendStatus(403);
    }
  }

  try {
    await handleIncomingMessage(from, req.body);
    res.type("text/xml").send("<Response></Response>");
  } catch (error) {
    console.error("Webhook processing failed:", error?.code || error?.message || "unknown error");
    const status = ["DATABASE_NOT_CONFIGURED", "TWILIO_NOT_CONFIGURED"].includes(error?.code)
      ? 503
      : 500;
    res.sendStatus(status);
  }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Server listening on port ${port}`));
