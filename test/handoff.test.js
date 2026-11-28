import test from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedStaff, parseStaffCommand } from "../modules/HandoffManager.js";

test("staff commands require an explicit phone number and command shape", () => {
  const oldStaff = process.env.HANDOFF_STAFF_WHATSAPP;
  process.env.HANDOFF_STAFF_WHATSAPP = "+966500000001, +966500000002";
  try {
    assert.equal(isAuthorizedStaff("whatsapp:+966500000001"), true);
    assert.equal(isAuthorizedStaff("whatsapp:+966500000003"), false);
    assert.deepEqual(parseStaffCommand("!reply +966500000010 | I checked the booking."), {
      type: "reply",
      customer: "whatsapp:+966500000010",
      message: "I checked the booking."
    });
    assert.deepEqual(parseStaffCommand("!return +966500000010"), {
      type: "return",
      customer: "whatsapp:+966500000010"
    });
    assert.equal(parseStaffCommand("!return all"), null);
  } finally {
    if (oldStaff === undefined) delete process.env.HANDOFF_STAFF_WHATSAPP;
    else process.env.HANDOFF_STAFF_WHATSAPP = oldStaff;
  }
});
