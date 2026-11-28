// modules/BookingPolicy.js

export function normalizeArabicNumbers(input = "") {
  return String(input)
    .replace(/٠/g, "0").replace(/١/g, "1").replace(/٢/g, "2")
    .replace(/٣/g, "3").replace(/٤/g, "4").replace(/٥/g, "5")
    .replace(/٦/g, "6").replace(/٧/g, "7").replace(/٨/g, "8")
    .replace(/٩/g, "9");
}

export const MASSAGE_TYPES = {
  relaxation: {
    name: "استرخاء",
    aliases: ["1", "استرخاء", "relax", "relaxation"],
    needsAssessment: false,
    description: "مساج الاسترخاء مناسب للراحة وتخفيف التوتر والإجهاد."
  },
  therapeutic: {
    name: "علاجي",
    aliases: ["2", "علاجي", "therapeutic", "therapy"],
    needsAssessment: true,
    description: "المساج العلاجي يركز على مناطق الألم أو الشد العضلي.",
    assessmentQuestion: `تمام، عشان نوجهك صح:

وش المشكلة أو المنطقة اللي تحتاج تركيز؟
مثال: رقبة، ظهر، أكتاف، شد عضلي.`
  },
  sports: {
    name: "رياضي",
    aliases: ["3", "رياضي", "sports", "sport"],
    needsAssessment: true,
    description: "المساج الرياضي مناسب للرياضيين أو بعد التمرين.",
    assessmentQuestion: `تمام، المساج الرياضي لأي هدف؟

1️⃣ شد عضلي
2️⃣ بعد تمرين
3️⃣ إصابة بسيطة
4️⃣ تجهيز قبل/بعد رياضة`
  },
  lymphatic: {
    name: "لمفاوي",
    aliases: ["4", "لمفاوي", "ليمفاوي", "lymphatic", "lymph"],
    needsAssessment: true,
    description: "المساج اللمفاوي يساعد على تحريك السوائل وتقليل التورم حسب الحالة.",
    assessmentQuestion: `المساج اللمفاوي يحتاج نعرف السبب:

1️⃣ بعد عملية
2️⃣ تورم أو احتباس سوائل
3️⃣ بعد شفط دهون
4️⃣ راحة عامة`
  },
  deepTissue: {
    name: "ضغط عميق",
    aliases: ["5", "ديب", "عميق", "ضغط عميق", "deep", "deep tissue"],
    needsAssessment: true,
    description: "الضغط العميق أقوى من الاسترخاء ويركز على الشد العضلي.",
    assessmentQuestion: `الضغط العميق يحتاج نعرف المنطقة:

وش المنطقة اللي فيها شد أو ألم؟
مثال: ظهر، رقبة، أكتاف، رجلين.`
  },
  hotStone: {
    name: "أحجار ساخنة",
    aliases: ["6", "حجر ساخن", "احجار ساخنة", "أحجار ساخنة", "مساج احجار", "hot stone", "hotstone"],
    needsAssessment: false,
    description: "مساج الأحجار الساخنة يساعد على الاسترخاء وتخفيف الشد باستخدام حرارة لطيفة من الأحجار."
  }
};

export function getServiceMenuMessage() {
  return `وش نوع المساج المطلوب؟

1️⃣ استرخاء
2️⃣ علاجي
3️⃣ رياضي
4️⃣ لمفاوي
5️⃣ ضغط عميق
6️⃣ أحجار ساخنة

اكتب الرقم أو اسم النوع.`;
}

export function normalizeMassageType(text = "") {
  const clean = String(text).toLowerCase();

  for (const massage of Object.values(MASSAGE_TYPES)) {
    if (massage.aliases.some((alias) => clean.includes(alias.toLowerCase()))) {
      return massage;
    }
  }

  return null;
}

