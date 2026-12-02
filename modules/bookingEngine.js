// modules/BookingEngine.js

import { AsyncLocalStorage } from "node:async_hooks";
import { sendMessage } from "./twilioClient.js";
import { sendHandoffAlert, handleStaffCommand } from "./HandoffManager.js";
import {
  saveBookingToDatabase,
  saveMessageToDatabase,
  updateBookingStatusInDatabase,
  updateBookingDateTimeInDatabase,
  updateBookingFieldsInDatabase,
  updateCustomerConversationMode,
  loadUserStateFromDatabase,
  saveConversationState,
  getDailyTherapistCapacity,
  getAllActiveBookings,
  updateCustomerProfile
} from "./database.js";
import { findLearnedAnswer, saveLearningCase } from "./LearningEngine.js";
import { sendFirstTimePromo } from "./NotificationEngine.js";
import {
  getActiveBooking,
  getPreviousAddress,
  setConversationMode,
  isHumanMode
} from "./ConversationManager.js";
import {
  normalizeArabicNumbers,
  getServiceMenuMessage,
  isOutOfScopeQuestion,
  isHumanRequest,
  isPauseIntent,
  getPauseMessage,
  isCancelIntent,
  isRescheduleIntent,
  isPriceQuestion,
  isChangeLocationIntent,
  isChangeDurationIntent,
  isChangeMassageTypeIntent,
  isAddCuppingIntent,
  getPainAssessmentQuestion,
  getPainFollowUpMessage,
  calculateFinalAmount,
  normalizeMassageType
} from "./BookingPolicy.js";
import { planBusinessKnowledgeReply } from "./ConversationPlanner.js";
import { handleAI, isUnansweredBusinessQuestion, isUnverifiedPaymentMethodQuestion } from "./ai.js";
import { detectLanguage, localizeReply } from "./localization.js";
import { formatDateArabic } from "./DateParser.js";
import {
  extractBookingInfo,
  getBookingSnapshot,
  getClarifiedQuestion,
  parsePeopleInfo,
  parseGender,
  handleAddressStep,
  getAddressTypeQuestion,
  getAddressDetailsQuestion,
  getPeopleQuestion,
  getGenderQuestion
} from "./BookingExtractor.js";
import { isSlotAvailable, getAvailableSlots, earlierOpenings } from "./Scheduler.js";

async function databaseScheduleSnapshot(bookingDate) {
  const bookings = await getAllActiveBookings(bookingDate);
  return new Map([["database", { bookings }]]);
}

function isUpcomingSlot(date, time) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts();
  const clock = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return date + "T" + time > clock.year + "-" + clock.month + "-" + clock.day + "T" + clock.hour + ":" + clock.minute;
}

async function databaseSlotAvailable(bookingDate, time, therapistGender, peopleCount = 1, excludeBookingId = null, duration = 60) {
  if (!bookingDate || !time || !isUpcomingSlot(bookingDate, time)) return false;
  const [schedule, capacity] = await Promise.all([
    databaseScheduleSnapshot(bookingDate), getDailyTherapistCapacity(bookingDate, therapistGender)
  ]);
  return isSlotAvailable(schedule, bookingDate, time, therapistGender, peopleCount, excludeBookingId, duration, capacity);
}

async function databaseAvailableSlots(bookingDate, therapistGender, peopleCount = 1, excludeBookingId = null, duration = 60) {
  const [schedule, capacity] = await Promise.all([
    databaseScheduleSnapshot(bookingDate), getDailyTherapistCapacity(bookingDate, therapistGender)
  ]);
  return getAvailableSlots(schedule, bookingDate, therapistGender, peopleCount, excludeBookingId, duration, capacity, Infinity)
    .filter((time) => isUpcomingSlot(bookingDate, time)).slice(0, 5);
}


const replyContext = new AsyncLocalStorage();

async function safeSaveMessage(phone, role, message, metadata = {}) {
  await saveMessageToDatabase(phone, role, message, metadata);
}

async function safeSaveBooking(phone, booking) {
  return saveBookingToDatabase(phone, booking);
}

async function reply(to, body) {
  const language = replyContext.getStore()?.language || "ar";
  const localized = localizeReply(body, language);
  await sendMessage(to, localized);
  await safeSaveMessage(to, "assistant", localized);
}

async function setMode(phone, user, mode) {
  setConversationMode(user, mode);
  await updateCustomerConversationMode(phone, mode);
}

function getNextMissingQuestion(current) {
  if (!current.type) return getServiceMenuMessage();

  if (current.needsPainAssessment && !current.assessmentAnswer) {
    return getPainAssessmentQuestion();
  }

  if (current.needsAssessment && !current.assessmentAnswer) {
    return current.assessmentQuestion || "وش المشكلة أو الهدف من الجلسة؟";
  }

  if (!current.duration) return "كم المدة؟ 60 أو 75 أو 90 أو 120 دقيقة؟";


  if (current.askingPeopleCount) return "كم عدد الأشخاص للجلسة؟";
  if (!current.peopleCount) return getPeopleQuestion();
  if (!current.customerGender) return getGenderQuestion();

  if (!current.bookingDate) {
    return "أي يوم تحب الموعد؟ مثال: اليوم، بكرة، الخميس الجاي.";
  }

  if (!current.time) return "متى تحب الموعد؟ 🕐 مثال: 6pm أو ٦ الليل";
  if (!current.location) return "ارسل موقعك من قوقل ماب 📍";
  if (!current.addressType) return getAddressTypeQuestion();
  if (!current.addressDetails) return getAddressDetailsQuestion(current);

  return null;
}

