import test from "node:test";
import assert from "node:assert/strict";
import { detectLanguage, localizeReply } from "../modules/localization.js";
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
    getPauseMessage()
  ];
  for (const prompt of prompts) {
    const result = localizeReply(prompt, "en");
    assert.equal(hasArabic(result), false, "English reply should contain no Arabic: " + result);
  }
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
