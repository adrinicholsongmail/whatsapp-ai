// Deterministic language selection and translations for fixed booking replies.
const ARABIC = /[\u0600-\u06FF]/;

const TRANSLATIONS = new Map([
  ["وش نوع المساج المطلوب؟\n\n1️⃣ استرخاء\n2️⃣ علاجي\n3️⃣ رياضي\n4️⃣ لمفاوي\n5️⃣ ضغط عميق\n6️⃣ أحجار ساخنة\n\nاكتب الرقم أو اسم النوع.", "Which massage would you like?\n\n1️⃣ Relaxation\n2️⃣ Therapeutic\n3️⃣ Sports\n4️⃣ Lymphatic\n5️⃣ Deep tissue\n6️⃣ Hot stone\n\nReply with the number or massage type."],
  ["كم تبغى تكون المدة؟ 60 أو 75 أو 90 أو 120 دقيقة؟", "What duration would you like: 60, 75, 90, or 120 minutes?"],
  ["كم المدة؟ 60 أو 75 أو 90 أو 120 دقيقة؟", "What duration would you like: 60, 75, 90, or 120 minutes?"],
  ["ارسل الموقع الجديد من قوقل ماب 📍", "Please send the new Google Maps location pin 📍"],
  ["أي يوم تحب الموعد؟ مثال: اليوم، بكرة، الخميس الجاي.", "What day would you like? For example: today, tomorrow, or next Thursday."],
  ["متى تحب الموعد؟ 🕐 مثال: 6pm أو ٦ الليل", "What time would you like? 🕐 For example: 6 pm."],
  ["ارسل موقعك من قوقل ماب 📍", "Please send your Google Maps location pin 📍"],
  ["كم عدد الأشخاص للجلسة؟", "How many people is the session for?"],
  ["اكتب 1 إذا بخصوص حجزي الحالي، أو 2 لحجز جديد. وإذا تبغى تعدل الحجز اكتب طلبك بشكل طبيعي.", "Reply 1 if this is about your current booking, or 2 to start a new booking. You can also describe the change you need."],
  ["ما فهمت الوقت الجديد. اكتب مثل: بكرة 6pm أو ٨ الليل", "I didn’t catch the new time. Please send it like “tomorrow at 6 pm.”"],
  ["أكيد 👍 اكتب اليوم والوقت الجديد. مثال: بكرة 6pm أو الخميس الجاي ٨ الليل", "Sure 👍 Send the new day and time, for example: tomorrow at 6 pm."],
  ["تمام 👍 وش تبغى نعدل في الحجز؟", "Okay 👍 What would you like to change about the booking?"],
  ["إذا كل شيء مناسب اكتب نعم، وإذا تبغى نعدل اكتب لا.", "If everything looks right, reply YES to confirm. Reply NO if you’d like to make a change."],
  ["إذا التفاصيل صحيحة، أقدر أرسل لك تأكيد الحجز.", "If these details look right, I can confirm the booking."],
  ["إذا التفاصيل مناسبة لك، أقدر أرسل لك تأكيد الحجز.", "If these details look right, I can confirm the booking."],
  ["تمام 👍\nخذ راحتك، إذا حبيت تكمل الحجز بعدين ارسل لي ونكمل من حيث وقفنا.", "No problem 👍 Take your time. Message us whenever you’re ready and we’ll continue from where we left off."],
  ["ما نقدم مساج لمدة نصف ساعة. المدد المتاحة 60 أو 75 أو 90 أو 120 دقيقة. أي مدة تناسبك؟", "We don’t offer 30-minute massages. Which duration works for you: 60, 75, 90, or 120 minutes?"],
  ["نقدر نساعدك بخدمات المساج والحجوزات فقط.", "We can help with massage services and bookings."],
  ["عذراً، أقدر أساعدك في حجز المساج أو الاستفسار عن خدماتنا فقط.\n\nإذا تحب تكمل الحجز، اكتب: حجز جديد", "Sorry, I can help with massage bookings and questions about our services. To start a booking, reply: NEW BOOKING."],
  ["آسفين على اللي صار. ممكن ترسل تفاصيل المشكلة وتاريخ الموعد؟ بنراجعها ونرجع لك.", "I’m sorry that happened. Please share what happened and the appointment date so we can review it and get back to you."],
  ["وصلت التفاصيل، بنراجعها ونرجع لك.", "Thanks for the details. We’ll review them and get back to you."],
  ["نقدم مساج مهني فقط.", "We offer professional massage services only."],
  ["للرجال أخصائيين رجال، وللنساء أخصائيات نساء.", "Male therapists serve men, and female therapists serve women."],
  ["وش حاب تعرف عن الأخصائي أو الأخصائية؟ أقدر أساعدك بمعلومات عن الخبرة والتخصص.", "What would you like to know about the therapist? I can share verified information about their experience or specialties."],
  ["خدمتنا منزلية. نجيكم ونجيب كل اللي نحتاجه للمساج، بس خلكم جاهزين وقت الموعد.", "We come to your home and bring everything needed for the massage. Please be ready at your appointment time."],
  ["أرسل موقع العنوان الجديد لو سمحت.", "Please send the new location pin."],
  ["هل الموعد على نفس عنوان آخر زيارة؟ قل نعم أو أرسل موقع العنوان الجديد.", "Is this at the same address as your last visit? Reply YES or send the new location pin."],
  ["أكيد، ارسل الموقع الجديد من قوقل ماب 📍", "Sure, please send the new Google Maps location pin 📍"],
  ["ما نقدم مساج لمدة نصف ساعة. المدد المتاحة 60 أو 75 أو 90 أو 120 دقيقة. أي مدة تناسبك؟", "We don’t offer 30-minute massages. Which duration works for you: 60, 75, or 90 minutes?"],
  ["اكتب نعم للتأكيد أو لا للإبقاء على الحجز.", "Reply YES to confirm the cancellation, or NO to keep the booking."],
  ["تمام، بس ما وصلني جواب واضح على السؤال السابق.", "I didn’t catch your answer to the previous question."],
  ["كم عدد الأشخاص؟ اكتب رقم مثل 2 أو 3.", "How many people is the session for? Please send a number, for example 2 or 3."],
  ["الجلسة للرجال أو للنساء؟\n\n1️⃣ رجال\n2️⃣ نساء\n\nملاحظة: الأخصائي يخدم الرجال فقط، والأخصائية تخدم النساء فقط.", "Is the appointment for a man or a woman?\n\n1️⃣ Man\n2️⃣ Woman\n\nMale therapists serve men, and female therapists serve women."],
  ["الجلسة لشخص واحد أو أكثر؟\n\n1️⃣ شخص واحد\n2️⃣ شخصين بنفس الموقع\n3️⃣ أكثر من شخص\n4️⃣ هدية / حجز لشخص ثاني", "How many people is the session for?\n\n1️⃣ One person\n2️⃣ Two people at the same location\n3️⃣ More than two\n4️⃣ A gift booking for someone else"],
  ["الموقع بيت/فيلا أو عمارة؟\n\n1️⃣ بيت / فيلا\n2️⃣ عمارة / شقة", "Is the location a house/villa or an apartment building?\n\n1️⃣ House / villa\n2️⃣ Apartment building"],
  ["اكتب رقم العمارة، الدور، ورقم الشقة.\n\nمثال:\nعمارة 12، الدور 3، شقة 5", "Please send the building number, floor, and apartment number.\n\nExample:\nBuilding 12, floor 3, apartment 5"],
  ["اكتب رقم البيت أو الفيلا.\n\nمثال:\nبيت 14", "Please send the house or villa number.\n\nExample:\nHouse 14"],
  ["تمام 👍\nتقدر تكتب بشكل طبيعي مثل:\n- أبغى أغير الوقت\n- غير الموقع\n- أضف حجامة\n- غير النوع إلى أحجار ساخنة\n- إلغاء الحجز", "Okay 👍 You can describe the change in your own words, for example:\n- Change the time\n- Change the location\n- Add cupping\n- Change the massage type to hot stone\n- Cancel the booking"],
  ["تمام 👍", "Okay 👍"],
  ["عذراً، هذا غير متاح. حسب سياستنا الأخصائي يخدم الرجال فقط، والأخصائية تخدم النساء فقط.", "Sorry, that isn’t available. Our policy is male therapists serve men, and female therapists serve women."],
  ["نعم متوفر أخصائي للرجال وأخصائية للنساء. الأخصائي يخدم الرجال فقط، والأخصائية تخدم النساء فقط.", "Yes, we have male therapists for men and female therapists for women."],
  ["حالياً شغلنا مساج منزلي فقط داخل الجبيل، وما عندنا فرع استقبال.", "We currently offer home massage in Jubail only and don’t have a walk-in location."],
  ["حالياً نخدم داخل الجبيل. إذا ترسل لي موقعك أقدر أشيك لك إذا نقدر نوصل لك أو لا.", "We currently serve Jubail. Send your location and I can check whether we can reach you."],
  ["أسعارنا حالياً محسوبة بأفضل سعر ممكن مقابل الخدمة المنزلية. عادة ما نقدر ننزل السعر للجلسات الفردية، لكن إذا عندك حجز متكرر أو باقة ممكن الموظف يراجع لك الطلب.", "Our prices reflect the home service. We usually can’t discount single sessions, but a coordinator can review a package or repeat-booking request."],
  ["مساج الاسترخاء مناسب للراحة وتخفيف التوتر والإجهاد، وغالباً يكون أفضل خيار إذا ما عندك ألم محدد.", "Relaxation massage is for rest and easing tension. It’s often a good choice if you don’t have a specific area of pain."],
  ["المساج العلاجي يركز على مناطق الألم أو الشد العضلي مثل الظهر، الرقبة، الأكتاف أو الرجلين. يفيد غالباً مع الشد، لكن ما نضمن أن الألم يروح من أول جلسة.", "Therapeutic massage focuses on areas of soreness or muscle tightness, such as the back, neck, shoulders, or legs. It may help with tightness, but we can’t guarantee pain will go away after one session."],
  ["المساج الرياضي مناسب للي يتمرنون أو عندهم إجهاد عضلي بعد التمرين، ويساعد على الاستشفاء وتخفيف الشد.", "Sports massage is for people who exercise or have muscle fatigue after training. It can support recovery and ease tightness."],
  ["الضغط العميق أقوى من الاسترخاء ويركز على الشد العضلي العميق. مناسب للي يحب ضغط قوي، لكن ممكن يسبب ألم خفيف أو شد بعد الجلسة عند بعض الناس.", "Deep tissue uses firmer pressure and focuses on deeper muscle tightness. Some people may feel mild soreness afterward."],
  ["المساج اللمفاوي يساعد على تحريك السوائل وتقليل التورم حسب الحالة، وغالباً يُطلب بعد بعض العمليات أو مع احتباس السوائل. نحتاج نعرف السبب قبل الحجز عشان نوجهك صح.", "Lymphatic massage may help move fluid and reduce swelling, depending on the situation. We need to know the reason before booking so we can guide you appropriately."],
  ["الحجامة متوفرة كإضافة على الجلسة حسب الحالة. إذا تحب نضيفها، أقدر أسجلها لك مع الحجز.", "Cupping may be available as an add-on, depending on the situation. If you’d like it, I can note it with your booking request."],
  ["أكيد، تقدر تحجز الجلسة كهدية لشخص ثاني. نحتاج نوع المساج، المدة، وقت الجلسة، وموقع الشخص.", "Sure, you can book a session as a gift for someone else. We’ll need the massage type, duration, preferred time, and their location."],
  ["نعم ممكن حجز أكثر من شخص في نفس الموقع. فقط نحتاج نعرف عدد الأشخاص والمدة المطلوبة لكل جلسة.", "Yes, we can book for more than one person at the same location. We’ll need the number of people and each session’s duration."],
  ["الدفع ممكن يكون حسب المتاح وقت الحجز. إذا عندك طريقة دفع مفضلة، اكتبها لي وأسجلها مع الطلب.", "Payment methods depend on what’s available when booking. Tell me your preferred method and I’ll note it for the coordinator."],
  ["نعم، ممكن إضافة ديكور للجلسة كخدمة إضافية، خصوصاً إذا الحجز هدية أو مناسبة.", "Yes, session decoration may be available as an add-on, especially for a gift or special occasion."],
  ["الأخصائي/الأخصائية يجي ومعه الأدوات اللازمة للجلسة. فقط جهز مكان هادئ ومناسب للجلسة.", "The therapist brings the equipment needed. Please prepare a quiet, suitable space for the session."],
  ["بعد المساج يفضل تشرب موية وترتاح شوي. إذا كان المساج علاجي أو ضغط عميق، ممكن تحس بشد خفيف مؤقت وهذا طبيعي عند بعض الناس.", "After your massage, drink some water and rest. Therapeutic or deep-tissue massage may cause temporary mild soreness for some people."],
  ["للحامل نحتاج نعرف شهر الحمل وهل فيه أي ملاحظات طبية. إذا الحمل فيه مشاكل أو منع من الطبيب، الأفضل استشارة الطبيب قبل المساج.", "For pregnancy bookings, we need to know the pregnancy month and any medical concerns. If there are complications or medical restrictions, please check with your doctor before massage."],
  ["نقدر نخدم كبار السن بجلسة خفيفة ومناسبة حسب الحالة. نحتاج نعرف إذا عنده/عندها أمراض، عمليات، أو ألم معين قبل الحجز.", "We can tailor a gentle session for an older adult. Before booking, we need to know about any conditions, surgeries, or specific pain."],
  ["نقدر نحاول نوفر نفس الأخصائي/الأخصائية حسب التوفر. اكتب لي الاسم أو آخر موعد لك وأشيك لك.", "We can try to arrange the same therapist, depending on availability. Send their name or your last appointment date and I’ll check."],
  ["ممكن يكون فيه مواعيد اليوم حسب الجدول. اكتب لي الوقت المناسب لك ونوع الجلسة وأشيك لك.", "We may have appointments available today. Send your preferred time and massage type, and I’ll check."],
  ["ممكن نحجز لبكرة حسب التوفر. اكتب لي الوقت المناسب لك ونوع الجلسة.", "We may be able to book tomorrow, depending on availability. Send your preferred time and massage type."],
  ["آخر موعد عادة يكون الساعة 10 مساءً حسب توفر الجدول. الأفضل نحجز بدري عشان نضمن لك الوقت المناسب.", "The last appointment usually starts at 10 pm, subject to availability. Booking earlier gives you the best chance of getting your preferred time."],
  ["أفهم عليك، عشان نوجهك صح وما نعطيك توقع غير دقيق:\n\n1️⃣ الألم من متى؟\n2️⃣ وين مكان الألم بالضبط؟\n3️⃣ هل بسبب إصابة أو طيحة؟\n4️⃣ هل فيه تنميل، ضعف، أو ألم نازل لليد أو الرجل؟\n5️⃣ هل راجعت دكتور بخصوصه؟\n\nالمساج ممكن يساعد إذا المشكلة شد عضلي أو توتر، لكن إذا فيه إصابة أو ألم قوي/مزمن ممكن تحتاج تقييم طبي أول.", "I understand. To guide you safely and avoid setting the wrong expectation:\n\n1️⃣ When did the pain start?\n2️⃣ Where exactly is it?\n3️⃣ Was it caused by an injury or fall?\n4️⃣ Do you have numbness, weakness, or pain spreading into an arm or leg?\n5️⃣ Have you seen a doctor?\n\nMassage may help with muscle tightness or tension. An injury or severe or persistent pain may need medical assessment first."],
  ["واضح إن الحالة تحتاج انتباه أكثر.\n\nإذا فيه تنميل، ضعف، ألم قوي، أو الألم بسبب إصابة/طيحة، الأفضل تراجع دكتور أول قبل المساج عشان نتأكد أنه آمن لك.\n\nإذا الدكتور قال مناسب تسوي مساج، نقدر نساعدك بجلسة علاجية خفيفة حسب الحالة.", "This may need extra care.\n\nIf you have numbness, weakness, severe pain, or pain from an injury or fall, please consult a doctor before massage to make sure it’s safe.\n\nIf your doctor says massage is appropriate, we can discuss a gentle session."],
  ["تمام، تم تسجيل الملاحظة ✅\n\nغالباً المساج العلاجي يكون أنسب إذا المشكلة شد عضلي أو توتر.\nبس مهم تعرف أن الألم أحياناً ما يروح من أول جلسة، وقد يحتاج أكثر من جلسة حسب الحالة.", "Thanks, I’ve noted that ✅\n\nTherapeutic massage may be more suitable for muscle tightness or tension. Pain doesn’t always resolve after one session and may take more, depending on the situation."],
  ["المساج ممكن يساعد إذا المشكلة شد عضلي أو توتر. اسألني عن المكان والهدف عشان أوجهك.", "Massage may help with muscle tightness or tension. Tell me the area and your goal so I can guide you."],
  ["وش المشكلة أو الهدف من الجلسة؟", "What would you like the session to focus on?"],
  ["تمام، عشان نوجهك صح:\n\nوش المشكلة أو المنطقة اللي تحتاج تركيز؟\nمثال: رقبة، ظهر، أكتاف، شد عضلي.", "To guide you, what issue or area would you like us to focus on?\n\nFor example: neck, back, shoulders, or muscle tightness."],
  ["تمام، المساج الرياضي لأي هدف؟\n\n1️⃣ شد عضلي\n2️⃣ بعد تمرين\n3️⃣ إصابة بسيطة\n4️⃣ تجهيز قبل/بعد رياضة", "What is your goal for sports massage?\n\n1️⃣ Muscle tightness\n2️⃣ Post-workout recovery\n3️⃣ Minor injury\n4️⃣ Preparation for or recovery from sport"],
  ["المساج اللمفاوي يحتاج نعرف السبب:\n\n1️⃣ بعد عملية\n2️⃣ تورم أو احتباس سوائل\n3️⃣ بعد شفط دهون\n4️⃣ راحة عامة", "For lymphatic massage, we need to know the reason:\n\n1️⃣ After surgery\n2️⃣ Swelling or fluid retention\n3️⃣ After liposuction\n4️⃣ General relaxation"],
  ["الضغط العميق يحتاج نعرف المنطقة:\n\nوش المنطقة اللي فيها شد أو ألم؟\nمثال: ظهر، رقبة، أكتاف، رجلين.", "For deep tissue, which area feels tight or sore?\n\nFor example: back, neck, shoulders, or legs."],
  ["أفهم عليك، عشان نوجهك صح وما نعطيك توقع غير دقيق:\n\n1️⃣ الألم من متى؟\n2️⃣ وين مكان الألم بالضبط؟\n3️⃣ هل بسبب إصابة أو طيحة؟\n4️⃣ هل فيه تنميل، ضعف، أو ألم نازل لليد أو الرجل؟\n5️⃣ هل راجعت دكتور بخصوصه؟\n\nالمساج ممكن يساعد إذا المشكلة شد عضلي أو توتر، لكن إذا فيه إصابة أو ألم قوي/مزمن ممكن تحتاج تقييم طبي أول.", "I understand. To guide you safely and avoid setting the wrong expectation:\n\n1️⃣ When did the pain start?\n2️⃣ Where exactly is it?\n3️⃣ Was it caused by an injury or fall?\n4️⃣ Do you have numbness, weakness, or pain spreading into an arm or leg?\n5️⃣ Have you seen a doctor?\n\nMassage may help with muscle tightness or tension. An injury or severe or persistent pain may need medical assessment first."],
  ["واضح إن الحالة تحتاج انتباه أكثر.\n\nإذا فيه تنميل، ضعف، ألم قوي، أو الألم بسبب إصابة/طيحة، الأفضل تراجع دكتور أول قبل المساج عشان نتأكد أنه آمن لك.\n\nإذا الدكتور قال مناسب تسوي مساج، نقدر نساعدك بجلسة علاجية خفيفة حسب الحالة.", "This may need extra care.\n\nIf you have numbness, weakness, severe pain, or pain from an injury or fall, please consult a doctor before massage to make sure it’s safe.\n\nIf your doctor says massage is appropriate, we can discuss a gentle session."],
  ["تمام، تم تسجيل الملاحظة ✅\n\nغالباً المساج العلاجي يكون أنسب إذا المشكلة شد عضلي أو توتر.\nبس مهم تعرف أن الألم أحياناً ما يروح من أول جلسة، وقد يحتاج أكثر من جلسة حسب الحالة.", "Thanks, I’ve noted that ✅\n\nTherapeutic massage may suit muscle tightness or tension. Pain may not resolve after one session and may need more sessions, depending on the situation."],
]);

