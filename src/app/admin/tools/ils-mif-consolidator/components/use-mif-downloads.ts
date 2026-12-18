// Download handlers for the ILS MIF consolidator (CS_MIF workbook + Service Request Form PDFs).
// Extracted from page.tsx; handler bodies are unchanged. Page state is passed in explicitly.
import { useState } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { useToast } from '@/hooks/use-toast';
import { isIlsMifCreateAppCandidate, ILS_MIF_COMPANION_SHEETS_COLLECTION, type IlsMifCompanionSheet, parseIlsMifCompanionSheetsFromFirestore, downloadIlsMifMasterAsCsMifWorkbook, companionSheetNamesLabel, IlsMifMasterRow, type IlsMifAuditAction } from '@/lib/ils-mif-parse';
import { memberKey, forDisplay, isServiceDeliveryEligibleRow, collectPossibleDeclinedDocIds } from './consolidator-helpers';
import { getDocs, collection } from 'firebase/firestore';
import { downloadMifServiceDeliveryPdfToBrowser, masterRowToMifServiceDeliveryIdentity, caspioCachedMemberToMifServiceDeliveryIdentity } from '@/lib/mif-service-delivery-form';
import { DeclinedMemberRecord } from './consolidator-types';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseMifDownloadsParams = {
  toast: Toast;
  firestore: Firestore | null;
  rows: IlsMifMasterRow[];
  visibleRows: IlsMifMasterRow[];
  declinedKeys: Set<string>;
  companionSheets: IlsMifCompanionSheet[];
  setCompanionSheets: (sheets: IlsMifCompanionSheet[]) => void;
  masterListCreatedAtIso: string;
  sourceFiles: string[];
  latestConsolidationRun: { sourceFiles?: string[] } | null;
  writeIlsMifAudit: (action: IlsMifAuditAction, summary: string, extra?: Record<string, unknown>) => Promise<void>;
  singleCaspioSdFirstName: string;
  singleCaspioSdLastName: string;
};

