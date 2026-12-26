import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * Global agency settings (discovery automation schedule) now live inside Operations (/admin),
 * and per-client business profiles live inside Clients (/clients/[workspaceId]).
 */
export default function SettingsRedirectPage() {
  redirect('/admin');
}
