'use client';

import Link from 'next/link';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Menu } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

const navLinks = [
  { href: '/info', label: 'Program Information' },
  { href: '/faq', label: 'FAQ & Glossary' },
  { href: '/eligibility-check', label: 'Eligibility Check' },
  { href: '/applications', label: 'My Applications' },
  { href: '/forms/printable-package', label: 'Printable Forms' },
  { href: '/forms/printable-package?upload=1', label: 'Upload Documents' },
];

export function PublicHeader() {
  const [isMobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isMobileMenuOpen]);

  return (
    <header className="bg-card/80 backdrop-blur-sm border-b sticky top-0 z-40">
      <div className="container mx-auto flex items-center justify-between h-20 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-bold text-lg text-primary flex-shrink-0">
          <Image
            src="/api/assets/connections-logo"
            alt="Connect CalAIM Logo"
            width={240}
            height={67}
            className="w-32 sm:w-40 lg:w-48 h-auto object-contain"
            priority
          />
        </Link>

        <nav className="hidden lg:flex min-w-0 flex-1 items-center justify-end gap-3">
          <div className="min-w-0 flex-1 overflow-x-auto pr-1">
            <div className="flex w-max items-center gap-1 xl:gap-2">
              {navLinks.map((link) => (
                <Button key={link.href} variant="ghost" size="sm" asChild>
                  <Link href={link.href} className="text-sm">
                    {link.label}
                  </Link>
                </Button>
              ))}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <LanguageSwitcher className="h-9 w-9" />
            <Button variant="outline" size="sm" asChild>
              <Link href="/contact" className="text-sm">
                Contact Us
              </Link>
            </Button>
            <div className="flex items-center gap-2">
              <Button asChild>
                <Link href="/login" className="text-sm">
                  Login
                </Link>
              </Button>
            </div>
          </div>
        </nav>

        {/* Mobile menu */}
        <div className="lg:hidden">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="public-mobile-nav"
          >
            <Menu className="h-5 w-5" />
            <span className="sr-only">Open menu</span>
          </Button>
        </div>
      </div>
      {isMobileMenuOpen ? (
        <>
          <button
            type="button"
            aria-label="Close menu overlay"
            className="fixed inset-0 z-40 bg-black/40 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            id="public-mobile-nav"
            className="fixed inset-x-0 top-20 z-[60] max-h-[calc(100dvh-5rem)] overflow-y-auto border-t bg-card px-4 pb-5 pt-4 shadow-lg lg:hidden"
          >
            <div className="flex flex-col gap-3">
              <nav className="flex flex-col gap-3">
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="text-base font-medium text-foreground hover:text-primary"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {link.label}
                  </Link>
                ))}
                <Link
                  href="/contact"
                  className="mt-1 border-t pt-3 text-base font-medium text-primary"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Contact Us
                </Link>
                <div className="mt-2 border-t pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-muted-foreground">Language</span>
                    <LanguageSwitcher />
                  </div>
                </div>
              </nav>
              <div className="mt-2 border-t pt-3">
                <Button asChild className="w-full">
                  <Link href="/login" onClick={() => setMobileMenuOpen(false)}>
                    Login
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </header>
  );
}

