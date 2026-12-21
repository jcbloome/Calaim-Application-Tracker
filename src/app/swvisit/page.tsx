import { redirect } from 'next/navigation';

export default function SwVisitPage() {
  // Legacy Health Net visit-verification entry point — the portal now focuses on Kaiser ISPs.
  redirect('/sw-portal/home');
}
