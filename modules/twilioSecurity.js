import twilio from "twilio";

export function validateTwilioWebhook(req, authToken, webhookUrl) {
  const signature = req?.headers?.["x-twilio-signature"];
  if (!signature || !authToken || !webhookUrl) return false;
  return twilio.validateRequest(authToken, signature, webhookUrl, req.body || {});
}

