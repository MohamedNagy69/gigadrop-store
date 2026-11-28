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
      req.headers.get('x-webhook-secret') || req.headers.get('x-fawry-secret');

    if (!timingSafeCompare(authHeader, webhookSecret)) {
      return NextResponse.json(
        { error: 'Invalid or missing webhook signature' },
        { status: 401 }
      );
    }

    const { paymentRef, orderNumber, status = 'PAID' } = await req.json();
    if (!paymentRef && !orderNumber) {
      return NextResponse.json(
        { error: 'paymentRef or orderNumber is required' },
        { status: 400 }
      );
    }

    const order = await prisma.order.findFirst({
      where: {
        OR: [
          ...(typeof paymentRef === 'string' && paymentRef.trim()
            ? [{ paymentRef: paymentRef.trim() }]
            : []),
          ...(typeof orderNumber === 'string' && orderNumber.trim()
            ? [{ orderNumber: orderNumber.trim() }]
            : []),
        ],
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found for webhook' }, { status: 404 });
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: status === 'PAID' ? 'PAID' : 'FAILED',
        paidAt: status === 'PAID' ? new Date() : null,
      },
    });

    await prisma.payment.updateMany({
      where: { orderId: order.id },
      data: { status: status === 'PAID' ? 'PAID' : 'FAILED' },
    });

    return NextResponse.json({ received: true, orderNumber: order.orderNumber });
  } catch (error) {
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
