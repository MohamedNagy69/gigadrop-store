export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, isSafeMediaUrl } from '@/lib/security';

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const sessionUser = session?.user as any;

    if (!sessionUser?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin =
      sessionUser.role === 'ADMIN' ||
      sessionUser.role === 'SUPER_ADMIN' ||
      sessionUser.role === 'SUPPORT';

    const ticket = await prisma.ticket.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, whatsapp: true, avatar: true } },
        order: { select: { id: true, orderNumber: true, totalGB: true, totalPrice: true, status: true, customerName: true, phone: true, address: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!ticket) {
      return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
    }

    // IDOR Protection: Customers can only read their own tickets
    if (!isAdmin && ticket.userId !== sessionUser.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Auto mark incoming messages as read (like WhatsApp blue ticks)
    await prisma.ticketMessage.updateMany({
      where: {
        ticketId: id,
        isAdmin: !isAdmin,
        isRead: false,
      },
      data: { isRead: true },
    });

    // Re-fetch to return latest isRead statuses
    const refreshedTicket = await prisma.ticket.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, whatsapp: true, avatar: true } },
        order: { select: { id: true, orderNumber: true, totalGB: true, totalPrice: true, status: true, customerName: true, phone: true, address: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });

    return NextResponse.json({ ticket: refreshedTicket });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to load ticket' }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const sessionUser = session?.user as any;

    if (!sessionUser?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin =
      sessionUser.role === 'ADMIN' ||
      sessionUser.role === 'SUPER_ADMIN' ||
      sessionUser.role === 'SUPPORT';

    const ticket = await prisma.ticket.findUnique({
      where: { id },
    });

    if (!ticket) {
      return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
    }

    // IDOR Protection: Non-admins can only reply to their own tickets
    if (!isAdmin && ticket.userId !== sessionUser.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const rateCheck = checkRateLimit(`chat_msg:${sessionUser.id}`, 40, 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'عدد الرسائل كبير جداً، يرجى الانتظار لحظات (Rate limit exceeded)' },
        { status: 429 }
      );
    }

    const {
      message,
      mediaUrl,
      mediaType,
      status,
      replyToSender,
      replyToText,
    } = await req.json();

    if (mediaUrl && !isSafeMediaUrl(mediaUrl)) {
      return NextResponse.json({ error: 'Invalid media attachment URL' }, { status: 400 });
    }

    const trimmedMsg = (message || '').trim().slice(0, 4000);
    if (!trimmedMsg && !mediaUrl) {
      return NextResponse.json({ error: 'Message or media attachment is required' }, { status: 400 });
    }

    // Anti-Spoofing: Derive sender identity and admin status strictly from session
    const senderId = sessionUser.id;
    const senderIsAdmin = isAdmin;

    const finalMessage = trimmedMsg || (mediaType === 'image' ? '[صورة]' : '[ملف]');

    const formattedMessage =
      replyToText && replyToText.trim()
        ? `[[QUOTE:${replyToSender || 'Message'}|${replyToText.trim()}]]\n${finalMessage}`
        : finalMessage;

    const msg = await prisma.ticketMessage.create({
      data: {
        ticketId: id,
        senderId,
        message: formattedMessage,
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || (mediaUrl ? 'image' : null),
        isAdmin: senderIsAdmin,
      },
    });

    const updatedTicket = await prisma.ticket.update({
      where: { id },
      data: {
        status: status || (senderIsAdmin ? 'IN_PROGRESS' : 'OPEN'),
        updatedAt: new Date(),
      },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, whatsapp: true, avatar: true } },
        order: { select: { id: true, orderNumber: true, totalGB: true, totalPrice: true, status: true, customerName: true, phone: true, address: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (senderIsAdmin) {
      await prisma.notification.create({
        data: {
          userId: updatedTicket.userId,
          title: 'رد جديد من الدعم الفني 💬',
          message: `قام فريق الدعم الفني بالرد على محادثتك.`,
          type: 'SYSTEM',
        },
      });
    }

    return NextResponse.json({ message: msg, ticket: updatedTicket }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to send reply' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const sessionUser = session?.user as any;

    if (!sessionUser?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin =
      sessionUser.role === 'ADMIN' ||
      sessionUser.role === 'SUPER_ADMIN' ||
      sessionUser.role === 'SUPPORT';

    if (!isAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin privileges required' },
        { status: 403 }
      );
    }

    const { status, priority, assignedTo } = await req.json();
    const ticket = await prisma.ticket.update({
      where: { id },
      data: {
        ...(status && { status }),
        ...(priority && { priority }),
        ...(assignedTo !== undefined && { assignedTo }),
      },
    });
    return NextResponse.json({ ticket });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update ticket' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const sessionUser = session?.user as any;

    if (!sessionUser?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin =
      sessionUser.role === 'ADMIN' ||
      sessionUser.role === 'SUPER_ADMIN' ||
      sessionUser.role === 'SUPPORT';

    const existingTicket = await prisma.ticket.findUnique({ where: { id } });
    if (!existingTicket) {
      return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
    }

    if (!isAdmin && existingTicket.userId !== sessionUser.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const messageId = searchParams.get('messageId');

    if (messageId) {
      const msg = await prisma.ticketMessage.findUnique({ where: { id: messageId } });
      if (!msg || msg.ticketId !== id) {
        return NextResponse.json({ error: 'Message not found' }, { status: 404 });
      }
      // Non-admin customers can only delete their own messages
      if (!isAdmin && msg.senderId !== sessionUser.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      await prisma.ticketMessage.delete({
        where: { id: messageId },
      });

      const updatedTicket = await prisma.ticket.findUnique({
        where: { id },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });

      return NextResponse.json({ success: true, ticket: updatedTicket });
    }

    // Deleting an entire chat thread requires Admin privileges
    if (!isAdmin) {
      return NextResponse.json(
        { error: 'Only administrators can delete entire chat threads' },
        { status: 403 }
      );
    }

    await prisma.ticket.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, deletedTicket: true });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to delete message or ticket' }, { status: 500 });
  }
}
