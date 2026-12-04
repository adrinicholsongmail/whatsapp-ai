import cron from "node-cron";
import twilio from "twilio";
import { getUndispatchedBookings, markDispatched } from "./database.js";

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

export async function notifyDriver(b) {
  const msg = `🚗 Pickup

📍 ${b.address}
https://maps.google.com/?q=${b.latitude},${b.longitude}

⏰ ${b.appointment_time}
💆 ${b.therapist}
⏱ ${b.duration} min`;

  await client.messages.create({
    from: process.env.TWILIO_WHATSAPP_NUMBER,
    to: process.env.DRIVER_WHATSAPP,
    body: msg
  });
}

async function dispatchToday() {
  const today = new Date().toISOString().split("T")[0];

  const bookings = await getUndispatchedBookings(today);

  for (const b of bookings) {
    await notifyDriver(b);
    await markDispatched(b.id);
  }
}

export function startDispatchScheduler() {
  cron.schedule("0 10 * * *", dispatchToday);
}