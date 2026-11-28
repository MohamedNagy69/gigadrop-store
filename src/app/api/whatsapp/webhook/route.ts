export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { timingSafeCompare } from '@/lib/security';

export async function POST(req: Request) {
  try {
    const webhookSecret =
      process.env.WHATSAPP_WEBHOOK_SECRET ||
      process.env.PAYMENT_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== 'production' ? 'gigadrop-webhook-secret-cairo-2026' : '');
    const authHeader =
      req.headers.get('x-webhook-secret') || req.headers.get('x-whatsapp-secret');

    if (!timingSafeCompare(authHeader, webhookSecret)) {
      return NextResponse.json(
        { error: 'Invalid or missing webhook signature' },
        { status: 401 }
      );
    }

    await req.json();
    return NextResponse.json({ received: true });
  } catch (error) {
    return NextResponse.json({ error: 'Webhook error' }, { status: 500 });
  }
}