export function useMifDownloads({
  toast,
  firestore,
  rows,
  visibleRows,
  declinedKeys,
  companionSheets,
  setCompanionSheets,
  masterListCreatedAtIso,
  sourceFiles,
  latestConsolidationRun,
  writeIlsMifAudit,
  singleCaspioSdFirstName,
  singleCaspioSdLastName,
}: UseMifDownloadsParams) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadingServiceDeliveryPdf, setIsDownloadingServiceDeliveryPdf] = useState(false);
  const [isDownloadingSingleCaspioSd, setIsDownloadingSingleCaspioSd] = useState(false);

  const downloadMasterAsCsMif = async (mode: 'all' | 'new' | 'filtered' = 'all') => {
    const exportRows =
      mode === 'filtered'
        ? visibleRows
        : mode === 'new'
          ? rows.filter((row) =>
              isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))
            )
          : rows;
    if (!exportRows.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to download',
        description:
          mode === 'new'
            ? 'No not-in-Caspio members to export.'
            : 'Upload or load a master list first.',
      });
      return;
    }
    setIsDownloading(true);
    try {
      let sheetsForDownload = companionSheets;
      if (!sheetsForDownload.length && firestore) {
        try {
          const companionSnap = await getDocs(collection(firestore, ILS_MIF_COMPANION_SHEETS_COLLECTION));
          const loadedCompanions: IlsMifCompanionSheet[] = [];
          companionSnap.forEach((docSnap) => {
            const parsed = parseIlsMifCompanionSheetsFromFirestore([docSnap.data()]);
            if (parsed[0]) loadedCompanions.push(parsed[0]);
          });
          if (loadedCompanions.length) {
            sheetsForDownload = loadedCompanions;
            setCompanionSheets(loadedCompanions);
          }
        } catch {
          // Keep download working even if companion-sheet fetch fails.
        }
      }
      const stamp = masterListCreatedAtIso
        ? masterListCreatedAtIso.slice(0, 10).replace(/-/g, '')
        : new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const suffix =
        mode === 'new' ? 'NotInCaspio' : mode === 'filtered' ? 'Filtered' : 'Master';
      const fileName = await downloadIlsMifMasterAsCsMifWorkbook(
        exportRows,
        `ILS_CS_MIF_${suffix}_${stamp}.xlsx`,
        sheetsForDownload
      );
      const companionLabel = companionSheetNamesLabel(sheetsForDownload);
      await writeIlsMifAudit('export_download', `Downloaded ${suffix} CS_MIF (${exportRows.length})`, {
        mode,
        count: exportRows.length,
        fileName,
        companionSheetNames: companionLabel,
        companionSheetCount: sheetsForDownload.length,
      });
      toast({
        title: 'CS_MIF downloaded',
        description:
          `Saved ${exportRows.length} member(s) as ${fileName} using the original ILS MIF column layout` +
          (companionLabel ? ` · included sheet(s): ${companionLabel}` : '') +
          '.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Download failed',
        description: String(error?.message || 'Could not build the CS_MIF workbook.'),
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const downloadServiceDeliveryPdfForMembers = async (targetRows: IlsMifMasterRow[]) => {
    const eligible = targetRows
      .map((row) => forDisplay(row))
      .filter(isServiceDeliveryEligibleRow);
    if (!eligible.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to download',
        description: 'Select one or more complete master-list members (not batch duplicates or incomplete rows).',
      });
      return;
    }
    setIsDownloadingServiceDeliveryPdf(true);
    try {
      const extraFileNames = Array.from(
        new Set([
          ...sourceFiles,
          ...(Array.isArray(latestConsolidationRun?.sourceFiles) ? latestConsolidationRun.sourceFiles : []),
        ])
      );
      const downloaded: string[] = [];
      for (let index = 0; index < eligible.length; index += 1) {
        const row = eligible[index];
        const fileName = await downloadMifServiceDeliveryPdfToBrowser({
          identity: masterRowToMifServiceDeliveryIdentity(row),
          extraFileNames: [row.sourceFileName, ...extraFileNames],
        });
        downloaded.push(fileName);
        if (index < eligible.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }
      await writeIlsMifAudit(
        'export_download',
        `Downloaded Service Request Form for ${eligible.length} member(s)`,
        {
          mode: 'service_delivery_pdf',
          count: eligible.length,
          fileNames: downloaded.slice(0, 5),
        }
      );
      toast({
        title: 'Service Delivery Form downloaded',
        description:
          eligible.length === 1
            ? `Saved ${downloaded[0]} (from this member’s MIF).`
            : `Saved ${eligible.length} PDF(s). If your browser blocked some downloads, select fewer members at a time.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'PDF download failed',
        description: String(error?.message || 'Could not generate the Service Delivery Form PDF.'),
      });
    } finally {
      setIsDownloadingServiceDeliveryPdf(false);
    }
  };

  const resolveMasterRowForDeclined = (declined: DeclinedMemberRecord): IlsMifMasterRow | undefined => {
    const masterByKey = new Map<string, IlsMifMasterRow>();
    rows.forEach((row) => {
      collectPossibleDeclinedDocIds({
        clientId2: row.clientId2 || row.caspioMatchedClientId2,
        memberMrn: row.memberMrn,
        memberMediCalNum: row.memberMediCalNum,
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberDob: row.memberDob,
      }).forEach((key) => masterByKey.set(key, row));
      const rawKey = memberKey(row);
      if (rawKey) masterByKey.set(rawKey, row);
    });
    return (
      collectPossibleDeclinedDocIds(declined)
        .map((key) => masterByKey.get(key))
        .find(Boolean) ||
      masterByKey.get(
        memberKey({
          memberMrn: declined.memberMrn,
          memberMediCalNum: declined.memberMediCalNum,
          memberFirstName: declined.memberFirstName,
          memberLastName: declined.memberLastName,
        })
      )
    );
  };

  const downloadServiceDeliveryPdfForDeclinedMembers = async (targets: DeclinedMemberRecord[]) => {
    if (!targets.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to download',
        description: 'Select one or more declined members first.',
      });
      return;
    }
    setIsDownloadingServiceDeliveryPdf(true);
    try {
      const extraFileNames = Array.from(
        new Set([
          ...sourceFiles,
          ...(Array.isArray(latestConsolidationRun?.sourceFiles) ? latestConsolidationRun.sourceFiles : []),
        ])
      );
      const downloaded: string[] = [];
      for (let index = 0; index < targets.length; index += 1) {
        const declined = targets[index];
        const master = resolveMasterRowForDeclined(declined);
        const identity = master
          ? masterRowToMifServiceDeliveryIdentity(master)
          : {
              memberFirstName: declined.memberFirstName,
              memberLastName: declined.memberLastName,
              memberMrn: declined.memberMrn,
              memberMediCalNum: declined.memberMediCalNum,
              memberDob: declined.memberDob,
              memberCounty: declined.memberCounty,
              sourceFileName: declined.sourceFileName,
              sourceType: 'spreadsheet',
              eligibilityCheckStatus: 'Declined',
              mifMasterExists: Boolean(master),
            };
        const fileName = await downloadMifServiceDeliveryPdfToBrowser({
          identity,
          extraFileNames: [declined.sourceFileName, master?.sourceFileName, ...extraFileNames],
        });
        downloaded.push(fileName);
        if (index < targets.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }
      await writeIlsMifAudit(
        'export_download',
        `Downloaded Service Request Form for ${targets.length} declined member(s)`,
        {
          mode: 'service_delivery_pdf_declined',
          count: targets.length,
          fileNames: downloaded.slice(0, 5),
        }
      );
      toast({
        title: 'Service Request Form downloaded',
        description:
          targets.length === 1
            ? `Saved ${downloaded[0]} for file.`
            : `Saved ${targets.length} PDF(s). If your browser blocked some downloads, select fewer at a time.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'PDF download failed',
        description: String(error?.message || 'Could not generate the Service Request Form PDF.'),
      });
    } finally {
      setIsDownloadingServiceDeliveryPdf(false);
    }
  };

  const downloadServiceDeliveryForSingleCaspioMember = async () => {
    const firstName = String(singleCaspioSdFirstName || '').trim();
    const lastName = String(singleCaspioSdLastName || '').trim();
    if (!firstName && !lastName) {
      toast({
        variant: 'destructive',
        title: 'Enter a name',
        description: 'Enter at least a first or last name to find the Caspio member.',
      });
      return;
    }
    setIsDownloadingSingleCaspioSd(true);
    try {
      const response = await fetch('/api/kaiser-members');
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(String(payload?.error || 'Could not load Caspio members cache.'));
      }
      const members = Array.isArray(payload?.members) ? payload.members : [];
      const firstLower = firstName.toLowerCase();
      const lastLower = lastName.toLowerCase();
      const matches = members.filter((member: any) => {
        const f = String(member?.memberFirstName || '').trim().toLowerCase();
        const l = String(member?.memberLastName || '').trim().toLowerCase();
        if (firstLower && f !== firstLower) return false;
        if (lastLower && l !== lastLower) return false;
        return Boolean(f || l);
      });
      if (!matches.length) {
        toast({
          variant: 'destructive',
          title: 'Member not found in Caspio cache',
          description: `No Kaiser member matched${firstName ? ` first name "${firstName}"` : ''}${lastName ? ` last name "${lastName}"` : ''}. Try Sync from Caspio on Kaiser tracker, or use the MIF master row PDF if they are on the list.`,
        });
        return;
      }
      if (matches.length > 1) {
        toast({
          variant: 'destructive',
          title: 'Multiple Caspio matches',
          description: `${matches.length} members matched. Add more of the name (first and last) to narrow to one person.`,
        });
        return;
      }
      const fileName = await downloadMifServiceDeliveryPdfToBrowser({
        identity: caspioCachedMemberToMifServiceDeliveryIdentity(matches[0]),
        extraFileNames: ['Caspio member record'],
      });
      await writeIlsMifAudit(
        'export_download',
        `Downloaded Service Request Form for Caspio member ${firstName} ${lastName}`.trim(),
        { mode: 'service_delivery_pdf_caspio_single', fileName }
      );
      toast({
        title: 'Service Request Form downloaded',
        description: `Saved ${fileName} for ${[firstName, lastName].filter(Boolean).join(' ')}`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'PDF download failed',
        description: String(error?.message || 'Could not generate the Service Request Form PDF.'),
      });
    } finally {
      setIsDownloadingSingleCaspioSd(false);
    }
  };

  return {
    isDownloading,
    isDownloadingServiceDeliveryPdf,
    isDownloadingSingleCaspioSd,
    downloadMasterAsCsMif,
    downloadServiceDeliveryPdfForMembers,
    downloadServiceDeliveryPdfForDeclinedMembers,
    downloadServiceDeliveryForSingleCaspioMember,
  };
}
