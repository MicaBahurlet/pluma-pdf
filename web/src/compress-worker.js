import { compressPdf, CompressionError } from "./engine.js";

self.onmessage = async (event) => {
  const message = event.data;
  if (message?.type !== "compress") return;
  try {
    const result = await compressPdf(message.bytes, message.level);
    if (result.kind === "saved") {
      const bytes = result.bytes;
      self.postMessage({
        type: "result",
        id: message.id,
        outcome: {
          status: "saved",
          bytes,
          originalBytes: result.originalBytes,
          compressedBytes: result.compressedBytes,
          savingsPercent: result.savingsPercent,
        },
      }, [bytes.buffer]);
      return;
    }
    self.postMessage({
      type: "result",
      id: message.id,
      outcome: { status: "noReduction", originalBytes: result.originalBytes },
    });
  } catch (error) {
    const code = error instanceof CompressionError ? error.code : "cannotSave";
    self.postMessage({ type: "result", id: message.id, outcome: { status: "error", code } });
  }
};
