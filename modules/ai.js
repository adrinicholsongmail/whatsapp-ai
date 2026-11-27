// modules/ai.js
export async function handleAI(message, from, session) {
  // Example AI logic (you can replace with real AI call)
  let reply = "";

  const msgLower = message.toLowerCase();

  // Simple keyword-based response
  if (msgLower.includes("سلام") || msgLower.includes("hello")) {
    reply = "وعليكم السلام! كيف أقدر أساعدك اليوم؟";
  } else if (msgLower.includes("استرخاء")) {
    reply = "تمام، تبي جلسة استرخاء 60، 90، أو 120 دقيقة؟";
  } else if (msgLower.match(/\d{1,3}/)) {
    reply = `تمام، حجزت لك ${message} دقيقة.`;
  } else {
    reply = "Test reply ✅";
  }

  // Update session context if needed
  session.context.lastMessage = message;

  return { reply, updatedContext: session.context };
}