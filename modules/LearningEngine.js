// modules/LearningEngine.js

import { supabase } from "./database.js";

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
    console.error("Save learning case error:", error);
    return null;
  }

  return data;
}