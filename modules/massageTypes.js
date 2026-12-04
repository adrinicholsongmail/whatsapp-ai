// modules/massageTypes.js

export const MASSAGE_TYPES = {
  relaxation: {
    name: "استرخاء",
    aliases: ["1", "استرخاء", "relax", "relaxation"],
    needsAssessment: false,
    description:
      "مساج الاسترخاء مناسب لراحة الجسم وتقليل التوتر، وغالباً يكون خيار آمن كبداية."
  },

  therapeutic: {
    name: "علاجي",
    aliases: ["2", "علاجي", "therapeutic", "therapy"],
    needsAssessment: true,
    assessmentQuestion:
      `تمام، المساج العلاجي يحتاج نعرف المشكلة بشكل بسيط عشان نختار لك الأنسب.

وش المشكلة أو المنطقة اللي تحتاج تركيز؟
مثال:
- ألم رقبة
- ألم ظهر
- شد عضلي
- كتف
- رجلين`
  },

  sports: {
    name: "رياضي",
    aliases: ["3", "رياضي", "sports", "sport"],
    needsAssessment: true,
    assessmentQuestion:
      `تمام، المساج الرياضي يحتاج نعرف الهدف.

هل هو بسبب:
1️⃣ شد عضلي
2️⃣ بعد تمرين
3️⃣ إصابة بسيطة
4️⃣ تجهيز قبل/بعد رياضة؟`
  },

  lymphatic: {
    name: "لمفاوي",
    aliases: ["4", "لمفاوي", "ليمفاوي", "lymphatic", "lymph"],
    needsAssessment: true,
    assessmentQuestion:
      `المساج اللمفاوي يحتاج نعرف السبب عشان نوجهك صح.

هل هو بسبب:
1️⃣ بعد عملية
2️⃣ تورم أو احتباس سوائل
3️⃣ بعد شفط دهون
4️⃣ راحة عامة؟`
  },

  deepTissue: {
    name: "ديب تشو / ضغط عميق",
    aliases: ["5", "ديب", "عميق", "deep", "deep tissue"],
    needsAssessment: true,
    assessmentQuestion:
      `الضغط العميق مناسب لبعض الحالات، لكن نحتاج نعرف المنطقة.

وش المنطقة اللي فيها شد أو ألم؟
مثال:
ظهر، رقبة، أكتاف، رجلين.`
  }
};

export function getServiceMenuMessage() {
  return `هلا وغلا 👋
حياك الله في خدمة الحجز.

وش نوع المساج المطلوب؟

1️⃣ استرخاء
2️⃣ علاجي
3️⃣ رياضي
4️⃣ لمفاوي
5️⃣ ضغط عميق

اكتب الرقم أو اسم النوع.`;
}

export function normalizeMassageType(text = "") {
  const cleanText = String(text).toLowerCase();

  for (const massage of Object.values(MASSAGE_TYPES)) {
    if (massage.aliases.some((alias) => cleanText.includes(alias))) {
      return massage;
    }
  }

  return null;
}

export function getOutOfScopeMessage() {
  return `عذراً، أنا أقدر أساعدك فقط في حجز المساج أو الإجابة عن خدمات المساج المتوفرة عندنا.

إذا تحب تكمل الحجز، اكتب: حجز جديد`;
}

export function isOutOfScopeQuestion(text = "") {
  const cleanText = String(text).toLowerCase();

  const outOfScopeKeywords = [
    "bitcoin",
    "stock",
    "crypto",
    "سياسة",
    "اسهم",
    "عملات",
    "كرة",
    "مباراة",
    "طقس",
    "مطعم",
    "سفر",
    "دراسة",
    "واجب"
  ];

  return outOfScopeKeywords.some((word) => cleanText.includes(word));
}

export function getMassageInfo(text = "") {
  const massage = normalizeMassageType(text);

  if (!massage) return null;

  return `${massage.name}:

${massage.description || "هذا النوع متوفر عندنا."}

إذا تحب تحجز، اكتب: حجز جديد`;
}