export function getBookingPrice(duration, serviceType = "") {
  const d = Number(duration);
  const type = String(serviceType).toLowerCase();

  // Only quote prices confirmed by the business owner. Unknown combinations
  // must be reviewed instead of reusing the old generic price table.
  if (d === 60 && (type.includes("relax") || type.includes("\u0627\u0633\u062a\u0631\u062e\u0627\u0621"))) return 190;
  if (d === 90 && (type.includes("sport") || type.includes("\u0631\u064a\u0627\u0636\u064a"))) return 250;
  return null;
}

export function calculateFinalAmount(current) {
  const people = Number(current.peopleCount || 1);
  const servicePrice = getBookingPrice(current.duration, current.type);
  // Add-on prices are not in the verified service catalog yet.
  if (servicePrice === null || current.addOns?.length) return null;
  const type = String(current.type || "").toLowerCase();
  if (Number(current.duration) === 60 && people === 2 &&
      (type.includes("relax") || type.includes("\u0627\u0633\u062a\u0631\u062e\u0627\u0621"))) return 300;
  if (people !== 1) return null;
  return servicePrice;
}

export function isPriceQuestion(text = "") {
  return (
    text.includes("سعر") ||
    text.includes("اسعار") ||
    text.includes("أسعار") ||
    text.includes("بكم") ||
    text.includes("كم") ||
    text.includes("price")
  );
}

export function isHumanRequest(text = "") {
  return (
    text.includes("موظف") ||
    text.includes("خدمة العملاء") ||
    text.includes("كلموني") ||
    text.includes("ابي اكلم") ||
    text.includes("أبي أكلم") ||
    text.includes("اكلم احد") ||
    text.includes("أكلم أحد") ||
    text.includes("human") ||
    text.includes("agent") ||
    text.includes("customer service")
  );
}

export function isPauseIntent(text = "") {
  return (
    text.includes("برجع") ||
    text.includes("بعدين") ||
    text.includes("بأكد") ||
    text.includes("باكد") ||
    text.includes("اشوف") ||
    text.includes("افكر") ||
    text.includes("later") ||
    text.includes("let you know")
  );
}

export function getPauseMessage() {
  return `تمام 👍
خذ راحتك، إذا حبيت تكمل الحجز بعدين ارسل لي ونكمل من حيث وقفنا.`;
}

export function isCancelIntent(text = "") {
  return (
    text.includes("الغاء") ||
    text.includes("إلغاء") ||
    text.includes("الغي") ||
    text.includes("ألغي") ||
    text.includes("cancel") ||
    text.includes("cancel appointment") ||
    text.includes("cancel booking")
  );
}

export function isRescheduleIntent(text = "") {
  return (
    text.includes("تغيير الموعد") ||
    text.includes("أغير الموعد") ||
    text.includes("اغير الموعد") ||
    text.includes("غير الموعد") ||
    text.includes("تغيير الوقت") ||
    text.includes("غير الوقت") ||
    text.includes("اخر الموعد") ||
    text.includes("أخر الموعد") ||
    text.includes("موعد ثاني") ||
    text.includes("وقت ثاني") ||
    text.includes("reschedule") ||
    text.includes("change appointment") ||
    text.includes("change this appointment") ||
    text.includes("change my appointment") ||
    text.includes("change the appointment") ||
    text.includes("change the time") ||
    text.includes("change time") ||
    text.includes("move appointment") ||
    text.includes("move the appointment") ||
    text.includes("different time")
  );
}

export function isChangeLocationIntent(text = "") {
  return (
    text.includes("غير الموقع") ||
    text.includes("تغيير الموقع") ||
    text.includes("غير العنوان") ||
    text.includes("تغيير العنوان") ||
    text.includes("عنوان ثاني") ||
    text.includes("موقع ثاني") ||
    text.includes("different location") ||
    text.includes("change location") ||
    text.includes("change the location") ||
    text.includes("change address") ||
    text.includes("new address") ||
    text.includes("new location")
  );
}

export function isChangeDurationIntent(text = "") {
  return (
    text.includes("غير المدة") ||
    text.includes("تغيير المدة") ||
    text.includes("مدة ثانية") ||
    text.includes("change duration") ||
    text.includes("change the duration") ||
    text.includes("make it 90") ||
    text.includes("make it 120") ||
    text.includes("instead of 60") ||
    text.includes("instead of 90")
  );
}

