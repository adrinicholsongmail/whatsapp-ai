// modules/BookingEngine.js

import { sendMessage } from "./twilioClient.js";
import {
  saveBookingToDatabase,
  saveMessageToDatabase,
  updateBookingStatusInDatabase,
  updateBookingDateTimeInDatabase,
  updateBookingFieldsInDatabase,
  updateCustomerConversationMode,
  loadUserStateFromDatabase,
  saveConversationState,
  getAllActiveBookings
} from "./database.js";
import { saveLearningCase } from "./LearningEngine.js";
import { sendFirstTimePromo } from "./NotificationEngine.js";
import {
  getActiveBooking,
  setConversationMode,
  isHumanMode
} from "./ConversationManager.js";
import {
  normalizeArabicNumbers,
  getServiceMenuMessage,
  isOutOfScopeQuestion,
  getOutOfScopeMessage,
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
import { handleAI } from "./ai.js";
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
import { isSlotAvailable, getAvailableSlots } from "./Scheduler.js";

async function databaseScheduleSnapshot(bookingDate) {
  const bookings = await getAllActiveBookings(bookingDate);
  return new Map([["database", { bookings }]]);
}

async function databaseSlotAvailable(bookingDate, time, therapistGender, peopleCount = 1, excludeBookingId = null, duration = 60) {
  const schedule = await databaseScheduleSnapshot(bookingDate);
  return isSlotAvailable(schedule, bookingDate, time, therapistGender, peopleCount, excludeBookingId, duration);
}

async function databaseAvailableSlots(bookingDate, therapistGender, peopleCount = 1, excludeBookingId = null, duration = 60) {
  const schedule = await databaseScheduleSnapshot(bookingDate);
  return getAvailableSlots(schedule, bookingDate, therapistGender, peopleCount, excludeBookingId, duration);
}

function isUnansweredBusinessQuestion(text = "") {
  const q = /[??]|\b(what|when|where|how|can|do|does|is|are|price|cost|hours|open|available|offer|discount)\b|(?:??|??|???|???|???|???|??|???|???|?????|???????|????|????|???|???)/i;
  const topic = /\b(massage|therapist|booking|service|location|cancel|reschedule|late|arrival|couples|lymphatic|pedicure|manicure|hijama)\b|(?:????|????|???|????|????|?????|???????|???????|??????|??????|?????|?????|?????|?????|????|???????|?????|??????|?????|????|????|????|????|???|?????|?????|???|???|?????|?????|?????)/i;
  return q.test(text) && topic.test(text);
}

async function safeSaveMessage(phone, role, message) {
  await saveMessageToDatabase(phone, role, message);
}

async function safeSaveBooking(phone, booking) {
  return saveBookingToDatabase(phone, booking);
}

async function reply(to, body) {
  await sendMessage(to, body);
  await safeSaveMessage(to, "assistant", body);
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
    return current.assessmentQuestion || "?? ??????? ?? ????? ?? ???????";
  }

  if (!current.duration) return "?? ?????? 60 ?? 75 ?? 90 ?? 120 ??????";

  if (!current.upsellAsked) {
    return `??? ???? ??? ??? ???????

1?? ??? ??? ?????
2?? ????? ?????
3?? ????? ?????`;
  }

  if (current.askingPeopleCount) return "?? ??? ??????? ???????";
  if (!current.peopleCount) return getPeopleQuestion();
  if (!current.customerGender) return getGenderQuestion();

  if (!current.bookingDate) {
    return "?? ??? ??? ??????? ????: ?????? ????? ?????? ?????.";
  }

  if (!current.time) return "??? ??? ??????? ?? ????: 6pm ?? ? ?????";
  if (!current.location) return "???? ????? ?? ???? ??? ??";
  if (!current.addressType) return getAddressTypeQuestion();
  if (!current.addressDetails) return getAddressDetailsQuestion(current);

  return null;
}

function getNextBookingPrompt(current) {
  const q = getNextMissingQuestion(current);
  return q
    ? `\n\n???? ???? ?????:\n${q}`
    : "\n\n??? ???????? ?????? ???? ???? ?? ????? ?????.";
}

function buildConfirmationMessage(current) {
  const addOnsText = current.addOns?.length
    ? current.addOns.join("? ")
    : "?? ????";

  return `????? ????? ??

?? ${current.type}
?? ??????? ??????: ${current.assessmentAnswer || "?? ????"}
? ${current.duration} ?????
?? ??? ???????: ${current.peopleCount || 1}
?? ??? ??????: ${current.customerGender === "male" ? "????" : "????"}
????? ???????: ${current.therapistGender === "male" ? "??????" : "???????"}
?? ??? ?????: ${current.bookingFor || "??? ??????"}
? ????????: ${addOnsText}
?? ${formatDateArabic(current.bookingDate)}
?? ${current.time}
?? ${current.location}
?? ${current.addressDetails}
?? ??????: ${calculateFinalAmount(current)} ????

??? ?? ??? ????? ????: ???
???? ???? ???? ????: ??`;
}

