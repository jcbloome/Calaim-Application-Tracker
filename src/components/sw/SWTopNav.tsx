'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useAuth } from '@/firebase';
import { useSocialWorker } from '@/hooks/use-social-worker';
import {
  activeSwIspTools,
  DEFAULT_SW_ISP_TOOLS,
  type SwIspToolItem,
} from '@/lib/sw-isp-tools';
import { fetchSwIspToolsMenu } from '@/lib/sw-isp-tools-client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  BookOpenText,
  ChevronDown,
  ExternalLink,
  FileText,
  Home,
  Receipt,
  Wrench,
} from 'lucide-react';

function isActiveHref(pathname: string, href: string) {
  if (!href.startsWith('/')) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavItem({
  href,
  icon: Icon,
  label,
  pathname,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  pathname: string;
}) {
  const active = isActiveHref(pathname, href);
  return (
    <Link
      href={href}
      className={cn(
        'shrink-0 inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
        active
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
      )}
    >
      <Icon className="h-4 w-4" />
      <span className="inline-flex items-center">{label}</span>
    </Link>
  );
}

export function SWTopNav({ className }: { className?: string }) {
  const pathname = usePathname() || '/';
  const auth = useAuth();
  const { isSocialWorker } = useSocialWorker();

  const [ispTools, setIspTools] = useState<SwIspToolItem[]>([...DEFAULT_SW_ISP_TOOLS]);

  useEffect(() => {
    if (!isSocialWorker || !auth?.currentUser) return;
    let cancelled = false;
    void (async () => {
      try {
        const idToken = await auth.currentUser!.getIdToken();
        const items = await fetchSwIspToolsMenu(idToken);
        if (!cancelled) setIspTools(items);
      } catch {
        if (!cancelled) setIspTools([...DEFAULT_SW_ISP_TOOLS]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, isSocialWorker]);

  const activeIspTools = useMemo(() => activeSwIspTools(ispTools), [ispTools]);

  const ispToolsActive = useMemo(
    () =>
      activeIspTools.some((tool) => isActiveHref(pathname, tool.href)) ||
      isActiveHref(pathname, '/sw-portal/alft-upload') ||
      isActiveHref(pathname, '/sw-portal/alft-instructions') ||
      isActiveHref(pathname, '/sw-portal/instructions'),
    [activeIspTools, pathname]
  );

  return (
    <nav
      className={cn('flex items-center gap-1 overflow-x-auto whitespace-nowrap py-1', className)}
      aria-label="Social Worker navigation"
    >
      <NavItem href="/sw-portal/home" icon={Home} label="Home" pathname={pathname} />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'shrink-0 inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
              ispToolsActive
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            )}
            aria-label="ISP Tools"
          >
            <Wrench className="h-4 w-4" />
            <span className="inline-flex items-center gap-1">
              ISP Tools <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {activeIspTools.map((tool) => {
            const external = /^https?:\/\//i.test(tool.href);
            return (
              <DropdownMenuItem key={tool.id} asChild>
                {external ? (
                  <a href={tool.href} target="_blank" rel="noreferrer" className="flex items-start gap-2">
                    <ExternalLink className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <span className="block font-medium">{tool.label}</span>
                      {tool.description ? (
                        <span className="block text-[11px] text-muted-foreground">{tool.description}</span>
                      ) : null}
                    </span>
                  </a>
                ) : (
                  <Link href={tool.href} className="flex items-start gap-2">
                    <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <span className="block font-medium">{tool.label}</span>
                      {tool.description ? (
                        <span className="block text-[11px] text-muted-foreground">{tool.description}</span>
                      ) : null}
                    </span>
                  </Link>
                )}
              </DropdownMenuItem>
            );
          })}
          {activeIspTools.length === 0 ? (
            <DropdownMenuItem disabled>No ISP tools published yet</DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/sw-portal/instructions" className="flex items-start gap-2">
              <BookOpenText className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <span className="block font-medium">Workflow instructions</span>
                <span className="block text-[11px] text-muted-foreground">
                  ISP assessment steps and portal guidance
                </span>
              </span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <NavItem href="/sw-portal/invoices" icon={Receipt} label="My Invoices" pathname={pathname} />
    </nav>
  );
}
