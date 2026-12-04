// modules/BookingExtractor.js

import { parseTime, isValidLocation } from "./utils.js";
import { parseBookingDate } from "./DateParser.js";
import { normalizeMassageType, isPainIntent } from "./BookingPolicy.js";

export function getBookingSnapshot(current) {
  return JSON.stringify({
    type: current.type || null,
    duration: current.duration || null,
    peopleCount: current.peopleCount || null,
    customerGender: current.customerGender || null,
    therapistGender: current.therapistGender || null,
    bookingDate: current.bookingDate || null,
    time: current.time || null,
    location: current.location || null,
    addressType: current.addressType || null,
    addressDetails: current.addressDetails || null,
    addOns: current.addOns || [],
    assessmentAnswer: current.assessmentAnswer || null,
    upsellDone: current.upsellDone || false
  });
}

export function getClarifiedQuestion(question) {
  return `تمام، بس ما وصلني جواب واضح على السؤال السابق.

${question}`;
}

export function parseGender(text, current) {
  if (
    text === "1" ||
    text.includes("رجال") ||
    text.includes("رجل") ||
    text.includes("ذكر") ||
    text.includes("male") ||
    text.includes("man")
  ) {
    current.customerGender = "male";
    current.therapistGender = "male";
    return true;
  }

  if (
    text === "2" ||
    text.includes("نساء") ||
    text.includes("حريم") ||
    text.includes("امرأة") ||
    text.includes("انثى") ||
    text.includes("أنثى") ||
    text.includes("female") ||
    text.includes("woman")
  ) {
    current.customerGender = "female";
    current.therapistGender = "female";
    return true;
  }

  return false;
}

export function getGenderQuestion() {
  return `الجلسة للرجال أو للنساء؟

1️⃣ رجال
2️⃣ نساء

ملاحظة: الأخصائي يخدم الرجال فقط، والأخصائية تخدم النساء فقط.`;
}

export function parsePeopleInfo(text, current) {
  if (text.includes("هدية") || text.includes("gift") || text.includes("شخص ثاني")) {
    current.bookingFor = "شخص آخر / هدية";
    current.giftCard = true;
    current.peopleCount = current.peopleCount || 1;
    return true;
  }

  if (text.includes("شخص واحد") || text.includes("واحد") || text === "1") {
    current.peopleCount = 1;
    current.bookingFor = "نفس العميل";
    return true;
  }

  if (text.includes("شخصين") || text.includes("اثنين") || text === "2") {
    current.peopleCount = 2;
    current.bookingFor = "أكثر من شخص";
    return true;
  }

  if (text === "3" || text.includes("اكثر") || text.includes("أكثر")) {
    current.askingPeopleCount = true;
    return true;
  }

  if (text === "4") {
    current.bookingFor = "شخص آخر / هدية";
    current.giftCard = true;
    current.peopleCount = 1;
    return true;
  }

  const num = text.match(/\d+/);
  if (num && (text.includes("شخص") || text.includes("اشخاص") || text.includes("أشخاص"))) {
    current.peopleCount = Number(num[0]);
    current.bookingFor =
      current.peopleCount === 1 ? "نفس العميل" : "أكثر من شخص";
    return true;
  }

  return false;
}

export function getPeopleQuestion() {
  return `الجلسة لشخص واحد أو أكثر؟

1️⃣ شخص واحد
2️⃣ شخصين بنفس الموقع
3️⃣ أكثر من شخص
4️⃣ هدية / حجز لشخص ثاني`;
}

export function getAddressTypeQuestion() {
  return `الموقع بيت/فيلا أو عمارة؟

1️⃣ بيت / فيلا
2️⃣ عمارة / شقة`;
}

export function getAddressDetailsQuestion(current) {
  if (current.addressType === "building") {
    return `اكتب رقم العمارة، الدور، ورقم الشقة.

مثال:
عمارة 12، الدور 3، شقة 5`;
  }

  return `اكتب رقم البيت أو الفيلا.

مثال:
بيت 14`;
}

export function handleAddressStep(text, current) {
  if (!current.location) return false;

  if (!current.addressType) {
    if (
      text === "1" ||
      text.includes("بيت") ||
      text.includes("فيلا") ||
      text.includes("منزل") ||
      text.includes("villa")
    ) {
      current.addressType = "villa";
      if (text !== "1" && text.length >= 2) current.addressDetails = text;
      return true;
    }

    if (
      text === "2" ||
      text.includes("عمارة") ||
      text.includes("شقة") ||
      text.includes("دور") ||
      text.includes("building") ||
      text.includes("apartment")
    ) {
      current.addressType = "building";
      if (text !== "2" && text.length >= 2) current.addressDetails = text;
      return true;
    }

    if (/^\d+$/.test(text) && text !== "1" && text !== "2") {
      current.addressType = "villa";
      current.addressDetails = `بيت ${text}`;
      return true;
    }

    return false;
  }

  if (current.addressType && !current.addressDetails) {
    if (text && text.length >= 2 && text !== "1" && text !== "2") {
      current.addressDetails = text;
      return true;
    }
  }

  return false;
}

export function extractBookingInfo(text, msg, current) {
  const selectedMassage = normalizeMassageType(text);

  if (selectedMassage && !current.type) {
    current.type = selectedMassage.name;

    if (selectedMassage.needsAssessment) {
      current.needsAssessment = true;
      current.assessmentQuestion = selectedMassage.assessmentQuestion;
    }
  }

  if (isPainIntent(text) && !current.assessmentAnswer) {
    current.type = current.type || "علاجي";
    current.needsPainAssessment = true;
    current.needsAssessment = false;
  }

  const durationMatch = text.match(/\d+/);
  if (durationMatch && !current.duration) {
    const duration = Number(durationMatch[0]);

    if ([60, 75, 90, 120].includes(duration)) {
      current.duration = String(duration);
      current.addOns = current.addOns || [];
    }
  }

  const parsedDate = parseBookingDate(text);
  if (parsedDate && !current.bookingDate) {
    current.bookingDate = parsedDate;
  }

  const parsedTime = parseTime(text);
  if (parsedTime && !current.time) {
    current.time = parsedTime;
  }

  if (!current.location) {
    if (msg.Latitude && msg.Longitude) {
      current.location = `https://maps.google.com/?q=${msg.Latitude},${msg.Longitude}`;
    } else if (isValidLocation(text)) {
      current.location = text;
    }
  }

  if (text.includes("حجام")) {
    current.addOns = current.addOns || [];
    if (!current.addOns.includes("حجامة")) current.addOns.push("حجامة");
  }

  if (text.includes("ديكور")) {
    current.addOns = current.addOns || [];
    if (!current.addOns.includes("ديكور")) current.addOns.push("ديكور");
  }
}