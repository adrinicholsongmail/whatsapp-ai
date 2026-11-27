import express from "express";
import bodyParser from "body-parser";
import { handleIncomingMessage } from "./modules/bookingEngine.js";

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

app.post("/whatsapp/webhook", async (req, res) => {
  const from = req.body.From;

  // 🔍 FULL payload (important for location debugging)
  console.log("Incoming FULL payload:", req.body);

  try {
    // ✅ PASS FULL BODY (fixes location issue)
    await handleIncomingMessage(from, req.body);

    // ✅ Prevent Twilio "OK" auto reply
    res.set("Content-Type", "text/xml");
    res.send("<Response></Response>");

  } catch (error) {
    console.error("Webhook error:", error);
    res.sendStatus(500);
  }
});

app.listen(3000, () => {
  console.log("Server running on port 3000");
});
