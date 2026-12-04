// modules/utils.js

function normalizeNumbers(text) {
  return text
    .replace(/٠/g, "0")
    .replace(/١/g, "1")
    .replace(/٢/g, "2")
    .replace(/٣/g, "3")
    .replace(/٤/g, "4")
    .replace(/٥/g, "5")
    .replace(/٦/g, "6")
    .replace(/٧/g, "7")
    .replace(/٨/g, "8")
    .replace(/٩/g, "9");
}

export function parseTime(input) {
  if (!input) return null;

  let text = normalizeNumbers(input.toLowerCase());

  const match = text.match(/\d+/);
  if (!match) return null;

  let hour = parseInt(match[0]);

  if (hour < 1 || hour > 12) return null;

  if (text.includes("pm") || text.includes("ليل") || text.includes("مساء")) {
    if (hour !== 12) hour += 12;
  }

  if (text.includes("am") || text.includes("صباح")) {
    if (hour === 12) hour = 0;
  }

  return `${hour.toString().padStart(2, "0")}:00`;
}

export function isValidLocation(input) {
  if (!input) return false;

  const text = input.toLowerCase();

  return (
    text.includes("google.com/maps") ||
    text.includes("goo.gl/maps") ||
    text.includes("maps.app.goo.gl")
  );
}