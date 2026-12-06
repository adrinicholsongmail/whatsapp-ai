// modules/ConversationPlanner.js

import { calculateFinalAmount, getServiceMenuMessage } from "./BookingPolicy.js";
import { findBusinessKnowledge } from "./BusinessKnowledge.js";
import { localizeReply } from "./localization.js";

const ENGLISH_ANSWERS = {
  best_massage: `It depends on your goal:
- For rest and relaxation: choose relaxation.
- For soreness or muscle tightness: therapeutic may suit you.
- For exercise-related muscle fatigue: sports massage may help.
- For swelling or fluid retention: lymphatic massage may be suitable, depending on the situation.
- For firmer pressure: choose deep tissue.

What are you looking for: relaxation, pain relief, muscle tightness, or post-workout recovery?`,
  duration: `Available durations:
⏱ 60 minutes
⏱ 75 minutes
⏱ 90 minutes
⏱ 120 minutes`,
  pain: `Massage may help with muscle tightness or tension, but we can’t guarantee pain will resolve after one session.

To guide you safely:
When did the pain start, where is it, and was it caused by an injury or fall?`,
  professional_only: "We offer professional massage only: relaxation, therapeutic, sports, lymphatic, and deep-tissue massage. We don’t offer services outside professional massage.",
};

function isCuppingAddIntent(text = "") {
  return (
    (text.includes("حجامة") ||
      text.includes("حجام") ||
      text.includes("cupping")) &&
    (text.includes("ابي") ||
      text.includes("أبي") ||
      text.includes("ابغى") ||
      text.includes("أبغى") ||
      text.includes("اضف") ||
      text.includes("أضف") ||
      text.includes("مع") ||
      text.includes("كمان") ||
      text.includes("ايضا") ||
      text.includes("أيضا") ||
      text.includes("also") ||
      text.includes("add") ||
      text.includes("can i get"))
  );
}

function isMassageTypesQuestion(item) {
  return item?.id === "best_massage" || item?.id === "massage_types";
}

function formatTotal(current) {
  const total = calculateFinalAmount(current);
  if (total <= 0) return "";
  return current.language === "en"
    ? `\n\nCurrent total: ${total} SAR`
    : `\n\nالمجموع الحالي: ${total} ريال`;
}

export function planBusinessKnowledgeReply({
  text,
  current,
  getNextMissingQuestion
}) {
  const item = findBusinessKnowledge(text);

  if (!item) return null;

  const useEnglish = current.language === "en";
  const translatedAnswer = useEnglish
    ? ENGLISH_ANSWERS[item.id] || localizeReply(item.answer, "en")
    : item.answer;
  let answer = translatedAnswer;

  if (isCuppingAddIntent(text)) {
    current.addOns = current.addOns || [];

    if (!current.addOns.includes("حجامة")) {
      current.addOns.push("حجامة");
    }

    current.extraMinutes = Math.max(Number(current.extraMinutes || 0), 15);

    answer = useEnglish
      ? `Yes, we can add cupping to the session ✅\n\nIt adds about 15 minutes and costs an additional 35 SAR.${formatTotal(current)}`
      : `نعم، نقدر نضيف الحجامة مع الجلسة ✅
\n\nالحجامة تضيف تقريباً 15 دقيقة على الموعد.
وقيمتها الإضافية 35 ريال.${formatTotal(current)}`;
  }

  let nextQuestion = getNextMissingQuestion(current);

  if (isMassageTypesQuestion(item) && !current.type) {
    nextQuestion = getServiceMenuMessage();
  }

  if (!nextQuestion) {
    return useEnglish
      ? `${answer}\n\nIf these details look right, I can confirm the booking.`
      : `${answer}\n\nإذا التفاصيل مناسبة لك، أقدر أرسل لك تأكيد الحجز.`;
  }

  const localizedNextQuestion = useEnglish ? localizeReply(nextQuestion, "en") : nextQuestion;
  return `${answer}\n\n${localizedNextQuestion}`;
}
