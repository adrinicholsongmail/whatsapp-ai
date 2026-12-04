// modules/Scheduler.js

export const AVAILABLE_SLOTS = [
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
  "20:00",
  "21:00",
  "22:00"
];

export const MAX_THERAPISTS = {
  male: 2,
  female: 2
};

export function dailyCapacity(date, gender) {
  const weekday = new Date(date + "T12:00:00Z").getUTCDay();
  if (!Number.isFinite(weekday) || !Object.hasOwn(MAX_THERAPISTS, gender)) return 0;
  return weekday === 1 || weekday === 2 ? 1 : MAX_THERAPISTS[gender];
}

export function earlierOpenings(slots, requestedTime) {
  return slots.filter((slot) => slot < requestedTime).slice(0, 3);
}

function toMinutes(time) {
  const match = String(time || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
}

function intervalsOverlap(startA, durationA, startB, durationB) {
  return startA < startB + durationB && startB < startA + durationA;
}

export function countBookingsAtDateTime(usersDB, bookingDate, time, therapistGender) {
  let count = 0;

  for (const user of usersDB.values()) {
    for (const booking of user.bookings || []) {
      if (
        (booking.status === "confirmed" || booking.status === "rescheduled") &&
        booking.bookingDate === bookingDate &&
        booking.time === time &&
        booking.therapistGender === therapistGender
      ) {
        count += Number(booking.peopleCount || 1);
      }
    }
  }

  return count;
}

export function isSlotAvailable(
  usersDB,
  bookingDate,
  time,
  therapistGender,
  peopleCount = 1,
  excludeBookingId = null,
  duration = 60,
  capacity = dailyCapacity(bookingDate, therapistGender)
) {
  if (!bookingDate) return false;
  if (!AVAILABLE_SLOTS.includes(time)) return false;
  if (!therapistGender) return false;

  const candidateStart = toMinutes(time);
  if (candidateStart === null || !Number.isFinite(Number(duration)) || Number(duration) <= 0) return false;

  let used = 0;
  for (const user of usersDB.values()) {
    for (const booking of user.bookings || []) {
      if (
        booking.id !== excludeBookingId &&
        (booking.status === "confirmed" || booking.status === "rescheduled") &&
        booking.bookingDate === bookingDate &&
        booking.therapistGender === therapistGender
      ) {
        const bookedStart = toMinutes(booking.time);
        if (bookedStart !== null && intervalsOverlap(
          candidateStart,
          Number(duration),
          bookedStart,
          Number(booking.duration || 60)
        )) {
          used += Number(booking.peopleCount || 1);
        }
      }
    }
  }

  return used + Number(peopleCount || 1) <= capacity;
}

export function getAvailableSlots(usersDB, bookingDate, therapistGender, peopleCount = 1, excludeBookingId = null, duration = 60, capacity = dailyCapacity(bookingDate, therapistGender), limit = 5) {
  if (!therapistGender || !bookingDate) return AVAILABLE_SLOTS.slice(0, 5);

  return AVAILABLE_SLOTS.filter((slot) =>
    isSlotAvailable(usersDB, bookingDate, slot, therapistGender, peopleCount, excludeBookingId, duration, capacity)
  ).slice(0, limit);
}
