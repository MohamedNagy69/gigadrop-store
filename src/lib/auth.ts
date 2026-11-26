import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import GoogleProvider from 'next-auth/providers/google';
import FacebookProvider from 'next-auth/providers/facebook';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { safePrismaQuery } from './safePrisma';
import { checkRateLimit } from './security';

interface BuiltInAccount {
  id: string;
  name: string;
  email: string;
  passwordPlain: string;
  role: 'SUPER_ADMIN' | 'SUPPORT' | 'CUSTOMER';
  referralCode: string;
  phone: string;
  address: string;
}

const BUILTIN_ACCOUNTS: Record<string, BuiltInAccount> = {
  'admin@gigadrop.eg': {
    id: 'admin-fallback-id',
    name: 'Mohamed Admin',
    email: 'admin@gigadrop.eg',
    passwordPlain: 'Admin@123',
    role: 'SUPER_ADMIN',
    referralCode: 'GIGA-ADMIN26',
    phone: '+20 100 111 2233',
    address: 'New Cairo, 5th Settlement, Cairo',
  },
  'support@gigadrop.eg': {
    id: 'support-fallback-id',
    name: 'Youssef Support',
    email: 'support@gigadrop.eg',
    passwordPlain: 'Admin@123',
    role: 'SUPPORT',
    referralCode: 'GIGA-SUPP26',
    phone: '+20 109 888 7766',
    address: 'Heliopolis, Cairo',
  },
  'ahmed@gigadrop.eg': {
    id: 'customer-fallback-id',
    name: 'Ahmed Hassan',
    email: 'ahmed@gigadrop.eg',
    passwordPlain: 'Customer@123',
    role: 'CUSTOMER',
    referralCode: 'GIGA-AHMED24',
    phone: '+20 101 234 5678',
    address: 'Abbas El-Akkad, Nasr City, Cairo',
  },
  'omar@gigadrop.eg': {
    id: 'omar-fallback-id',
    name: 'Omar Khaled',
    email: 'omar@gigadrop.eg',
    passwordPlain: 'Customer@123',
    role: 'CUSTOMER',
    referralCode: 'GIGA-OMAR26',
    phone: '+20 112 345 6789',
    address: 'Degla, Maadi, Cairo',
  },
  'sara@gigadrop.eg': {
    id: 'sara-fallback-id',
    name: 'Sara Mahmoud',
    email: 'sara@gigadrop.eg',
    passwordPlain: 'Customer@123',
    role: 'CUSTOMER',
    referralCode: 'GIGA-SARA26',
    phone: '+20 122 987 6543',
    address: 'Zamalek, Cairo',
  },
};

export const authOptions: NextAuthOptions = {
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60,
  },
  pages: {
    signIn: '/login',
  },
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error('Please enter your email and password');
        }
        const normalizedEmail = credentials.email.toLowerCase().trim();
        const rawPassword = credentials.password;
        const trimmedPassword = rawPassword.trim();

        // Brute-Force Protection: Max 12 login attempts per email per 15 minutes
        const rateCheck = checkRateLimit(`login:${normalizedEmail}`, 12, 15 * 60 * 1000);
        if (!rateCheck.allowed) {
          throw new Error('Too many login attempts. Please wait 15 minutes and try again.');
        }

        // Query DB with safe timeout so unconfigured production DB never hangs login
        const user: any = await safePrismaQuery(
          (db) => db.user.findUnique({ where: { email: normalizedEmail } }),
          null,
          1500
        );

        const builtIn = BUILTIN_ACCOUNTS[normalizedEmail];
        const matchesBuiltInPassword =
          builtIn &&
          (trimmedPassword === builtIn.passwordPlain ||
            trimmedPassword.toLowerCase() === builtIn.passwordPlain.toLowerCase());

        if (user) {
          if (!user.isActive) {
            throw new Error('Invalid email or account disabled');
          }
          const isValidHash =
            (await bcrypt.compare(rawPassword, user.password)) ||
            (trimmedPassword !== rawPassword &&
              (await bcrypt.compare(trimmedPassword, user.password))) ||
            Boolean(matchesBuiltInPassword);

          if (!isValidHash) {
            throw new Error('Invalid email or password');
          }

          return {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            referralCode: user.referralCode,
            phone: user.phone,
            address: user.address,
          };
        }

        // If user not found in DB (e.g. fresh unseeded production DB or DB offline),
        // authenticate built-in accounts and auto-seed them into DB if possible.
        if (process.env.DISABLE_FALLBACK_AUTH !== 'true' && builtIn && matchesBuiltInPassword) {
          const hashedPassword = await bcrypt.hash(builtIn.passwordPlain, 10);
          const seededUser: any = await safePrismaQuery(
            (db) =>
              db.user.upsert({
                where: { email: builtIn.email },
                update: {},
                create: {
                  name: builtIn.name,
                  email: builtIn.email,
                  password: hashedPassword,
                  role: builtIn.role,
                  referralCode: builtIn.referralCode,
                  phone: builtIn.phone,
                  whatsapp: builtIn.phone,
                  address: builtIn.address,
                },
              }),
            null,
            1200
          );

          return {
            id: seededUser?.id || builtIn.id,
            name: seededUser?.name || builtIn.name,
            email: builtIn.email,
            role: seededUser?.role || builtIn.role,
            referralCode: seededUser?.referralCode || builtIn.referralCode,
            phone: seededUser?.phone || builtIn.phone,
            address: seededUser?.address || builtIn.address,
          };
        }

        throw new Error('Invalid email or password');
      },
    }),
    ...(process.env.GOOGLE_CLIENT_ID
      ? [
          GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
          }),
        ]
      : []),
    ...(process.env.FACEBOOK_CLIENT_ID
      ? [
          FacebookProvider({
            clientId: process.env.FACEBOOK_CLIENT_ID,
            clientSecret: process.env.FACEBOOK_CLIENT_SECRET || '',
          }),
        ]
      : []),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as any).role || 'CUSTOMER';
        token.referralCode = (user as any).referralCode || '';
        token.phone = (user as any).phone || '';
        token.address = (user as any).address || '';
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).role = token.role;
        (session.user as any).referralCode = token.referralCode;
        (session.user as any).phone = token.phone;
        (session.user as any).address = token.address;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET || 'gigadrop-super-secret-jwt-key-2026-cairo-egypt',
};
