// modules/Scheduler.js

export const AVAILABLE_SLOTS = [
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
  excludeBookingId = null
) {
  if (!bookingDate) return false;
  if (!AVAILABLE_SLOTS.includes(time)) return false;
  if (!therapistGender) return false;

  let used = 0;
  for (const user of usersDB.values()) {
    for (const booking of user.bookings || []) {
      if (
        booking.id !== excludeBookingId &&
        (booking.status === "confirmed" || booking.status === "rescheduled") &&
        booking.bookingDate === bookingDate &&
        booking.time === time &&
        booking.therapistGender === therapistGender
      ) {
        used += Number(booking.peopleCount || 1);
      }
    }
  }

  return used + Number(peopleCount || 1) <= MAX_THERAPISTS[therapistGender];
}

export function getAvailableSlots(usersDB, bookingDate, therapistGender, peopleCount = 1, excludeBookingId = null) {
  if (!therapistGender || !bookingDate) return AVAILABLE_SLOTS.slice(0, 5);

  return AVAILABLE_SLOTS.filter((slot) =>
    isSlotAvailable(usersDB, bookingDate, slot, therapistGender, peopleCount, excludeBookingId)
  ).slice(0, 5);
}

