import { NextRequest, NextResponse } from 'next/server';
import { logger, maskEmail } from '@/lib/logger';
import { sendPasswordResetEmail } from '@/lib/password-reset';
import { resetTokenStore } from '@/lib/reset-tokens';
import { adminDb } from '@/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    logger.debug('🔐 Custom password reset request received');
    const { email, role } = await request.json();

    const result = await sendPasswordResetEmail(request, email, role);
    return NextResponse.json(result.body, { status: result.status });

  } catch (error: any) {
    console.error('Custom password reset failed:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to send password reset email' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');
    
    logger.debug('🔍 Token validation request received');
    logger.debug('📝 Full token length:', token?.length);
    logger.debug('📝 Token format valid:', token ? /^[a-f0-9]{64}$/.test(token) : false);
    
    if (!token) {
      logger.debug('❌ No token provided');
      return NextResponse.json(
        { error: 'Token is required' },
        { status: 400 }
      );
    }

    let tokenData = resetTokenStore.get(token);
    logger.debug('💾 In-memory store check:', tokenData ? 'Found' : 'Not found');
    
    if (!tokenData) {
      // Always try Firestore when the in-memory store misses (multi-instance / post-deploy).
      try {
        logger.debug('🔍 Checking Firestore for token...');
        const tokenDoc = await adminDb.collection('passwordResetTokens').doc(token).get();
        logger.debug('📄 Firestore document exists:', tokenDoc.exists);
        
        if (tokenDoc.exists) {
          const data = tokenDoc.data() as { email?: string; expires?: number } | undefined;
          logger.debug('📄 Firestore document data:', { 
            hasEmail: !!data?.email, 
            hasExpires: !!data?.expires,
            expires: data?.expires ? new Date(data.expires).toISOString() : 'none'
          });
          
          if (data?.email && data?.expires) {
            tokenData = { email: data.email, expires: data.expires };
            logger.debug('🔍 Found reset token in Firestore for:', maskEmail(data.email));
          }
        }
      } catch (lookupError) {
        console.warn('⚠️ Failed to read reset token from Firestore:', lookupError);
      }
    }
    
    if (!tokenData) {
      logger.debug('❌ Token not found in store');
      return NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 400 }
      );
    }

    const now = Date.now();
    const timeRemaining = tokenData.expires - now;
    
    logger.debug('⏰ Token validation details:');
    logger.debug('  - Email:', maskEmail(tokenData.email));
    logger.debug('  - Expires:', new Date(tokenData.expires).toLocaleString());
    logger.debug('  - Time remaining:', Math.round(timeRemaining / 1000 / 60), 'minutes');

    if (now > tokenData.expires) {
      logger.debug('❌ Token has expired');
      resetTokenStore.delete(token);
      try {
        await adminDb.collection('passwordResetTokens').doc(token).delete();
      } catch (deleteError) {
        console.warn('⚠️ Failed to delete expired Firestore token:', deleteError);
      }
      return NextResponse.json(
        { error: 'Token has expired' },
        { status: 400 }
      );
    }

    let role: 'sw' | 'user' | 'admin' = 'user';
    const roleParam = String(searchParams.get('role') || '').trim().toLowerCase();
    if (roleParam === 'admin') {
      role = 'admin';
    }
    try {
      const swSnapshot = await adminDb
        .collection('socialWorkers')
        .where('email', '==', tokenData.email)
        .limit(1)
        .get();
      if (!swSnapshot.empty && role !== 'admin') {
        role = 'sw';
      } else if (role !== 'admin') {
        const adminEmail = String(tokenData.email || '').trim().toLowerCase();
        const [adminEmailDoc, superAdminEmailDoc] = await Promise.all([
          adminDb.collection('roles_admin').doc(adminEmail).get(),
          adminDb.collection('roles_super_admin').doc(adminEmail).get(),
        ]);
        if (adminEmailDoc.exists || superAdminEmailDoc.exists) {
          role = 'admin';
        }
      }
    } catch (roleError) {
      console.warn('⚠️ Failed to determine user role from Firestore:', roleError);
    }

    logger.debug('✅ Token is valid');
    return NextResponse.json(
      { email: tokenData.email, valid: true, role },
      { status: 200 }
    );

  } catch (error) {
    console.error('❌ Token validation failed:', error);
    return NextResponse.json(
      { error: 'Failed to validate token' },
      { status: 500 }
    );
  }
}