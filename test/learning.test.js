import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeLearningQuestion,
  selectLearnedAnswer
} from "../modules/LearningEngine.js";
import { handleWaiaEvent } from "../modules/waiaConnectWebhook.js";

const now = Date.UTC(2026, 11, 2);
const recent = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();

function learnedCase(phone, human_response, extra = {}) {
  return {
    phone,
    customer_message: "Do you accept Tabby for payment?",
    human_response,
    category: "payment",
    created_at: recent,
    ...extra
  };
}

test("learning question normalization handles Arabic marks and punctuation", () => {
  assert.equal(normalizeLearningQuestion("  هَلْ تَقْبَلون؟ "), "هل تقبلون");
  assert.equal(normalizeLearningQuestion("Do you accept Tabby?"), "do you accept tabby");
});

test("learned answer requires matching question and agreement from two customers", () => {
  const one = [learnedCase("+966500000001", "We accept card and cash.")];
  assert.equal(selectLearnedAnswer("Do you accept Tabby for payment?", one, "payment", now), null);

  const agreement = [
    ...one,
    learnedCase("+966500000002", "We accept card and cash.")
  ];
  assert.equal(
    selectLearnedAnswer("Do you accept Tabby for payment?", agreement, "payment", now),
    "We accept card and cash."
  );
  assert.equal(selectLearnedAnswer("What payment methods do you accept?", agreement, "payment", now), null);
});

test("learning does not auto-answer conflicting, stale, or customer-specific replies", () => {
  const conflicting = [
    learnedCase("+966500000001", "We accept card and cash."),
    learnedCase("+966500000002", "We accept cash only.")
  ];
  assert.equal(selectLearnedAnswer("Do you accept Tabby for payment?", conflicting, "payment", now), null);

  const stale = [
    learnedCase("+966500000001", "We accept card and cash.", {
      created_at: new Date(now - 91 * 24 * 60 * 60 * 1000).toISOString()
    }),
    learnedCase("+966500000002", "We accept card and cash.", {
      created_at: new Date(now - 91 * 24 * 60 * 60 * 1000).toISOString()
    })
  ];
  assert.equal(selectLearnedAnswer("Do you accept Tabby for payment?", stale, "payment", now), null);

  const specific = [
    learnedCase("+966500000001", "Please call +966 50 123 4567."),
    learnedCase("+966500000002", "Please call +966 50 123 4567.")
  ];
  assert.equal(selectLearnedAnswer("Do you accept Tabby for payment?", specific, "payment", now), null);
});

test("WhatsApp device reply is recorded against the active handoff learning case", async () => {
  const recorded = [];
  const user = { current: { mode: "human", humanHandoffCaseId: "case_123" } };
  await handleWaiaEvent({
    id: "evt_device_reply",
    type: "message.echo",
    data: {
      origin: "device",
      message: { to: "966500000010", type: "text", text: { body: "We accept card and cash." } }
    }
  }, {
    claimWhatsAppWebhookEvent: async () => true,
    finishWhatsAppWebhookEvent: async () => {},
    loadUserStateFromDatabase: async () => user,
    recordHumanResponse: async (...args) => { recorded.push(args); },
    updateCustomerConversationMode: async () => {},
    saveMessageToDatabase: async () => {},
    saveConversationState: async () => {}
  });

  assert.deepEqual(recorded, [["case_123", "We accept card and cash."]]);
  assert.equal(user.current.latestHumanResponse, "We accept card and cash.");
  assert.equal(user.current.mode, "human");
});