function getDurationFromText(text) {
  const match = text.match(/\d+/);
  if (!match) return null;

  const duration = Number(match[0]);
  return [60, 75, 90, 120].includes(duration) ? duration : null;
}

function getBookingUpdateSummary(booking) {
  return `?? ??????? ?

?? ${booking.type}
? ${booking.duration} ?????
?? ${formatDateArabic(booking.bookingDate)}
?? ${booking.time}
?? ${booking.location}
?? ${booking.addressDetails}
?? ??????: ${booking.amountPaid} ????`;
}

async function updateExistingBookingAmount(booking) {
  booking.amountPaid = calculateFinalAmount(booking);
  await updateBookingFieldsInDatabase(booking.dbId || booking.id, {
    amount_paid: booking.amountPaid
  });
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
      await reply(from, "?? ???? ???? ?????? 60 ?? 75 ?? 90 ?? 120 ??????");
      return true;
    }

    activeBooking.duration = duration;
    await updateExistingBookingAmount(activeBooking);

    await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
      duration,
      amount_paid: activeBooking.amountPaid
    });

    current.changingExistingField = null;
    await reply(from, getBookingUpdateSummary(activeBooking));
    return true;
  }

  if (current.changingExistingField === "massage_type") {
    const selectedMassage = normalizeMassageType(text);

    if (!selectedMassage) {
      await reply(from, getServiceMenuMessage());
      return true;
    }

    activeBooking.type = selectedMassage.name;

    await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
      massage_type: activeBooking.type
    });

    current.changingExistingField = null;
    await reply(from, getBookingUpdateSummary(activeBooking));
    return true;
  }

  if (current.changingExistingField === "location") {
    if (!current.location) {
      await reply(from, "???? ?????? ?????? ?? ???? ??? ??");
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

    await reply(from, getBookingUpdateSummary(activeBooking));
    return true;
  }

  if (isRescheduleIntent(text)) {
    current.reschedulingBookingId = activeBooking.id;
    current.time = null;
    current.bookingDate = null;

    await reply(from, "???? ?? ???? ????? ?????? ??????. ????: ???? 6pm ?? ?????? ????? ? ?????");
    return true;
  }

  if (isCancelIntent(text)) {
    current.pendingCancelBookingId = activeBooking.id;

    await reply(
      from,
      `????? ???? ???? ??????

?? ${activeBooking.type}
?? ${formatDateArabic(activeBooking.bookingDate)}
?? ${activeBooking.time}

???? ??? ??????? ?? ?? ??????? ??? ?????.`
    );
    return true;
  }

  if (isChangeLocationIntent(text)) {
    current.changingExistingField = "location";
    current.location = null;
    current.addressType = null;
    current.addressDetails = null;

    await reply(from, "????? ???? ?????? ?????? ?? ???? ??? ??");
    return true;
  }

  if (isChangeDurationIntent(text)) {
    const duration = getDurationFromText(text);

    if (duration) {
      activeBooking.duration = duration;
      await updateExistingBookingAmount(activeBooking);

      await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
        duration,
        amount_paid: activeBooking.amountPaid
      });

      await reply(from, getBookingUpdateSummary(activeBooking));
      return true;
    }

    current.changingExistingField = "duration";
    await reply(from, "?? ???? ???? ?????? 60 ?? 75 ?? 90 ?? 120 ??????");
    return true;
  }

  const selectedMassage = normalizeMassageType(text);

  if (isChangeMassageTypeIntent(text) || selectedMassage) {
    if (selectedMassage) {
      activeBooking.type = selectedMassage.name;

      await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
        massage_type: activeBooking.type
      });

      await reply(from, getBookingUpdateSummary(activeBooking));
      return true;
    }

    current.changingExistingField = "massage_type";
    await reply(from, getServiceMenuMessage());
    return true;
  }

  if (isAddCuppingIntent(text)) {
    activeBooking.addOns = activeBooking.addOns || [];

    if (!activeBooking.addOns.includes("?????")) {
      activeBooking.addOns.push("?????");
    }

    activeBooking.amountPaid = calculateFinalAmount(activeBooking);

    await updateBookingFieldsInDatabase(activeBooking.dbId || activeBooking.id, {
      add_ons: activeBooking.addOns,
      amount_paid: activeBooking.amountPaid
    });

    await reply(
      from,
      `??? ????? ??????? ?

??? ???? ??????? 15 ????? ??? ??????.
??????? ???????? 35 ????.

??????? ??????: ${activeBooking.amountPaid} ????`
    );
    return true;
  }

  return false;
}

