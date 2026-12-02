// modules/BusinessKnowledge.js

const KNOWLEDGE = [
  {
    id: "home_service_only",
    category: "business",
    keywords: ["فرع", "محل", "موقعكم", "وين موقعكم", "location", "branch", "where are you located"],
    answer: "حالياً شغلنا مساج منزلي فقط داخل الجبيل، وما عندنا فرع استقبال."
  },
  {
    id: "service_area",
    category: "business",
    keywords: ["اي منطقة", "أي منطقة", "تغطون", "توصلون", "الخبر", "الدمام", "راس تنورة", "الجبيل", "area"],
    answer: "حالياً نخدم داخل الجبيل. إذا ترسل لي موقعك أقدر أشيك لك إذا نقدر نوصل لك أو لا."
  },
  {
    id: "male_female_policy",
    category: "therapists",
    keywords: ["امرأة لرجل", "حرمة لرجل", "بنت لرجل", "مساج من بنت", "female for male", "woman massage man"],
    answer: "عذراً، هذا غير متاح. حسب سياستنا الأخصائي يخدم الرجال فقط، والأخصائية تخدم النساء فقط."
  },
  {
    id: "therapist_gender",
    category: "therapists",
    keywords: ["رجال", "نساء", "اخصائي", "أخصائي", "اخصائية", "أخصائية", "male therapist", "female therapist"],
    answer: "نعم متوفر أخصائي للرجال وأخصائية للنساء. الأخصائي يخدم الرجال فقط، والأخصائية تخدم النساء فقط."
  },
  {
    id: "discount_general",
    category: "pricing",
    keywords: ["خصم", "تخفيض", "تنزيل", "discount", "cheaper", "غالي"],
    answer: "أسعارنا حالياً محسوبة بأفضل سعر ممكن مقابل الخدمة المنزلية. عادة ما نقدر ننزل السعر للجلسات الفردية، لكن إذا عندك حجز متكرر أو باقة ممكن الموظف يراجع لك الطلب."
  },
  {
    id: "prices",
    category: "pricing",
    keywords: ["price", "prices", "cost", "how much", "?????", "???????", "?????", "???"],
    answer: "Confirmed prices:\n- Relaxation, 60 minutes: 190 SAR\n- Sports massage, 90 minutes: 250 SAR\n- Couples relaxation, 60 minutes each: 300 SAR total\n- Lymphatic thigh add-on: 100 SAR once, 80 SAR per session for 3-5, or 60 SAR per session for 6+\nFor other services or durations, tell me which one you mean and I’ll confirm the price."
  },
  {
    id: "massage_types",
    category: "education",
    keywords: ["what massages", "massage types", "services", "????? ??????", "????? ??????", "?? ?????"],
    answer: "We offer relaxation, therapeutic, sports, lymphatic, deep tissue, and hot stone massage. Tell me what you’re looking for and I can guide you."
  },
  {
    id: "best_massage",
    category: "education",
    keywords: ["ايش افضل", "وش افضل", "أفضل نوع", "افضل نوع", "أنسب مساج", "انسب مساج", "which massage", "best massage", "what type"],
    answer: `يعتمد على هدفك:

- إذا تبغى راحة واسترخاء: اختار استرخاء.
- إذا عندك ألم أو شد عضلي: غالباً العلاجي أنسب.
- إذا تتمرن أو عندك إجهاد عضلي: الرياضي مناسب.
- إذا عندك تورم أو احتباس سوائل: اللمفاوي ممكن يناسب حسب الحالة.
- إذا تحب ضغط قوي: الضغط العميق مناسب.

عشان أوجهك صح، وش الهدف من الجلسة؟ راحة، ألم، شد عضلي، أو بعد تمرين؟`
  },
  {
    id: "relaxation",
    category: "education",
    keywords: ["استرخاء", "relaxation", "relax"],
    answer: "مساج الاسترخاء مناسب للراحة وتخفيف التوتر والإجهاد، وغالباً يكون أفضل خيار إذا ما عندك ألم محدد."
  },
  {
    id: "therapeutic",
    category: "education",
    keywords: ["علاجي", "therapeutic", "therapy"],
    answer: "المساج العلاجي يركز على مناطق الألم أو الشد العضلي مثل الظهر، الرقبة، الأكتاف أو الرجلين. يفيد غالباً مع الشد، لكن ما نضمن أن الألم يروح من أول جلسة."
  },
  {
    id: "sports",
    category: "education",
    keywords: ["رياضي", "sports", "sport"],
    answer: "المساج الرياضي مناسب للي يتمرنون أو عندهم إجهاد عضلي بعد التمرين، ويساعد على الاستشفاء وتخفيف الشد."
  },
  {
    id: "deep_tissue",
    category: "education",
    keywords: ["ضغط عميق", "ديب", "deep tissue", "deep"],
    answer: "الضغط العميق أقوى من الاسترخاء ويركز على الشد العضلي العميق. مناسب للي يحب ضغط قوي، لكن ممكن يسبب ألم خفيف أو شد بعد الجلسة عند بعض الناس."
  },
  {
    id: "lymphatic",
    category: "education",
    keywords: ["لمفاوي", "ليمفاوي", "lymphatic", "lymph"],
    answer: "المساج اللمفاوي يساعد على تحريك السوائل وتقليل التورم حسب الحالة، وغالباً يُطلب بعد بعض العمليات أو مع احتباس السوائل. نحتاج نعرف السبب قبل الحجز عشان نوجهك صح."
  },
  {
    id: "pain",
    category: "pain",
    keywords: ["ألم", "الم", "يوجع", "شد", "رقبة", "ظهر", "كتف", "رجل", "pain", "neck", "back", "shoulder"],
    answer: `المساج ممكن يساعد إذا المشكلة شد عضلي أو توتر، لكن ما نقدر نضمن أن الألم يروح من أول جلسة.

عشان نوجهك صح:
الألم من متى؟ ووين مكانه؟ وهل بسبب إصابة أو طيحة؟`
  },
  {
    id: "cupping",
    category: "addons",
    keywords: ["حجامة", "حجام", "cupping"],
    answer: "الحجامة متوفرة كإضافة على الجلسة حسب الحالة. إذا تحب نضيفها، أقدر أسجلها لك مع الحجز."
  },
  {
    id: "decoration",
    category: "addons",
    keywords: ["ديكور", "تزيين", "decoration"],
    answer: "نعم، ممكن إضافة ديكور للجلسة كخدمة إضافية، خصوصاً إذا الحجز هدية أو مناسبة."
  },
  {
    id: "gift",
    category: "booking",
    keywords: ["هدية", "اهدي", "أهدي", "gift"],
    answer: "أكيد، تقدر تحجز الجلسة كهدية لشخص ثاني. نحتاج نوع المساج، المدة، وقت الجلسة، وموقع الشخص."
  },
  {
    id: "multiple_people",
    category: "booking",
    keywords: ["شخصين", "اثنين", "أكثر من شخص", "اكثر من شخص", "زوجين", "two people", "couple"],
    answer: "نعم ممكن حجز أكثر من شخص في نفس الموقع. فقط نحتاج نعرف عدد الأشخاص والمدة المطلوبة لكل جلسة."
  },
  {
    id: "duration",
    category: "booking",
    keywords: ["المدة", "كم مدة", "المدد", "duration", "how long"],
    answer: `المدد المتوفرة:

⏱ 60 دقيقة
⏱ 75 دقيقة
⏱ 90 دقيقة
⏱ 120 دقيقة`
  },
  {
    id: "payment",
    category: "payment",
    keywords: ["دفع", "كاش", "تحويل", "بطاقة", "مدى", "ابل باي", "apple pay", "cash", "transfer"],
    answer: "الدفع ممكن يكون حسب المتاح وقت الحجز. إذا عندك طريقة دفع مفضلة، اكتبها لي وأسجلها مع الطلب."
  },
  {
    id: "professional_only",
    category: "policy",
    keywords: ["شي ثاني", "خدمة خاصة", "happy", "special service", "extra service"],
    answer: "عذراً، نحن نقدم مساج مهني فقط: استرخاء، علاجي، رياضي، لمفاوي، وضغط عميق. ما نقدم أي خدمات خارج إطار المساج المهني."
  },
  {
    id: "what_to_prepare",
    category: "preparation",
    keywords: ["ايش اجهز", "وش اجهز", "تجيبون السرير", "سرير مساج", "prepare", "massage bed"],
    answer: "الأخصائي/الأخصائية يجي ومعه الأدوات اللازمة للجلسة. فقط جهز مكان هادئ ومناسب للجلسة."
  },
  {
    id: "aftercare",
    category: "preparation",
    keywords: ["بعد المساج", "اشرب موية", "after massage", "water"],
    answer: "بعد المساج يفضل تشرب موية وترتاح شوي. إذا كان المساج علاجي أو ضغط عميق، ممكن تحس بشد خفيف مؤقت وهذا طبيعي عند بعض الناس."
  },
  {
    id: "pregnancy",
    category: "medical",
    keywords: ["حامل", "حمل", "pregnant", "pregnancy"],
    answer: "للحامل نحتاج نعرف شهر الحمل وهل فيه أي ملاحظات طبية. إذا الحمل فيه مشاكل أو منع من الطبيب، الأفضل استشارة الطبيب قبل المساج."
  },
  {
    id: "elderly",
    category: "medical",
    keywords: ["كبير سن", "والدي", "والدتي", "elderly", "old"],
    answer: "نقدر نخدم كبار السن بجلسة خفيفة ومناسبة حسب الحالة. نحتاج نعرف إذا عنده/عندها أمراض، عمليات، أو ألم معين قبل الحجز."
  },
  {
    id: "same_therapist",
    category: "therapists",
    keywords: ["نفس الاخصائي", "نفس الأخصائي", "نفس الاخصائية", "نفس الأخصائية", "same therapist"],
    answer: "نقدر نحاول نوفر نفس الأخصائي/الأخصائية حسب التوفر. اكتب لي الاسم أو آخر موعد لك وأشيك لك."
  },
  {
    id: "same_day",
    category: "availability",
    keywords: ["اليوم", "متاح اليوم", "فيه موعد", "available today", "today"],
    answer: "ممكن يكون فيه مواعيد اليوم حسب الجدول. اكتب لي الوقت المناسب لك ونوع الجلسة وأشيك لك."
  },
  {
    id: "tomorrow",
    category: "availability",
    keywords: ["بكرة", "غداً", "غدا", "tomorrow"],
    answer: "ممكن نحجز لبكرة حسب التوفر. اكتب لي الوقت المناسب لك ونوع الجلسة."
  },
  {
    id: "latest_time",
    category: "availability",
    keywords: ["اخر موعد", "آخر موعد", "اخر وقت", "آخر وقت", "latest time", "last appointment"],
    answer: "آخر موعد عادة يكون الساعة 10 مساءً حسب توفر الجدول. الأفضل نحجز بدري عشان نضمن لك الوقت المناسب."
  }
];

export function findBusinessKnowledge(text = "") {
  const clean = String(text).toLowerCase();

  for (const item of KNOWLEDGE) {
    const matched = item.keywords.some((keyword) =>
      clean.includes(String(keyword).toLowerCase())
    );

    if (matched) return item;
  }

  return null;
}

export function findBusinessAnswer(text = "") {
  const item = findBusinessKnowledge(text);
  return item?.answer || null;
}

export { KNOWLEDGE };