'use client';

import { format } from 'date-fns';
import { Download, Eye, File, Loader2 } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';

export type MemberFilesDialogEntry = {
  id: string;
  category: string;
  documentName: string;
  uploadedAtIso?: string;
};

export function MemberFilesTriggerButton({
  label,
  className,
  variant = 'outline',
  onOpen,
}: {
  label: string;
  className?: string;
  variant?: ButtonProps['variant'];
  onOpen: () => void;
}) {
  return (
    <Button type="button" variant={variant} className={className || 'w-full justify-start gap-2'} onClick={onOpen}>
      <File className="h-4 w-4" />
      {label}
    </Button>
  );
}

export function MemberFilesDialog<T extends MemberFilesDialogEntry>({
  open,
  onOpenChange,
  entries,
  getDownloadName,
  urlLoadingById,
  onView,
  onDownload,
  isDownloadingAll,
  downloadProgress,
  downloadStatusLabel,
  onDownloadAll,
  onCancelDownloadAll,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: T[];
  getDownloadName: (entry: T) => string;
  urlLoadingById: Record<string, boolean>;
  onView: (entry: T) => void;
  onDownload: (entry: T) => void;
  isDownloadingAll: boolean;
  downloadProgress: number;
  downloadStatusLabel: string;
  onDownloadAll: () => void;
  onCancelDownloadAll: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Files in Application</DialogTitle>
          <DialogDescription>
            All member files in this application, including the completed CS Summary, eligibility, authorization, and ISP
            uploads.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-end gap-2">
          {isDownloadingAll ? (
            <Button type="button" variant="destructive" size="sm" onClick={onCancelDownloadAll}>
              Cancel download
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDownloadAll}
            disabled={isDownloadingAll || entries.length === 0}
          >
            {isDownloadingAll ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Downloading...
              </>
            ) : (
              <>
                <Download className="mr-2 h-4 w-4" />
                Download all files (ZIP)
              </>
            )}
          </Button>
        </div>
        {isDownloadingAll ? (
          <div className="space-y-2">
            <Progress value={downloadProgress} className="h-2 w-full" />
            <div className="text-xs text-muted-foreground">
              {downloadStatusLabel || `Preparing files... ${downloadProgress}%`}
            </div>
          </div>
        ) : null}
        {entries.length === 0 ? (
          <div className="rounded-md border p-3 text-sm text-muted-foreground">No uploaded files found yet.</div>
        ) : (
          <div className="space-y-2">
            {entries.map((entry) => {
              const isLoading = Boolean(urlLoadingById[entry.id]);
              return (
                <div key={entry.id} className="rounded-md border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-muted-foreground">{entry.category}</div>
                    {entry.uploadedAtIso ? (
                      <div className="text-xs text-muted-foreground">
                        {format(new Date(entry.uploadedAtIso), 'MMM d, yyyy h:mm a')}
                      </div>
                    ) : null}
                  </div>
                  <div className="text-sm font-medium">{entry.documentName}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{getDownloadName(entry)}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => onView(entry)} disabled={isLoading}>
                      {isLoading ? (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Eye className="mr-2 h-3.5 w-3.5" />
                      )}
                      View
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onDownload(entry)}
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="mr-2 h-3.5 w-3.5" />
                      )}
                      Download
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
