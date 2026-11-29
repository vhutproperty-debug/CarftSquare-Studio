import { NextResponse } from 'next/server';
import { authResultToResponse } from '@/lib/auth/rbac/guard';
import { ROLES } from '@/lib/auth/rbac/roles';
import { requireOpsViewAccess } from '@/lib/ops/auth';

export type WhatsAppContactUploadAuth =
  | { ok: true; actorId: string; actorEmail: string; response?: undefined }
  | { ok: false; actorId?: undefined; actorEmail?: undefined; response: Response };

/** Admin session for the ops upload page. The token import route does not use this. */
export async function authorizeWhatsAppContactUpload(request: Request): Promise<WhatsAppContactUploadAuth> {
  const auth = await requireOpsViewAccess(request);
  if (!auth.ok) {
    return {
      ok: false,
      response: authResultToResponse(auth) || NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 }),
    };
  }
  if (auth.admin.status === 'suspended' || (auth.admin.role !== ROLES.SUPER_ADMIN && auth.admin.role !== ROLES.ADMIN)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Only an admin can import WhatsApp contacts.' }, { status: 403 }),
    };
  }
  return { ok: true, actorId: auth.admin.id, actorEmail: auth.admin.email };
}
