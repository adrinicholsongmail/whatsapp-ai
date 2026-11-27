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

export function getActiveBooking(user) {
  return user.bookings.find(
    (b) => b.status === "confirmed" || b.status === "rescheduled"
  );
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