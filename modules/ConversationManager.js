// modules/ConversationManager.js

export function createNewUser() {
  return {
    bookings: [],
    current: {
      mode: "ai"
    },
    profile: {
      hasReceivedPromo: false,
      totalBookings: 0,
      customerSummary: "عميل جديد."
    }
  };
}

export function bookingStart(booking) {
  const time = String(booking.time || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(booking.bookingDate) || !/^\d{2}:\d{2}(?::\d{2})?$/.test(time)) return NaN;
  const clock = time.length === 5 ? time + ":00" : time;
  return Date.parse(booking.bookingDate + "T" + clock + "+03:00");
}

export function getActiveBooking(user, now = Date.now()) {
  return user.bookings.filter((booking) =>
    ["confirmed", "rescheduled"].includes(booking.status) && bookingStart(booking) > now
  ).sort((a, b) => bookingStart(a) - bookingStart(b))[0];
}

export function getPreviousAddress(user, now = Date.now()) {
  return user.bookings.filter((booking) =>
    ["confirmed", "rescheduled", "completed"].includes(booking.status) &&
    bookingStart(booking) < now && booking.location && booking.addressType && booking.addressDetails
  ).sort((a, b) => bookingStart(b) - bookingStart(a))[0];
}

export function setConversationMode(user, mode) {
  user.current.mode = mode;
}

export function isHumanMode(user) {
  return user.current.mode === "human";
}

export function isPausedMode(user) {
  return user.current.mode === "paused";
}