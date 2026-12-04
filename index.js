// The production rollout is opt-in. Active code is not even imported in silent mode.
if (process.env.REVIVE_WHATSAPP_MODE === "observe") {
  const { serve } = await import("./modules/silentServer.js");
  serve();
} else if (!process.env.REVIVE_WHATSAPP_MODE || process.env.REVIVE_WHATSAPP_MODE === "active") {
  await import("./activeServer.js");
} else {
  throw new Error("Unknown Revive WhatsApp mode");
}
