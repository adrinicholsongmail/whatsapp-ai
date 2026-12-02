import test from "node:test";
import assert from "node:assert/strict";
import { handleAI, isUnansweredBusinessQuestion, isUnverifiedPaymentMethodQuestion } from "../modules/ai.js";

test("AI fallback hands unverified questions to a human when no key is configured", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const result = await handleAI("Can I book tonight?", "+966500000000");
    assert.equal(result.handoff, true);
    assert.equal(result.reason, "ai_unavailable");
    assert.match(result.reply, /أتأكد|check/i);
  } finally {
    if (previousKey !== undefined) process.env.OPENAI_API_KEY = previousKey;
  }
});


test("unmatched service questions trigger automatic handoff without requiring a human request", () => {
  assert.equal(isUnansweredBusinessQuestion("Do you serve Dhahran?"), true);
  assert.equal(isUnansweredBusinessQuestion("Can I get a female therapist?"), true);
  assert.equal(isUnansweredBusinessQuestion("هل تقدمون خدمة في الخبر؟"), true);
});

test("simple booking requests continue through the booking flow", () => {
  assert.equal(isUnansweredBusinessQuestion("Can I book for tonight?"), false);
  assert.equal(isUnansweredBusinessQuestion("Book a massage for tonight?"), false);
  assert.equal(isUnansweredBusinessQuestion("أبغى أحجز موعد بكرة"), false);
});

test("ordinary booking answers are not misclassified as questions", () => {
  assert.equal(isUnansweredBusinessQuestion("Thursday at 7"), false);
  assert.equal(isUnansweredBusinessQuestion("The same address"), false);
});

test("unsupported payment methods always require coordinator review", () => {
  assert.equal(isUnverifiedPaymentMethodQuestion("Do you accept Tabby?"), true);
  assert.equal(isUnverifiedPaymentMethodQuestion("Can I pay with Tamara or Mada?"), true);
  assert.equal(isUnverifiedPaymentMethodQuestion("هل تقبلون تابي أو تمارا؟"), true);
  assert.equal(isUnverifiedPaymentMethodQuestion("Is 7 pm available?"), false);
});