export function detectLanguage(text = "", fallback = "en") {
  const value = String(text || "");
  if (/[\u0600-\u06FF]/.test(value)) return "ar";
  if (/[A-Za-z]/.test(value)) return "en";
  return fallback === "ar" || fallback === "en" ? fallback : "en";
}

function translateDateWords(value) {
  const words = {
    "الأحد":"Sunday","الإثنين":"Monday","الاثنين":"Monday","الثلاثاء":"Tuesday","الأربعاء":"Wednesday",
    "الخميس":"Thursday","الجمعة":"Friday","السبت":"Saturday",
    "يناير":"January","فبراير":"February","مارس":"March","أبريل":"April","ابريل":"April","مايو":"May",
    "يونيو":"June","يوليو":"July","أغسطس":"August","اغسطس":"August","سبتمبر":"September","أكتوبر":"October",
    "اكتوبر":"October","نوفمبر":"November","ديسمبر":"December"
  };
  return String(value)
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/الأحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر/g, word => words[word] || word);
}

export function localizeReply(body, language = "ar") {
  const text = String(body ?? "");
  if (language !== "en" || !/[\u0600-\u06FF]/.test(text)) return text;

  const trimmed = text.trim();
  if (TRANSLATIONS.has(trimmed)) return TRANSLATIONS.get(trimmed);

  const clarifiedPrefix = "تمام، بس ما وصلني جواب واضح على السؤال السابق.";
  if (trimmed.startsWith(clarifiedPrefix)) {
    const remainder = trimmed.slice(clarifiedPrefix.length).trim();
    return "I didn’t catch your answer to the previous question.\n\n" + localizeReply(remainder, language);
  }

  if (trimmed.startsWith("هذا الوقت غير متاح حالياً.\nالأوقات المتاحة:")) {
    const options = trimmed.split("الأوقات المتاحة:")[1].trim().replace(/،/g, ", ");
    return "That time isn’t available right now.\nAvailable times: " + options + "\n\nWhat time works for you?";
  }
  if (trimmed.startsWith("المعذرة، الوقت صار غير متاح.")) {
    const options = trimmed.split("الأوقات المتاحة:")[1]
      .split(/\r?\n|\\n/)[0]
      .trim()
      .replace(/،\s*/g, ", ");
    return "Sorry, that time is no longer available.\\nAvailable times: " + options + "\\n\\nWhat time works for you?";
  }
  if (trimmed.startsWith("الموعد انحجز للتو. الأوقات المتاحة الآن:")) {
    const options = trimmed.split("الأوقات المتاحة الآن:")[1].trim().replace(/،/g, ", ");
    return "That time was just booked. Available times now: " + options;
  }
  if (trimmed.startsWith("الموعد انحجز للتو. اختاري وقتًا آخر:")) {
    const options = trimmed.split("الموعد انحجز للتو. اختاري وقتًا آخر:")[1].trim().replace(/،/g, ", ");
    return "That time was just booked. Please choose another time: " + options;
  }
  if (trimmed.startsWith("عندك حجز قائم معنا:")) {
    const lines = trimmed.split("\n");
    const service = localizeReply((lines.find(x => x.startsWith("💆")) || "").replace("💆 ", ""), language);
    const date = translateDateWords((lines.find(x => x.startsWith("📅")) || "").replace("📅 ", ""));
    const time = (lines.find(x => x.startsWith("🕐")) || "").replace("🕐 ", "");
    const location = (lines.find(x => x.startsWith("📍")) || "").replace("📍 ", "");
    return "You already have a booking with us:\n\n💆 " + service + "\n📅 " + date + "\n🕐 " + time + "\n📍 " + location +
      "\n\nIs your message about this booking?\n1️⃣ Yes, it is about my booking\n2️⃣ No, I want a new booking";
  }

  const blocks = trimmed.split(/\n\n+/);
  if (blocks.length > 1) {
    const localized = blocks.map(block => localizeReply(block, language));
    if (localized.every(block => !/[\u0600-\u06FF]/.test(block))) return localized.join("\n\n");
  }

  return text;
}