function getNextBookingPrompt(current) {
  const q = getNextMissingQuestion(current);
  return q
    ? `\n\nعشان أكمل الحجز:\n${q}`
    : "\n\nإذا التفاصيل صحيحة، أقدر أرسل لك تأكيد الحجز.";
}

function formatDateForLanguage(date, language) {
  if (language !== "en") return formatDateArabic(date);
  const value = new Date(String(date) + "T12:00:00Z");
  if (Number.isNaN(value.getTime())) return String(date || "");
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(value);
}

function englishMassageType(type = "") {
  return ({
    "استرخاء": "Relaxation", "علاجي": "Therapeutic", "رياضي": "Sports", "لمفاوي": "Lymphatic",
    "ضغط عميق": "Deep tissue", "أحجار ساخنة": "Hot stone", "حجامة": "Cupping"
  })[type] || type;
}

function buildConfirmationMessage(current) {
  const language = current.language || "ar";
  const addOnsText = current.addOns?.length
    ? current.addOns.map(englishMassageType).join(language === "en" ? ", " : "، ")
    : language === "en" ? "None" : "لا يوجد";
  if (language === "en") {
    return `Booking details 👇

💆 ${englishMassageType(current.type)}
📝 Notes: ${current.assessmentAnswer || "None"}
⏱ ${current.duration} minutes
👥 People: ${current.peopleCount || 1}
👤 Customer: ${current.customerGender === "male" ? "Man" : "Woman"}
🧑‍⚕️ Therapist: ${current.therapistGender === "male" ? "Male therapist" : "Female therapist"}
🎁 Booking type: ${current.bookingFor === "نفس العميل" ? "Same customer" : current.bookingFor === "شخص آخر / هدية" ? "Gift booking for someone else" : current.bookingFor || "Same customer"}
➕ Add-ons: ${addOnsText}
📅 ${formatDateForLanguage(current.bookingDate, language)}
🕐 ${current.time}
📍 ${current.location}
🏠 ${current.addressDetails}
💰 Total: ${calculateFinalAmount(current)} SAR

Reply YES to confirm, or NO to make a change.`;
  }
  return `تأكيد الحجز 👇

💆 ${current.type}
📝 ملاحظات الحالة: ${current.assessmentAnswer || "لا يوجد"}
⏱ ${current.duration} دقيقة
👥 عدد الأشخاص: ${current.peopleCount || 1}
👤 نوع العميل: ${current.customerGender === "male" ? "رجال" : "نساء"}
🧑‍⚕️ المعالج: ${current.therapistGender === "male" ? "أخصائي" : "أخصائية"}
🎁 نوع الحجز: ${current.bookingFor || "نفس العميل"}
➕ الإضافات: ${addOnsText}
📅 ${formatDateArabic(current.bookingDate)}
🕐 ${current.time}
📍 ${current.location}
🏠 ${current.addressDetails}
💰 المبلغ: ${calculateFinalAmount(current)} ريال

إذا كل شيء مناسب اكتب: نعم
وإذا تبغى نعدل اكتب: لا`;
}

function getDurationFromText(text) {
  const match = text.match(/\d+/);
  if (!match) return null;

  const duration = Number(match[0]);
  return [60, 75, 90, 120].includes(duration) ? duration : null;
}

function getBookingUpdateSummary(booking, language = "ar") {
  if (language === "en") return `Booking updated ✅

💆 ${englishMassageType(booking.type)}
⏱ ${booking.duration} minutes
📅 ${formatDateForLanguage(booking.bookingDate, language)}
🕐 ${booking.time}
📍 ${booking.location}
🏠 ${booking.addressDetails}
💰 Total: ${booking.amountPaid} SAR`;
  return `تم التعديل ✅

💆 ${booking.type}
⏱ ${booking.duration} دقيقة
📅 ${formatDateArabic(booking.bookingDate)}
🕐 ${booking.time}
📍 ${booking.location}
🏠 ${booking.addressDetails}
💰 المبلغ: ${booking.amountPaid} ريال`;
}

async function handoffForPriceReview(from, user, text, current) {
  await setMode(from, user, "human");
  const learningCase = await saveLearningCase({
    phone: from,
    customerMessage: text,
    handoffReason: "price_not_verified",
    extractedBookingInfo: getBookingSnapshot(current),
    category: "pricing"
  });
  current.humanHandoffCaseId = learningCase?.id || null;
  const notified = await sendHandoffAlert({ customerPhone: from, customerName: current.customerProfileName, lastMessage: text, reason: "price_not_verified", category: "pricing" });
  const isArabic = /[\u0600-\u06ff]/.test(text);
  await reply(from, isArabic
    ? "أراجع السعر الدقيق مع المنسقة وأرجع لك قبل تأكيد الحجز."
    : notified
      ? "I've alerted our coordinator to confirm the price. They'll reply here."
      : "I've saved this for coordinator review. Our team will follow up here.");
}

