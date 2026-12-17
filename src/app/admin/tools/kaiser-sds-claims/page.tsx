'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

/**
 * Kaiser SDS Claims tools now live on Claim Audit (same blank-status SDS batch,
 * CMS-1500 sample, and EDI file log). Keep this route as a redirect for old links.
 */
export default function KaiserSdsClaimsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/tools/kaiser-t2038-claim-audit?focus=sds');
  }, [router]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      Opening Kaiser T2038 Claim Audit / SDS…
    </div>
  );
}
