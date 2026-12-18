import type { IspState } from './use-isp-state';
import type { useIspDerived } from './use-isp-derived';
import type { useIspDataLoaders } from './use-isp-data-loaders';
import type { useIspMemberSelection } from './use-isp-member-selection';
import { type AlftMedListAttachment } from '@/components/alft/AlftMedListUpload';
import { ApplicationClinicalFile, KaiserMember, SwPortalSupportFile, clean, clientIdOf, extractApplicationClinicalFiles, formatMembersCacheSyncLabel, inferClinicalFileLabel, isMembersCacheStale, parseSwPortalSupportFiles, readMembersCacheLastSyncAt } from './components/isp-workflow-helpers';
import { appConfirm } from '@/components/AppDialogHost';
import { arrayUnion, collection, collectionGroup, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { useCallback, useEffect } from 'react';
import { useFirestore, useStorage, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

export function useIspLocationClinical({ state, derived, loaders, selection, toast, user, firestore, storage, intakeIdFromQuery, memberIdFromQuery }: { state: IspState; derived: ReturnType<typeof useIspDerived>; loaders: ReturnType<typeof useIspDataLoaders>; selection: ReturnType<typeof useIspMemberSelection>; toast: ReturnType<typeof useToast>['toast']; user: ReturnType<typeof useUser>['user']; firestore: ReturnType<typeof useFirestore>; storage: ReturnType<typeof useStorage>; intakeIdFromQuery: string; memberIdFromQuery: string }) {
  const { setSelectedClientId, didAutoLoadMembersRef, setLastFirestoreSyncLabel, setLastCaspioRefreshLabel, autoStaleSyncInFlightRef, isSyncingMembersCache, isLoadingMembers, formWorkInProgressRef, syncMembersCacheFromCaspioRef, selectedClientId, ispLocationUpdating, setIspLocationUpdating, setConfirmedIspLocation, assessorType, setRefreshingSwRnContacts, socialWorkerEmail, setSocialWorkerName, setSocialWorkerEmail, setConfirmedSw, rnOptions, setRnUid, setConfirmedRn, setApplicationClinicalFiles, setApplicationClinicalSourceLabel, resolvedPreview, setLoadingApplicationClinical, swPortalSupportFiles, applicationClinicalFiles, pullingApplicationClinical, setPullingApplicationClinical, medListAttachment, setMedListAttachment, socialWorkerName, setSwPortalSupportFiles, setConfirmedClinicalUploads, clinicalUploadFiles, clinicalUploadLabel, clinicalUploading, setClinicalUploadFiles, setClinicalUploading, setClinicalUploadProgress, setClinicalUploadLabel, setDeletingClinicalFileId, completedPdfImportDone, completedPdfFileName, setCompletedPdfImportDone, setCompletedPdfFileName, setCompletedPdfParseProgress, setFormPreviewVerified } = state;
  const { refreshAssignmentActivity, selectedMember, getIdToken, assignedRn } = derived;
  const { loadIntakeForMember, fetchMembers, loadCaspioFieldPreview } = loaders;
  const { selectedMemberId } = selection;

  useEffect(() => {
    if (!memberIdFromQuery || intakeIdFromQuery) return;
    setSelectedClientId(memberIdFromQuery);
    void loadIntakeForMember(memberIdFromQuery);
    void refreshAssignmentActivity(memberIdFromQuery);
    void fetchMembers({ clientId2: memberIdFromQuery, source: 'cache', skipStaleCheck: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deep-link bootstrap once per query memberId
  }, [memberIdFromQuery, intakeIdFromQuery, firestore, loadIntakeForMember]);

  // Autoload Firestore members + last Caspio refresh date so RN Visit Needed is ready without a click.
  useEffect(() => {
    if (didAutoLoadMembersRef.current) return;
    if (memberIdFromQuery) return; // deep-link path loads its own member
    didAutoLoadMembersRef.current = true;
    void (async () => {
      const cacheSyncAt = await readMembersCacheLastSyncAt();
      const cacheLabel = formatMembersCacheSyncLabel(cacheSyncAt);
      if (cacheLabel) {
        setLastFirestoreSyncLabel(cacheLabel);
        setLastCaspioRefreshLabel(cacheLabel);
      }
      await fetchMembers({ source: 'cache', skipStaleCheck: true, quiet: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot page open autoload
  }, [memberIdFromQuery]);

  // Chrome often restores this page from bfcache with a stale in-memory member list.
  // Re-check cache age on restore / long background — but never interrupt in-progress form work.
  useEffect(() => {
    const maybeRefreshStaleList = () => {
      if (autoStaleSyncInFlightRef.current || isSyncingMembersCache || isLoadingMembers) return;
      if (formWorkInProgressRef.current) return;
      void (async () => {
        const { stale } = await isMembersCacheStale();
        if (!stale) return;
        autoStaleSyncInFlightRef.current = true;
        try {
          toast({
            title: 'Members cache is stale',
            description: 'Tab restored with old data — refreshing Kaiser members from Caspio…',
          });
          await syncMembersCacheFromCaspioRef.current();
        } finally {
          autoStaleSyncInFlightRef.current = false;
        }
      })();
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) maybeRefreshStaleList();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') maybeRefreshStaleList();
    };

    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isLoadingMembers, isSyncingMembersCache, toast]);

  const syncIspLocationFromRcfe = async (options?: { quiet?: boolean }) => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return false;
    }
    if (ispLocationUpdating) return false;
    setIspLocationUpdating(true);
    setConfirmedIspLocation(false);
    try {
      const idToken = await getIdToken();
      const response = await fetch('/api/alft/isp-location/sync-from-rcfe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, memberId }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.ok) {
        throw new Error(String(body?.error || 'Failed to update Caspio ISP location'));
      }
      await loadCaspioFieldPreview(memberId, member);
      if (!options?.quiet) {
        toast({
          title: 'Caspio updated',
          description: 'ISP location refreshed from RCFE. Confirm it looks correct below.',
          className: 'bg-green-100 text-green-900 border-green-200',
        });
      }
      return true;
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not update Caspio',
        description: String(error?.message || error),
      });
      return false;
    } finally {
      setIspLocationUpdating(false);
    }
  };

  const acceptRcfeAsDefaultIspLocation = async () => {
    const synced = await syncIspLocationFromRcfe({ quiet: true });
    if (!synced) return;
    setConfirmedIspLocation(true);
    toast({
      title: 'RCFE accepted as default',
      description:
        'ISP location set from RCFE and ISP confirm date set to today in Caspio. You can continue to clinical uploads.',
      className: 'bg-green-100 text-green-900 border-green-200',
    });
  };

  const refreshIspLocationFromCaspio = async () => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    setConfirmedIspLocation(false);
    await loadCaspioFieldPreview(memberId, member, {
      preferLive: true,
      assessorTypeOverride: assessorType,
    });
    toast({
      title: 'Refreshed',
      description: 'ISP location reloaded from Caspio.',
      className: 'bg-green-100 text-green-900 border-green-200',
    });
  };

  const refreshSwRnContactsFromCaspio = async () => {
    const memberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    setRefreshingSwRnContacts(true);
    try {
      const idToken = await getIdToken();
      const prevSwEmail = clean(socialWorkerEmail).toLowerCase();
      const prevRnEmail = clean(assignedRn?.email).toLowerCase();

      const res = await fetch('/api/alft/refresh-sw-contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ memberId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || 'Failed to refresh SW/RN contacts'));
      }

      const update = Array.isArray(data.updates) ? data.updates[0] : null;
      const nextSwEmail = clean(update?.newSwEmail).toLowerCase();
      const nextSwName = clean(update?.newSwName);
      const nextRnEmail = clean(update?.newRnEmail).toLowerCase();
      const nextRnName = clean(update?.newRnName);

      if (nextSwName) setSocialWorkerName(nextSwName);
      if (nextSwEmail) {
        setSocialWorkerEmail(nextSwEmail);
        if (prevSwEmail && nextSwEmail !== prevSwEmail) {
          setConfirmedSw(false);
        }
      }

      if (nextRnEmail) {
        const match =
          rnOptions.find((r) => clean(r.email).toLowerCase() === nextRnEmail) || null;
        if (match) {
          setRnUid(match.uid);
          if (prevRnEmail && nextRnEmail !== prevRnEmail) {
            setConfirmedRn(false);
          }
        }
      }

      // Also refresh live Caspio field preview so assessor / checklist stay in sync.
      await loadCaspioFieldPreview(memberId, selectedMember, {
        preferLive: true,
        assessorTypeOverride: assessorType,
      });

      const swChanged = Boolean(update?.swEmailChanged);
      const rnChanged = Boolean(update?.rnEmailChanged);
      toast({
        title: swChanged || rnChanged ? 'SW/RN email updated from Caspio' : 'SW/RN contacts checked',
        description: swChanged
          ? `SW: ${update?.previousSwEmail || '—'} → ${nextSwEmail}${
              rnChanged ? ` · RN: ${update?.previousRnEmail || '—'} → ${nextRnEmail}` : ''
            }${nextSwName ? ` · ${nextSwName}` : ''}`
          : rnChanged
            ? `RN: ${update?.previousRnEmail || '—'} → ${nextRnEmail}${
                nextRnName ? ` · ${nextRnName}` : ''
              }`
            : String(data.message || 'Emails already match Caspio.'),
        className:
          swChanged || rnChanged
            ? 'bg-blue-50 text-blue-950 border-blue-200'
            : 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not refresh SW/RN from Caspio',
        description: String(e?.message || e),
      });
    } finally {
      setRefreshingSwRnContacts(false);
    }
  };

  const loadApplicationClinicalDocs = useCallback(
    async (memberOverride?: KaiserMember | null, existingSupport?: SwPortalSupportFile[]) => {
      const member = memberOverride || selectedMember;
      if (!firestore || !member) {
        setApplicationClinicalFiles([]);
        setApplicationClinicalSourceLabel('');
        return;
      }
      const memberId = clientIdOf(member);
      const mrn = clean(member.memberMrn) || clean(resolvedPreview.p1_mrn);
      const supportFiles = existingSupport || [];

      setLoadingApplicationClinical(true);
      try {
        type AppCandidate = { id: string; data: Record<string, unknown>; updatedMs: number };
        const byKey = new Map<string, AppCandidate>();
        const addSnap = (snap: Awaited<ReturnType<typeof getDocs>> | Awaited<ReturnType<typeof getDoc>>) => {
          const docs =
            'docs' in snap
              ? snap.docs
              : snap.exists()
                ? [snap]
                : [];
          docs.forEach((d: any) => {
            const data = (d.data?.() || {}) as Record<string, unknown>;
            const updatedMs =
              Number((data as any)?.lastUpdated?.toMillis?.()) ||
              Number((data as any)?.updatedAt?.toMillis?.()) ||
              Number(Date.parse(String((data as any)?.lastUpdatedIso || (data as any)?.updatedAtIso || ''))) ||
              0;
            const prev = byKey.get(d.id);
            if (!prev || updatedMs >= prev.updatedMs) {
              byKey.set(d.id, { id: d.id, data, updatedMs });
            }
          });
        };

        // Direct doc id often matches Client_ID2 for apps created in this tracker.
        if (memberId) {
          try {
            addSnap(await getDoc(doc(firestore, 'applications', memberId)));
          } catch {
            /* ignore */
          }
        }

        if (mrn) {
          try {
            addSnap(
              await getDocs(
                query(collection(firestore, 'applications'), where('memberMrn', '==', mrn), limit(25))
              )
            );
          } catch {
            /* ignore */
          }
          try {
            addSnap(
              await getDocs(
                query(collectionGroup(firestore, 'applications'), where('memberMrn', '==', mrn), limit(25))
              )
            );
          } catch {
            /* collection group index may be missing — admin apps query above is enough */
          }
        }

        if (memberId) {
          for (const field of ['clientId2', 'caspioMatchedClientId2']) {
            try {
              addSnap(
                await getDocs(
                  query(collection(firestore, 'applications'), where(field, '==', memberId), limit(10))
                )
              );
            } catch {
              /* field may not be indexed — skip */
            }
          }
        }

        const apps = Array.from(byKey.values()).sort((a, b) => b.updatedMs - a.updatedMs);
        let bestFiles: ApplicationClinicalFile[] = [];
        let sourceLabel = '';
        for (const app of apps) {
          const files = extractApplicationClinicalFiles(app.id, (app.data as any)?.forms, supportFiles);
          if (!files.length) continue;
          // Prefer newest application that has Medicine List / 602 uploads.
          bestFiles = files;
          const name =
            `${clean((app.data as any)?.memberFirstName)} ${clean((app.data as any)?.memberLastName)}`.trim() ||
            clean((app.data as any)?.memberName) ||
            app.id;
          sourceLabel = `Application ${app.id}${name ? ` · ${name}` : ''}`;
          break;
        }

        setApplicationClinicalFiles(bestFiles);
        setApplicationClinicalSourceLabel(bestFiles.length ? sourceLabel : '');
      } catch (error) {
        console.warn('Application clinical lookup failed:', error);
        setApplicationClinicalFiles([]);
        setApplicationClinicalSourceLabel('');
      } finally {
        setLoadingApplicationClinical(false);
      }
    },
    [firestore, resolvedPreview.p1_mrn, selectedMember]
  );

  // After Caspio/assignment load settles, offer Medicine List + 602 from the member's application portal if present.
  useEffect(() => {
    if (!selectedMemberId || !firestore || !selectedMember) return;
    const timer = window.setTimeout(() => {
      void loadApplicationClinicalDocs(selectedMember, swPortalSupportFiles);
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedMemberId,
    firestore,
    selectedMember?.memberMrn,
    resolvedPreview.p1_mrn,
    swPortalSupportFiles.length,
    loadApplicationClinicalDocs,
  ]);

  const pullApplicationClinicalFilesIntoSwPortal = async () => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId || !firestore || !storage) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    const toPull = applicationClinicalFiles.filter((f) => !f.alreadyPulled);
    if (!toPull.length) {
      toast({
        title: 'Nothing to pull',
        description: 'Medicine List / 602 from the application are already on the SW portal, or none were found.',
      });
      return;
    }
    if (pullingApplicationClinical) return;

    setPullingApplicationClinical(true);
    try {
      const uploadedSupportFiles: Array<Record<string, unknown>> = [];
      let medListForForm: AlftMedListAttachment | null = null;

      for (const file of toPull) {
        let downloadURL = clean(file.downloadURL);
        if (!downloadURL && file.filePath) {
          try {
            downloadURL = await getDownloadURL(ref(storage, file.filePath));
          } catch (err: any) {
            console.warn('Could not resolve application file URL:', file.filePath, err);
            toast({
              variant: 'destructive',
              title: `Could not open ${file.label}`,
              description: String(err?.message || 'Storage path not readable'),
            });
            continue;
          }
        }
        if (!downloadURL) continue;

        const entry = {
          id: `app_${file.applicationId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          label: file.label,
          fileName: file.fileName,
          downloadURL,
          storagePath: file.filePath || null,
          source: 'application_portal',
          sourceApplicationId: file.applicationId,
          sourceFormName: file.formName,
          uploadedAtIso: new Date().toISOString(),
          uploadedByName: clean(user?.displayName) || null,
          uploadedByEmail: clean(user?.email) || null,
        };
        uploadedSupportFiles.push(entry);

        if (file.label === 'Medicine List' && !medListForForm) {
          medListForForm = {
            id: entry.id,
            fileName: file.fileName,
            downloadURL,
            storagePath: file.filePath || undefined,
            uploadedAtIso: entry.uploadedAtIso,
            uploadedByName: entry.uploadedByName,
            uploadedByEmail: entry.uploadedByEmail,
          };
        }
      }

      if (!uploadedSupportFiles.length) {
        toast({
          variant: 'destructive',
          title: 'Pull failed',
          description: 'Could not resolve download links for application clinical files.',
        });
        return;
      }

      const assignmentPayload: Record<string, unknown> = {
        memberId,
        swPortalSupportFiles: arrayUnion(...(uploadedSupportFiles as any[])),
        updatedAt: serverTimestamp(),
      };
      if (medListForForm && !medListAttachment) {
        assignmentPayload.medListAttachment = medListForForm;
        setMedListAttachment(medListForForm);
      }

      await setDoc(doc(firestore, 'alft_assignments', memberId), assignmentPayload, { merge: true });

      try {
        const idToken = await getIdToken();
        if (idToken) {
          await fetch('/api/alft/clinical-files-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              idToken,
              memberId,
              swEmail: socialWorkerEmail || undefined,
              swName: socialWorkerName || undefined,
              files: uploadedSupportFiles.map((f) => ({
                fileName: f.fileName,
                label: f.label,
              })),
            }),
          });
        }
      } catch (notifyError) {
        console.warn('Clinical file notify error:', notifyError);
      }

      const assignmentSnap = await getDoc(doc(firestore, 'alft_assignments', memberId)).catch(() => null);
      const assignment = assignmentSnap?.exists() ? (assignmentSnap.data() as any) : null;
      const nextFiles = assignment ? parseSwPortalSupportFiles(assignment.swPortalSupportFiles) : [];
      if (nextFiles.length) setSwPortalSupportFiles(nextFiles);
      setConfirmedClinicalUploads(true);
      setApplicationClinicalFiles((prev) =>
        prev.map((f) => ({
          ...f,
          alreadyPulled: true,
        }))
      );

      toast({
        title: 'Pulled from application portal',
        description: `${uploadedSupportFiles.length} file(s) (Medicine List / 602) added to the SW portal.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Pull failed',
        description: String(error?.message || error),
      });
    } finally {
      setPullingApplicationClinical(false);
    }
  };

  const uploadMemberClinicalFiles = async (filesOverride?: File[], labelOverride?: string) => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    const filesToUpload = filesOverride?.length ? filesOverride : clinicalUploadFiles;
    const sharedLabel = labelOverride ?? clinicalUploadLabel;
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return false;
    }
    if (!firestore || !storage) {
      toast({ variant: 'destructive', title: 'Storage unavailable', description: 'Sign in and try again.' });
      return false;
    }
    if (!filesToUpload.length) {
      toast({
        variant: 'destructive',
        title: 'Select files',
        description: 'Choose one or more clinical files to upload (e.g., 602, facesheet).',
      });
      return false;
    }
    if (clinicalUploading) return false;

    setClinicalUploadFiles(filesToUpload);
    setClinicalUploading(true);
    setClinicalUploadProgress(0);
    try {
      const uploadedSupportFiles: Array<Record<string, unknown>> = [];
      const totalFiles = filesToUpload.length;
      for (let index = 0; index < filesToUpload.length; index += 1) {
        const file = filesToUpload[index];
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const safeName = file.name.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_').slice(0, 160);
        const storagePath = `admin_uploads/alft-sw-portal-support/${memberId}/${ts}_${safeName}`;
        const storageRef = ref(storage, storagePath);
        const fileLabel = inferClinicalFileLabel(file.name, sharedLabel);

        const uploaded = await new Promise<{ downloadURL: string }>((resolve, reject) => {
          const contentType =
            String(file.type || '').trim() || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
          const task = uploadBytesResumable(
            storageRef,
            file,
            contentType
              ? {
                  contentType,
                  customMetadata: {
                    label: fileLabel || '',
                    originalFileName: file.name.slice(0, 180),
                  },
                }
              : undefined
          );
          task.on(
            'state_changed',
            (snap) => {
              const pct = snap.totalBytes > 0 ? (snap.bytesTransferred / snap.totalBytes) * 100 : 0;
              const overall = ((index + pct / 100) / totalFiles) * 100;
              setClinicalUploadProgress(Math.max(1, Math.min(99, Math.round(overall))));
            },
            (err) => reject(err),
            async () => {
              const downloadURL = await getDownloadURL(task.snapshot.ref);
              resolve({ downloadURL });
            }
          );
        });

        uploadedSupportFiles.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          label: fileLabel || null,
          fileName: file.name,
          downloadURL: uploaded.downloadURL,
          storagePath,
          uploadedAtIso: new Date().toISOString(),
          uploadedByName: clean(user?.displayName) || null,
          uploadedByEmail: clean(user?.email) || null,
        });
      }

      await setDoc(
        doc(firestore, 'alft_assignments', memberId),
        {
          memberId,
          swPortalSupportFiles: arrayUnion(...(uploadedSupportFiles as any[])),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      try {
        const idToken = await getIdToken();
        if (idToken) {
          const notifyRes = await fetch('/api/alft/clinical-files-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              idToken,
              memberId,
              swEmail: socialWorkerEmail || undefined,
              swName: socialWorkerName || undefined,
              files: uploadedSupportFiles.map((file) => ({
                fileName: file.fileName,
                label: file.label,
              })),
            }),
          });
          const notifyBody = await notifyRes.json().catch(() => ({}));
          if (!notifyRes.ok || !notifyBody?.success) {
            console.warn('Clinical file notify failed:', notifyBody?.error || notifyRes.status);
          }
        }
      } catch (notifyError) {
        console.warn('Clinical file notify error:', notifyError);
      }

      const assignmentSnap = await getDoc(doc(firestore, 'alft_assignments', memberId)).catch(() => null);
      const assignment = assignmentSnap?.exists() ? (assignmentSnap.data() as any) : null;
      const nextFiles = assignment ? parseSwPortalSupportFiles(assignment.swPortalSupportFiles) : [];
      if (nextFiles.length) setSwPortalSupportFiles(nextFiles);

      setConfirmedClinicalUploads(true);
      toast({
        title: uploadedSupportFiles.length > 1 ? 'Clinical files uploaded' : 'Clinical file uploaded',
        description: 'Uploaded to the SW portal and logged. SW was notified when an email is on file.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      setClinicalUploadFiles([]);
      setClinicalUploadLabel('');
      return true;
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Upload failed',
        description: String(error?.message || error),
      });
      return false;
    } finally {
      setClinicalUploading(false);
      setClinicalUploadProgress(0);
    }
  };

  const deleteSwPortalClinicalFile = async (file: SwPortalSupportFile) => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId || !firestore) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (!(await appConfirm(`Delete clinical file “${file.label || file.fileName || 'file'}”?`))) return;
    setDeletingClinicalFileId(file.id);
    try {
      if (storage && file.storagePath) {
        try {
          await deleteObject(ref(storage, file.storagePath));
        } catch (storageError: any) {
          // Still remove Firestore entry if the storage object is already gone.
          const code = String(storageError?.code || '');
          if (code !== 'storage/object-not-found') {
            console.warn('Clinical file storage delete:', storageError);
          }
        }
      }
      const assignmentRef = doc(firestore, 'alft_assignments', memberId);
      const snap = await getDoc(assignmentRef);
      const existing = snap.exists() ? parseSwPortalSupportFiles((snap.data() as any)?.swPortalSupportFiles) : [];
      const nextRaw = existing
        .filter((entry) => {
          if (file.id && entry.id && entry.id === file.id) return false;
          if (file.downloadURL && entry.downloadURL === file.downloadURL) return false;
          if (file.storagePath && entry.storagePath && entry.storagePath === file.storagePath) return false;
          return true;
        })
        .map((entry) => entry.raw);
      await setDoc(
        assignmentRef,
        {
          memberId,
          swPortalSupportFiles: nextRaw,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSwPortalSupportFiles(parseSwPortalSupportFiles(nextRaw));
      toast({
        title: 'Clinical file deleted',
        description: file.label || file.fileName || 'Removed from SW portal uploads.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not delete clinical file',
        description: String(error?.message || error),
      });
    } finally {
      setDeletingClinicalFileId('');
    }
  };

  const clearCompletedAlftPdfImport = async () => {
    if (!completedPdfImportDone && !completedPdfFileName) return;
    if (
      !await appConfirm(
        'Remove the completed ALFT PDF import? Prefill will unlock again (form answers stay until you Prefill or re-upload).'
      )
    ) {
      return;
    }
    setCompletedPdfImportDone(false);
    setCompletedPdfFileName('');
    setCompletedPdfParseProgress('');
    setFormPreviewVerified(false);
    toast({
      title: 'Completed PDF import cleared',
      description: 'You can Prefill from Caspio or upload another completed ALFT PDF.',
    });
  };

  return {
    syncIspLocationFromRcfe,
    acceptRcfeAsDefaultIspLocation,
    refreshIspLocationFromCaspio,
    refreshSwRnContactsFromCaspio,
    loadApplicationClinicalDocs,
    pullApplicationClinicalFilesIntoSwPortal,
    uploadMemberClinicalFiles,
    deleteSwPortalClinicalFile,
    clearCompletedAlftPdfImport,
  };
}