async function processIncomingMessage(from, msg, user) {
  const rawText = (msg.Body || "").trim().toLowerCase();
  const text = normalizeArabicNumbers(rawText);

  await safeSaveMessage(from, "customer", rawText);

  let current = user.current;
  let justStarted = false;

  if (text === "/ai") {
    await setMode(from, user, "ai");
    current.outOfScopeCount = 0;
    await reply(from, "????? ???? ???????? ??????? ????? ????? ??? ??");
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
      !text.includes("??? ????") &&
      !text.includes("new booking")
    ) {
      await reply(
        from,
        `???? ??? ???? ????:

?? ${active.type}
?? ${formatDateArabic(active.bookingDate)}
?? ${active.time}
?? ${active.location}

?? ?????? ????? ??? ??????
1?? ???? ????? ????
2?? ??? ???? ??? ????`
      );

      current.awaitingExistingBookingChoice = true;
      return;
    }
  }

  const beforeSilentSnapshot = getBookingSnapshot(current);
  extractBookingInfo(text, msg, current);
  const afterSilentSnapshot = getBookingSnapshot(current);

  if (isHumanRequest(text)) {
    await setMode(from, user, "human");

    await saveLearningCase({
      phone: from,
      customerMessage: rawText,
      handoffReason: "customer_requested_human",
      extractedBookingInfo: current
    });

    await reply(from, "????? ????? ?????? ?????? ??\n???? ???? ???? ??????.");
    return;
  }

  if (isHumanMode(user)) {
    console.log("Human mode active. AI silent.", {
      changed: beforeSilentSnapshot !== afterSilentSnapshot,
      current
    });
    return;
  }

  if (text.includes("??? ????") || text.includes("new booking")) {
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

    if (text.includes("1") || text.includes("???") || text.includes("yes")) {
      current.awaitingExistingBookingChoice = false;
      current.existingBookingContext = true;

      await reply(
        from,
        `???? ??
???? ???? ???? ????? ???:
- ???? ???? ?????
- ??? ??????
- ??? ?????
- ??? ????? ??? ????? ?????
- ????? ?????`
      );
      return;
    }

    if (text.includes("2") || text.includes("????") || text.includes("new")) {
      user.current = { started: true, mode: "ai" };
      current = user.current;
      await updateCustomerConversationMode(from, "ai");
      await reply(from, getServiceMenuMessage());
      return;
    }

    await reply(from, "???? 1 ??? ????? ???? ??????? ?? 2 ???? ????. ???? ???? ???? ????? ???? ???? ???? ?????.");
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
    await reply(from, "???? ?? ???? ????? ?????? ??????. ????: ???? 6pm ?? ?????? ????? ? ?????");
    return;
  }

  if (current.reschedulingBookingId) {
    const booking = user.bookings.find((b) => b.id === current.reschedulingBookingId);

    const newDate = current.bookingDate || booking.bookingDate;
    const newTime = current.time;

    if (!newTime) {
      await reply(from, "?? ???? ????? ??????. ???? ???: ???? 6pm ?? ? ?????");
      return;
    }

    if (!(await databaseSlotAvailable(newDate, newTime, booking.therapistGender, booking.peopleCount, booking.id, booking.duration))) {
      const options = (await databaseAvailableSlots(newDate, booking.therapistGender, booking.peopleCount, booking.id, booking.duration)).join("? ");

      await reply(from, `??? ????? ??? ???? ??????.
??????? ???????: ${options}`);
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
      )).join("? ");
      await reply(from, `?????? ????? ????. ?????? ????? ???: ${options}`);
      return;
    }

    current.reschedulingBookingId = null;
    current.time = null;
    current.bookingDate = null;

    await reply(
      from,
      `?? ????? ?????? ?

?? ${formatDateArabic(newDate)}
?? ${newTime}`
    );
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
    if (text.includes("???") || text.includes("yes")) {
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
        )).join("? ");

        current.time = null;
        current.awaitingConfirm = false;

        await reply(
          from,
          `???????? ????? ??? ??? ????.
??????? ???????: ${options}

?? ????? ??????? ???`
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
        bookingFor: current.bookingFor || "??? ??????",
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
        )).join("? ");
        await reply(from, `?????? ????? ????. ??????? ??????? ????: ${options}`);
        return;
      }
      localBooking.dbId = dbBooking?.id || null;
      localBooking.id = dbBooking?.id || localBooking.id;

      user.bookings.push(localBooking);

      await reply(
        from,
        `?? ????? ?

?? ${localBooking.type}
? ${localBooking.duration} ?????
?? ??? ???????: ${localBooking.peopleCount}
????? ???????: ${localBooking.therapistGender === "male" ? "??????" : "???????"}
?? ${formatDateArabic(localBooking.bookingDate)}
?? ${localBooking.time}
?? ${localBooking.location}
?? ${localBooking.addressDetails}
?? ??????: ${localBooking.amountPaid} ????

??? ???? ???? ???? ?????? ????: ??? ????`
      );

      user.current = { mode: "ai" };
      await updateCustomerConversationMode(from, "ai");
      return;
    }

    if (text.includes("??") || text.includes("no")) {
      current.awaitingConfirm = false;
      await reply(from, "???? ?? ?? ???? ???? ?? ??????");
      return;
    }

    await reply(from, "??? ?? ??? ????? ???? ???? ???? ???? ???? ???? ??.");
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

  if (current.upsellAsked && !current.upsellDone) {
    if (text.includes("1") || text.includes("??") || text.includes("???")) {
      current.upsellDone = true;
    } else if (text.includes("2") || text.includes("????")) {
      current.addOns = current.addOns || [];
      if (!current.addOns.includes("?????")) current.addOns.push("?????");
      current.upsellDone = true;
    } else if (text.includes("3") || text.includes("?????")) {
      current.addOns = current.addOns || [];
      if (!current.addOns.includes("?????")) current.addOns.push("?????");
      current.upsellDone = true;
    } else {
      await reply(
        from,
        getClarifiedQuestion(`???? ?? ????????:

1?? ??? ??? ?????
2?? ????? ?????
3?? ????? ?????`)
      );
      return;
    }
  }

  if (current.askingPeopleCount && !current.peopleCount) {
    const num = text.match(/\d+/);
    const count = num ? Number(num[0]) : null;

    if (!count || count < 1 || count > 10) {
      await reply(from, getClarifiedQuestion("?? ??? ???????? ???? ??? ??? 2 ?? 3."));
      return;
    }

    current.peopleCount = count;
    current.bookingFor = count === 1 ? "??? ??????" : "???? ?? ???";
    current.askingPeopleCount = false;
  }

  if (current.peopleCount && current.duration && !current.customerGender && current.upsellDone) {
    parseGender(text, current);
  }

  if (current.duration && !current.peopleCount) {
    parsePeopleInfo(text, current);
  }

  if (current.needsPainAssessment && !current.assessmentAnswer) {
    if (
      text.length > 8 &&
      !text.includes("???") &&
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
    const aiResult = await handleAI(rawText || text, from, {
      bookingInProgress: Boolean(current.type || current.duration || current.bookingDate || current.time),
      missingField: getNextMissingQuestion(current)
    });

    if (aiResult.handoff) {
      await setMode(from, user, "human");
      await saveLearningCase({
        phone: from,
        customerMessage: rawText || text,
        aiResponseBeforeHandoff: aiResult.reply,
        handoffReason: aiResult.reason || "ai_fallback_handoff",
        extractedBookingInfo: current,
        category: "ai_fallback"
      });
    }

    await reply(from, aiResult.reply);
    return;
  }

  if (isOutOfScopeQuestion(text)) {
    current.outOfScopeCount = (current.outOfScopeCount || 0) + 1;

    if (current.outOfScopeCount >= 2) {
      await setMode(from, user, "human");

      await saveLearningCase({
        phone: from,
        customerMessage: rawText,
        handoffReason: "repeated_out_of_scope",
        extractedBookingInfo: current
      });

      await reply(
        from,
        "???? ?? ???????? ????? ??? ?? ??????. ???? ???????? ?????? ????? ???? ????? ??? ??"
      );
      return;
    }

    await reply(from, getOutOfScopeMessage());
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
    )).join("? ");

    current.time = null;

    await reply(
      from,
      `??? ????? ??? ???? ??????.
??????? ???????: ${options}

?? ????? ??????? ???`
    );
    return;
  }

  const afterSnapshot = getBookingSnapshot(current);
  const learnedSomething = beforeSnapshot !== afterSnapshot;

  const nextQuestion = getNextMissingQuestion(current);

  if (nextQuestion) {
    if (
      current.type &&
      current.duration &&
      !current.upsellAsked &&
      !current.needsAssessment &&
      !current.needsPainAssessment
    ) {
      current.upsellAsked = true;
    }

    await reply(
      from,
      learnedSomething || justStarted ? nextQuestion : getClarifiedQuestion(nextQuestion)
    );
    return;
  }

  current.awaitingConfirm = true;
  await reply(from, buildConfirmationMessage(current));
}

export async function handleIncomingMessage(from, msg) {
  const user = await loadUserStateFromDatabase(from);
  try {
    await processIncomingMessage(from, msg, user);
  } finally {
    await saveConversationState(from, user);
  }
}