async function handleExistingBookingNaturalRequest({
  from,
  user,
  current,
  text,
  activeBooking
}) {
  if (!activeBooking) return false;

  if (current.changingExistingField === "duration") {
    const duration = getDurationFromText(text);

    if (!duration) {
      await reply(from, "كم تبغى تكون المدة؟ 60 أو 75 أو 90 أو 120 دقيقة؟");
      return true;
    }

    const amount = calculateFinalAmount({ ...activeBooking, duration });
    if (amount === null) {
      await handoffForPriceReview(from, user, text, activeBooking);
      return true;
    }
    activeBooking.duration = duration;
    activeBooking.amountPaid = amount;
    await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
      duration,
      amount_paid: amount
    });

    current.changingExistingField = null;
    await reply(from, getBookingUpdateSummary(activeBooking, current.language || "ar"));
    return true;
  }

  if (current.changingExistingField === "massage_type") {
    const selectedMassage = normalizeMassageType(text);

    if (!selectedMassage) {
      await reply(from, getServiceMenuMessage());
      return true;
    }

    const amount = calculateFinalAmount({ ...activeBooking, type: selectedMassage.name });
    if (amount === null) {
      await handoffForPriceReview(from, user, text, activeBooking);
      return true;
    }
    activeBooking.type = selectedMassage.name;
    activeBooking.amountPaid = amount;

    await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
      massage_type: activeBooking.type,
      amount_paid: amount
    });

    current.changingExistingField = null;
    await reply(from, getBookingUpdateSummary(activeBooking, current.language || "ar"));
    return true;
  }

  if (current.changingExistingField === "location") {
    if (!current.location) {
      await reply(from, "ارسل الموقع الجديد من قوقل ماب 📍");
      return true;
    }

    current.changingExistingField = "address_type";
    await reply(from, getAddressTypeQuestion());
    return true;
  }

  if (current.changingExistingField === "address_type") {
    if (!handleAddressStep(text, current)) {
      await reply(from, getAddressTypeQuestion());
      return true;
    }

    current.changingExistingField = "address_details";
    await reply(from, getAddressDetailsQuestion(current));
    return true;
  }

  if (current.changingExistingField === "address_details") {
    if (!text || text.length < 2) {
      await reply(from, getAddressDetailsQuestion(current));
      return true;
    }

    current.addressDetails = text;

    activeBooking.location = current.location;
    activeBooking.addressType = current.addressType;
    activeBooking.addressDetails = current.addressDetails;

    await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
      location_link: activeBooking.location,
      address_type: activeBooking.addressType,
      address_details: activeBooking.addressDetails
    });

    current.changingExistingField = null;
    current.location = null;
    current.addressType = null;
    current.addressDetails = null;

    await reply(from, getBookingUpdateSummary(activeBooking, current.language || "ar"));
    return true;
  }

  if (isRescheduleIntent(text)) {
    current.reschedulingBookingId = activeBooking.id;
    current.time = null;
    current.bookingDate = null;

    await reply(from, "أكيد 👍 اكتب اليوم والوقت الجديد. مثال: بكرة 6pm أو الخميس الجاي ٨ الليل");
    return true;
  }

  if (isCancelIntent(text)) {
    current.pendingCancelBookingId = activeBooking.id;

    await reply(from, current.language === "en"
      ? `Would you like to cancel this booking?

💆 ${englishMassageType(activeBooking.type)}
📅 ${formatDateForLanguage(activeBooking.bookingDate, "en")}
🕐 ${activeBooking.time}

Reply YES to confirm cancellation, or NO to keep the booking.`
      : `أكيد، تبغى تلغي الحجز؟

💆 ${activeBooking.type}
📅 ${formatDateArabic(activeBooking.bookingDate)}
🕐 ${activeBooking.time}

اكتب نعم للتأكيد أو لا للإبقاء على الحجز.`);
    return true;
  }

  if (isChangeLocationIntent(text)) {
    current.changingExistingField = "location";
    current.location = null;
    current.addressType = null;
    current.addressDetails = null;

    await reply(from, "أكيد، ارسل الموقع الجديد من قوقل ماب 📍");
    return true;
  }

  if (isChangeDurationIntent(text)) {
    const duration = getDurationFromText(text);

    if (duration) {
      const amount = calculateFinalAmount({ ...activeBooking, duration });
      if (amount === null) {
        await handoffForPriceReview(from, user, text, activeBooking);
        return true;
      }
      activeBooking.duration = duration;
      activeBooking.amountPaid = amount;
      await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
        duration,
        amount_paid: amount
      });

      await reply(from, getBookingUpdateSummary(activeBooking, current.language || "ar"));
      return true;
    }

    current.changingExistingField = "duration";
    await reply(from, "كم تبغى تكون المدة؟ 60 أو 75 أو 90 أو 120 دقيقة؟");
    return true;
  }

  const selectedMassage = normalizeMassageType(text);

  if (isChangeMassageTypeIntent(text) || selectedMassage) {
    if (selectedMassage) {
      const amount = calculateFinalAmount({ ...activeBooking, type: selectedMassage.name });
      if (amount === null) {
        await handoffForPriceReview(from, user, text, activeBooking);
        return true;
      }
      activeBooking.type = selectedMassage.name;
      activeBooking.amountPaid = amount;

      await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
        massage_type: activeBooking.type,
        amount_paid: amount
      });

      await reply(from, getBookingUpdateSummary(activeBooking, current.language || "ar"));
      return true;
    }

    current.changingExistingField = "massage_type";
    await reply(from, getServiceMenuMessage());
    return true;
  }

  if (isAddCuppingIntent(text)) {
    await handoffForPriceReview(from, user, text, activeBooking);
    return true;
  }

  return false;
}

