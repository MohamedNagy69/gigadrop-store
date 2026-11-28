export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { generateReferralCode } from '@/lib/utils';
import { requireStrictAdminSession } from '@/lib/adminGuard';
import { isValidEmail } from '@/lib/security';

const ALLOWED_ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT'];

export async function GET() {
  try {
    const auth = await requireStrictAdminSession();
    if (!auth.authorized) return auth.response;

    const admins = await prisma.user.findMany({
      where: {
        role: { in: ['ADMIN', 'SUPER_ADMIN', 'SUPPORT'] },
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    return NextResponse.json({ admins });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch admin users' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireStrictAdminSession();
    if (!auth.authorized) return auth.response;

    const callerRole = (auth.session?.user as any)?.role;

    const { name, email, phone, role = 'ADMIN', password } = await req.json();
    if (!name || !email || !password || typeof password !== 'string' || password.length < 8) {
      return NextResponse.json(
        { error: 'Name, email, and a strong password (min 8 chars) are required' },
        { status: 400 }
      );
    }

    const cleanEmail = String(email).toLowerCase().trim();
    if (!isValidEmail(cleanEmail)) {
      return NextResponse.json({ error: 'Invalid email address' }, { status: 400 });
    }

    if (!ALLOWED_ADMIN_ROLES.includes(role)) {
      return NextResponse.json({ error: 'Invalid role specified' }, { status: 400 });
    }

    // Privilege Escalation Prevention: Only SUPER_ADMIN can create SUPER_ADMIN or ADMIN accounts
    if ((role === 'SUPER_ADMIN' || role === 'ADMIN') && callerRole !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { error: 'Only SUPER_ADMIN can create ADMIN or SUPER_ADMIN accounts' },
        { status: 403 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const admin = await prisma.user.create({
      data: {
        name: String(name).trim().slice(0, 100),
        email: cleanEmail,
        phone: phone ? String(phone).trim().slice(0, 25) : null,
        password: hashedPassword,
        role,
        referralCode: generateReferralCode(name),
      },
    });

    return NextResponse.json(
      {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ error: 'Failed to create admin user' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireStrictAdminSession();
    if (!auth.authorized) return auth.response;

    const callerUser = auth.session?.user as any;
    const callerRole = callerUser?.role;
    const callerId = callerUser?.id;
    const { id, role, isActive } = await req.json();

    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'User id is required' }, { status: 400 });
    }

    if (role && !ALLOWED_ADMIN_ROLES.includes(role)) {
      return NextResponse.json({ error: 'Invalid role specified' }, { status: 400 });
    }

    // Prevent self-lockout (cannot deactivate or demote own account)
    if (id === callerId) {
      if (isActive === false || (role && role !== callerRole)) {
        return NextResponse.json(
          { error: 'Cannot deactivate or demote your own active admin session' },
          { status: 400 }
        );
      }
    }

    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Privilege Escalation Prevention: Only SUPER_ADMIN can promote to or modify SUPER_ADMIN
    if (
      (role === 'SUPER_ADMIN' || targetUser.role === 'SUPER_ADMIN') &&
      callerRole !== 'SUPER_ADMIN'
    ) {
      return NextResponse.json(
        { error: 'Only SUPER_ADMIN can promote or modify SUPER_ADMIN accounts' },
        { status: 403 }
      );
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(role && { role }),
        ...(isActive !== undefined && { isActive: Boolean(isActive) }),
      },
    });
    return NextResponse.json({ id: updated.id, role: updated.role, isActive: updated.isActive });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update admin user' }, { status: 500 });
  }
}
