export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calculatePrice } from '@/lib/utils';
import { requireStrictAdminSession } from '@/lib/adminGuard';

import { safePrismaQuery } from '@/lib/safePrisma';

export async function GET() {
  try {
    const rows = await safePrismaQuery((db) => db.siteSetting.findMany(), [], 1200);
    const settings: Record<string, string> = {};
    rows.forEach((r) => {
      settings[r.key] = r.value;
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return NextResponse.json({
      settings: {
        siteName: 'GIGADROP',
        ratePerGB: '1.00',
        referralProgramEnabled: 'true',
        referralDiscountPercent: '15',
      },
    });
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireStrictAdminSession();
    if (!auth.authorized) return auth.response;

    const body = await req.json();
    const ALLOWED_KEYS = [
      'siteName',
      'storeName',
      'ratePerGB',
      'minOrderGB',
      'serviceFee',
      'currency',
      'referralProgramEnabled',
      'referralDiscountPercent',
      'bulkDiscountPercent',
      'whatsappNumber',
      'instapayHandle',
      'walletNumber',
    ];

    if (body.ratePerGB !== undefined) {
      const rate = parseFloat(String(body.ratePerGB));
      if (isNaN(rate) || rate <= 0 || rate > 1000) {
        return NextResponse.json(
          { error: 'ratePerGB must be between 0.01 and 1000' },
          { status: 400 }
        );
      }
    }

    if (body.referralDiscountPercent !== undefined) {
      const pct = parseFloat(String(body.referralDiscountPercent));
      if (isNaN(pct) || pct < 0 || pct > 100) {
        return NextResponse.json(
          { error: 'referralDiscountPercent must be between 0 and 100' },
          { status: 400 }
        );
      }
    }

    if (body.bulkDiscountPercent !== undefined) {
      const pct = parseFloat(String(body.bulkDiscountPercent));
      if (isNaN(pct) || pct < 0 || pct > 100) {
        return NextResponse.json(
          { error: 'bulkDiscountPercent must be between 0 and 100' },
          { status: 400 }
        );
      }
    }

    const entries = Object.entries(body).filter(([key]) => ALLOWED_KEYS.includes(key));

    for (const [key, value] of entries) {
      await prisma.siteSetting.upsert({
        where: { key },
        update: { value: String(value).slice(0, 500) },
        create: { key, value: String(value).slice(0, 500) },
      });
    }

    // If ratePerGB changed, auto-update all game prices
    if (body.ratePerGB !== undefined) {
      const newRate = parseFloat(String(body.ratePerGB)) || 1.0;
      const allGames = await prisma.game.findMany({ select: { id: true, sizeGB: true } });
      await Promise.all(
        allGames.map((g) =>
          prisma.game.update({
            where: { id: g.id },
            data: { price: calculatePrice(g.sizeGB, newRate) },
          })
        )
      );
    }

    const rows = await prisma.siteSetting.findMany();
    const settings: Record<string, string> = {};
    rows.forEach((r) => {
      settings[r.key] = r.value;
    });

    return NextResponse.json({ settings });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 });
  }
}
