import "server-only";

import { KNOWLEDGE_CATEGORY_SEED } from "@/server/knowledge/category-seed";
import { prisma } from "@/server/db";

export async function seedKnowledgeReferenceData() {
  for (const item of KNOWLEDGE_CATEGORY_SEED) {
    const existing = await prisma.knowledgeCategory.findUnique({ where: { code: item.code } });
    if (existing) {
      await prisma.knowledgeCategory.update({
        where: { id: existing.id },
        data: {
          name: item.name,
          description: item.description ?? null,
          sortOrder: item.sortOrder,
          parentId: null,
          isActive: true,
        },
      });
      continue;
    }
    await prisma.knowledgeCategory.create({
      data: {
        code: item.code,
        name: item.name,
        description: item.description,
        sortOrder: item.sortOrder,
        isActive: true,
      },
    });
  }
}
