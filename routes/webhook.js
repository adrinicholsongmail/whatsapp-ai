import express from "express";

import { detectIntent, generateReply } from "../modules/ai.js";
import { getSession, finalizeBooking } from "../modules/bookingEngine.js";
import { getLastCustomerBooking, cancelBooking } from "../modules/database.js";
import { notifyDriver } from "../modules/dispatchSystem.js";
import { parseLocationFromWhatsApp } from "../modules/locationParser.js";

const router = express.Router();

router.post("/webhook", async (req, res) => {

  const phone = req.body.From;
  const msg = req.body.Body || "";

  const session = getSession(phone);

  const intent = await detectIntent(msg);

  const last = await getLastCustomerBooking(phone);

  // Cancel
  if (intent.intent === "cancel") {
    await cancelBooking(phone);
    return res.send(`<Response><Message>Cancelled</Message></Response>`);
  }

  // Merge session data
  Object.assign(session, intent);

  // Parse location
  const location = await parseLocationFromWhatsApp(req);
  if (location) {
    session.location = location;
  }

  // Booking condition
  if (session.service && session.time && session.therapist && session.location) {

    const booking = await finalizeBooking(session, phone, session.location);

    const today = new Date().toISOString().split("T")[0];

    if (booking.appointment_time.startsWith(today)) {
      await notifyDriver(booking);
    }

    return res.send(`<Response><Message>✅ Booked</Message></Response>`);
  }

  // AI reply
  const reply = await generateReply(msg, session, last);

  res.send(`<Response><Message>${reply}</Message></Response>`);

});

export default router;