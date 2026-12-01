'use client';

import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, Loader2, RefreshCw, MapPin } from 'lucide-react';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { AlwCountyQualityRow } from '@/lib/alw-county-quality';

type QualityPayload = {
  success?: boolean;
  error?: string;
  totalMembers?: number;
  blankAlwCounties?: number;
  notInAlwCounty?: number;
  matchedCounties?: number;
  blankInAlwCountyWithCounty?: number;
  unmatchedValues?: AlwCountyQualityRow[];
  countyCounts?: AlwCountyQualityRow[];
  fetchedAt?: string;
};

export default function AlwCountyQualityPage() {
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const auth = useAuth();
  const [data, setData] = useState<QualityPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const user = auth?.currentUser;
    if (!user) throw new Error('Please sign in again.');
    return user.getIdToken();
  }, [auth?.currentUser]);

  const load = useCallback(
    async (refresh = false) => {
      if (!isAdmin) return;
      setIsLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const qs = refresh ? '?refresh=true' : '';
        const res = await fetch(`/api/admin/tools/alw-county-quality${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const payload = (await res.json().catch(() => ({}))) as QualityPayload;
        if (!res.ok || !payload?.success) {
          throw new Error(String(payload?.error || `Failed to load ALW county data (HTTP ${res.status})`));
        }
        setData(payload);
      } catch (err: unknown) {
        setData(null);
        setError(err instanceof Error ? err.message : 'Could not load ALW county data.');
      } finally {
        setIsLoading(false);
      }
    },
    [getToken, isAdmin]
  );

  useEffect(() => {
    if (isAdminLoading || !isAdmin || data || isLoading) return;
    void load(false);
  }, [data, isAdmin, isAdminLoading, isLoading, load]);

  if (isAdminLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Checking admin access…
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Admin access required</AlertTitle>
        <AlertDescription>Sign in as an admin to view this datapage.</AlertDescription>
      </Alert>
    );
  }

  const unmatched = data?.unmatchedValues || [];
  const unmatchedTotal = unmatched.reduce((sum, row) => sum + row.count, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <MapPin className="h-6 w-6 text-primary" />
            ALW county data quality
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Caspio <code>ALW_Counties</code> values checked against the Kaiser cover-sheet county list.
            Use this to find values to fix in Caspio. No names or member IDs are shown.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={isLoading} onClick={() => void load(true)}>
          {isLoading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Refresh
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Members checked</CardDescription>
            <CardTitle className="text-2xl">{(data?.totalMembers ?? 0).toLocaleString()}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Blank ALW_Counties</CardDescription>
            <CardTitle className="text-2xl">{(data?.blankAlwCounties ?? 0).toLocaleString()}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Matched a county</CardDescription>
            <CardTitle className="text-2xl">{(data?.matchedCounties ?? 0).toLocaleString()}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Unmatched values (members)</CardDescription>
            <CardTitle className="text-2xl">{unmatchedTotal.toLocaleString()}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {(data?.blankInAlwCountyWithCounty ?? 0) > 0 ? (
        <Alert>
          <AlertTitle>{data?.blankInAlwCountyWithCounty?.toLocaleString()} member(s) have a county but blank In_ALW_County</AlertTitle>
          <AlertDescription>
            The cover sheet derives &quot;In ALW County&quot; from ALW_Counties in these cases. Setting In_ALW_County in Caspio
            makes the answer explicit.
          </AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load data</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Unmatched values (fix in Caspio)
            </CardTitle>
            <CardDescription>
              {data?.fetchedAt ? `Loaded ${format(new Date(data.fetchedAt), 'MMM d, yyyy h:mm a')}` : 'Not loaded yet'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading && !data ? (
              <div className="flex items-center justify-center py-10 text-muted-foreground">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Loading…
              </div>
            ) : unmatched.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No unmatched ALW_Counties values.</p>
            ) : (
              <div className="max-h-[60vh] overflow-auto rounded border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Value in Caspio</TableHead>
                      <TableHead className="text-right">Members</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {unmatched.map((row) => (
                      <TableRow key={row.value}>
                        <TableCell className="font-mono text-sm">{row.value}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.count.toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="text-base">Matched counties</CardTitle>
            <CardDescription>
              {(data?.notInAlwCounty ?? 0).toLocaleString()} member(s) &quot;Does Not Live in ALW County&quot;
            </CardDescription>
          </CardHeader>
          <CardContent>
            {(data?.countyCounts || []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No matched counties yet.</p>
            ) : (
              <div className="max-h-[60vh] overflow-auto rounded border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cover-sheet county</TableHead>
                      <TableHead className="text-right">Members</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data?.countyCounts || []).map((row) => (
                      <TableRow key={row.value}>
                        <TableCell>{row.value}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.count.toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
