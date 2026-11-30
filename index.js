import express from "express";
import bodyParser from "body-parser";
import { handleIncomingMessage } from "./modules/bookingEngine.js";
import { validateTwilioWebhook } from "./modules/twilioSecurity.js";
import { handleWaiaEvent, parseWaiaWebhookBody, verifyWaiaWebhook } from "./modules/waiaConnectWebhook.js";

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.get("/ready", (_req, res) => {
  const whatsappProvider = (process.env.WHATSAPP_PROVIDER || "twilio").toLowerCase();
  const whatsappReady = whatsappProvider === "waia_connect"
    ? Boolean(
        process.env.WAIA_CONNECT_API_KEY &&
        process.env.WAIA_CONNECT_CONNECTION_ID &&
        process.env.WAIA_CONNECT_WEBHOOK_SECRET
      )
    : Boolean(
        process.env.USE_TWILIO === "true" &&
        process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_WHATSAPP_NUMBER &&
        process.env.TWILIO_WEBHOOK_URL
      );
  const checks = {
    supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
    whatsapp: whatsappReady,
    whatsappProvider,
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

app.post("/waia/webhook", express.raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  const secret = process.env.WAIA_CONNECT_WEBHOOK_SECRET;
  if (!secret) return res.sendStatus(503);
  if (!verifyWaiaWebhook(req.body, req.headers, secret)) return res.sendStatus(403);

  let event;
  try {
    event = parseWaiaWebhookBody(req.body);
  } catch {
    return res.sendStatus(400);
  }

  try {
    const result = await handleWaiaEvent(event);
    return res.status(200).json(result);
  } catch (error) {
    console.error("WAIA webhook processing failed:", error?.code || error?.message || "unknown error");
    const status = ["DATABASE_NOT_CONFIGURED", "WAIA_CONNECT_NOT_CONFIGURED"].includes(error?.code)
      ? 503
      : 500;
    return res.sendStatus(status);
  }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Server listening on port ${port}`));
