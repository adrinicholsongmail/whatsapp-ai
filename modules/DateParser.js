// modules/DateParser.js

const WEEKDAYS = {
  sunday: 0,
  "الأحد": 0,
  "الاحد": 0,
  monday: 1,
  "الاثنين": 1,
  "الإثنين": 1,
  tuesday: 2,
  "الثلاثاء": 2,
  wednesday: 3,
  "الأربعاء": 3,
  "الاربعاء": 3,
  thursday: 4,
  "الخميس": 4,
  friday: 5,
  "الجمعة": 5,
  saturday: 6,
  "السبت": 6
};

const MONTHS = {
  يناير: 1,
  فبراير: 2,
  مارس: 3,
  ابريل: 4,
  أبريل: 4,
  مايو: 5,
  يونيو: 6,
  يوليو: 7,
  اغسطس: 8,
  أغسطس: 8,
  سبتمبر: 9,
  اكتوبر: 10,
  أكتوبر: 10,
  نوفمبر: 11,
  ديسمبر: 12
};

function getRiyadhTodayParts() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const obj = {};
  for (const part of parts) obj[part.type] = part.value;

  return {
    year: Number(obj.year),
    month: Number(obj.month),
    day: Number(obj.day)
  };
}

function toISODate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDaysToISO(baseISO, days) {
  const [y, m, d] = baseISO.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);

  return toISODate(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate()
  );
}

export function getTodayISO() {
  const today = getRiyadhTodayParts();
  return toISODate(today.year, today.month, today.day);
}

function getWeekdayFromISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function getNextWeekdayISO(targetDay, forceNextWeek = false) {
  const todayISO = getTodayISO();
  const todayDay = getWeekdayFromISO(todayISO);

  let diff = targetDay - todayDay;

  if (diff < 0) diff += 7;
  if (diff === 0 || forceNextWeek) diff += 7;

  return addDaysToISO(todayISO, diff);
}

export function parseBookingDate(text = "") {
  const clean = String(text).toLowerCase();
  const todayISO = getTodayISO();

  if (clean.includes("بعد بكرة") || clean.includes("بعد بكره")) {
    return addDaysToISO(todayISO, 2);
  }

  if (
    clean.includes("بكرة") ||
    clean.includes("بكره") ||
    clean.includes("غدا") ||
    clean.includes("غداً") ||
    clean.includes("tomorrow")
  ) {
    return addDaysToISO(todayISO, 1);
  }

  if (
    clean.includes("اليوم") ||
    clean.includes("الليلة") ||
    clean.includes("today") ||
    clean.includes("tonight")
  ) {
    return todayISO;
  }

  const slashDate = clean.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  if (slashDate) {
    const day = Number(slashDate[1]);
    const month = Number(slashDate[2]);
    let year = slashDate[3] ? Number(slashDate[3]) : getRiyadhTodayParts().year;

    if (year < 100) year += 2000;

    return toISODate(year, month, day);
  }

  for (const [monthName, monthNumber] of Object.entries(MONTHS)) {
    if (clean.includes(monthName)) {
      const dayMatch = clean.match(/\d{1,2}/);
      if (dayMatch) {
        const day = Number(dayMatch[0]);
        const year = getRiyadhTodayParts().year;
        return toISODate(year, monthNumber, day);
      }
    }
  }

  for (const [dayName, dayNumber] of Object.entries(WEEKDAYS)) {
    if (clean.includes(dayName.toLowerCase())) {
      const forceNext =
        clean.includes("الجاي") ||
        clean.includes("القادم") ||
        clean.includes("next");

      return getNextWeekdayISO(dayNumber, forceNext);
    }
  }

  if (clean.includes("الأسبوع الجاي") || clean.includes("الاسبوع الجاي")) {
    return addDaysToISO(todayISO, 7);
  }

  return null;
}

export function formatDateArabic(isoDate) {
  if (!isoDate) return "غير محدد";

  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));

  return new Intl.DateTimeFormat("ar-SA", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Riyadh"
  }).format(date);
}