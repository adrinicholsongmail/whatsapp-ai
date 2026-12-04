// Remember common intents without retaining free-form customer conversations.
// Human example text is retained only if the entire line fits a narrow approved shape.
const topics = [
  ["price", /\b(?:how much|price|pricing|rate)\b|كم (?:السعر|سعر|التكلفة)|بكم|الأسعار/i, "Which massage and duration would you like? I can check the price for that option.", "أي نوع مساج وكم مدة الجلسة تبغين؟ عشان نأكد لك السعر."],
  ["coverage", /\b(?:cover|service area|come to|location)\b|تغطون|توصلون|تجون|وين تخدمون/i, "Which district are you in? I can check if we serve your area.", "في أي حي؟ عشان نتأكد لك إذا نخدم منطقتك."],
  ["availability", /\b(?:available|availability|slots|book)\b|متاح|مواعيد|موعد|أحجز|احجز/i, "Which day and time suit you? I can check availability.", "أي يوم ووقت يناسبك؟ عشان نشيك لك على المواعيد."],
  ["payment", /\b(?:cash|payment|pay|card)\b|كاش|طريقة الدفع|كيف أدفع|عربون/i, "I can check the available payment options for your booking.", "خلينا نتأكد لك من خيارات الدفع المتاحة لحجزك."],
  ["duration", /\b(?:duration|how long|minutes)\b|كم (?:مدة|دقيقة|ساعة)|مدة الجلسة/i, "Which service are you considering? The available durations depend on the service.", "وش الخدمة اللي تبغينها؟ المدة المتاحة تختلف حسب الخدمة."]
];
export function faqIntent(text) {
  if (typeof text !== "string" || text.length>500) return null;
  const matches=topics.filter(([,re])=>re.test(text));
  if(matches.length!==1) return null;
  const [key]=matches[0];
  return { faq_intent:key, faq_language:/[\u0600-\u06ff]/.test(text)?"ar":"en",
    faq_variant: text.trim().endsWith("?")||text.trim().endsWith("؟") ? "direct_question":"other_phrasing" };
}
export function safeStaffExample(text) {
  const value=String(text).trim();
  const safe=/^(?:(?:أكيد[،, ]*)?(?:أي|اي|وش) (?:يوم|وقت|نوع مساج) (?:يناسبك|تبغين)|(?:في|ب) أي حي|(?:Which|What) (?:day|time|district|service) (?:works for you|suits you|are you in|would you like)|(?:السعر|سعر الجلسة) [1-9]\d{0,3} ريال|(?:The price is|The session is) [1-9]\d{0,3} SAR)[.!؟?]?$/i;
  return safe.test(value) ? value : null;
}
export function proposedReply(intent,language) {
  const row=topics.find(([key])=>key===intent);
  return row?.[language==="ar"?3:2] ?? null;
}
