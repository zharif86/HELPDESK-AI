import "server-only";

import { readdir } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { attachmentRoot, isPathInsideRoot } from "@/server/storage/local-private";

export type OrphanAttachmentReport = {
  dryRun: true;
  root: string;
  referencedKeys: number;
  diskFiles: number;
  orphanDiskKeys: string[];
  missingDiskKeys: string[];
};

/**
 * Dry-run orphan reconciliation (Wave B5).
 * Never deletes files. Bulk cleanup requires separate project-owner approval.
 */
export async function reportAttachmentOrphans(): Promise<OrphanAttachmentReport> {
  const root = attachmentRoot();
  const [ticketRows, knowledgeRows] = await Promise.all([
    prisma.ticketAttachment.findMany({ select: { storageKey: true } }),
    prisma.knowledgeArticleAttachment.findMany({ select: { storageKey: true } }),
  ]);
  const referenced = new Set([
    ...ticketRows.map((row) => row.storageKey),
    ...knowledgeRows.map((row) => row.storageKey),
  ]);

  const diskKeys: string[] = [];
  async function walk(relativeDir: string) {
    const absoluteDir = path.resolve(root, relativeDir);
    if (!isPathInsideRoot(absoluteDir, root)) return;
    let entries;
    try {
      entries = await readdir(absoluteDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(rel.replace(/\\/g, "/"));
      } else if (entry.isFile()) {
        diskKeys.push(rel.replace(/\\/g, "/"));
      }
    }
  }
  await walk("");

  const orphanDiskKeys = diskKeys.filter((key) => !referenced.has(key)).sort();
  const missingDiskKeys: string[] = [];
  for (const key of referenced) {
    const absolute = path.resolve(root, key);
    if (!isPathInsideRoot(absolute, root)) continue;
    try {
      await readdir(path.dirname(absolute));
      const { access } = await import("node:fs/promises");
      await access(absolute);
    } catch {
      missingDiskKeys.push(key);
    }
  }

  return {
    dryRun: true,
    root,
    referencedKeys: referenced.size,
    diskFiles: diskKeys.length,
    orphanDiskKeys,
    missingDiskKeys: missingDiskKeys.sort(),
  };
}
