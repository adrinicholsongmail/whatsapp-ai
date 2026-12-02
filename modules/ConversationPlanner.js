// modules/ConversationPlanner.js

import { calculateFinalAmount, getServiceMenuMessage } from "./BookingPolicy.js";
import { findBusinessKnowledge } from "./BusinessKnowledge.js";
import { localizeReply } from "./localization.js";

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
  return total > 0 ? `\n\nالمجموع الحالي: ${total} ريال` : "";
}

export function planBusinessKnowledgeReply({
  text,
  current,
  getNextMissingQuestion
}) {
  const item = findBusinessKnowledge(text);

  if (!item) return null;

  const useEnglish = current.language === "en";
  let answer = useEnglish && ENGLISH_ANSWERS[item.id] ? ENGLISH_ANSWERS[item.id] : item.answer;

  if (isCuppingAddIntent(text)) {
    current.addOns = current.addOns || [];

    if (!current.addOns.includes("حجامة")) {
      current.addOns.push("حجامة");
    }

    current.extraMinutes = Math.max(Number(current.extraMinutes || 0), 15);

    answer = `نعم، نقدر نضيف الحجامة مع الجلسة ✅

الحجامة تضيف تقريباً 15 دقيقة على الموعد.
وقيمتها الإضافية 35 ريال.${formatTotal(current)}`;
  }

  let nextQuestion = getNextMissingQuestion(current);

  if (isMassageTypesQuestion(item) && !current.type) {
    nextQuestion = getServiceMenuMessage();
  }

  if (!nextQuestion) {
    return `${answer}\n\nإذا التفاصيل مناسبة لك، أقدر أرسل لك تأكيد الحجز.`;
  }

  return `${answer}\n\n${nextQuestion}`;
}