async function processIncomingMessage(from, msg, user) {
  const rawText = (msg.Body || "").trim();
  const text = normalizeArabicNumbers(rawText.toLowerCase());

  await safeSaveMessage(from, "customer", rawText, {
    providerMessageId: msg.ProviderMessageId || msg.MessageSid || null,
    referral: msg.Referral || {}
  });

  let current = user.current;
  let justStarted = false;

  const arabicMessage = /[\u0600-\u06ff]/.test(rawText);
  if (!isHumanMode(user) && (current.complaintDetailsPending || /\b(complaint|refund|overcharged|no.show|charged twice|unprofessional|never (?:came|arrived)|therapist (?:is|was) late)\b|شكوى|اشتكي|أشتكي|استرجاع|استرداد|خصموا مرتين|ما وصل(?:ت)?|تأخر(?:ت)? الأخصائي/i.test(text))) {
    if (!current.complaintDetailsPending) {
      current.complaintDetailsPending = rawText;
      await reply(from, arabicMessage
        ? "آسفين على اللي صار. ممكن ترسل تفاصيل المشكلة وتاريخ الموعد؟ بنراجعها ونرجع لك."
        : "Sorry about your experience. Please share what happened and your appointment date so we can check and get back to you.");
      return;
    }
    if (!rawText) return;
    const saved = await saveLearningCase({
      phone: from,
      customerMessage: current.complaintDetailsPending + "\n" + rawText,
      handoffReason: "complaint_requires_verification",
      category: "complaint"
    });
    if (!saved) throw new Error("Could not save complaint for review.");
    await setMode(from, user, "human");
    current.humanHandoffCaseId = saved.id;
    await sendHandoffAlert({ customerPhone: from, customerName: current.customerProfileName, lastMessage: `${current.complaintDetailsPending} ${rawText}`, reason: "complaint_requires_verification", category: "complaint" });
    delete current.complaintDetailsPending;
    await reply(from, arabicMessage ? "وصلت التفاصيل، بنراجعها ونرجع لك." : "Thanks for the details. We’ll review them and get back to you.");
    return;
  }

  if (!isHumanMode(user)) {
    let policyReply;
    if (/\b(happy ending|sexual services?|escort|sensual massage|nude massage)\b|مساج جنسي|خدمات جنسية|نهاية سعيدة|مساج عاري/i.test(text)) {
      policyReply = arabicMessage ? "نقدم مساج مهني فقط." : "We offer professional massage only.";
    } else if (/\b(profiles?|photos?|pictures?|pics)\b.*\b(therapists?|girls?|women|staff|masseuses?)\b|\b(therapists?|girls?|women|staff|masseuses?)\b.*\b(profiles?|photos?|pictures?|pics)\b|بروفايل|بروفيل|صور(?:ة)? (?:البنات|الأخصائي|الاخصائي|المعالج)|ملف الأخصائي/i.test(text)) {
      policyReply = arabicMessage ? "وش حاب تعرف عن الأخصائي أو الأخصائية؟ أقدر أساعدك بمعلومات عن الخبرة والتخصص." : "What would you like to know about the therapist? I can help with their experience or specialties.";
    } else if (/\b(male therapist|female therapist|send (?:me )?a (?:girl|woman|man)|can i get a (?:girl|woman|man))\b|أبي (?:بنت|أخصائية)|ابي بنت|ترسلون بنت|أخصائية للرجال|اخصائية للرجال|أخصائي للنساء/i.test(text)) {
      policyReply = arabicMessage ? "للرجال أخصائيين رجال، وللنساء أخصائيات نساء." : "Male therapists serve men, and female therapists serve women.";
    } else if (/\b(storefront|branch|salon|equipment|massage table|do you come|do i need to (?:bring|provide|prepare)|what (?:do|should) i (?:bring|prepare)|where are you located)\b|عندكم فرع|وين موقعكم|وين محلكم|تجون البيت|تجيبون|تجيبوا|وش أجهز|ايش أجهز|إيش أجهز|كل شي معكم/i.test(text)) {
      policyReply = arabicMessage ? "خدمتنا منزلية. نجيكم ونجيب كل اللي نحتاجه للمساج، بس خلكم جاهزين وقت الموعد." : "We come to your home and bring everything needed for the massage. Just be ready at your appointment time.";
    }
    if (policyReply) {
      await reply(from, policyReply);
      return;
    }
  }

  if (!isHumanMode(user) && isOutOfScopeQuestion(text)) {
    await reply(from, arabicMessage ? "نقدر نساعدك بخدمات المساج والحجوزات فقط." : "I can help with Revive massage services and bookings.");
    return;
  }

  if (!current.started) {
    current.started = true;
    current.mode = current.mode || "ai";
    justStarted = true;

    await sendFirstTimePromo(from, user);

    const active = getActiveBooking(user);

    if (
      active &&
      !isCancelIntent(text) &&
      !isRescheduleIntent(text) &&
      !isChangeLocationIntent(text) &&
      !isChangeDurationIntent(text) &&
      !isChangeMassageTypeIntent(text) &&
      !isAddCuppingIntent(text) &&
      !text.includes("حجز جديد") &&
      !text.includes("new booking")
    ) {
      await reply(
        from,
        `عندك حجز قائم معنا:

💆 ${active.type}
📅 ${formatDateArabic(active.bookingDate)}
🕐 ${active.time}
📍 ${active.location}

هل رسالتك بخصوص هذا الحجز؟
1️⃣ نعم، بخصوص حجزي
2️⃣ لا، أبغى حجز جديد`
      );

      current.awaitingExistingBookingChoice = true;
      return;
    }
  }

  if (!getActiveBooking(user)) {
    delete current.awaitingExistingBookingChoice;
    delete current.existingBookingContext;
    delete current.changingExistingField;
    delete current.reschedulingBookingId;
    delete current.pendingCancelBookingId;
  }

  if (!isHumanMode(user) && /^(?:30|half an hour)$|\b30\s*[- ]?\s*(?:min(?:ute)?s?)\b|\bhalf[ -](?:an?[ -])?hour\b|(?:نص|نصف)\s*ساعة|30\s*دقيق/i.test(text)) {
    await reply(from, arabicMessage
      ? "ما نقدم مساج لمدة نصف ساعة. المدد المتاحة 60 أو 75 أو 90 أو 120 دقيقة. أي مدة تناسبك؟"
      : "We don’t offer 30-minute massages. Which duration works for you: 60, 75, 90, or 120 minutes?");
    return;
  }

  if (!isHumanMode(user) && current.previousAddressPending) {
    const previous = current.previousAddressPending;
    if (/^(?:yes|same(?: address)?|نعم|اي|إي|ايوه|نفس العنوان)[.!؟]?$/i.test(text)) {
      Object.assign(current, previous);
      delete current.previousAddressPending;
    } else if (/^(?:no|new(?: address)?|لا|عنوان جديد|غيره)[.!؟]?$/i.test(text)) {
      delete current.previousAddressPending;
      await reply(from, arabicMessage ? "أرسل موقع العنوان الجديد لو سمحت." : "Please send the new location pin.");
      return;
    }
  }

  if (isHumanMode(user)) {
    const notified = await sendHandoffAlert({
      customerPhone: from,
      customerName: current.customerProfileName,
      lastMessage: rawText || text,
      reason: "customer_replied_during_handoff",
      category: "customer reply awaiting staff"
    });
    if (!notified) console.error("Follow-up handoff alert could not be delivered.");
    return;
  }

  const beforeSilentSnapshot = getBookingSnapshot(current);
  extractBookingInfo(text, msg, current);
  if (current.location) delete current.previousAddressPending;
  const afterSilentSnapshot = getBookingSnapshot(current);

  if (isHumanRequest(text)) {
    await setMode(from, user, "human");
    const learningCase = await saveLearningCase({
      phone: from,
      customerMessage: rawText,
      handoffReason: "customer_requested_human",
      extractedBookingInfo: current,
      category: "customer_request"
    });
    current.humanHandoffCaseId = learningCase?.id || null;
    const notified = await sendHandoffAlert({ customerPhone: from, customerName: current.customerProfileName, lastMessage: rawText, reason: "customer_requested_human", category: "customer request" });
    await reply(from, arabicMessage
      ? notified ? "تم تنبيه المنسقة، وبتكمل معك هنا." : "سجلت طلبك للمنسقة، وبيتواصلون معك هنا."
      : notified ? "I've alerted the coordinator. They'll continue with you here."
        : "I've saved your request for the coordinator. Our team will follow up here.");
    return;
  }


  if (isUnverifiedPaymentMethodQuestion(text)) {
    const learnedAnswer = await findLearnedAnswer(rawText || text, { category: "payment" });
    if (learnedAnswer) {
      await reply(from, learnedAnswer);
      return;
    }

    await setMode(from, user, "human");
    const learningCase = await saveLearningCase({
      phone: from,
      customerMessage: rawText || text,
      handoffReason: "payment_method_unverified",
      extractedBookingInfo: getBookingSnapshot(current),
      category: "payment"
    });
    current.humanHandoffCaseId = learningCase?.id || null;
    const notified = await sendHandoffAlert({
      customerPhone: from,
      customerName: current.customerProfileName,
      lastMessage: rawText || text,
      reason: "payment_method_unverified",
      category: "payment method"
    });
    if (!notified) {
      console.error("Payment-method handoff alert could not be delivered.");
    }
    return;
  }

  if (text.includes("حجز جديد") || text.includes("new booking")) {
    user.current = { started: true, mode: "ai" };
    current = user.current;
    await updateCustomerConversationMode(from, "ai");
    await reply(from, getServiceMenuMessage());
    return;
  }

  if (current.awaitingExistingBookingChoice) {
    const active = getActiveBooking(user);

    const handled = await handleExistingBookingNaturalRequest({
      from,
      user,
      current,
      text,
      activeBooking: active
    });

    if (handled) {
      current.awaitingExistingBookingChoice = false;
      current.existingBookingContext = true;
      return;
    }

    if (text.includes("1") || text.includes("نعم") || text.includes("yes")) {
      current.awaitingExistingBookingChoice = false;
      current.existingBookingContext = true;

      await reply(
        from,
        `تمام 👍
تقدر تكتب بشكل طبيعي مثل:
- أبغى أغير الوقت
- غير الموقع
- أضف حجامة
- غير النوع إلى أحجار ساخنة
- إلغاء الحجز`
      );
      return;
    }

    if (text.includes("2") || text.includes("جديد") || text.includes("new")) {
      user.current = { started: true, mode: "ai" };
      current = user.current;
      await updateCustomerConversationMode(from, "ai");
      await reply(from, getServiceMenuMessage());
      return;
    }

    await reply(from, "اكتب 1 إذا بخصوص حجزك الحالي، أو 2 لحجز جديد. وإذا تبغى تعدل الحجز اكتب طلبك بشكل طبيعي.");
    return;
  }

  const activeBooking = getActiveBooking(user);

  if (activeBooking && current.existingBookingContext) {
    const handled = await handleExistingBookingNaturalRequest({
      from,
      user,
      current,
      text,
      activeBooking
    });

    if (handled) return;
  }

  if (isRescheduleIntent(text) && activeBooking) {
    current.reschedulingBookingId = activeBooking.id;
    current.time = null;
    current.bookingDate = null;
    await reply(from, "أكيد 👍 اكتب اليوم والوقت الجديد. مثال: بكرة 6pm أو الخميس الجاي ٨ الليل");
    return;
  }

  if (current.reschedulingBookingId) {
    const booking = user.bookings.find((b) => b.id === current.reschedulingBookingId);

    const newDate = current.bookingDate || booking.bookingDate;
    const newTime = current.time;

    if (!newTime) {
      await reply(from, "ما فهمت الوقت الجديد. اكتب مثل: بكرة 6pm أو ٨ الليل");
      return;
    }

    if (!(await databaseSlotAvailable(newDate, newTime, booking.therapistGender, booking.peopleCount, booking.id, booking.duration))) {
      const options = (await databaseAvailableSlots(newDate, booking.therapistGender, booking.peopleCount, booking.id, booking.duration)).join("، ");

      await reply(from, `هذا الوقت غير متاح حالياً.
الأوقات المتاحة: ${options}`);
      return;
    }

    booking.bookingDate = newDate;
    booking.time = newTime;
    booking.status = "rescheduled";

    try {
      await updateBookingDateTimeInDatabase(booking.dbId || booking.id, newDate, newTime, from);
    } catch (error) {
      if (error?.code !== "SLOT_UNAVAILABLE") throw error;
      current.time = null;
      current.bookingDate = newDate;
      const options = (await databaseAvailableSlots(
        newDate,
        booking.therapistGender,
        booking.peopleCount,
        booking.id,
        booking.duration
      )).join("، ");
      await reply(from, `الموعد انحجز للتو. اختاري وقتًا آخر: ${options}`);
      return;
    }

    current.reschedulingBookingId = null;
    current.time = null;
    current.bookingDate = null;

    await reply(from, current.language === "en"
      ? `Appointment rescheduled ✅

📅 ${formatDateForLanguage(newDate, "en")}
🕐 ${newTime}`
      : `تم تغيير الموعد ✅

📅 ${formatDateArabic(newDate)}
🕐 ${newTime}`);
    return;
  }

  if (isPauseIntent(text) && !current.awaitingConfirm) {
    await setMode(from, user, "paused");
    await reply(from, getPauseMessage());
    return;
  }

  if (current.mode === "paused") {
    await setMode(from, user, "ai");
  }

  if (current.awaitingConfirm) {
    if (/^(?:yes|confirm|i confirm|نعم|أكد|تأكيد|اكد)[.!؟]?$/i.test(text)) {
      if (
        !(await databaseSlotAvailable(
          current.bookingDate,
          current.time,
          current.therapistGender,
          current.peopleCount,
          null,
          current.duration || 60
        ))
      ) {
        const options = (await databaseAvailableSlots(
          current.bookingDate,
          current.therapistGender,
          current.peopleCount,
          null,
          current.duration || 60
        )).join("، ");

        current.time = null;
        current.awaitingConfirm = false;

        await reply(
          from,
          `المعذرة، الوقت صار غير متاح.
الأوقات المتاحة: ${options}

وش الوقت المناسب لك؟`
        );
        return;
      }

      const localBooking = {
        id: `mock_${Date.now()}`,
        status: "confirmed",
        type: current.type,
        assessmentAnswer: current.assessmentAnswer || null,
        duration: current.duration,
        peopleCount: current.peopleCount || 1,
        customerGender: current.customerGender,
        therapistGender: current.therapistGender,
        bookingFor: current.bookingFor || "نفس العميل",
        giftCard: current.giftCard || false,
        addOns: current.addOns || [],
        bookingDate: current.bookingDate,
        time: current.time,
        location: current.location,
        addressType: current.addressType,
        addressDetails: current.addressDetails,
        amountPaid: calculateFinalAmount(current),
        date: new Date().toISOString()
      };

      let dbBooking;
      try {
        dbBooking = await safeSaveBooking(from, localBooking);
      } catch (error) {
        if (error?.code !== "SLOT_UNAVAILABLE") throw error;

        current.time = null;
        current.awaitingConfirm = false;
        const options = (await databaseAvailableSlots(
          current.bookingDate,
          current.therapistGender,
          current.peopleCount || 1,
          null,
          current.duration || 60
        )).join("، ");
        await reply(from, `الموعد انحجز للتو. الأوقات المتاحة الآن: ${options}`);
        return;
      }
      localBooking.dbId = dbBooking?.id || null;
      localBooking.id = dbBooking?.id || localBooking.id;

      user.bookings.push(localBooking);

      await reply(from, current.language === "en"
        ? `Booking confirmed ✅

💆 ${englishMassageType(localBooking.type)}
⏱ ${localBooking.duration} minutes
👥 People: ${localBooking.peopleCount}
🧑‍⚕️ Therapist: ${localBooking.therapistGender === "male" ? "Male therapist" : "Female therapist"}
📅 ${formatDateForLanguage(localBooking.bookingDate, "en")}
🕐 ${localBooking.time}
📍 ${localBooking.location}
🏠 ${localBooking.addressDetails}
💰 Total: ${localBooking.amountPaid} SAR

To make another booking, reply: NEW BOOKING.`
        : `تم الحجز ✅

💆 ${localBooking.type}
⏱ ${localBooking.duration} دقيقة
👥 عدد الأشخاص: ${localBooking.peopleCount}
🧑‍⚕️ المعالج: ${localBooking.therapistGender === "male" ? "أخصائي" : "أخصائية"}
📅 ${formatDateArabic(localBooking.bookingDate)}
🕐 ${localBooking.time}
📍 ${localBooking.location}
🏠 ${localBooking.addressDetails}
💰 المبلغ: ${localBooking.amountPaid} ريال

إذا حبيت تحجز جلسة جديدة، اكتب: حجز جديد`
      );

      user.current = { mode: "ai" };
      await updateCustomerConversationMode(from, "ai");
      return;
    }

    if (text.includes("لا") || text.includes("no")) {
      current.awaitingConfirm = false;
      await reply(from, "تمام 👍 وش تبغى نعدل في الحجز؟");
      return;
    }

    await reply(from, "إذا كل شيء مناسب اكتب نعم، وإذا تبغى نعدل اكتب لا.");
    return;
  }

  const beforeSnapshot = getBookingSnapshot(current);

  if (current.location && !current.addressType) {
    if (handleAddressStep(text, current)) {
      if (!current.addressDetails) {
        await reply(from, getAddressDetailsQuestion(current));
        return;
      }
    } else {
      await reply(from, getAddressTypeQuestion());
      return;
    }
  }

  if (current.location && current.addressType && !current.addressDetails) {
    if (!handleAddressStep(text, current)) {
      await reply(from, getClarifiedQuestion(getAddressDetailsQuestion(current)));
      return;
    }
  }


  if (current.askingPeopleCount && !current.peopleCount) {
    const num = text.match(/\d+/);
    const count = num ? Number(num[0]) : null;

    if (!count || count < 1 || count > 10) {
      await reply(from, getClarifiedQuestion("كم عدد الأشخاص؟ اكتب رقم مثل 2 أو 3."));
      return;
    }

    current.peopleCount = count;
    current.bookingFor = count === 1 ? "نفس العميل" : "أكثر من شخص";
    current.askingPeopleCount = false;
  }

  if (current.peopleCount && current.duration && !current.customerGender) {
    parseGender(text, current);
  }

  if (current.duration && !current.peopleCount) {
    parsePeopleInfo(text, current);
  }

  if (current.needsPainAssessment && !current.assessmentAnswer) {
    if (
      text.length > 8 &&
      !text.includes("حجز") &&
      !isPriceQuestion(text) &&
      !normalizeMassageType(text)
    ) {
      current.assessmentAnswer = text;
      current.needsPainAssessment = false;
      await reply(from, getPainFollowUpMessage(text));
    } else {
      await reply(from, getClarifiedQuestion(getPainAssessmentQuestion()));
      return;
    }
  }

  const plannedBusinessReply = planBusinessKnowledgeReply({
    text,
    current,
    getNextMissingQuestion
  });

  if (plannedBusinessReply) {
    current.outOfScopeCount = 0;
    await reply(from, plannedBusinessReply);
    return;
  }

  if (isUnansweredBusinessQuestion(text)) {
    const learnedAnswer = await findLearnedAnswer(rawText || text, { category: "ai_fallback" });
    if (learnedAnswer) {
      await reply(from, learnedAnswer);
      return;
    }

    const aiResult = await handleAI(rawText || text, from, {
      bookingInProgress: Boolean(current.type || current.duration || current.bookingDate || current.time),
      missingField: getNextMissingQuestion(current)
    });

    if (aiResult.handoff) {
      await setMode(from, user, "human");
      const learningCase = await saveLearningCase({
        phone: from,
        customerMessage: rawText || text,
        aiResponseBeforeHandoff: aiResult.reply,
        handoffReason: aiResult.reason || "ai_fallback_handoff",
        extractedBookingInfo: current,
        category: "ai_fallback"
      });
      current.humanHandoffCaseId = learningCase?.id || null;
      await sendHandoffAlert({ customerPhone: from, customerName: current.customerProfileName, lastMessage: rawText || text, reason: aiResult.reason || "ai_fallback_handoff", category: "AI review" });
      return;
    }

    await reply(from, aiResult.reply);
    return;
  }

  if (current.needsAssessment && !current.assessmentAnswer && current.type) {
    if (!normalizeMassageType(text) && text.length > 2 && !isPriceQuestion(text)) {
      current.assessmentAnswer = text;
      current.needsAssessment = false;
    }
  }

  if (
    current.time &&
    current.bookingDate &&
    current.therapistGender &&
    !(await databaseSlotAvailable(
      current.bookingDate,
      current.time,
      current.therapistGender,
      current.peopleCount || 1,
      null,
      current.duration || 60
    ))
  ) {
    const options = (await databaseAvailableSlots(
      current.bookingDate,
      current.therapistGender,
      current.peopleCount || 1,
      null,
      current.duration || 60
    )).join("، ");

    current.time = null;

    await reply(
      from,
      `هذا الوقت غير متاح حالياً.
الأوقات المتاحة: ${options}

وش الوقت المناسب لك؟`
    );
    return;
  }

  const afterSnapshot = getBookingSnapshot(current);
  const learnedSomething = beforeSnapshot !== afterSnapshot;

  if (current.type && current.duration && current.peopleCount && current.customerGender &&
      current.bookingDate && current.time && !current.location &&
      !current.needsAssessment && !current.needsPainAssessment) {
    const previous = getPreviousAddress(user);
    if (previous && !current.previousAddressOffered) {
      const { location, addressType, addressDetails } = previous;
      current.previousAddressPending = { location, addressType, addressDetails };
      current.previousAddressOffered = true;
    }
    if (current.previousAddressPending) {
      await reply(from, arabicMessage
        ? "هل الموعد على نفس عنوان آخر زيارة؟ قل نعم أو أرسل موقع العنوان الجديد."
        : "Is this at the same address as your last visit? Reply yes or send the new location pin.");
      return;
    }
  }

  const nextQuestion = getNextMissingQuestion(current);

  if (nextQuestion) {

    await reply(
      from,
      learnedSomething || justStarted ? nextQuestion : getClarifiedQuestion(nextQuestion)
    );
    return;
  }

  if (calculateFinalAmount(current) === null) {
    await handoffForPriceReview(from, user, text, current);
    return;
  }

  if (current.earlierOptionsOfferedFor !== current.bookingDate) {
    const earlier = earlierOpenings(await databaseAvailableSlots(
      current.bookingDate, current.therapistGender, current.peopleCount, null, current.duration
    ), current.time);
    if (earlier.length) {
      const requested = current.time;
      current.earlierOptionsOfferedFor = current.bookingDate;
      current.time = null;
      const arabic = /[\u0600-\u06ff]/.test(rawText);
      await reply(from, arabic
        ? `عندنا أوقات أبكر: ${earlier.join("، ")}. يناسبك أحدها؟ وإذا تفضل ${requested} اكتب الوقت مرة ثانية.`
        : `We have earlier openings at ${earlier.join(", ")}. Would one of those work? If you prefer ${requested}, just send that time again.`);
      return;
    }
  }

  current.awaitingConfirm = true;
  await reply(from, buildConfirmationMessage(current));
}

export async function handleIncomingMessage(from, msg) {
  if (await handleStaffCommand(from, msg.Body || "", {
    sourceMessageId: msg.ProviderMessageId || msg.MessageSid || null
  })) return;
  const user = await loadUserStateFromDatabase(from);
  const profileName = String(msg.ProfileName || "").trim().slice(0, 80);
  if (profileName) user.current.customerProfileName = profileName;
  const language = detectLanguage(msg.Body || "", user.current.language || "ar");
  user.current.language = language;
  await updateCustomerProfile(from, profileName, language);
  return replyContext.run({ language }, async () => {
    try {
      await processIncomingMessage(from, msg, user);
    } finally {
      await saveConversationState(from, user);
    }
  });
}
