export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { timingSafeCompare } from '@/lib/security';

export async function POST(req: Request) {
  try {
    const webhookSecret =
      process.env.PAYMENT_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== 'production' ? 'gigadrop-webhook-secret-cairo-2026' : '');
    const authHeader =
      req.headers.get('x-webhook-secret') || req.headers.get('x-wallet-secret');

    if (!timingSafeCompare(authHeader, webhookSecret)) {
      return NextResponse.json(
        { error: 'Invalid or missing webhook signature' },
        { status: 401 }
      );
    }

    const { transactionId, status = 'PAID' } = await req.json();
    if (!transactionId || typeof transactionId !== 'string' || !transactionId.trim()) {
      return NextResponse.json(
        { error: 'Valid transactionId is required' },
        { status: 400 }
      );
    }

    const order = await prisma.order.findFirst({
      where: { paymentRef: transactionId.trim() },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: status === 'PAID' ? 'PAID' : 'FAILED',
        paidAt: status === 'PAID' ? new Date() : null,
      },
    });

    return NextResponse.json({ received: true });
  } catch (error) {
    return NextResponse.json({ error: 'Wallet webhook error' }, { status: 500 });
  }
}
