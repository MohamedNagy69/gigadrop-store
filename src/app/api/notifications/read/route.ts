export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const sessionUser = session?.user as any;

    if (!sessionUser?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin =
      sessionUser.role === 'ADMIN' ||
      sessionUser.role === 'SUPER_ADMIN' ||
      sessionUser.role === 'SUPPORT';

    const { id, userId, markAll } = await req.json();

    // IDOR Protection: Non-admins can only mark their own notifications as read
    const targetUserId = isAdmin && userId ? userId : sessionUser.id;

    if (markAll) {
      await prisma.notification.updateMany({
        where: { userId: targetUserId, isRead: false },
        data: { isRead: true },
      });
      return NextResponse.json({ success: true });
    }

    if (id) {
      const notif = await prisma.notification.findUnique({ where: { id } });
      if (!notif) {
        return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
      }
      if (!isAdmin && notif.userId !== sessionUser.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      await prisma.notification.update({
        where: { id },
        data: { isRead: true },
      });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Missing notification id or userId' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to mark notifications read' }, { status: 500 });
  }
}
