import test from "node:test";
import assert from "node:assert/strict";
import { calculateFinalAmount, getBookingPrice } from "../modules/BookingPolicy.js";
import { findBusinessKnowledge } from "../modules/BusinessKnowledge.js";

test("quotes only the current, verified service prices", () => {
  assert.equal(getBookingPrice(60, "relaxation"), 190);
  assert.equal(getBookingPrice(90, "sports"), 250);
  assert.equal(getBookingPrice(75, "relaxation"), null);
  assert.equal(getBookingPrice(60, "sports"), null);
  assert.equal(calculateFinalAmount({ type: "relaxation", duration: 60, peopleCount: 2 }), 300);
  assert.equal(calculateFinalAmount({ type: "sports", duration: 90 }), 250);
  assert.equal(calculateFinalAmount({ type: "sports", duration: 90, peopleCount: 2 }), null);
  assert.equal(calculateFinalAmount({ type: "relaxation", duration: 60, addOns: ["cupping"] }), null);
});

test("price FAQ contains confirmed rates and avoids the obsolete generic table", () => {
  const answer = findBusinessKnowledge("price").answer;
  assert.match(answer, /60 minutes: 190 SAR/);
  assert.match(answer, /90 minutes: 250 SAR/);
  assert.doesNotMatch(answer, /150 SAR|175 SAR|200 SAR|120 minutes: 250 SAR/);
});
