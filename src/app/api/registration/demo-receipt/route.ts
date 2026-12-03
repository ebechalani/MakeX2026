export const runtime = 'nodejs';

import { NextResponse, type NextRequest } from 'next/server';
import { getDemoStore } from '@/lib/registration/server/get-store';
import { fail, json } from '@/lib/registration/server/http';

// Route 11: GET /api/registration/demo-receipt?token=… serves a receipt of the demo memory store (the stand-in for the
// signed links of Supabase Storage). 404 when demo mode is off, and for an unknown or expired token.

export async function GET(req: NextRequest) {
  try {
    const demo = getDemoStore();
    const token = req.nextUrl.searchParams.get('token');
    const file = demo && token ? demo.openDemoReceipt(token, new Date()) : null;
    if (!file) return json({ error: 'Not found.' }, 404);
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        'Content-Type': file.type,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
