import type { RwsSoundDictionary } from "@mashed/assets";
import { createDecoder, createEncoder } from "libopus-wasm";

const rate = 48000;
const frameSize = 960; // 20 ms

interface PackedSound {
  name: string;
  sampleRate: number;
  length: number;
  skip: number;
  packets: Uint8Array[];
}

function interpolate(input: Int16Array, index: number): number {
  const offset = Math.floor(index);
  const a = input[offset]!;
  return Math.round(a + ((input[offset + 1] ?? a) - a) * (index - offset));
}

export async function encodeBank(bank: RwsSoundDictionary): Promise<PackedSound[]> {
  const encoder = await createEncoder({ sampleRate: rate, channels: 1, frameSize, bitrate: 64000 });
  try {
    return bank.sounds.map(({ name, sampleRate, pcm16 }) => {
      if (sampleRate < 8000 || sampleRate > rate || !pcm16.length) throw new Error("Unsupported Opus source");
      encoder.reset();
      const skip = encoder.getLookahead();
      const frames = Math.ceil(pcm16.length * rate / sampleRate);
      const packets: Uint8Array[] = [];
      // Flush the encoder delay at the tail of each independent, loopable sample.
      for (let start = 0; start < frames + skip; start += frameSize) {
        const frame = new Int16Array(frameSize);
        for (let i = 0; i < frameSize && start + i < frames; i++) {
          frame[i] = interpolate(pcm16, (start + i) * sampleRate / rate);
        }
        packets.push(encoder.encode(frame));
      }
      return { name, sampleRate, length: pcm16.length, skip, packets };
    });
  } finally { encoder.free(); }
}

export async function decodeBank(packed: PackedSound[]): Promise<RwsSoundDictionary> {
  if (!packed.length) throw new Error("Empty Opus bank");
  const decoder = await createDecoder({ sampleRate: rate, channels: 1, maxFrameSize: frameSize });
  try {
    const sounds = packed.map(({ name, sampleRate, length, skip, packets }) => {
      const frames = Math.ceil(length * rate / sampleRate);
      if (!name || !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > rate
        || !Number.isSafeInteger(length) || length <= 0 || !Number.isInteger(skip) || skip < 0 || skip >= frameSize
        || packets.length !== Math.ceil((frames + skip) / frameSize)) throw new Error("Invalid Opus sample");
      decoder.reset();
      const decoded = new Int16Array(packets.length * frameSize);
      for (const [index, packet] of packets.entries()) {
        if (!packet.byteLength) throw new Error("Missing Opus packet");
        const frame = decoder.decode(packet);
        if (frame.length !== frameSize) throw new Error("Invalid Opus frame");
        decoded.set(frame, index * frameSize);
      }
      const pcm16 = new Int16Array(length);
      for (let i = 0; i < length; i++) pcm16[i] = interpolate(decoded, skip + i * rate / sampleRate);
      return { name, sampleRate, channelCount: 1 as const, pcm16 };
    });
    return { sounds };
  } finally { decoder.free(); }
}
