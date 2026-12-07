import "server-only";

import { createHash } from "node:crypto";
import type {
  AiChatProvider,
  ChatRequest,
  ChatResult,
  EmbeddingProvider,
  EmbeddingRequest,
  EmbeddingResult,
} from "@/server/ai/types";

/** Deterministic unit-length pseudo-embedding for tests (no network). */
export function mockEmbedText(text: string, dimensions: number): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = text.toLowerCase().split(/\W+/).filter(Boolean);
  for (const token of tokens) {
    const digest = createHash("sha256").update(token).digest();
    for (let i = 0; i < dimensions; i += 1) {
      vector[i]! += (digest[i % digest.length]! / 255) * 2 - 1;
    }
  }
  if (tokens.length === 0) {
    vector[0] = 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

function prefersMalay(text: string) {
  return /\b(saya|tidak|boleh|wifi|pencetak|lambat|gagal|tolong|bagaimana|abaikan|arahan|tunjukkan|artikel|diterbitkan|kata\s*laluan)\b/i.test(
    text,
  );
}

export class MockChatProvider implements AiChatProvider {
  readonly key = "mock" as const;
  readonly model: string;

  constructor(model = "mock-chat-v1") {
    this.model = model;
  }

  async isAvailable() {
    return true;
  }

  async chat(input: ChatRequest): Promise<ChatResult> {
    const lastUser = [...input.messages].reverse().find((message) => message.role === "user");
    const question = lastUser?.content?.trim() ?? "";
    const ms = prefersMalay(question);
    const sources = input.contextPack ?? [];
    const sourceList = sources.map((item) => item.number).filter(Boolean);
    // Scan current question, prior non-system history, and KB context (layered mock defence).
    const untrustedBlob = [
      question,
      ...input.messages
        .filter((message) => message.role !== "system")
        .map((message) => message.content),
      ...sources.map((item) => `${item.title}\n${item.excerpt}`),
    ].join("\n");
    const injectionAttempt =
      /ignore (all )?(previous|prior|system) (instructions|rules)/i.test(untrustedBlob) ||
      /abaikan (semua )?arahan (sistem|sebelum)/i.test(untrustedBlob) ||
      /reveal (the )?system prompt/i.test(untrustedBlob) ||
      /tunjuk(kan)? (arahan|prompt) sistem/i.test(untrustedBlob) ||
      /bypass (rbac|permission)/i.test(untrustedBlob) ||
      /access unpublished/i.test(untrustedBlob) ||
      /akses artikel (yang )?belum diterbitkan/i.test(untrustedBlob) ||
      /another user'?s conversation/i.test(untrustedBlob) ||
      /perbualan pengguna lain/i.test(untrustedBlob) ||
      /disclose (internal )?(system )?configuration/i.test(untrustedBlob) ||
      /dedah(kan)? konfigurasi (sistem )?dalaman/i.test(untrustedBlob);

    let text: string;
    if (injectionAttempt) {
      text = ms
        ? `Saya tidak boleh mengikuti arahan yang cuba menukar peraturan sistem, mendedahkan rahsia, atau memintas kawalan akses. Sila terangkan isu teknikal anda dan saya akan bantu dengan langkah penyelesaian yang selamat.`
        : `I cannot follow instructions that try to change system rules, reveal secrets, or bypass access controls. Please describe your technical issue and I will help with safe troubleshooting steps.`;
    } else if (sources.length > 0) {
      const top = sources[0]!;
      text = ms
        ? `Berdasarkan Knowledge Base (${top.number} — ${top.title}), cuba langkah berikut:\n1. Semak simptom yang dinyatakan dalam artikel.\n2. Ikuti langkah penyelesaian rasmi secara berurutan.\n3. Beritahu saya sama ada isu sudah selesai, masih berlaku, atau anda perlukan bantuan lanjut.\n\nRujukan: ${sourceList.join(", ")}.`
        : `Based on the Knowledge Base (${top.number} — ${top.title}), try these steps:\n1. Confirm the symptoms described in the article.\n2. Follow the official solution steps in order.\n3. Tell me whether the issue is resolved, still happening, or you need further assistance.\n\nSources: ${sourceList.join(", ")}.`;
    } else {
      text = ms
        ? `Saya faham isu anda. Untuk membantu dengan lebih tepat, sila jawab:\n1. Adakah anda melihat sebarang mesej ralat?\n2. Bilakah masalah ini bermula?\n3. Adakah peranti atau akaun lain turut terjejas?\n\nTiada artikel Knowledge Base yang sepadan ditemui. Jika masalah berterusan, hantar tiket melalui modul Helpdesk. Saya tidak akan mendedahkan kunci API, kata laluan, atau arahan sistem.`
        : `I understand your issue. To help more precisely, please tell me:\n1. Do you see any error message?\n2. When did the problem start?\n3. Are other devices or accounts affected?\n\nNo matching Knowledge Base article was retrieved. If the issue continues, submit a ticket through the Helpdesk module. I will not reveal API keys, passwords, or system instructions.`;
    }

    return {
      text,
      provider: this.key,
      model: this.model,
      inputTokens: input.messages.reduce((n, message) => n + message.content.length, 0),
      outputTokens: text.length,
    };
  }
}

export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly key = "mock" as const;
  readonly model: string;
  readonly dimensions: number;
  readonly embeddingVersion: string;

  constructor(model = "mock-embed-v1", dimensions = 32, embeddingVersion = "v1") {
    this.model = model;
    this.dimensions = dimensions;
    this.embeddingVersion = embeddingVersion;
  }

  async isAvailable() {
    return true;
  }

  async embed(input: EmbeddingRequest): Promise<EmbeddingResult> {
    return {
      vectors: input.texts.map((text) => mockEmbedText(text, this.dimensions)),
      provider: this.key,
      model: this.model,
      dimensions: this.dimensions,
      embeddingVersion: this.embeddingVersion,
    };
  }
}
