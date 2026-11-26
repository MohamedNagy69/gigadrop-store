import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const rawDbUrl = process.env.DATABASE_URL;
const normalizedDbUrl = rawDbUrl
  ? rawDbUrl.replace('@localhost:', '@127.0.0.1:')
  : undefined;

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(normalizedDbUrl ? { datasources: { db: { url: normalizedDbUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
