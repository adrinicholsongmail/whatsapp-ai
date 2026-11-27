// modules/NotificationEngine.js

import { sendMessage, sendMediaMessage } from "./twilioClient.js";

export async function sendFirstTimePromo(from, user) {
  if (user.profile.hasReceivedPromo) return;

  await sendMessage(
    from,
    `هلا وغلا 👋
حياك الله في Revive Massage.

نقدم خدمة المساج المنزلي في الجبيل.
تبغى تحجز جلسة مساج اليوم؟`
  );

  if (process.env.PROMO_IMAGE_URL) {
    await sendMediaMessage(
      from,
      "هذه عروضنا الحالية 👇",
      process.env.PROMO_IMAGE_URL
    );
  }

  user.profile.hasReceivedPromo = true;
}