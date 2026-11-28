import test from "node:test";
import assert from "node:assert/strict";
import { AVAILABLE_SLOTS, isSlotAvailable, getAvailableSlots } from "../modules/Scheduler.js";

test("scheduler rejects missing date, time, or therapist gender", () => {
  const users = new Map();
  assert.equal(isSlotAvailable(users, null, "14:00", "female"), false);
  assert.equal(isSlotAvailable(users, "2026-12-01", null, "female"), false);
  assert.equal(isSlotAvailable(users, "2026-12-01", "14:00", null), false);
});

test("scheduler exposes only its configured slots", () => {
  assert.deepEqual(getAvailableSlots(new Map(), "2026-12-01", "female"), AVAILABLE_SLOTS.slice(0, 5));
});

test("scheduler counts confirmed demand against the gender capacity", () => {
  const users = new Map([
    ["a", { bookings: [{ status: "confirmed", bookingDate: "2026-12-01", time: "14:00", therapistGender: "female", peopleCount: 1 }] }],
    ["b", { bookings: [{ status: "confirmed", bookingDate: "2026-12-01", time: "14:00", therapistGender: "female", peopleCount: 1 }] }]
  ]);
  assert.equal(isSlotAvailable(users, "2026-12-01", "14:00", "female"), false);
  assert.equal(isSlotAvailable(users, "2026-12-01", "14:00", "male"), true);
});

test("scheduler blocks duration overlaps, but allows back-to-back non-overlapping sessions", () => {
  const users = new Map([
    ["a", { bookings: [{ id: "one", status: "confirmed", bookingDate: "2026-12-01", time: "14:00", duration: 120, therapistGender: "female", peopleCount: 1 }] }],
    ["b", { bookings: [{ id: "two", status: "confirmed", bookingDate: "2026-12-01", time: "14:00", duration: 120, therapistGender: "female", peopleCount: 1 }] }]
  ]);
  assert.equal(isSlotAvailable(users, "2026-12-01", "15:00", "female", 1, null, 60), false);
  assert.equal(isSlotAvailable(users, "2026-12-01", "16:00", "female", 1, null, 60), true);
});

