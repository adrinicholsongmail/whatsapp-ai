import test from "node:test";
import assert from "node:assert/strict";
import { AVAILABLE_SLOTS, isSlotAvailable, getAvailableSlots } from "../modules/Scheduler.js";

test("scheduler rejects missing date, time, or therapist gender", () => {
  const users = new Map();
  assert.equal(isSlotAvailable(users, null, "14:00", "female"), false);
  assert.equal(isSlotAvailable(users, "2026-12-02", null, "female"), false);
  assert.equal(isSlotAvailable(users, "2026-12-02", "14:00", null), false);
});

test("scheduler exposes only its configured slots", () => {
  assert.deepEqual(getAvailableSlots(new Map(), "2026-12-02", "female"), AVAILABLE_SLOTS.slice(0, 5));
});

test("scheduler counts confirmed demand against the gender capacity", () => {
  const users = new Map([
    ["a", { bookings: [{ status: "confirmed", bookingDate: "2026-12-02", time: "14:00", therapistGender: "female", peopleCount: 1 }] }],
    ["b", { bookings: [{ status: "confirmed", bookingDate: "2026-12-02", time: "14:00", therapistGender: "female", peopleCount: 1 }] }]
  ]);
  assert.equal(isSlotAvailable(users, "2026-12-02", "14:00", "female"), false);
  assert.equal(isSlotAvailable(users, "2026-12-02", "14:00", "male"), true);
});

test("scheduler blocks duration overlaps, but allows back-to-back non-overlapping sessions", () => {
  const users = new Map([
    ["a", { bookings: [{ id: "one", status: "confirmed", bookingDate: "2026-12-02", time: "14:00", duration: 120, therapistGender: "female", peopleCount: 1 }] }],
    ["b", { bookings: [{ id: "two", status: "confirmed", bookingDate: "2026-12-02", time: "14:00", duration: 120, therapistGender: "female", peopleCount: 1 }] }]
  ]);
  assert.equal(isSlotAvailable(users, "2026-12-02", "15:00", "female", 1, null, 60), false);
  assert.equal(isSlotAvailable(users, "2026-12-02", "16:00", "female", 1, null, 60), true);
});


test("noon is bookable and 10 pm is the last offered start", async () => {
  const { dailyCapacity, earlierOpenings } = await import("../modules/Scheduler.js");
  assert.equal(AVAILABLE_SLOTS.at(0), "12:00");
  assert.equal(AVAILABLE_SLOTS.at(-1), "22:00");
  for (const gender of ["female", "male"]) {
    assert.equal(dailyCapacity("2026-11-30", gender), 1);
    assert.equal(dailyCapacity("2026-12-01", gender), 1);
    assert.equal(dailyCapacity("2026-12-02", gender), 2);
  }
  assert.deepEqual(earlierOpenings(["13:00", "15:00", "17:00", "20:00"], "20:00"), ["13:00", "15:00", "17:00"]);
  assert.deepEqual(earlierOpenings(["20:00", "21:00"], "20:00"), []);
});
