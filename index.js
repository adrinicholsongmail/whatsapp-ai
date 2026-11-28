import express from "express";
import bodyParser from "body-parser";
import { handleIncomingMessage } from "./modules/bookingEngine.js";

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

app.post("/whatsapp/webhook", async (req, res) => {
  const from = req.body.From;
  if (!from) return res.sendStatus(400);

  // ?? FULL payload (important for location debugging)
  // Do not log customer phone numbers, message text, or shared location data.

  try {
    // ? PASS FULL BODY (fixes location issue)
    await handleIncomingMessage(from, req.body);

    // ? Prevent Twilio "OK" auto reply
    res.set("Content-Type", "text/xml");
    res.send("<Response></Response>");

  } catch (error) {
    console.error("Webhook processing failed:", error?.code || error?.message || "unknown error");
    res.sendStatus(error?.code === "DATABASE_NOT_CONFIGURED" ? 503 : 500);
  }
});

app.listen(3000, () => {
  console.log("Server running on port 3000");
});

