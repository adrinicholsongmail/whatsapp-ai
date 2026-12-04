import test from "node:test";
import assert from "node:assert/strict";
import { detectLanguage, localizeReply } from "../modules/localization.js";
import { planBusinessKnowledgeReply } from "../modules/ConversationPlanner.js";
import { isUnansweredBusinessQuestion } from "../modules/ai.js";
import {
  getPainAssessmentQuestion,
  getServiceMenuMessage,
  getPauseMessage
} from "../modules/BookingPolicy.js";
import {
  getAddressDetailsQuestion,
  getAddressTypeQuestion,
  getClarifiedQuestion,
  getGenderQuestion,
  getPeopleQuestion
} from "../modules/BookingExtractor.js";

const hasArabic = (value) => /[\u0600-\u06FF]/.test(value);

test("customer language detection follows the latest message and preserves it for numeric replies", () => {
  assert.equal(detectLanguage("Do you accept Tabby?"), "en");
  assert.equal(detectLanguage("هل تقبلون الدفع بالتقسيط؟"), "ar");
  assert.equal(detectLanguage("2", "en"), "en");
  assert.equal(detectLanguage("2", "ar"), "ar");
});

test("all fixed booking prompts render in English for an English conversation", () => {
  const prompts = [
    getServiceMenuMessage(),
    "كم تبغى تكون المدة؟ 60 أو 75 أو 90 أو 120 دقيقة؟",
    getPeopleQuestion(),
    getGenderQuestion(),
    "أي يوم تحب الموعد؟ مثال: اليوم، بكرة، الخميس الجاي.",
    "متى تحب الموعد؟ 🕐 مثال: 6pm أو ٦ الليل",
    "ارسل موقعك من قوقل ماب 📍",
    getAddressTypeQuestion(),
    getAddressDetailsQuestion({ addressType: "building" }),
    getAddressDetailsQuestion({ addressType: "house" }),
    getPainAssessmentQuestion(),
    "كم عدد الأشخاص؟ اكتب رقم مثل 2 أو 3.",
    getPauseMessage()
  ];
  for (const prompt of prompts) {
    const result = localizeReply(prompt, "en");
    assert.equal(hasArabic(result), false, "English reply should contain no Arabic: " + result);
  }
});

test("English FAQ answers and their follow-up booking questions contain no Arabic", () => {
  const cases = [
    ["Where are you located?", "We currently offer home massage in Jubail only"],
    ["Which massage is best?", "It depends on your goal"],
    ["Can I get a discount?", "Our prices reflect the home service"],
    ["Can I pay cash?", "Payment methods depend"],
    ["Can I book two people?", "Yes, we can book for more than one person"]
  ];
  for (const [text, expected] of cases) {
    const result = planBusinessKnowledgeReply({
      text: text.toLowerCase(),
      current: { language: "en" },
      getNextMissingQuestion: () => getServiceMenuMessage()
    });
    assert.ok(result, "Expected an FAQ response for " + text);
    assert.match(result, new RegExp(expected, "i"));
    assert.equal(hasArabic(result), false, "English FAQ should contain no Arabic: " + result);
  }
});

test("unknown Tabby question is routed to automatic human review", () => {
  const text = "do you accept tabby?";
  assert.equal(isUnansweredBusinessQuestion(text), true);
  assert.equal(planBusinessKnowledgeReply({
    text,
    current: { language: "en" },
    getNextMissingQuestion: () => getServiceMenuMessage()
  }), null);
});

test("English cupping add-on response is localized", () => {
  const current = { language: "en", type: "استرخاء", duration: 60, peopleCount: 1 };
  const result = planBusinessKnowledgeReply({
    text: "can i add cupping",
    current,
    getNextMissingQuestion: () => null
  });
  assert.match(result, /Yes, we can add cupping/);
  assert.equal(hasArabic(result), false);
});

test("dynamic unavailable-slot replies are translated with the offered times preserved", () => {
  const result = localizeReply("المعذرة، الوقت صار غير متاح.\\nالأوقات المتاحة: 15:00، 17:00\\n\\nوش الوقت المناسب لك؟", "en");
  assert.match(result, /Sorry, that time is no longer available/);
  assert.match(result, /15:00, 17:00/);
  assert.equal(hasArabic(result), false);
});

test("clarification replies preserve the question while translating the wrapper", () => {
  const result = localizeReply(getClarifiedQuestion(getAddressTypeQuestion()), "en");
  assert.match(result, /I didn’t catch your answer/);
  assert.match(result, /house\/villa or an apartment building/i);
  assert.equal(hasArabic(result), false);
});

test("Arabic conversations keep the approved Saudi Arabic wording", () => {
  const prompt = getServiceMenuMessage();
  assert.equal(localizeReply(prompt, "ar"), prompt);
});
