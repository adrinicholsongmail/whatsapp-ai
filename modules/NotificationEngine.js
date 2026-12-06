// modules/NotificationEngine.js

import { sendMessage, sendMediaMessage } from "./twilioClient.js";

export async function sendFirstTimePromo(from, user) {
  if (user.profile.hasReceivedPromo) return;

  const english = user.current?.language === "en";
  await sendMessage(
    from,
    english
      ? `Hi there 👋
Welcome to Revive Massage.

We offer home massage in Jubail.
Would you like to book a session today?`
      : `هلا وغلا 👋
حياك الله في Revive Massage.

نقدم خدمة المساج المنزلي في الجبيل.
تبغى تحجز جلسة مساج اليوم؟`
  );

  if (process.env.PROMO_IMAGE_URL) {
    await sendMediaMessage(
      from,
      english ? "Here are our current offers 👇" : "هذه عروضنا الحالية 👇",
      process.env.PROMO_IMAGE_URL
    );
  }

  user.profile.hasReceivedPromo = true;
}