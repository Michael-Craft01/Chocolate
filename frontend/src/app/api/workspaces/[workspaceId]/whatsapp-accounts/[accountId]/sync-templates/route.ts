import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { syncTemplatesForAccount, WhatsAppSendError } from '@/lib/server/whatsappCloudService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; accountId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, accountId } = await params;
  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const account = await prisma.whatsAppAccount.findFirst({
      where: { id: accountId, workspaceId },
      select: { id: true },
    });
    if (!account) return NextResponse.json({ error: 'WhatsApp account not found' }, { status: 404 });

    const result = await syncTemplatesForAccount(accountId);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof WhatsAppSendError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error('Failed to sync WhatsApp templates:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
