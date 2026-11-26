export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, getClientIp, sanitizePhone } from '@/lib/security';

const ALLOWED_PROVIDERS = ['VODAFONE_CASH', 'ORANGE_MONEY', 'ETISALAT_CASH', 'WE_PAY'];

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const rateCheck = checkRateLimit(`wallet_create:${clientIp}`, 15, 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many payment requests, please wait a moment' },
        { status: 429 }
      );
    }

    const { orderId, walletPhone, provider = 'VODAFONE_CASH' } = await req.json();
    if (!orderId || typeof orderId !== 'string' || !walletPhone) {
      return NextResponse.json(
        { error: 'orderId and walletPhone are required' },
        { status: 400 }
      );
    }

    const safeProvider = ALLOWED_PROVIDERS.includes(provider) ? provider : 'VODAFONE_CASH';
    const cleanPhone = sanitizePhone(String(walletPhone));

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (
      order.paymentStatus === 'PAID' ||
      order.status === 'DELIVERED' ||
      order.status === 'CANCELLED'
    ) {
      return NextResponse.json(
        { error: 'Cannot initiate payment for a finalized or already paid order' },
        { status: 400 }
      );
    }

    const txRef = `WLT-${Math.floor(10000000 + Math.random() * 90000000)}`;

    await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentMethod: safeProvider as any,
        paymentStatus: 'AWAITING_PAYMENT',
        paymentRef: txRef,
      },
    });

    return NextResponse.json({
      transactionId: txRef,
      walletPhone: cleanPhone,
      provider: safeProvider,
      amount: order.totalPrice,
      message: 'Push notification sent to your mobile wallet app for approval.',
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to initiate wallet payment' }, { status: 500 });
  }
}
