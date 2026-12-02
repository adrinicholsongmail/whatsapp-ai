import OpenAI, { toFile } from "openai";

const DEFAULT_WAIA_BASE_URL = "https://api.waiaconnect.com";
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
let openai;

function openAiClient() {
  if (!process.env.OPENAI_API_KEY) throw new Error("OpenAI transcription is not configured.");
  if (!openai) openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 20_000, maxRetries: 1 });
  return openai;
}

function getAudioExtension(contentType) {
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  return ({
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/webm": "webm",
    "audio/flac": "flac"
  })[mime] || "ogg";
}

export async function downloadWaiaAudio(mediaId, {
  fetchImpl = globalThis.fetch,
  apiKey = process.env.WAIA_CONNECT_API_KEY,
  baseUrl = process.env.WAIA_CONNECT_API_BASE_URL || DEFAULT_WAIA_BASE_URL,
  maxBytes = MAX_AUDIO_BYTES
} = {}) {
  const id = String(mediaId || "").trim();
  if (!id || id.length > 250) throw new Error("Invalid WAIA audio media id.");
  if (!apiKey) throw new Error("WAIA Connect media access is not configured.");

  const response = await fetchImpl(
    `${String(baseUrl).replace(/\/$/, "")}/v1/media/${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) }
  );
  if (!response.ok) throw new Error(`WAIA Connect media download failed with HTTP ${response.status}.`);

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("audio/")) {
    throw new Error("WAIA media was not an audio file.");
  }
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) throw new Error("WhatsApp audio exceeds the transcription size limit.");

  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > maxBytes) throw new Error("WhatsApp audio is empty or exceeds the transcription size limit.");
  return { bytes, contentType, filename: `voice-note.${getAudioExtension(contentType)}` };
}

export async function transcribeIncomingAudio(mediaId, dependencies = {}) {
  const { bytes, contentType, filename } = await (dependencies.downloadAudio || downloadWaiaAudio)(mediaId);
  const file = await toFile(bytes, filename, { type: contentType.split(";")[0].trim() || "audio/ogg" });
  const client = dependencies.openai || openAiClient();
  const result = await client.audio.transcriptions.create({
    file,
    model: process.env.OPENAI_TRANSCRIPTION_MODEL || "gpt-4o-mini-transcribe"
  });
  return String(result?.text || "").trim().slice(0, 2_000);
}
