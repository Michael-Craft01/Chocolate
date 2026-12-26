import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * Public self-registration is disabled. Accounts are provisioned by CreatVate Solutions.
 */
export default function SignupPage() {
  redirect('/login');
}