export function isChangeMassageTypeIntent(text = "") {
  return (
    text.includes("غير النوع") ||
    text.includes("تغيير النوع") ||
    text.includes("نوع ثاني") ||
    text.includes("بدل") ||
    text.includes("بداله") ||
    text.includes("بدلاً") ||
    text.includes("instead of") ||
    text.includes("change type") ||
    text.includes("change massage") ||
    text.includes("change from") ||
    text.includes("switch to")
  );
}

export function isAddCuppingIntent(text = "") {
  return (
    (text.includes("حجامة") || text.includes("حجام") || text.includes("cupping")) &&
    (
      text.includes("ابي") ||
      text.includes("أبي") ||
      text.includes("ابغى") ||
      text.includes("أبغى") ||
      text.includes("اضف") ||
      text.includes("أضف") ||
      text.includes("مع") ||
      text.includes("كمان") ||
      text.includes("أيضا") ||
      text.includes("ايضا") ||
      text.includes("also") ||
      text.includes("add") ||
      text.includes("can i get")
    )
  );
}

export function isPainIntent(text = "") {
  return (
    text.includes("ألم") ||
    text.includes("الم") ||
    text.includes("يوجع") ||
    text.includes("شد") ||
    text.includes("رقبة") ||
    text.includes("ظهر") ||
    text.includes("كتف") ||
    text.includes("رجل") ||
    text.includes("تنميل") ||
    text.includes("اصابة") ||
    text.includes("إصابة") ||
    text.includes("pain")
  );
}

export function hasMedicalRedFlag(text = "") {
  return (
    text.includes("تنميل") ||
    text.includes("خدر") ||
    text.includes("ضعف") ||
    text.includes("حادث") ||
    text.includes("طيحة") ||
    text.includes("كسر") ||
    text.includes("ألم قوي") ||
    text.includes("الم قوي")
  );
}

export function getPainAssessmentQuestion() {
  return `أفهم عليك، عشان نوجهك صح وما نعطيك توقع غير دقيق:

1️⃣ الألم من متى؟
2️⃣ وين مكان الألم بالضبط؟
3️⃣ هل بسبب إصابة أو طيحة؟
4️⃣ هل فيه تنميل، ضعف، أو ألم نازل لليد أو الرجل؟
5️⃣ هل راجعت دكتور بخصوصه؟

المساج ممكن يساعد إذا المشكلة شد عضلي أو توتر، لكن إذا فيه إصابة أو ألم قوي/مزمن ممكن تحتاج تقييم طبي أول.`;
}

export function getPainFollowUpMessage(text) {
  if (hasMedicalRedFlag(text)) {
    return `واضح إن الحالة تحتاج انتباه أكثر.

إذا فيه تنميل، ضعف، ألم قوي، أو الألم بسبب إصابة/طيحة، الأفضل تراجع دكتور أول قبل المساج عشان نتأكد أنه آمن لك.

إذا الدكتور قال مناسب تسوي مساج، نقدر نساعدك بجلسة علاجية خفيفة حسب الحالة.`;
  }

  return `تمام، تم تسجيل الملاحظة ✅

غالباً المساج العلاجي يكون أنسب إذا المشكلة شد عضلي أو توتر.
بس مهم تعرف أن الألم أحياناً ما يروح من أول جلسة، وقد يحتاج أكثر من جلسة حسب الحالة.`;
}

export function isOutOfScopeQuestion(text = "") {
  const words = ["bitcoin", "crypto", "اسهم", "أسهم", "سياسة", "مباراة", "طقس", "مطعم", "سفر", "واجب", "دراسة"];
  return words.some((w) => text.includes(w));
}

export function getOutOfScopeMessage() {
  return `عذراً، أقدر أساعدك في حجز المساج أو الاستفسار عن خدماتنا فقط.

إذا تحب تكمل الحجز، اكتب: حجز جديد`;
}