// modules/LearningEngine.js

import { supabase } from "./database.js";

const LEARNING_WINDOW_DAYS = 90;
const MIN_INDEPENDENT_CUSTOMERS = 2;

export function normalizeLearningQuestion(value = "") {
  return String(value)
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[؟?!.,،؛:()[\]{}"'“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function selectLearnedAnswer(question, cases = [], category = null, now = Date.now()) {
  const normalizedQuestion = normalizeLearningQuestion(question);
  if (normalizedQuestion.length < 8) return null;

  const cutoff = now - LEARNING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const matches = cases.filter((item) => {
    if (!item?.human_response || !item?.customer_message || !item?.phone) return false;
    if (category && item.category !== category) return false;
    const createdAt = Date.parse(item.created_at || "");
    if (!Number.isFinite(createdAt) || createdAt < cutoff || createdAt > now) return false;
    return normalizeLearningQuestion(item.customer_message) === normalizedQuestion;
  });

  const byAnswer = new Map();
  for (const item of matches) {
    const answer = String(item.human_response).replace(/\s+/g, " ").trim();
    if (!answer || answer.length > 260) continue;
    // Do not turn a customer-specific response into a reusable FAQ.
    if (/\+?\d[\d\s().-]{7,}\d/.test(answer) || /https?:\/\//i.test(answer)) continue;
    const answerKey = normalizeLearningQuestion(answer);
    if (!answerKey) continue;
    if (!byAnswer.has(answerKey)) byAnswer.set(answerKey, { answer, customers: new Set() });
    byAnswer.get(answerKey).customers.add(String(item.phone));
  }

  // If staff gave conflicting answers, keep the case with a human instead of guessing.
  if (byAnswer.size !== 1) return null;
  const [consensus] = byAnswer.values();
  return consensus.customers.size >= MIN_INDEPENDENT_CUSTOMERS ? consensus.answer : null;
}

export async function findLearnedAnswer(question, { category = null, now = Date.now() } = {}) {
  if (!supabase) return null;
  const cutoff = new Date(now - LEARNING_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let query = supabase
    .from("ai_learning_cases")
    .select("phone,customer_message,human_response,category,created_at")
    .not("human_response", "is", null)
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(100);
  if (category) query = query.eq("category", category);

  const { data, error } = await query;
  if (error) {
    console.error("Load learning cases error:", error.code || "unknown");
    return null;
  }
  return selectLearnedAnswer(question, data || [], category, now);
}

export async function saveLearningCase({
  phone,
  customerMessage,
  aiResponseBeforeHandoff = null,
  handoffReason = null,
  humanResponse = null,
  finalBookingOutcome = null,
  extractedBookingInfo = null,
  category = null,
  confidenceScore = null
}) {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("ai_learning_cases")
    .insert([
      {
        phone,
        customer_message: customerMessage,
        ai_response_before_handoff: aiResponseBeforeHandoff,
        handoff_reason: handoffReason,
        human_response: humanResponse,
        final_booking_outcome: finalBookingOutcome,
        extracted_booking_info: extractedBookingInfo,
        category,
        confidence_score: confidenceScore
      }
    ])
    .select()
    .single();

  if (error) {
    console.error("Save learning case error:", error.code || "unknown");
    return null;
  }

  return data;
}

export async function recordHumanResponse(caseId, humanResponse) {
  if (!supabase || !caseId || !humanResponse) return false;
  const { error } = await supabase
    .from("ai_learning_cases")
    .update({ human_response: humanResponse })
    .eq("id", caseId);
  if (error) {
    console.error("Save human handoff reply error:", error.code || "unknown");
    return false;
  }
  return true;
}
