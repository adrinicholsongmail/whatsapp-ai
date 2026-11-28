import test from "node:test";
import assert from "node:assert/strict";
import { handleAI } from "../modules/ai.js";

test("AI fallback hands unverified questions to a human when no key is configured", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const result = await handleAI("Can I book tonight?", "+966500000000");
    assert.equal(result.handoff, true);
    assert.equal(result.reason, "ai_unavailable");
    assert.match(result.reply, /check/i);
  } finally {
    if (previousKey !== undefined) process.env.OPENAI_API_KEY = previousKey;
  }
});
