# Handoff — CalAIM Application Tracker

**Date:** 2026-12-18  
**Branch:** `main`  
**HEAD:** see `git log -1` (site-review work complete and pushed; newest entries are under "Changes 2026-12-18" / "2026-12-17" below)  
**Dev server:** `npm run dev` → typically `http://localhost:3000`  
**Deeper reference:** `ARCHITECTURE.md`, `RUNBOOK.md`, `PROJECT_LOG.md`

### New-chat priority (2026-12-18)
Site review (security, maintainability, dependencies, performance/UX) is done and pushed, plus PHI-safe logger, API route lockdown (36 routes) and `email/send` fix. Next, in order:
1. **Spot-check after deploy (no test accounts were available):** a social worker opens SW portal roster/queue; an ILS contact opens ILS report editor. "Admin privileges required" / "Staff, RN, or social worker access required" means a route guard needs loosening (see 2026-12-18 route-audit entry).
2. **Error monitoring + alerts:** Google Cloud Error Reporting and/or Sentry; set `TEAMS_WEBHOOK_URL` GitHub secret (CI failure alerts currently go nowhere).
3. **Turnstile CAPTCHA** on `/api/eligibility-check` (needs a Cloudflare site key).
4. **Firestore rules tests** (emulator) — family isolation + staff roles.
5. **Shared-secret check on `caspio-note-webhook`** before un-suspending it (`SUSPEND_CASPIO_NOTE_WEBHOOKS` in the route).
6. **Owner tasks:** restrict the Google Maps browser key to connectcalaim.com referrers; run `firebase login --reauth` (CLI creds expired).
7. **Big projects:** major upgrades (Firebase 13, Zod 4, Next 16) to clear 9 high npm advisories; replace ~3,700 `as any`.
   - **Page splits DONE (2026-12-18, all pushed; details in "Changes 2026-12-18" below):** MIF consolidator (6.1k → 2.2k lines), T2038 claim audit (4.6k → 2.5k), Create Application (5.5k → 0.9k), ISP Workflow (5.8k → 1.3k), ISP Tracker (4.3k → 1.6k), ALFT Tracker (4.3k → 1.2k), SW Visit Verification (3.5k → 2.0k). What remains in those pages is mostly JSX. Further reduction means extracting JSX into components (different kind of change). Other big pages if wanted: `staff-management` (3.1k), `pathway` (2.9k), `sw-claims`/others (run `scripts/refactor/outline-component.mjs`).
   - **Reusable refactor scripts** in `scripts/refactor/` (run from repo root, need repo `node_modules/typescript`): `outline-component.mjs <page.tsx> [minLines]` (statement index map), `move-module.mjs <page> <helpersBaseName> <from> <to>` (move module-level types/helpers to a helpers file), `split-component.mjs <cfg.json>` (state hook + contiguous logic-block hooks; config: `component`, `stateHook`, `baseTypes`, `hooks[{hookName,file,objName,from,to}]`, optional `moves`, `stateHook.existing`), `prune-lint.ps1 -Dir <src/...>` (removes lint-flagged unused names). Then tsc → lint → tests → browser check → handoff entry → commit → push (approval card). Untracked scripts need the approval card too.
8. **Removed 2026-12-18:** Health Net ERA parser (code, function, rules, docs). Owner: `firebase functions:delete parseEraPdfFromStorage --region us-central1 --project studio-2881432245-f1d94` (done), `era_parser_cache` Firestore collection deleted; **still to do:** `gcloud auth login` then `gsutil -m rm -r gs://studio-2881432245-f1d94.firebasestorage.app/era_parser_uploads`, and deploy `storage.rules`.
9. **Spot-checks owed after the splits (need real data/login, writes or sends):** see each split's "Not exercised" list below (create skeleton + single-auth PDF parse; ISP invite + packet download; ALFT approve/resend; SW visit full flow as a social worker; MIF upload + Re-check Caspio; claim-audit refresh/submit).
Conventions: PowerShell needs `-LiteralPath` for `[applicationId]` paths; pushes to `main` need the approval card; verify builds with `NEXT_DIST_DIR=.next-verify`.

### Older priorities (2026-11-20)
1. **Deploy** latest T2038 claim audit (Firestore snapshot on open + **Refresh from Caspio** / per-member refresh; Health Net skipped on MRN mismatch card).
2. **Staff retest on production** (login required): Kaiser cover sheet download (Paula Davis) + See Files → CS Summary / Waivers.
3. **Done (staff):** Caspio push mappings locked as **Draft3** (placement agency fields). Spot-check one CS Summary push.
4. (Obsolete — ERA parser was removed 2026-12-18.)
5. Do **not** use SFTP To Go / AWS for this app — files are Firebase Storage; documented backups are Firestore → GCS.

---

## Changes 2026-12-29

- **Authorized Kaiser applications grey out Generate Kaiser Referral Form.** On the application Quick actions, **5. Generate Kaiser Referral Form (Pre-Filled)** stays grey when authorization is already received: the member was authorized at intake, CalAIM Status is Authorized, or Kaiser Status is T2038 received or a later active status. A later authorization or extension request uses the standalone Kaiser Referral Generator. The button stays available while authorization is still needed, once CalAIM Status and Kaiser Status are filled. Files: `src/lib/kaiser-referral-generator-ready.ts`, `kaiser-referral-generator-ready.test.ts`, `KaiserReferralQuickAction.tsx`, `handoff.md`. Verified: gate unit test; the assigned Jason Bloome application with CalAIM Authorized and Kaiser Status T2038 Received, doc collection shows the grey disabled step 5 and the note to use the Kaiser Referral Generator for a later authorization or extension request; Ilene Savage (authorization still needed, T2038 Requested, CalAIM Pending) still shows the solid blue step 5; Michelle Becerra (authorization still needed, statuses missing) still shows the grey disabled step 5 with the status-required note. The Generate button was not clicked. Commit: not committed.

- **SNF Diversion CS Summary references Page 2, and every diversion application now requires a care-professional change-in-condition form.** The Spanish and Vietnamese CS Summary printables now give each list child a key, which clears the console error on the Spanish package. The CS Summary SNF Diversion section on the live form and the English, Spanish, and Vietnamese printables points to Program Information Page 2 for the full eligibility requirements. Every SNF Diversion application requires **Change in Condition Documentation**: a printable form that a care professional, such as the primary physician or hospice nurse, completes and signs. Family members and RCFE administrators cannot complete it. The form is in the English, Spanish, and Vietnamese application packages, on the printable-forms page, and on the member pathway, review, confirm, admin requirements, missing documents, progress tracker, introductory email, file naming, and document reminders. Files: `src/lib/change-in-condition-form.ts`, `src/components/forms/PrintableChangeInConditionForm.tsx`, `src/app/forms/change-in-condition/printable/page.tsx`, `SnfDiversionEligibilityReference.tsx`, `Step3.tsx`, `Step5.tsx`, `src/app/info/details/page.tsx`, CS Summary and program-information printables, `PrintableFullPackage.tsx`, `PrintableFullPackageSpanish.tsx`, `PrintableFullPackageVietnamese.tsx`, `PrintableCsSummaryFormSpanish.tsx`, `PrintableCsSummaryFormVietnamese.tsx`, pathway and admin requirement lists, `confirm-cs-summary`, `send-introductory-email`, `document-reminders.ts`, `handoff.md`. Verified: `tsc` for the app and functions; Spanish, Vietnamese, and English full packages show the Page 2 reference and the care-professional form, and the Spanish package reload no longer logs the key warning; `/info/details#snf-diversion-eligibility` shows the new form rule; the printable form and the printable-forms list include it; admin CS Summary steps 3 and 5 on Arthur Klein show the Page 2 link and the form note; the admin application shows the Change in Condition Documentation card and blank-form link. The member pathway page was not opened because the current session is an admin account. Nothing was saved or uploaded. Commit: not committed.

- **SNF Diversion eligibility uses the stricter state criteria.** Program Information Page 2 now lists SNF Diversion eligibility requirements, including IHSS exhaustion for home or subsidized housing, a documented change in circumstance for current RCFE/ARF residents, care-team medical documentation of the 90-day SNF risk, and the rule that a hospital or short-term SNF rehab stay does not by itself qualify as diversion. The same criteria appear on the CS Summary pathway step, the Reason for SNF Diversion notes, and the English, Spanish, and Vietnamese program-information and CS Summary printables. Files: `src/app/info/details/page.tsx`, `src/app/info/components/PrintableProgramInfo.tsx`, `src/app/forms/cs-summary-form/snf-diversion-criteria.ts`, `src/app/forms/cs-summary-form/components/SnfDiversionCriteriaNotice.tsx`, `Step3.tsx`, `Step5.tsx`, `src/app/forms/cs-summary-form/printable/PrintableCsSummaryFormContent.tsx`, `src/components/forms/PrintableProgramInfoForm.tsx`, `PrintableProgramInfoFormSpanish.tsx`, `PrintableProgramInfoFormVietnamese.tsx`, `PrintableCsSummaryForm.tsx`, `PrintableCsSummaryFormSpanish.tsx`, `PrintableCsSummaryFormVietnamese.tsx`. Verified: `tsc`; `/info/details` and `/info/printable` show the SNF Diversion eligibility section; admin CS Summary step 3 shows the criteria; step 5 on a diversion application already in assisted living shows the criteria, the assisted-living note, and the Reason for SNF Diversion field. Nothing was saved. Commit: not committed.

## Changes 2026-12-28

- **User-facing Health Net copy removed.** Connections no longer works with Health Net, so public pages, the CS Summary application, and member printables now describe Kaiser only. Removed: Health Net from plans we work with; applying for Health Net when assigned to Molina; expedited disenrollment from Molina; virtual Health Net ISP; Health Net tier determined by Connections; Health Net 5–7 business day turnaround; and the Health Net choice on the CS Summary form and printables. FAQ, eligibility check, contact, homepage, and site description were updated the same way. The CS Summary schema still accepts a saved Health Net value so existing applications keep loading. Admin Health Net tools, staff workflows, and Caspio fields were left in place. Files: `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/contact/page.tsx`, `src/app/faq/page.tsx`, `src/app/eligibility-check/page.tsx`, `src/app/info/details/page.tsx`, `src/app/info/eligibility/page.tsx`, `src/app/info/components/PrintableProgramInfo.tsx`, `src/app/forms/cs-summary-form/components/Step1.tsx`, `Step3.tsx`, `Step5.tsx`, `src/app/forms/cs-summary-form/printable/PrintableCsSummaryFormContent.tsx`, `src/app/forms/printable-package/page.tsx`, `src/app/forms/waivers/printable/PrintableWaiversContent.tsx`, `src/app/forms/declaration-of-eligibility/printable/PrintableDeclarationOfEligibilityContent.tsx`, and the English/Spanish/Vietnamese printable form components under `src/components/forms/`. Verified: `tsc`; homepage, `/info/details`, `/info/eligibility`, `/info/printable`, `/faq`, `/contact`, `/eligibility-check`, CS Summary printable, waivers printable, glossary printable, and Spanish and Vietnamese full packages show Kaiser-only plan text and no Health Net, Molina, virtual ISP, Connections tier, or Health Net turnaround. The live CS Summary step 3 form redirected to login because the browser session was signed out, so the radio options were confirmed in `Step3.tsx` and on the printable form. Commit: `d9810c58`.

- **Push to Caspio warning after Kaiser referral send.** On a Kaiser application, **6. Push to Caspio** shows an amber warning triangle and the note **Referral form generated and sent to Kaiser. Push to Caspio to record the T2038 requested date.** when the referral form has been generated, sent to Kaiser, and the member is not yet pushed. The warning is hidden after the Caspio push, and it does not appear when the form has only been generated or only the send is missing. Files: `PushToCaspioDialog.tsx`, `kaiser-t2038-requested-date.ts`, `kaiser-t2038-requested-date.test.ts`. Verified: `tsc`; unit test for the warning condition; Peter Quintus, Jean Barron, Soledad Cruz, and Laura Boragno (sent and already pushed) show no warning on **6. Push CS Summary updates**; Michelle Becerra (not pushed, referral not sent) shows no warning on **6. Push to Caspio**. No current application is generated, sent, and still not pushed, so the warning itself was not seen on a live record. Push was not clicked. Commit: `9a86098b`.

- **Kaiser referral Quick action: outline style after the form is generated.** Once **5. Generate Kaiser Referral Form (Pre-Filled)** has been generated, the button uses the same outline Quick action style as the other steps, with the green front check. It stays solid blue only while it is ready and not yet generated. File: `KaiserReferralQuickAction.tsx`. Verified: Peter Quintus (generated) shows outline **5. Generate Kaiser Referral Form (Pre-Filled)** matching **6. Push CS Summary updates**; Ilene Savage (ready, not generated) still shows the solid blue button; Michelle Becerra (statuses missing) still shows the grey disabled button. The button was not clicked. Commit: `9a86098b`.

- **Kaiser Quick actions: Generate Kaiser Referral Form is step 5, before Push to Caspio.** On Kaiser applications, **5. Generate Kaiser Referral Form (Pre-Filled)** now sits before **6. Push to Caspio**, so the authorization request can be sent first and the send date can go to Caspio as `Kaiser_T2038_Requested` (MM/DD/YYYY). The generator no longer waits for the Caspio push; it stays grey until CalAIM Status and Kaiser Status are filled, and staff may stay Unassigned. A first Kaiser authorization-needed push waits until the referral is sent. Authorized-at-intake members, skeleton drafts, and members already pushed can still push. Later **Push CS Summary updates** writes the date when the referral has been sent. Email ILS / claims / primary contact stay 7 / 8 / 9. Email reminders is **10** on Kaiser and **9** otherwise. Health Net keeps Push as step 5. Files: `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `kaiser-referral-generator-ready.ts`, `kaiser-referral-generator-ready.test.ts`, `caspio-push-readiness.ts`, `caspio-push-readiness.test.ts`, `PushToCaspioDialog.tsx`, `EmailRemindersQuickAction.tsx`, `kaiser-t2038-requested-date.ts`, `kaiser-t2038-requested-date.test.ts`, `api/admin/caspio/push-cs-summary/route.ts`. Verified: `tsc`; generator, readiness, and T2038 date unit tests; Peter Quintus and Jean Barron (already pushed, referral sent) show blue **5. Generate Kaiser Referral Form (Pre-Filled)** above **6. Push CS Summary updates**; Tonja Lindo (not pushed, authorization already received) shows blue step 5 above enabled **6. Push to Caspio**; Michelle Becerra and Anthony Brown (not pushed, authorization needed, referral pending) show grey step 5 above disabled **6. Push to Caspio**, with the required list including **Kaiser authorization request sent**; Ronnie Hernandez (pushed, referral pending) still has enabled **6. Push CS Summary updates**; Floyd Cooper (Health Net) still shows **5. Push to Caspio** and **9. Email reminders**. Generate, View PDF, Push to Caspio, and Send to Kaiser were not clicked. Commit: `9a86098b`.

- **Kaiser referral send: referrer and primary contact checkboxes.** The Kaiser Pre-Email Send Template lists the application referrer and primary contact as checked boxes, with each person’s name and email. Checked contacts are emailed when the authorization request is sent. Staff can uncheck either contact. If both share one email, the notice is sent once when either box stays checked. Files: `PrintableKaiserReferralForm.tsx`, `kaiser-referral-family-notice.ts`, `kaiser-referral-family-notice.test.ts`, `api/forms/kaiser-referral/notice-contacts/route.ts`, `api/forms/kaiser-referral/send-intake/route.ts`. Verified: `tsc`; family-notice unit test; Peter Quintus send template shows both boxes checked for Sarah Khodorkovsky, and unchecking Primary contact leaves Application referrer checked. Send to Kaiser Intake was not clicked. Commit: `0eae289e`.

- **Staff step check includes Unassigned; ALF referral address prefills from current location.** Step 2 shows the green front check when a staff member is assigned, and also when staff chose **Unassigned** for a pending authorization. For Assisted Living / Board and Care, the Kaiser referral form prefills the current-location street address instead of a state-only value such as **CA**. Step 1 shows that address and requires staff to confirm it before the PDF. Files: `AssignedStaffQuickAction.tsx`, `kaiser-referral-addresses.ts`, `kaiser-referral-addresses.test.ts`, `forms/kaiser-referral/printable/page.tsx`, `PrintableKaiserReferralForm.tsx`. Verified: `tsc`; address unit test; Peter Quintus (Unassigned until authorization) shows the step 2 check; Peter’s referral Step 1 prefills **20801 Devonshire St, Los Angeles, CA 91311** and the address confirm checkbox can be checked. View PDF was not clicked. Commit: `0eae289e`.

- **Quick actions: green checkmark in front when a step is completed.** Each numbered Quick action shows a green checkmark at the front once that step is done: eligibility, assigned staff, Kaiser Status, CalAIM Status, Push to Caspio, Kaiser referral form generated, Email ILS, Email claims, Email Primary Contact, and Email reminders. Unfinished steps keep their normal icon. The completion date stays on the right. Files: `shared.tsx`, `EligibilityCheckQuickAction.tsx`, `AssignedStaffQuickAction.tsx`, `KaiserStatusQuickAction.tsx`, `PushToCaspioDialog.tsx`, `KaiserReferralQuickAction.tsx`, `IlsEmailDialogs.tsx`, `IntroductoryEmailDialog.tsx`, `EmailRemindersQuickAction.tsx`. Verified: `tsc`; Peter Quintus shows front checks on completed eligibility, statuses, push, and referral, and no check on Unassigned staff or unsent emails; Carmen Arambula shows front checks on assigned staff and sent ILS/claims emails, and no check on Email Primary Contact. Commit: `0eae289e`.

- **Kaiser referral: remove the step 4 generator note; allow generate after Caspio push when staff is Unassigned.** The CalAIM Status card no longer shows the Kaiser Referral Generator note or the small generator link, because step 6 already has **Generate Kaiser Referral Form (Pre-Filled)**. After the member is pushed to Caspio, step 6 is available even when staff is **Unassigned**. Before the push, step 6 stays visible and greyed out. Files: `KaiserStatusQuickAction.tsx`, `kaiser-referral-generator-ready.ts`, `kaiser-referral-generator-ready.test.ts`, `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`. Verified: `tsc`; gate unit test; Peter Quintus (pushed Dec 28, Unassigned) shows the blue step 6 button and no generator note under CalAIM Status; Tonja Lindo (not pushed) shows no generator note under step 4 and a grey disabled step 6 that says it is available after Caspio push. The blue button was not clicked. Commit: `0eae289e`.

- **Kaiser referral button: show as #6, deactivated until Caspio push.** **6. Generate Kaiser Referral Form (Pre-Filled)** stays visible after **5. Push to Caspio** even before the member is pushed. Until the Caspio push, the button is greyed out and cannot open the form. After the push it becomes the blue button when staff, CalAIM Status, and Kaiser Status are filled. Authorized members keep the button for a T2038 reauthorization request. Files: `KaiserReferralQuickAction.tsx`, `KaiserStatusQuickAction.tsx`, `applications/[applicationId]/page.tsx`. Verified: `tsc`; Peter Quintus (not pushed) shows grey disabled **6. Generate Kaiser Referral Form (Pre-Filled)** between **5. Push to Caspio** and **7. Email ILS**; Carmen Arambula and Ruthann Lawrence (pushed) show the blue step 6 button. The blue button was not clicked. Commit: `0eae289e`.

- **Kaiser referral button: hide when authorized; show after Caspio push as step 6.** On the member application page, **Generate Kaiser Referral Form (Pre-Filled)** does not appear when the member is an authorized member (authorization already received). For members who still need a referral, the button is hidden until the application is pushed to Caspio, then appears as a visible button after **5. Push to Caspio**, numbered **6**. Email ILS / claims / primary contact shift to 7 / 8 / 9 on Kaiser applications. The small Kaiser Referral Generator link in the Kaiser Status card is also hidden for authorized members. Files: `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `PushToCaspioDialog.tsx`, `KaiserStatusQuickAction.tsx`. Verified: `tsc`; Peter Quintus (not pushed) has no referral button and shows **5. Push to Caspio**; Carmen Arambula (pushed, referral still needed) shows blue **6. Generate Kaiser Referral Form (Pre-Filled)** after Push; Ruthann Lawrence (authorized) shows no referral button. The blue button was not clicked. Commit: `0eae289e`.

- **Kaiser referral button stays for authorized members.** Authorized members keep **6. Generate Kaiser Referral Form (Pre-Filled)** after Caspio push, because staff can use it for a T2038 reauthorization request. The button is still hidden until the application is pushed. Files: `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `KaiserStatusQuickAction.tsx`. Verified: `tsc`; Ruthann Lawrence (authorized, pushed) shows the blue step 6 button after Push; Peter Quintus (not pushed) still has no referral button. The blue button was not clicked. Commit: `0eae289e`.

- **Kaiser referral button: blue when ready, grey until staff, statuses, and Caspio push.** **Generate Kaiser Referral Form (Pre-Filled)** is a solid blue button only after a real staff member is assigned, CalAIM Status and Kaiser Status are filled, and the application is pushed to Caspio. Until then it is greyed out and cannot open the form. **Unassigned** does not count as staff assigned. Authorization-already-received stays disabled. Files: `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `kaiser-referral-generator-ready.ts`. Verified: `tsc`; gate unit test; Peter Quintus (Unassigned, CalAIM not selected, not pushed) shows the grey button; Carmen Arambula (Nick Jaksic, statuses filled, pushed) shows the blue button. The blue button was not clicked (that would log another form generation). Commit: `0eae289e`.

- **Eligibility check: remove MCP Address Name.** Kaiser eligibility does not show the setting type, so **Name (optional)** is gone from **MCP Address for Member** on the eligibility dialog. Street, city, state, and ZIP stay required. An existing name already on the application is kept on save. Files: `EligibilityCheckQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `caspio-push-readiness.ts`. Verified: `tsc`; Peter Quintus eligibility dialog shows Address / City / State / Zip and no Name field. Save was not clicked. Commit: `0eae289e`.

- **Admin Waivers & Authorizations: note when waivers are already completed.** On the application card, if HIPAA, Liability, Freedom of Choice, and Room & Board are all checked, the text **Waivers already completed** appears under **Upload signed waiver**. The upload button stays available. File: `src/app/admin/applications/[applicationId]/page.tsx`. Verified: `tsc`; Peter Quintus (all four checked) shows the note under the button; Jean Barron and Carmen Arambula (unchecked) do not. Commit: `0eae289e`.

- **Kaiser referral send: notify the application referrer and primary contact.** After the Kaiser intake email succeeds, the app emails the CS Summary **Referrer** (`referrerEmail`) and **Primary Contact** (`bestContactEmail`) that Connections Care Home Consultants requested the CalAIM Assisted Living Facility Transitions authorization from Kaiser and will notify them when the member is authorized, with instructions for next steps. N/A and duplicate addresses are skipped. A missing contact email does not undo the Kaiser send. Test sends do not email those contacts. The notice is logged separately so it does not appear as a Kaiser intake send. Files: `kaiser-referral-family-notice.ts`, `api/forms/kaiser-referral/send-intake/route.ts`, `PrintableKaiserReferralForm.tsx`, `admin/email-logs/kaiser-referrals/page.tsx`. Verified: `tsc`; family-notice unit test; Jean Barron send preview shows the referrer/primary-contact notice. Send itself was not exercised (would email Kaiser and the contacts).

- **Kaiser referral View PDF: show the PDF in the page.** Step 2 **View PDF** fetched the authenticated template, then opened a new tab at the `blob:` URL. Chrome treated that `blob:http://localhost:3000/...` address as a Google search, so the PDF never appeared. The preview now opens in an in-page viewer (iframe), the same approach as Kaiser Cover Sheet Downloads. Download from the viewer still saves the file. Files: `src/app/forms/kaiser-referral/printable/page.tsx`, `src/components/forms/PrintableKaiserReferralForm.tsx`. Verified: `tsc`; View PDF on Jean Barron's referral opened the 16-page Kaiser form in the page viewer. No new blob tab.

- **Kaiser referral form: referrer is always Jason Bloome / jason@.** The referral PDF and form were filling **Referrer Name** from the application's referral person (for example Ryan Colunga). Referrer Name is now always **Jason Bloome** and Referrer Email stays **jason@carehomefinders.com**, including PDF preview/download, saved printable links, and Kaiser intake send logs. Files: `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `forms/kaiser-referral/printable/page.tsx`, `PrintableKaiserReferralForm.tsx`, `api/forms/kaiser-referral/template/route.ts`, `api/forms/kaiser-referral/send-intake/route.ts`. Verified: `tsc`; referral form opened with `referrerName=Ryan Colunga` still shows Jason Bloome and jason@, and View PDF requested the template with those same values (HTTP 200).

- **Assigned staff dropdown: Kaiser/HN admins only.** The application **Assigned staff** dialog was listing every user marked Kaiser staff, including people who are not admins (and former admins with a leftover flag, e.g. Rosa / Leidy / Beverly). It requires **Admin / Super Admin** and **Kaiser staff** (`isKaiserStaff`), and the person must still be an active Staff Management account (`isStaff`, or admin role on the user doc). A leftover `roles_admin` doc alone is not enough — Rosa still had one and is not on the Staff Management roster. Health Net uses the same rule with **Health Net staff**. A current assignee who is not in that list still shows on the “Currently assigned” line and can be re-notified. The list is loaded from `GET /api/staff-members?kaiserStaffOnly=true&adminsOnly=true` (Health Net: `healthNetStaffOnly=true`) because the browser cannot list `roles_admin` / `roles_super_admin`. Files: `StaffAssignmentDropdown.tsx`, `AssignedStaffQuickAction.tsx`, `api/staff-members/route.ts`. Verified: `tsc`; Assigned staff dropdown on a Kaiser application lists the 8 current Kaiser admins and does not list Rosa, Leidy, or Beverly.

- **Create Application: keep "Checking Caspio" visible for the whole MIF pull.** The Not in Caspio card and picker could show a finished count (including 0) and then start checking again, because each inner Caspio match cleared `isCheckingCaspioExisting` while the outer load was still running, and the card treated a loaded run id as a final count. Nested checks now share one flag (`beginCaspioExistingCheck` / `endCaspioExistingCheck`). While the pull or a Caspio check is in progress, the card says **Checking Caspio…**, the hint says the count is not final, and the picker counts say "checking…". Files: `use-create-app-state.ts`, `use-create-app-mif-new.ts`, `use-create-app-ils-import.ts`, `use-create-app-ils-rows.ts`, `use-create-app-basics.ts`, `MifPullPanel.tsx`, `SpreadsheetMemberPicker.tsx`. Verified: `tsc`; not exercised in a browser.

- **Tools menu: "Kaiser Cover Sheet Downloads" moved up in the Kaiser section.** It now sits directly after "Kaiser Cover Sheet Generator" (was down in ISP & ALFT after "ALFT Detail Tracker"). Same link/permissions (`/admin/tools/kaiser-isp-cover-downloads`). File: `src/app/admin/layout.tsx`. Verified: `tsc`; not viewed in a browser.

- **Lint fixes (pre-push hook blocked the push on 4 unused-name errors left from the Dec 23–24 commits):** removed unused `Printer`/`FileBarChart` imports (`admin/layout.tsx`), unused `DollarSign` import (`operations-dashboard/page.tsx`), and an unused local `onOpenChange` in `loadPreviews` (`kaiser-t2038-claim-audit/ClaimableClaimSubmitModal.tsx`; the ref is still kept). No behavior change.

## Changes 2026-12-18

- **ISP Workflow: show ISP Contact 2 and send it to the social worker.** If Caspio has `ISP_Contact_2_First/Last/Email/Phone/Relationship` (already mapped by `api/alft/prefill/resolve` → `isp_contact_2_*`, live fetch uses `q.select=*`), ISP Workflow now (1) shows an "ISP Contact / ISP Contact 2" summary under "Required Caspio ISP fields" (`RequiredCaspioFieldsPanel.tsx`, new `resolvedPreview`/`caspioSourcePreview` props passed from `page.tsx`), (2) adds a "Secondary ISP Contact" block (name, relationship, tel, email) to the default SW invitation email text (`use-isp-prefill-routing.ts` → `buildDefaultSwInviteBody`; the edited preview body is what gets sent), and (3) sends `ispContact2*` to `POST /api/alft/workflow/start` (`use-isp-review-actions.ts`) so the SW portal / stored assignment also carry it (the route already supported these). Nothing is shown or added when Caspio has no contact 2. Shared helper: new `src/lib/isp-contact-2.ts` (`resolveIspContact2`, `formatIspContact2PlainLines`). The Firestore members-cache sync also now copies the five `ISP_Contact_2_*` columns (it only selects columns that exist). Verified: `tsc`; not exercised in a browser.

- **ISP final approval: admin tier question → Caspio `Tier_Level_Requested`.** In the ALFT Tracker edit view the "I reviewed the RN recommended tier" checkbox is replaced by a required question: **"Do you agree with the RN suggested tier (Tier N)?"** — *Yes* requests the RN's tier; *No* reveals a Tier 1–5 picker for the admin's own tier (new state `editAdminTierAgree` / `editAdminTierPick`; answering sets the existing `editRnTierAdminReviewed` gate, so Approve tier + download / Final manager approval stay gated as before; RN-override cases may leave it blank = agree). Both final-review call sites in `use-alft-tracker-review.ts` send `adminApprovedTier` to `POST /api/alft/workflow/final-review`, which validates 1–5 (else stored pick, else RN tier), stores it on `alftRnTierRecommendation.adminApprovedTier` / `adminAgreesWithRnTier`, `alftManagerReview.adminApprovedTier`, `p14_admin_approved_tier` (so the ISP PDF/archive shows the admin tier) and `alftTierLevelRequest.recommendedTier`, adds it to the Caspio client note, and passes it to `markKaiserRnVisitCompleteAndNotify`, which now does a second, separate Caspio PUT of `Tier_Level_Requested` = plain `"1"`–`"5"` (same value format as `Kaiser_Tier_Level`) next to the `Kaiser_Status` PUT (a bad column can't block the status change). Respects `CASPIO_READ_ONLY`, Kaiser-only; patches `caspio_members_cache`; staff email mentions the tier; toast says what was set. Failure is reported in the toast and retried on the next call (`alftKaiserRnVisitComplete.tierRequested` tracked). **Assumption to verify:** the Caspio column is literally `CalAIM_tbl_Members.Tier_Level_Requested` and accepts text/number "1"–"5" (code elsewhere only references the date fields `Kaiser_Tier_Level_Requested(_Date)`); if it is named differently, change `TIER_LEVEL_REQUESTED_FIELD` in `src/lib/kaiser-rn-visit-complete.ts`. Files: `alft-tracker/components/EditActionBar.tsx`, `page.tsx`, `use-alft-tracker-state.ts`, `use-alft-tracker-workflow.ts`, `use-alft-tracker-review.ts`, `api/alft/workflow/final-review/route.ts`, `lib/kaiser-rn-visit-complete(.ts|-toast.ts)`, `lib/alft-tier-recommendation.ts`. Verified: `tsc`; not exercised in a browser or against Caspio.

- **Fix: "Save MCP address" stayed greyed out on the Eligibility check dialog.** Street/city/ZIP were filled but State was blank — the "CA" in the field was only the greyed placeholder — and Save (and the Mark CalAIM Eligible gate) required a non-blank state. State now pre-fills `CA` (and a blank state counts as `CA` for the completeness check); `saveMcpNormalHousing` already defaulted a blank state to `CA`, so the saved data is unchanged. File: `src/app/admin/applications/[applicationId]/components/EligibilityCheckQuickAction.tsx`. Verified: `tsc`; not exercised in a browser. Also removed the grey placeholder text (Optional…, Street address only, City, CA, ZIP) from the five MCP address inputs in the same dialog — they looked like filled-in values.

- **Portal: "Reason for SNF Diversion (notes)" no longer mentions Caspio.** CS Summary Step 5 (`src/app/forms/cs-summary-form/components/Step5.tsx`) placeholder was "…for Caspio push" and the help text said the notes are included when pushing to Caspio; members now see plain wording ("Describe why the member is at risk of skilled nursing facility (SNF) admission" / "Our staff will review them"). Behavior unchanged — admin Push to Caspio still sends `snfDiversionReason` (`push-cs-summary/route.ts`). Still mentions Caspio in member-visible text (not changed, not asked): the duplicate-MRN toast in `forms/cs-summary-form/review/page.tsx` ("already exists in Caspio. Please remove the Caspio record…") and the Step 1 Placement Agency field descriptions.

- **ISP final approval → Caspio `Kaiser_Status` = "RN Visit Complete" + email to the assigned staff member.** When an admin finishes the last ISP step (ALFT Tracker **Approve tier + download** / **Final manager approval**, or ISP Workflow **Complete Final Review** — all call `POST /api/alft/workflow/final-review`), the route now also runs `markKaiserRnVisitCompleteAndNotify` (`src/lib/kaiser-rn-visit-complete.ts`): looks the member up in Caspio by Client_ID2, sets `Kaiser_Status` to `RN Visit Complete` (also patches `caspio_members_cache` so ISP Workflow's "RN Visit Needed" list and Kaiser Tracker update at once), then emails + in-app notifies the staff member named in Caspio `Kaiser_User_Assignment` ("RN visit complete: <member> … ready for the next step", with a Member 360 link). Safety rules (`kaiser-rn-visit-complete-rules.ts`, tested): never moves a member backwards (Tier Level Requested and later are left alone), never revives inactive cases (Non-active / On-Hold / Not interested / Case Closed), skips non-Kaiser members, honors `CASPIO_READ_ONLY`. Runs once per intake — a fully successful run is recorded on the intake (`alftKaiserRnVisitComplete.done`); a failed one (no `Kaiser_User_Assignment`, no staff email found, Caspio/Resend error) retries the next time final review is clicked in ISP Workflow. The result comes back as `kaiserRnVisitComplete` and the UI shows a toast (green when OK, red with the reasons otherwise; `kaiser-rn-visit-complete-toast.ts`). Staff lookup (`resolveStaffContactByAssignmentName`) moved from `ils-mif/push-auth-fields/route.ts` to `src/lib/kaiser-staff-contact.ts` (no behavior change). It only finds **admin / super-admin** users by display name, first/last name or email — the assignee must be one of them (same rule as the MIF authorize email). **Not exercised against live Caspio/email** — approve one real ISP and check the Caspio status, the staff inbox, and the toast. Files: above plus `final-review/route.ts`, `use-isp-review-actions.ts`, `use-alft-tracker-review.ts`, `kaiser-rn-visit-complete.test.ts` (19/19 tests).

- **H2022 Status page shows the Kaiser MRN, not the Medi-Cal number.** The RCFE lookup table showed `MCP/MRN: {mcpCin || mrn}`, and for Kaiser the route's `mcpCin` is `MediCal_Number` first, so the Medi-Cal CIN (e.g. `96592205A`) won. All three displays (RCFE lookup member cell, auth-dates member line, Excel export) now use only `row.mrn` (Caspio `MRN` → `Member_MRN` → `MCP_CIN`, the existing Kaiser MRN order in `api/admin/h2022-status/route.ts`) and show `N/A`/blank rather than falling back to the Medi-Cal number. Search still matches either. File: `src/app/admin/h2022-claim-checker/page.tsx`. If a member still shows a Medi-Cal-looking number, their Caspio `MRN`/`Member_MRN` is blank and `MCP_CIN` holds the CIN — fix in Caspio.

- **Fix: ISP Workflow "Re-download" saved as `ALFT-ISP-Packet.pdf`.** `redownloadLog` in `src/app/admin/tools/isp-workflow/use-isp-review-actions.ts` hard-coded that name; it now uses the archived name the server already sends (`X-Download-Name` / `Content-Disposition`), i.e. `ISP, <Member>, <MRN>, <MM-DD-YYYY h-mm AM/PM>.pdf` (same as the first download). Every other ISP download path (ALFT tracker, ISP Download Archive, cover-sheet package, first download in ISP Workflow) already used the archived name. Note: the timestamp in the name is built on the server (`buildDownloadName` in `api/alft/download-log/route.ts`) in server local time (likely UTC on App Hosting) — if names show a time several hours off from your clock, that is why.

- **Fix — commit `6c2e670a`: Kaiser cover sheet preview showed `{"success":false,"error":"Missing Authorization Bearer token"}`.** Regression from the API route lockdown (`3862b91d`): `/api/forms/kaiser-isp-cover-sheet/template` and `/api/forms/kaiser-referral/template` now require a Firebase token, but the pages loaded them by browser navigation (`<iframe src>`, `window.open`, `<a href download>`, `location.href`), which cannot send an `Authorization` header (the `fetch` wrapper only covers `fetch`). New `src/lib/authed-file.ts` (`fetchAuthedFile`, `fetchAuthedBlobUrl`, `downloadAuthedFile`, `saveBlobAs`) fetches with the ID token and hands the browser a blob URL. Updated: ISP cover sheet printable page (Step 3 preview iframe now uses a blob URL with loading/error states; verified download uses `downloadAuthedFile`), Kaiser referral printable page (View PDF opens a tab then points it at the blob; Download uses `downloadAuthedFile`), and the application detail page's Kaiser Authorization Request download. A grep for other `href/src/window.open` navigations to `/api/` found only the public `assets/*` routes. **Follow-up audit for other lockdown breaks:** server-to-server callers (crons, `staff/tasks`, statistics, daily-log pull-all/submit, `daily-updates`, Cloud Function `caspio-members-cache-sync`) all already send `CRON_SECRET`; family pages only call routes that allow them (`caspio-member-exists`, `notifications`, `send-family-status-reminder` confirmation). **One more real break found and fixed:** the SW portal roster reads `/api/caspio/members-cache/status` (sync timestamps) but that route was admin/ILS-only, so social workers got a silent 403 — it now also accepts staff/RN/social workers (`requireStaffOrSocialWorkerApiAuth` fallback). Verified: `tsc`. **Not exercised in a browser yet** — open a member's Kaiser cover sheet (Step 3 preview, then verified download) and a Kaiser referral (View PDF / Download) after deploy.

- **MIF consolidator split, phase 1 (pure helpers out of the 6,100-line page) — commit `995cf4bf`:**
  - New `src/app/admin/tools/ils-mif-consolidator/components/consolidator-helpers.ts` holds 12 state-free helpers moved **verbatim** (found with a TypeScript-compiler free-variable analysis; the move aborts if any helper touches component state): `memberKey, mifDateLabelForRow, forDisplay, enrichMasterRowsWithMifDates, sanitizeIlsMifDocId, collectPossibleDeclinedDocIds, isServiceDeliveryEligibleRow, declinedDocIdForRow, isCaspioTokenError, isFirebaseCredentialError, needsAuthorizeStatusPush, stubMasterRowFromDeclinedIdentity`. `page.tsx` 6,108 → 5,940 lines and imports them; they are no longer re-created on every render.
  - New `components/consolidator-helpers.test.ts` (picked up by `npm test`, now 18 files) covers doc-id sanitizing, declined-id collection, Service Delivery eligibility, Caspio/Firebase error classifiers, resend stub rows and MIF date enrichment. No behavior change.
  - **Phase 2 — download hook (commit `74eabc5e`):** new `components/use-mif-downloads.ts` (`useMifDownloads`) owns the three loading flags and the four download handlers (`downloadMasterAsCsMif`, `downloadServiceDeliveryPdfForMembers`, `downloadServiceDeliveryPdfForDeclinedMembers`, `downloadServiceDeliveryForSingleCaspioMember`) plus `resolveMasterRowForDeclined`. Handler bodies moved unchanged by a TypeScript-AST script; page state (rows, visibleRows, declinedKeys, companionSheets, sourceFiles, latest run, `writeIlsMifAudit`, toast, firestore, single-member name inputs) is passed in explicitly. `page.tsx` 5,939 → 5,557 lines. Verified: tsc, lint, 18/18 tests, and in the browser the page loads and "One member from Caspio → Download one PDF" runs the hook (spinner, authenticated `/api/kaiser-members`, "Member not found" toast, button re-enabled). Real CS_MIF/PDF file downloads need MIF data loaded — not exercised here.
  - **Phase 3 — decline composer hook (commit `7f7bba0c`):** new `components/use-decline-composer.ts` (`useDeclineComposer`) owns the 12 composer state values (`declineComposer*`, `isSendingDeclines`, `isCheckingDeclineCaspio`, `declinePreviewApproved`, `declineConfirmTyped`, `viewedDeclineEmail`) and the handlers `openNorthernDeclineComposer`, `prepareDeclineComposer`, `openResendNorthernBatchComposer`, `openResendDeclinedMemberComposer`, `openResendSelectedDeclinedMembersComposer`, `bulkSendNorthernDeclines` (the real send: API call, Firestore declined docs, batch log, audit) and `openDeclinedEmailViewer`. Bodies moved unchanged by AST script; page-owned state/functions passed as explicit params (`viewedNorthernBatch` stays in the page because the undecline flow also sets it). `page.tsx` 5,557 → 5,087 lines (6,108 at the start). Verified: tsc, lint, 18/18 tests; in the browser Declined → "Edit & Resend" opened the composer (live Caspio check, subject/body built, preview rendered) and closed without sending. **The actual send (`bulkSendNorthernDeclines`) was not exercised** — it emails ILS; spot-check one real resend when convenient.
  - **Phase 4 — Caspio sync hook (commit `c009b80c`):** new `components/use-caspio-sync.ts` (`useCaspioSync`) owns `fetchKaiserMembersForConsolidator` (live Caspio with cached-Kaiser fallback), `checkCaspio`, `canPushAuthToCaspio`, `loadStaffAssignmentOptions`, `executePushAuthFieldsToCaspio`, `pushAuthFieldsToCaspio`, `refreshMemberRowFromCaspio` and the 8 related state values (`authDetailRow`, `pushingAuthRowId`, `authPushDialogRow`, `authPushAssignment`, `staffAssignmentOptions/Loading`, `caspioLogRefreshKey`, `refreshingCaspioRowId`). Bodies moved unchanged by AST script; page state passed in explicitly. `page.tsx` 5,085 → 4,453 lines (6,108 at the start). Verified: tsc, lint, 18/18 tests; in the browser **Load Latest Master List** (runs `checkCaspio`) loaded 883 members, 414 in Caspio, 12 "Caspio updates needed", and the row **Update Caspio** confirmation showed the right member/auth details (cancelled — no push performed). Per-row "Re-check Caspio" (`refreshMemberRowFromCaspio`) and the actual push were not exercised.
  - **Phase 5 — shared state + master-list IO hook (commit `c42d1e6a`):**
    - New `components/use-consolidator-state.ts` (`useConsolidatorState`, type `ConsolidatorState`) holds the page's 57 plain `useState` pairs in one place; `page.tsx` calls it and destructures what it needs. Handler hooks now take `state: ConsolidatorState` instead of dozens of setters.
    - New `components/use-master-list-io.ts` (`useMasterListIo`) holds the big handlers moved unchanged: `loadUploadedMifMembers`, `toggleUploadedMifMembers`, `persistUploadedMifFileHistory`, `assertCanManageMifMaster`, **`handleUploadFiles`**, **`saveMasterListAndRun`**, `recheckCaspioAndSaveMaster`, **`loadSavedMasterList`**, `refreshDeclinedCaspioStatus` (~1,400 lines). Extra deps passed explicitly (toast, user, firestore, `loadRunsAndDeclined`, `canManageMifMaster`, `latestRunMifFiles`, `mergeParsedRows`, `fileInputRef`, `checkCaspio`, `scrollToMasterList`, `lastMifUploadedSummary`).
    - Module-level pure helpers `firestoreValueToIso`, `pickLatestIso`, `formatIsoLocal` moved into `consolidator-helpers.ts`.
    - `page.tsx` 4,430 → 3,055 lines (**6,108 at the start of the split**, −50%).
    - Verified: tsc, lint, 18/18 tests. Browser, same results as the pre-refactor code (checked by stashing and re-measuring): **Load Latest Master List** (883 members, 412 in Caspio, 12 updates needed; repeated loads stable), Declined list opens with Caspio status badges, uploaded-file "View members" toggles (data shows "No saved members" on both old and new code). No runtime errors captured. (Caspio "In Caspio" count moved 414 → 412 during the session on both old and new code = live Caspio data.)
    - **Not exercised (write to production Firestore / need a file):** `handleUploadFiles` (file parse + auto-save), `saveMasterListAndRun`, `recheckCaspioAndSaveMaster`. Spot-check one real MIF upload + Re-check Caspio as a super admin before relying on them.
  - **Phase 6 (derived/view hooks) — commit `080253e3`:** `use-consolidator-derived.ts` (`useConsolidatorDerived`: `copyText`, `scrollToMasterList`, `patchMasterRowAuthFields`, `writeIlsMifAudit`, all list/total/visible/paged/selected-row memos, pending-authorize candidates, select-all / deselect helpers) and `use-consolidator-runs-view.ts` (`useConsolidatorRunsView`: sorted uploaded/session files, `loadRunsAndDeclined` + its effect, last-MIF-upload labels, `rawMembersAcrossUploadedMifs`, `mergeParsedRows`). Both live next to `page.tsx` (not in `components/`), take `{ state: consolidatorState, <earlier hook results>, toast, firestore, user, ... }`. `page.tsx` 3,049 → ~2,240 lines. Verified: tsc, lint, 18/18 tests; browser: Load Latest → 883 master / 412 In Caspio / 12 updates needed (same as before), All-members paging (page 1 of 18, Next → page 2), filter change resets to page 1, Select all shown → 883 selected, Deselect all → 0. Not exercised: remove/undecline/restore (the `masterActions` block, left in the page because it calls `loadSavedMasterList` / `assertCanManageMifMaster` from the existing hooks), uploads, Caspio re-check/update, sends.
  - **Next phases (MIF page):** remaining bulk is JSX (~1,000 lines) plus the remove/undecline/restore handlers (~460 lines) and delete-run / delete-upload / compare / send-to-Create-App handlers, which could become `useConsolidatorMasterActions` once `loadSavedMasterList` / `assertCanManageMifMaster` are passed in.
- **T2038 claim audit page split (`src/app/admin/tools/kaiser-t2038-claim-audit/`) — commit `3bfc121c`.** `page.tsx` 4,602 → ~2,540 lines (the remainder is JSX). Moved with TypeScript-AST scripts; code bodies unchanged:
  - `claim-audit-helpers.tsx`: module-level types, CSV/download helpers, status badge helpers, `rowToKaiserMember`, plus the three types that were declared inside the component (`UnsubmittedSdsRow`, `ValueCardFocus`, `Cms1500SampleRow`).
  - `use-claim-audit-state.ts` (`useClaimAuditState`, type `ClaimAuditState`): all 60 `useState` pairs.
  - `use-claim-audit-data.ts` (load / per-member refresh / activity / Caspio sample / member notes), `use-claim-audit-view.ts` (filters, summaries, queue calculations), `use-claim-audit-submit.ts` (claimable submit flow, pushed log, pushed-claims EDI), `use-claim-audit-sds.ts` (CSV exports, unsubmitted SDS queue EDI / reopen / mark submitted, month dispositions). Each hook takes `state` plus the earlier hooks' results; `auth`, `toast`, `isAdmin`, etc. are explicit params.
  - Verified: tsc, lint, tests. Browser: page loads; **Load saved** → 514 members in scope (371 open / 142 ended), 134 incomplete, 320 complete; summary-card filters (320 / 134 match the cards); Notes modal opens for a member; Tool-pushed log opens; no runtime errors. **Not exercised (write to Caspio/Firestore or download files):** Refresh from Caspio, Full rebuild, claimable submit/push, SDS EDI download, mark submitted, reopen, month dispositions. Spot-check one before relying on them. `saveMasterListAndRun` (500 lines) and `loadSavedMasterList` (430 lines) each touch 10–20 setters and need a state reducer/hook first.
- **Removed the Health Net ERA parser entirely — commit `ffa3794d`.** Deleted: pages `src/app/admin/era-parser/` (+ `history`), API route `src/app/api/admin/era/parse/`, Cloud Function `parseEraPdfFromStorage` (`functions/src/era-parser.ts` and its export in `functions/src/index.ts`), the `tools/era_parser/` Python tool (the `tools/` folder is gone), the `era_parser_uploads/**` rule in `storage.rules`, the admin nav item (Data & Integration group) and the Super Admin Tools card, and every ERA mention in `ARCHITECTURE.md`. Verified: tsc (app and functions), lint, 18/18 tests; no references left in source. (Older handoff entries below mention the parser for history only.)
  - **Owner follow-ups (not done from here, need Firebase access):** the already-deployed function still exists until removed: `firebase functions:delete parseEraPdfFromStorage --region <region>` (or it goes away on the next deploy that prunes it). Optional cleanup of leftover data: Firestore `era_parser_cache` (+ `chunks` subcollection) — **deleted 12/18/2026** with `firebase firestore:delete era_parser_cache --recursive --force --project studio-2881432245-f1d94` (exit 0, no output); Storage `era_parser_uploads/` still to clean up if wanted. Deploy `storage.rules` to drop the old rule.
- **SW Visit Verification page split (`src/app/sw-visit-verification/`) — commit `e081435f`.** `page.tsx` 3,532 → ~1,975 lines (almost all remaining lines are the step-by-step JSX). Code bodies unchanged, hook order preserved:
  - `sw-visit-helpers.tsx`: module-level types and helpers (`MemberVisitQuestionnaire`, `Member`, `RCFE`, `MonthVisitStatus`, `MemberEligibility`, `formatPersonName`, `StarRating`).
  - `use-sw-visit-state.ts` (`useSwVisitState`, type `SwVisitState`): 56 `useState` / `useRef` values.
  - `use-sw-visit-derived.ts` (fee constants, visits for sign-off, member keys, claim day/month keys, `getIdToken`), `use-sw-visit-data.ts` (draft / eligibility refresh, assigned RCFEs, sign out), `use-sw-visit-selection.ts` (score calc, RCFE/member select, deep-link restore effects), `use-sw-visit-month-drafts.ts` (restart questionnaire, month statuses, delete draft), `use-sw-visit-submit.ts` (validation, next/prev question, location tracking, `submitQuestionnaire`).
  - The `!isSocialWorker` early return and `swName` stay in the page after all hooks (no behavior change).
  - Verified: tsc, lint, 18/18 tests. Browser: page loads without errors and shows the "Social Worker Access Required" gate for the admin account. **The visit flow itself was NOT exercised** (needs a real social-worker login; submit writes visit records and location data). Please do one full RCFE → member → questionnaire → sign-off pass as a social worker (a draft save is enough) before relying on this.
- **ALFT Tracker page split (`src/app/admin/alft-tracker/`) — commit `b701e6d2`.** `page.tsx` 4,254 → ~1,200 lines. Code bodies unchanged, hook order preserved (only pure derived consts were moved earlier):
  - `use-alft-tracker-state.ts` (`useAlftTrackerState`, type `AlftTrackerState`): 166 `useState` / `useRef` values.
  - `use-alft-tracker-queue.ts` (query-string flags, load/listener effects, assignment lookups, filtered rows, SW email preview, permission checks; also holds `requireEditConfirm`, `requestSignatures`, `editRowLive`, `editAssignmentRow`, preview/close-href consts, moved up because later hooks call them), `use-alft-tracker-workflow.ts` (start workflow, verification, open edit, assignment/upload/save handlers), `use-alft-tracker-review.ts` (send completed, manager final review, resend, return for edits, downloads, RN suggested tier), `use-alft-tracker-edit-view.ts` (edit-row gating flags, stage/checklist/step labels, SW email log, workflow summary and hrefs), `use-alft-tracker-sent-to-ils.ts` (sent-to-ILS meta/save and preview effects, RN/SW name lookups).
  - Hooks return `as const` so literal-union consts (queue query strings, stage keys, hrefs) are not widened to `string`.
  - The two early returns (loading / access denied) and the consts after them (`approveToRnDisabledReason`, download labels, `adminActionGaps`) stay in the page, so no logic runs earlier than before the loading gate.
  - Verified: tsc, lint, 18/18 tests. Browser: tracker loads (229 active ALFT members), search ("Marquez" → 1), Open details expands the workflow progress, the single-member workflow page (`?edit=`) renders all 8 steps, SW email send log, uploaded files and the 14-page ALFT form; no runtime errors. **Not exercised (write, send, or download):** send/resend to SW or RN, approve → RN, request signatures, return for edits, manager final review, send completed to JH, packet download, sent-to-ILS save, remove member, uploads, verification checkbox.
- **ISP Tracker page split (`src/app/admin/tools/isp-tracker/`) — commit `a7e98815`.** `page.tsx` 4,291 → ~1,630 lines (JSX plus base hooks / two layout effects). Code bodies unchanged, hook order preserved:
  - `isp-tracker-helpers.tsx`: the 53 module-level types, constants and helper components (`IspRow`, `ISP_STEPS`, `statusBadge`, `StatusIndicator`, `getStepStatus`, …), now exported.
  - `use-isp-tracker-state.ts` (`useIspTrackerState`, type `IspTrackerState`): 57 `useState` / `useRef` values.
  - `use-isp-tracker-loader.ts` (`loadRows`, its effect, `refreshSwRnContactsFromCaspio`), `use-isp-tracker-actions.ts` (sent-to-ILS dialog/save/clear, reminders, cancel SW invite, manual reminder send, remove support file, delete-and-start-over), `use-isp-tracker-view.ts` (stage / action counts, `filteredRows`, stage filters, list-view toggles).
  - Verified: tsc, lint, 18/18 tests. Browser: tracker loads (27 active packets, Global 238), Global / Active toggles switch the list (238 ↔ 27), name search ("Cook" → 1 row), Details expands; no runtime errors. **Not exercised (write or send):** reminders (single / bulk / manual send), sent-to-ILS save/clear, cancel SW invite, remove support file, delete-and-start-over, Refresh SW/RN emails.
- **ISP Workflow page split (`src/app/admin/tools/isp-workflow/`) — commit `041155f0`.** `page.tsx` 5,771 → ~1,310 lines (JSX plus base hooks / a few top effects). Same AST-driven approach; code bodies unchanged, hook call order preserved:
  - `use-isp-state.ts` (`useIspState`, type `IspState`): all 218 `useState` / `useRef` values.
  - Logic hooks, each taking `{ state, <earlier hook results>, toast, auth, user, firestore, storage, router, searchParams, intakeIdFromQuery, memberIdFromQuery, keepRouting }` (only what it uses): `use-isp-derived.ts` (memos, required-field status, prefill gating, review/sign gating, `getIdToken`, `refreshAssignmentActivity` — moved up from the routing block because member selection calls it), `use-isp-data-loaders.ts` (intake / download-log loaders, `fetchMembers`, `syncMembersCacheFromCaspio`, `loadCaspioFieldPreview`), `use-isp-member-selection.ts` (SW portal check, select member, start over, remap client id, cancel SW invite), `use-isp-prefill-routing.ts` (prefill, refresh Caspio fields, import completed ALFT PDF, routing persist/save, sent-to-ILS, invite body/preview), `use-isp-location-clinical.ts` (ISP location sync, SW/RN contact refresh, application clinical docs, uploads/deletes), `use-isp-review-actions.ts` (send SW invite, edits, request changes, accept → RN, resend, final review, downloads).
  - Verified: tsc, lint, 18/18 tests. Browser: member list loads (1,069 members), RN Visit Needed filter (2) and All toggle, search filter ("Arangure" → 2), selecting a member loads the live Caspio preview (required-fields panel all Ready, SW/RN banner, setup steps 1–9 render); no runtime errors.
  - **Not exercised (write to Caspio/Firestore, email, or download files):** prefill, Refresh from Caspio, import completed ALFT PDF, routing save, Sent-to-ILS save, send SW invite, request changes, accept/resend to RN, final review, packet download, clinical uploads/deletes, remap Client_ID2, cancel SW invite. Spot-check one invite + one download before relying on them.
- **Create Application page split (`src/app/admin/applications/create/`) — commit `e427d9ab`.** `page.tsx` 5,529 → ~890 lines (the remainder is JSX plus a few top-of-component effects). Moved with TypeScript-AST scripts; code bodies unchanged, hook call order preserved:
  - `use-create-app-state.ts` (`useCreateAppState`, type `CreateAppState`): all 121 `useState` / `useRef` values and setters.
  - Logic hooks, each taking `{ state, <earlier hook results>, searchParams, toast, firestore, storage, user, navigateWithHardFallback }` (only what it uses): `use-create-app-basics.ts` (staff email, uploads, spreadsheet-duplicate checks, ILS picker rows), `use-create-app-ils-form.ts` (admin notes + populate form from an ILS row; reordered ahead of the import hook because the import code calls it), `use-create-app-ils-import.ts` (spreadsheet parse, consolidator runs, spreadsheet upload log), `use-create-app-mif-new.ts` (`loadNewMembersFromMifMasterList`), `use-create-app-ils-rows.ts` (row selection / exclude / picked-row parse), `use-create-app-service-request.ts` (service-request PDF parse, ILS decision preview/send, `resetAllCreateFields`), `use-create-app-submit.tsx` (`createApplicationForMember`, ~900 lines; `.tsx` because of a toast action), `use-create-app-email-tools.ts` (family-portal links, intro email, `isFormValid`, `hasUnsavedChanges`).
  - Verified: tsc, lint, 18/18 tests. Browser: page loads; Option 1 form: Create button disabled until required fields are filled, enables after; Reset shows its confirm dialog; Option 2 → Pull from MIF renders the full picker with recently uploaded MIFs. The live Caspio check stays on "Checking Caspio… / 0 rows" for 45+ s in this dev environment on both old and new code (compared by stashing), so the picker rows themselves were **not** exercised.
  - **Not exercised (writes to production or needs files/Caspio):** `createApplicationForMember` (create/skeleton, Caspio push), spreadsheet / PDF parse, ILS decision send, intro email, upload of eligibility files. Spot-check one skeleton creation and one single-auth PDF parse as a super admin before relying on them.

- **Commit `ea6892ac` — dependency security round 2 (web app + Firebase Functions):**
  - **Web app (`package.json`):** added `overrides` `@grpc/grpc-js: ^1.14.7` (firebase's Firestore client pinned 1.9.16; gRPC *server* flaws, patch-level bump) and `postcss: $postcss` (forces Next's bundled 8.4.31 up to our 8.5.35). Production high advisories **9 → 4**. Build (`next build`, Node 24, 6 GB heap) and 17/17 tests pass.
  - **Accepted, not fixed (documented reasoning):** `zod` 3.25 (advisory: memory exhaustion validating oversized *constrained collections*; zod 4 migration touches `required_error`/`errorMap`/`.errors` in the CS Summary + eligibility forms and conflicts with Genkit's zod 3). Collections (`z.array/record`) exist only in internal Genkit AI flows, never in public/form input, so it is unreachable. `@opentelemetry/propagator-jaeger` / `sdk-trace-node` / `@genkit-ai/core` (inside Genkit tracing; only exploitable via Jaeger propagation headers, which the app doesn't use). Revisit when Genkit publishes a version on newer OpenTelemetry/zod 4.
  - **`functions/` (never audited before): 5 critical + 11 high → 0 critical, 0 high.** `npm audit fix` (lockfile only: protobufjs, cross-spawn, fast-xml-parser, websocket-driver, proxy-addr, body-parser, path-to-regexp, node-forge, form-data, minimatch, etc.) and **removed unused `nodemailer`** (only referenced in commented-out example code; email goes through Resend in the web app) — it carried ~20 advisories. `functions` `npm run build` passes. **Functions are NOT redeployed by git push** — run `cd functions && npm run build && firebase deploy --only functions` after `firebase login --reauth`; smoke-test Drive scan / Caspio sync callables afterward.
  - **Not done on purpose (no security driver, high risk):** Next 16, React 19, Firebase 13, firebase-admin 14, Tailwind 4, TypeScript 7, eslint 10. Do each as its own task with a test pass.

- **Commit `ed0fef79` — `/api/email/send` no longer an open relay:** it only required *any* signed-in user, and took `to`, `cc`, subject and message from the body — any family account could send arbitrary email through our Resend domain. Now staff/RN/social workers (`requireStaffOrSocialWorkerApiAuth`) are unchanged; other signed-in users may only send the default status email to their own sign-in email or a contact on one of their own `users/{uid}/applications` (`bestContactEmail`, `referrerEmail`, `secondaryContactEmail`, `repEmail`), `cc` is dropped, `cs_summary_reminder` / `missing_docs` types are staff-only (their recipient lives in `data`), and a 10/hour per-account rate limit applies (`api_rate_limits`, bucket `email_send_family`). Keeps the family-visible "send SOC warning" button on `/pathway` working. Files: `src/app/api/email/send/route.ts`, `handoff.md`. Production check before this: `/api/kaiser-members`, `/api/member-notes`, `/api/sw-visits` return 401 on connectcalaim.com.

- **Commit `3862b91d` — API route access audit (52 routes without a recognized auth check):** 36 had **no access check at all** (e.g. `/api/kaiser-members` returned the Kaiser member cache, `/api/member-notes` notes, `/api/admin/caspio/push-cs-summary` wrote to Caspio — callable by anyone). Middleware only hides test/debug routes; it does not check sign-in for `/api/*`.
  - **Client:** `src/lib/api-fetch-auth.ts` → `installApiFetchAuth()` (installed in `FirebaseClientProvider`, so public pages stay Firebase-free) wraps `window.fetch` and adds `Authorization: Bearer <Firebase ID token>` to **same-origin `/api/` requests that don't already send one**. External URLs never get the token. This is what lets the ~100 existing plain `fetch('/api/...')` call sites keep working.
  - **Server helpers (`src/lib/admin-api-auth.ts`):** `requireStaffOrSocialWorkerApiAuth` (admins, RN/staff/tools/ILS staff flags, active social workers by claim or `socialWorkers` doc; families rejected), `isInternalServiceRequest` / `internalServiceAuthHeaders` (server-to-server calls authenticate with `Bearer ${CRON_SECRET}`, same pattern as `caspio/members-cache/sync`). Test: `src/lib/admin-api-auth.test.ts`.
  - **Guards added** (each handler returns 401/403 before touching data):
    - Admin (`requireAdminApiAuth`, no 2FA — matches the 140 existing routes): `admin/caspio/{confirm-push,kaiser-tier-backfill,pre-push-exists,pull-cs-summary-preview,push-cs-summary,sw-hold-backfill}`, `admin/confirm-cs-summary`, `admin/parse-service-request-vision`, `admin/statistics/status-breakdown`, `authorization/{all-members,update}`, `clients/search`, `member-locations`, `rcfe-locations`, `staff-locations`, `test-caspio-note`.
    - Admin + ILS package portal users (`allowIlsPackagePortal`, pages ILS contacts can open): `kaiser-members`, `member-notes`, `client-notes`, `caspio/members-cache/status`, `staff/tasks`, `staff/followups/{bulk-update,cleanup,normalize-statuses,sync}`. GET of `kaiser-members` / `member-notes` also accepts the internal service header.
    - Super admin: `admin/kaiser-income-estimate`, `caspio-test`, `caspio-simple-test`, `caspio-single-client-test`.
    - Staff/RN/social worker: `sw-visits` (GET listed any SW's assigned members by email), `forms/kaiser-referral/{template,send-intake}`, `forms/kaiser-isp-cover-sheet/template`.
    - Any signed-in user: `caspio-member-exists`, `notifications` (mock data).
    - `admin/send-family-status-reminder`: staff, or a family member sending only the automatic "CS Summary Submitted - Processing" confirmation for their own `users/{uid}` application (no override email/preview/test/manual).
  - **Server-side callers updated to send `internalServiceAuthHeaders()`:** `cron/kaiser-midnight-preload`, `cron/kaiser-morning-notes-sync` (call the `member-notes` GET in-process), `admin/kaiser-tracker-daily-log/{pull-all,submit}`, `admin/statistics/staff-assignments`, `staff/tasks` (→ `kaiser-members`). Requires `CRON_SECRET` in App Hosting (already bound in `apphosting.yaml`).
  - **Intentionally still public:** `assets/*`, `config/google-maps-key` (browser key — keep it HTTP-referrer-restricted in Google Cloud), `eligibility-check` + `translate` (rate-limited), pre-login auth routes (`email-lane`, `app-access`, `password-reset`, `validate-reset-token`, `get-firebase-reset-code`, `mark-token-used` — gated by the secret reset token), 2FA routes (already verify the bearer via `verifyBearerUser`), `caspio-note-webhook` (**suspended** via `SUSPEND_CASPIO_NOTE_WEBHOOKS = true`; add a shared-secret header check before re-enabling).
  - **Verified locally:** all guarded routes 401 without a token and with a fake token; signed in as admin, Kaiser Tracker (`kaiser-members`, `member-notes`, cache status), Statistics → Refresh Data (6 guarded routes, 580 RCFEs) and Daily Task Tracker (632 tasks; internal `staff/tasks` → `kaiser-members` 200) all load. **Not verified:** SW portal and ILS-contact logins (no test accounts here) — spot-check after deploy.

- **Commit `367bd16a` — PHI-safe logging:** new `src/lib/logger.ts` (client + server safe). `logger.debug` is dropped in production unless `LOG_DEBUG=1` (server) / `NEXT_PUBLIC_LOG_DEBUG=1` (client); `logger.info/warn/error` deep-copy object args and mask fields by key name (emails → `j***@domain`, phones → last 4, MRN/Medi-Cal/CIN/SSN → last 4, names → initials, DOB/address/zip/notes/diagnosis/password/token → `[redacted]`). Helpers `maskEmail`, `maskPhone`, `maskId`, `maskName` for template strings. Converted every log line that printed member names, emails, reset-token prefixes or whole request bodies: auth routes (`check-user`, `delete-user`, `force-password-update`, `password-reset`, `reset-password-confirm`, `simple-password-reset`), `caspio-note-webhook` (body now logged redacted — `Note_Content` masked), `notifications/health-net`, `staff-notifications`, `sw-visits` (+ `login-tracking`), `sw-assignments`, `clients/search`, `member-locations`, `admin/remove-duplicate-applications`, `test-emails`, `caspio-single-client-test`, `lib/reset-tokens.ts`, `lib/visit-notifications.ts`, `actions/send-email.ts`; client: `login`, `pathway`, `DailyNotificationDashboard(_simple)`, `NotificationBell`, `StaffAssignmentDropdown`, `useFirebaseAuth`, `AuthService`. Left as-is on purpose: `admin/user-diagnostics` (shows the signed-in user their own email). Tests: `src/lib/logger.test.ts` (16/16 test files pass). The other ~740 `console.log` calls carry no identifiers and can move to `logger` gradually.

## Changes 2026-12-17

- **Commit `44196057` — CI build out of memory:** GitHub Actions `🚀 Deploy CalAIM Application` (a CI check only — App Hosting deploys separately) failed on `dc33f756` with "JavaScript heap out of memory" in `next build` on Node 18's default ~2 GB heap. Workflow now uses Node 22 (Node 18 is end-of-life) with `NODE_OPTIONS=--max-old-space-size=6144` for the build, and runs `npm test` (unit tests) before the smoke test. Live site verified serving the 2026-12-17 security headers (HSTS without `includeSubDomains`, CSP `frame-ancestors`) and the `hp_extra_notes` honeypot. Files: `.github/workflows/deploy.yml`, `handoff.md`.

- **Commit `dc33f756` — Performance & UX (site review #4):**
  - **MIF master lookups:** Create Application's single-member "is this person on the MIF?" checks (MIF search button, single-auth PDF parse, skeleton create) each re-read every `ils_mif_master_members` doc (~880 rows with original columns). The matcher is deliberately fuzzy (leading zeros, last-8 MRN, MRN↔CIN cross-match, single-name match), so exact Firestore `where` queries could falsely say "not on MIF"; instead the full list is now cached per browser session for 90 s (`src/lib/ils-mif-master-cache.ts`, concurrent lookups share one read) and invalidated by every master write in `ils-mif-consolidator-sync.ts` (skeleton created, pushed to Caspio, stale-Caspio cleared, declined, undeclined). The spreadsheet-run skeleton map now queries only rows with `skeletonApplicationId` instead of the whole collection. Full-roster reads in the consolidator / monthly report / statistics are unchanged (they need every row).
  - **Address labels:** one wording in `mcp-member-address.ts` (`MCP_ADDRESS_LABEL/HINT`, `CURRENT_LOCATION_LABEL/HINT`) used by Quick View, CS Summary Step 2 (section heading "Current Address" → "Current Location"; hint shown to admins), the eligibility dialog, and the admin form review page ("Customary Residence" → "MCP Address for Member"). Service Request Form PDF labels the member address "MCP Address for Member" / "MCP City / State / ZIP" (was "Address").
  - **Push to Caspio readiness strip:** readiness rules moved out of `PushToCaspioDialog` into pure `computeCaspioPushReadiness` (`[applicationId]/components/caspio-push-readiness.ts`, logic unchanged). New `CaspioPushReadinessStrip` in the application page's sticky header lists every missing required item (hidden once pushed or when inactive); the "Required before Push to Caspio" line by the button uses the same function (was a third hand-copied version). Verified on a live application.
  - Tests: `caspio-push-readiness.test.ts`, `ils-mif-master-cache.test.ts` (15/15 pass). Verified `tsc`, lint, `next build`. Files: above plus `create/page.tsx`, `[applicationId]/page.tsx`, `EligibilityCheckQuickAction.tsx`, `Step2.tsx`, `ApplicationQuickView.tsx`, `QuickViewMcpAddressFields.tsx`, `admin/forms/review/page.tsx`, `mif-service-delivery-form.ts`, `handoff.md`.

- **Commit `e7b0f3b4` — Dependencies (site review #3):** `next` 15.0.7 → **15.5.31** (and `eslint-config-next` to match) — 15.0.7 had a critical middleware authorization bypass (CVE-2025-29927: a crafted `x-middleware-subrequest` header skipped `middleware.ts`, i.e. the admin page gate and the production block on test/debug APIs; admin API routes do their own auth) plus later RCE/DoS advisories. `genkit` / `@genkit-ai/google-genai` pinned to exact `1.27.0` (were `*`). `xlsx` 0.18.5 (npm, abandoned; prototype-pollution + ReDoS advisories) → SheetJS's own **0.20.3** tarball (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, same API). `npm audit fix` (non-breaking): production advisories 8 critical / 24 high → **0 critical / 9 high**; the 9 left need major upgrades (`firebase` 13, `zod` 4, `next` 16) — not done. `t2038-claims.ts` no longer statically imports `xlsx` (the Applications list, application detail and Create App pages imported it just for `isKaiserPlan`, so they shipped the whole spreadsheet library); `buildT2038TrackerWorkbook` is now async and loads `xlsx` on demand. `.githooks/pre-push` now also runs `next lint --dir src --quiet` (errors only, ~20 s; `next build` skips lint); fixed the 4 existing lint errors (unused vars). Verified: `tsc`, lint clean, `npm test` 13/13, `next build` on 15.5.31. **Restart `npm run dev`** after pulling. Files: `package.json`, `package-lock.json`, `.githooks/pre-push`, `src/lib/t2038-claims.ts`, `admin/tools/t2038-claims/page.tsx`, `admin/tools/kaiser-t2038-claim-audit/page.tsx`, `api/admin/kaiser-t2038-claim-audit/route.ts`, `cs-summary-form/components/Step2.tsx`, `handoff.md`.

- **Commit `bfeece75` — Service Request Form download: clear message when the PDF code chunk is stale:** MIF Consolidator **Download form** failed with "Loading chunk …pdf-lib… failed" — the browser tab had been open across a dev-server recompile, so the lazily loaded `pdf-lib` chunk 404'd (same happens in production when a deploy lands while a tab is open). After a page refresh the download works (verified: Brinson, Shuntinee PDF generated). `buildMifServiceDeliveryPdf` now catches the failed import and says "The app was updated since this page was opened. Refresh the page and try again." Files: `src/lib/mif-service-delivery-form.ts`, `handoff.md`.

- **Commit `59b0e430` — No Push to Caspio without a Medi-Cal number:** `extractMediCalNumberFromApplication` no longer accepts MRN-named keys in its fallback scan (it used `looksLikeMedicalNumberField`, which also matched `memberMrn` / `Medical_Record_Number`), so the MRN can no longer be sent as the Medi-Cal number. `push-cs-summary` now rejects every push without a Medi-Cal/CIN (`missing-medical-number`, previously skeleton pushes only). Exceptions: Health Net, where the member's MRN *is* the Medi-Cal CIN (existing rule), and `updateExistingOnly` workflow syncs for members already in Caspio (ILS/claims sync). The Push to Caspio dialog already required a Medi-Cal number. Resolves the open question in the `0adc891d` entry. Files: `src/lib/cs-summary-caspio-mapping.ts`, `cs-summary-caspio-mapping.test.ts`, `api/admin/caspio/push-cs-summary/route.ts`, `handoff.md`.

- **Commit `016cddfb` — Review fixes to the security batch (`829915e2`):** Eligibility-check limit was 5/hour per IP (too low for shared hospital / clinic networks, and `x-forwarded-for` can be spoofed to dodge it): now 30/hour per IP **plus** a 300/hour site-wide cap, counted only after validation and the service-area check pass. Honeypot field renamed `website` → `hp_extra_notes` so browser autofill cannot fill it and silently drop a real referral. `/api/translate` also gets a site-wide cap (3,000 per 10 min) via new `checkIpAndGlobalRateLimit`. HSTS no longer sends `includeSubDomains` (site is on the `connectcalaim.com` apex; that would force HTTPS on every other subdomain). Reverted `compiler.removeConsole` — it also stripped server `console.log` (Caspio push, cron, webhook operational logs in Cloud Logging); the specific secret/password logs stay removed. Verified the moved CS Summary mapping and member-files builder are line-for-line identical to the originals (except the intended `toCaspioDate` fix) and the shared Quick View keeps every field the old copies showed. Verified: `tsc`, `npm test` 13/13, `next build`. Files: `src/lib/api-rate-limit.ts`, `api/eligibility-check/route.ts`, `eligibility-check/page.tsx`, `api/translate/route.ts`, `next.config.ts`, `handoff.md`.

- **Commit `3336f855` — Service Request Form MCP address never uses ISP / current location:** `caspioCachedMemberToMifServiceDeliveryIdentity` no longer falls back to `ISP_Current_Address/City/State/Zip` (or generic `State`) for the member address; it uses only `Member_*` (MIF) and `Normal_Housing_*` (staff eligibility input), adding `Normal_Housing_Address`. Rule: **MCP Address for Member** (`Normal_Housing_*`) and **Current Location** (`Name_Where_Residing`, `Current_Address*`) are distinct and never fill each other. Files: `src/lib/mif-service-delivery-form.ts`, `handoff.md`.

- **Commit `0adc891d` — Maintainability from site review (shared Quick View, page split, Caspio mapping module, tests):** One shared `ApplicationQuickViewDialog` (`src/components/admin/ApplicationQuickView.tsx`, `staff` / `portal` variants) replaces four hand-copied CS Summary Quick Views (application detail, applications table, pathway ×2); staff variant is the former application-page superset (secondary ISP contacts, Client_ID2, notes). Application detail page went 11,798 → ~10,860 lines: member file naming helpers moved to `src/lib/member-file-names.ts`, the member-files list builder to `[applicationId]/member-file-entries.ts`, and **Files in Application** to `components/MemberFilesDialog.tsx` — it was a component declared inside the page (remounted every render) and mounted twice on one shared open flag; now one controlled dialog with plain trigger buttons. Pure CS Summary → Caspio mapping (~840 lines: canonicalize, field lookup, Sex / legal rep / ICD / CalAIM status coercions, WHERE clauses) moved from `push-cs-summary/route.ts` (2,798 → ~2,060 lines) to `src/lib/cs-summary-caspio-mapping.ts`; `toCaspioDate` now parses `YYYY-MM-DD` as a calendar date (same result on the UTC server, no day shift locally). New tests: `mcp-member-address.test.ts`, `cs-summary-caspio-mapping.test.ts`, `member-file-names.test.ts`; `npm test` (`scripts/run-unit-tests.mjs`) runs every `src/**/*.test.ts` (13/13 pass) and `.githooks/pre-push` now runs it after `tsc`. **Open question:** `extractMediCalNumberFromApplication` falls back to the MRN when no Medi-Cal number is on file (MRN keys match its "medical number" scan), so canonicalize can fill `memberMediCalNum` with the MRN for the push — test documents current behavior; confirm whether that is intended. Verified: `tsc`, eslint on touched files, `next build`. Files: above plus `AdminApplicationsTable.tsx`, `pathway/page.tsx`, `[applicationId]/page.tsx`, `MemberDocumentsQuickActions.tsx`, `QuickViewMcpAddressFields.tsx` (removed deprecated wrapper), `package.json`, `handoff.md`.

- **Commit `829915e2` — Security hardening from site review:** Public `/api/eligibility-check` now has a per-IP rate limit (5/hour) and a hidden `website` honeypot field (bots get a fake success); the unused stub `GET` was removed and the submit log no longer prints member name / requester email. Public `/api/translate` caps batch size (100 texts, 2,000 chars each, 30,000 total), rate-limits per IP (120 per 10 min), validates `source`, and no longer falls back to the browser-exposed `NEXT_PUBLIC_GOOGLE_TRANSLATE_API_KEY` (production uses the `GOOGLE_API_KEY` secret). Rate limits live in Firestore `api_rate_limits` with hashed IP doc ids and an `expiresAt` field (optionally add a Firestore TTL policy on it); the limiter fails open if Firestore errors. `next.config.ts` adds security headers (HSTS, nosniff, `X-Frame-Options: SAMEORIGIN`, Referrer-Policy, Permissions-Policy allowing self geolocation/camera, CSP `frame-ancestors 'self'; base-uri 'self'`) and strips `console.log/info/debug` from production builds (warn/error kept) — *limits, honeypot name, HSTS and console stripping revised in the review-fixes entry above*. Removed the Caspio client-secret / base64-credential prefix logs, the dev-only force-password-update password log + echo, and the no-op dev branch in reset-password-confirm. Deleted stale `src/firestore.rules` (`firebase.json` deploys root `firestore.rules`). Middleware now restricts `/admin/development-testing`, `email-test`, `test-emails`, `test-google-maps`, `test-notifications`, `notification-demo` to super admins (`/admin/caspio-test` stays open — Push to Caspio links to it for mappings). Files: `src/lib/api-rate-limit.ts` (new), `api/eligibility-check/route.ts`, `eligibility-check/page.tsx`, `api/translate/route.ts`, `next.config.ts`, `middleware.ts`, `caspio-single-publisher.ts`, `api/auth/force-password-update/route.ts`, `api/auth/reset-password-confirm/route.ts`, `.env.example`, `docs/ENVIRONMENT_VARIABLES.md`, `handoff.md`.

- **Commit `eade2988` — MCP Address required to finish Kaiser eligibility:** Staff cannot mark **CalAIM Eligible** until MCP Address for Member (street/city/state/ZIP) is complete; if not on MIF they enter it from the Kaiser portal in the eligibility dialog. Marking Eligible auto-saves the address. Files: `EligibilityCheckQuickAction.tsx`, `page.tsx` (saveMcpNormalHousing returns boolean), `handoff.md`.

- **Commit `722bf644` — MCP Address for Member from MIF on admin CS Summary + Quick View:** Portal customary address stays hidden. Admin CS Summary / Quick View show a separate **MCP Address for Member** block (street/city/state/ZIP), hydrated from MIF / create-app / notes when present; eligibility prefills it for all Kaiser plans; Kaiser Push to Caspio requires a complete address (enter from Kaiser portal if MIF blank). Files: `mcp-member-address.ts`, `QuickViewMcpAddressFields.tsx`, `CsSummaryFormCore.tsx`, `Step2.tsx`, `schema.ts`, eligibility + push dialog, application detail / applications table / pathway Quick Views, printables, `push-cs-summary/route.ts`, `handoff.md`.

- **Commit `2a8b5530` — Claim Audit SDS steps + Ready-to-push card + past EDI Step 3:** Removed **H2022 not sent**. Inputted opens SDS steps (select → EDI → Mark Submitted/Pending/today). **Ready to push to Caspio** is its own filter card (insert blank months — not SDS). Generated SDS 837P log rows are numbered (#1…), get one-click **Step 3**, and grey out when Step 3 was logged or live Caspio already has Claim Submitted on that batch’s PKs (Override re-enables). Step 3 also warns before overwriting already-submitted rows. Files: `kaiser-t2038-claim-audit/page.tsx`, `KaiserSdsEdiFileLogCard.tsx`, `kaiser-sds-edi-file-log.ts`, `kaiser-sds-claims/runs/route.ts`, `kaiser-t2038-claim-submit/route.ts`, `handoff.md`.

- **Commit `11c22123` — SDS batch confirm + Claim Audit / SDS merge:** After SDS EDI download, one checkbox confirms the whole batch was uploaded; Update Caspio then writes `Claim_Status` = Claim Submitted, `Claim_Acceptance` = Pending, and `Claim_Submit_Date_To_MCP` (date input). Old `/admin/tools/kaiser-sds-claims` redirects to Claim Audit (`?focus=sds`); Tools nav is a single **Kaiser T2038 Claim Audit / SDS** entry. `list_unsubmitted` also soft-deletes Firestore inventory when a blank PK is gone from Caspio (Refresh from Caspio remains a full live scrape). Files: `kaiser-t2038-claim-audit/page.tsx`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-t2038-claim-audit.ts`, `kaiser-sds-claims/page.tsx`, `layout.tsx`, `handoff.md`.

- **Commit `431ee3d2` — T2038 blank-status spacing + Claim Audit UX:** Restore ≥30-day DOS spacing with one-claim-per-month kept; allow Auth_End short-gap exception for an extra open month (flagged in activity / pushed log / SDS console). Fix false duplicate blanks from Claim_Number compact inventory ghosts (Andrade). Collapse Generated SDS 837P files by default; value cards filter and scroll to the member list. Unit test: `npx tsx src/lib/kaiser-t2038-one-claim-per-month.test.ts`. Files: `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-connections-claim-submit.ts`, `t2038-claims.ts`, claim-audit + claim-submit + SDS members routes, Claim Audit UI, `KaiserSdsEdiFileLogCard.tsx`, tests, `handoff.md`.

- **Commit `31d70e0f` — Kaiser T2038 one claim per calendar month (replaces 30-day gap):** Blank-status / SDS / push readiness no longer require ≥30 days after last claimed DOS. Rule is one Caspio claim row per member per `YYYY-MM` (blank or submitted). Duplicate months are detected and shown on Claim Audit; SDS/push blocks extras. Next claim due = next open calendar month. Claim Audit Sample CMS-1500 starts collapsed. Local verify after Refresh from Caspio: Inputted · no Claim_Status rose from 1→2; Duplicate month claims showed 27 members. Unit test: `npx tsx src/lib/kaiser-t2038-one-claim-per-month.test.ts`. Files: `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-connections-claim-submit.ts`, `t2038-claims.ts`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-sds-claims/members/route.ts`, Claim Audit + SDS claims UI, `kaiser-t2038-one-claim-per-month.test.ts`, `handoff.md`.

- **Commit `fcae27c8` — Action items + Documents Received review sync:** My Docs / Kaiser Mgr Actions (and single-member staff doc chips) deep-link to the member pathway when there is one pending target; Kaiser Mgr Actions tracks member URLs. Documents Received drops reviewed members by building the reviewed map from every application path copy and same-member form review, including clear-route fields. Local verify: My Docs(1) and Kaiser Mgr Actions(1) opened the pending Kaiser pathway; Documents received dropped from ~19 to 16 and no longer listed Lee Nixon / Thanh Vu under Ejarinne. Files: `layout.tsx`, `handoff.md`.

## Changes 2026-12-16

- **Commit `6639771f` — Create App Not in Caspio card uses the live shared-master count:** Opening Pull from MIF showed the saved run total (8) and then dropped after Refresh Consolidated Run. The card no longer reads dated-run totals. Pull from MIF live-loads the shared master list, the same source as consolidator Load Latest, then live-checks Caspio. The card stays blank until that live count is ready. Search MIF Master List also reads the shared master, so a member who is on the master but missing from the latest run snapshot still matches. An older run picked in the dropdown still loads that dated snapshot. Local verify: Pull from MIF showed a blank card while the live check ran, then **Not in Caspio 1** with 1 skeleton still needing Caspio push. Consolidator Load Latest also showed Not in Caspio 1. Files: `page.tsx` (Create Application), `MifPullPanel.tsx`, `SpreadsheetMemberPicker.tsx`, `handoff.md`.

- **Commit `dcfaf489` — MIF consolidator skeleton pathway + Create App live Caspio miss:** Skeleton-on-file rows that are still not in Caspio now show **Open application pathway** under the status badge and in the row action column, linking to `/admin/applications/[id]` so staff can finish the Caspio push. Create App no longer treats a saved run/master “in Caspio” flag as final. Search and Refresh Consolidated Run live-check Kaiser Caspio; a miss keeps the skeleton on **Skeletons still need Caspio push** and search reports that the skeleton is already created, with the same pathway link. A live miss also clears the stale saved Caspio flag on the master and run member. Local verify on `/admin/tools/ils-mif-consolidator`: Load Latest, Not in Caspio filter showed the pathway link on each skeleton row; opening one link loaded the skeleton application pathway with Push to Caspio available (push was not clicked). Create App Refresh Consolidated Run showed 3 skeletons still needing Caspio push. Master search of one of those members reported the skeleton reason and opened the same pathway. Files: `MasterRowsTable.tsx`, `page.tsx` (Create Application), `MifPullPanel.tsx`, `create-application-types.ts`, `ils-mif-consolidator-sync.ts`, `handoff.md`.

- **Commit `9cf722f4` — H2022 Status page refreshes every field, including H2022_Status:** The Authorization Dates table was still showing blank `Kaiser_H2022_Status`, while Caspio `H2022_Status` was already on the cached rows (and already visible on the RCFE lookup). The main table, filter, sort, and search now use Caspio `H2022_Status`, falling back to `Kaiser_H2022_Status` only when `H2022_Status` is blank. Global on-demand refresh of either list pulls Caspio once and rewrites both Firestore caches and both on-screen lists. Per-member Update replaces that member on both lists, including H2022_Status, Kaiser Status, assignment, requested date, authorization dates, RCFE, and county. Local verify on `/admin/tools/h2022-claim-checker`: main column is **H2022_Status**; Active filter showed 52 rows all Active; one Authorization Dates row update and one RCFE lookup row update kept H2022_Status and the other visible fields; **Refresh H2022 Status from Caspio** and **Refresh Caspio list** each pulled 513 Kaiser members and updated both lists (auth H2022_Status counts included Active 51, Inactive 88, Requested ILS 15). Files: `h2022-claim-checker/page.tsx`, `h2022-status/route.ts`, `handoff.md`.

- **Commit `5366d5ce` — SDS 837P box 1 Other and box 11d No:** The 4:42 PM Claim Audit SDS file already sent `SBR09 CI` and omitted Loop 2320. The SDS CMS-1500 image still left box 1 Other unchecked and box 11d Yes/No blank. SDS maps commercial `CI` away from the Other checkbox, so the generator now sends `SBR09 11` (Other Non-Federal Programs). Box 11d stays No by omitting Loop 2320 / OI; the in-app sample already shows Other and 11d No. Download a new 837P and upload that file to SDS so View Image can reprint those boxes. Local Claim Audit SDS EDI for 1 selected inputted claim: `SBR09 11`, no Loop 2320. Claim Audit and SDS claims samples both show X Other and 11d X No. Files: `x12-837p.ts`, `x12-837p.test.ts`, `handoff.md`.

- **Commit `8d92ce02` — SDS 837P restored to this morning’s CMS-1500 claim form:** The 12/15 restore made Claim Audit SDS downloads print Medicaid, a single DOS, `T2038-{Client_ID2}-{DOS}` in box 26, blank 24I/24J, and no facility. SDS download and the sample claim now match the 12/16 form: box 1 **Other** (`SBR09 CI`), 11d **No**, 24A From **and** To = DOS (`DTP*472*RD8`), 24H blank, 24I **ZZ**, 24J **251B00000X**, box 26 **Client_ID2**, box 29 blank, box 31 **BLOOME, JASON** with no signature (`CLM06 N`), boxes 32/33 Connections Care Home Consultants, 32A/33A NPI **1508537325**. If the same Client_ID2 appears twice in one file, the second CLM01 is `Client_ID2-DOS` so the 837 stays unique. Local Claim Audit SDS EDI for 14 inputted claims: 14 unique CLM01, 13 Client_ID2-only, CI, RD8, rendering + facility. Files: `x12-837p.ts`, `x12-837p.test.ts`, `kaiser-sds-t2038-claims.ts`, `kaiser-t2038-connections-claim-submit.ts`, `kaiser-sds-cms1500.ts`, `kaiser-sds-cms1500.test.ts`, `KaiserSdsCms1500Sample.tsx`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-sds-claims/page.tsx`, `handoff.md`.

- **Commit `8d92ce02` — Kaiser 837P generated-file log on Claim Audit and SDS claims:** Both pages list stored SDS 837P batches and can re-download the same `.edi`. Claim Audit saves the file when SDS EDI is built; the SDS claims page saves after download. Older metadata-only logs still list, without a stored file. Files: `kaiser-sds-edi-file-log.ts`, `kaiser-sds-edi-file-log.test.ts`, `KaiserSdsEdiFileLogCard.tsx`, `kaiser-sds-claims/runs/route.ts`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-t2038-claim-audit/page.tsx`, `kaiser-sds-claims/page.tsx`, `handoff.md`.

- **Commit `5d67a07f` — SDS 837P restored to the 12/15 file SDS processed:** Today’s Claim Audit SDS download was rejected by Stream with “Non-standard EDI file detected.” The 12/16 file used `SBR09 CI`, `CLM06 N`, same-day `DTP*472*RD8`, rendering/facility loops, and `CLM01` = Client_ID2 only (14 claims, 13 unique IDs). SDS had processed the 12/15 file with `MC`, `CLM06 Y`, `DTP*472*D8`, submitter PER only, and unique `CLM01` `T2038-{Client_ID2}-{DOS}`. Generator and CMS-1500 sample now match that accepted 837P. Local Claim Audit SDS EDI for 14 inputted claims: ISA 105, 14 unique CLM01, MC, D8, one PER. Files: `x12-837p.ts`, `x12-837p.test.ts`, `kaiser-sds-t2038-claims.ts`, `kaiser-sds-cms1500.ts`, `kaiser-sds-cms1500.test.ts`, `KaiserSdsCms1500Sample.tsx`, `handoff.md`.

- **Commit `7d6198b5` — Kaiser SDS Claims under Kaiser tools + Claim Audit CMS-1500 sample:** Tools menu now lists **Kaiser SDS Claims (837P)** in the Kaiser section next to Claim Audit. Claim Audit shows the same filled CMS-1500 sample as the SDS claims page, using each inputted blank Claim_Status claim’s date of service so staff can confirm the form before SDS upload. Local verify: Tools → Kaiser shows SDS Claims after Claim Audit; Health Net still has T2038 Claims (Claim.MD) only. Claim Audit sample loaded 14 inputted claims, first claim filled (Other, MRN, DOB, address, T2038, charge, facility), Next stepped to claim 2 of 14. SDS claims page sample still fills. Unit test: `npx tsx src/lib/kaiser-sds-cms1500.test.ts`. Files: `layout.tsx`, `kaiser-t2038-claim-audit/page.tsx`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-sds-cms1500.ts`, `kaiser-sds-cms1500.test.ts`, `handoff.md`.

- **Commit `d63e01dd` — Kaiser T2038 Claim Audit — Inputted / Claimable keep Authorization Ended:** Default CalAIM_Status filter is Authorized + H2022, which hid members now at `Authorization Ended`. The **Inputted · no Claim_Status** and **Claimable** cards, queues, member-list coverage filters, and Preview & push ready list now also keep Authorization Ended so staff can submit back-claims whose DOS is inside the past authorization window. Gap / no-claims-yet views stay Authorized + H2022. Local audit: default list still Authorized/H2022 only; Inputted queue 10 Authorized members; Claimable coverage 101; current snapshot has 16 Authorization Ended members and 0 of them currently in Inputted or Claimable. Files: `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-claim-audit-status.test.ts`, `kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Commit `1a324574` — MIF Consolidator Load Latest keeps members hidden by leftover duplicate docs:** Shared master can store the same person twice (padded MRN doc marked `duplicate_in_batch`, plus the real Caspio row). Load Latest always kept the first doc, then dropped every `duplicate_in_batch` row, so members such as Robert Edwards disappeared on a fresh load even though they remained in an older in-memory session. Dedupe now prefers the real Caspio/MIF row, merges identity fields, and restores a normal merge status. Local Load Latest + search `edwards` showed Robert Edwards (In Caspio, Authorized) and Don Edwards; master list total 884. Unit test: `npx tsx src/lib/ils-mif-parse-dedupe.test.ts`. Files: `ils-mif-parse.ts`, `ils-mif-parse-dedupe.test.ts`, `ils-mif-consolidator/page.tsx`, `handoff.md`.

- **Commit `de9b1cea` — Kaiser T2038 Auth Number Check — address mismatch shows Caspio vs MIF + RCFE:** Address mismatch / Caspio-blank rows now list the Caspio Normal Housing address and the MIF residential address in the table. Each of those rows also shows Caspio `RCFE_Name` (or that none is on file) and whether the Caspio address matches the RCFE address. Expand a row for the RCFE address card. Files: `kaiser-t2038-auth-check/page.tsx`, `kaiser-t2038-auth-digit-check.ts`, `kaiser-t2038-auth-digit-check.test.ts`, `handoff.md`.

- **Commit `d3f008c0` — Kaiser T2038 Auth Number Check — update Caspio from MIF + Normal Housing check:** `/admin/tools/kaiser-t2038-auth-check` can write the latest full MIF T2038 authorization number to Caspio `Authorization_Number_T2038` (per member or all updatable rows). It also compares latest MIF Member Residential Address / City / Zip (state from MIF when present, otherwise `CA`) to Caspio `Normal_Housing_Street`, `Normal_Housing_City`, `Normal_Housing_State`, `Normal_Housing_Zip`, and can update those Caspio fields from the MIF per member or all mismatched records. Confirm dialog before writes. Files: `kaiser-t2038-auth-check/page.tsx`, `kaiser-t2038-auth-digit-check/route.ts`, `kaiser-t2038-auth-digit-check.ts`, `kaiser-t2038-auth-digit-check.test.ts`, `handoff.md`.

- **Commit `d49a3b75` — Kaiser SDS sample claim — blank amount paid and no physician signature:** Box 29 amount paid is blank on a new T2038 claim (nothing has been paid yet; the sample had been hard-coded to `$0.00`). Box 31 physician signature and date are empty, and 837P `CLM06` is `N`. Files: `kaiser-sds-cms1500.ts`, `KaiserSdsCms1500Sample.tsx`, `kaiser-sds-cms1500.test.ts`, `x12-837p.ts`, `x12-837p.test.ts`, `handoff.md`.

- **Commit `44dc9cf9` — Kaiser SDS claims page layout + required billing defaults:** Section 2 now includes required SDS/CMS-1500 fields (provider/organization name, rendering Jason Bloome, facility name/NPI, billing phone, taxonomy, accept assignment) and starts collapsed/expandable. Section 3 is the sample CMS-1500 with the first claimable member shown. Download 837P is section 4, collapsed and expandable. Billing name/NPI satisfy the old EDI “Provider / organization name” gap. Files: `kaiser-sds-claims/page.tsx`, `t2038-claims.ts`, `kaiser-sds-t2038-claims.ts`, `kaiser-sds-cms1500.ts`, `x12-837p.ts`, `handoff.md`.

- **Commit `b635a174` — Kaiser SDS 837P CMS-1500 field match + sample claim:** SDS EDI now files box 1 as Other (`SBR09 CI`), omits other insurance so 11d is No, sends 24A From/To as the same DOS (`DTP*472*RD8`), leaves 24H EPSDT blank (does not send N), adds rendering taxonomy `PRV*PE*PXC*251B00000X` (24I ZZ / 24J), patient account CLM01 = Caspio `Client_ID2` only, rendering provider Jason Bloome (box 31), service facility Connections Care Home Consultants with NPI 1508537325 (box 32/32A), billing 33B taxonomy `251B00000X`. `/admin/tools/kaiser-sds-claims` shows a member-by-member filled CMS-1500 sample. Member DOB now reads Caspio `Birth_Date` so box 3 fills. Files: `x12-837p.ts`, `kaiser-sds-t2038-claims.ts`, `t2038-claims.ts`, `kaiser-sds-cms1500.ts`, `KaiserSdsCms1500Sample.tsx`, `kaiser-sds-claims/page.tsx`, `x12-837p.test.ts`, `kaiser-sds-cms1500.test.ts`, `handoff.md`.

- **Commit `b635a174` — Kaiser T2038 Auth Number Check datapage:** Tools → Kaiser → **Kaiser T2038 Auth Number Check** (`/admin/tools/kaiser-t2038-auth-check`). Compares Caspio `Authorization_Number_T2038` to every current master MIF, consolidation-run snapshot, and saved upload row for the member. Flags missing digits, blank Caspio auth, and mismatches before claim submit. Expand a row for each MIF auth number; Refresh from Caspio; CSV download. Files: `kaiser-t2038-auth-check/page.tsx`, `kaiser-t2038-auth-digit-check/route.ts`, `kaiser-t2038-auth-digit-check.ts`, `layout.tsx`, `handoff.md`.

- **Commit `b635a174` — Kaiser Referral Generator — staff enter current cost / how paid:** Required **Current cost and how it's being covered** is no longer prefilled from Caspio (`Current_Cost_and_How_Covered`, `Room_and_Board_Amount`, query params, or other member fields). The generator does not pass `alft22CurrentCost`; the printable form starts blank for staff to type. Draft restore only keeps a value staff typed on this form. Step 1 and the packet stay in sync without wiping a staff-typed value. Files: `kaiser-referral-generator/page.tsx`, `forms/kaiser-referral/printable/page.tsx`, `PrintableKaiserReferralForm.tsx`, `handoff.md`.

## Changes 2026-12-15

- **Commit `148fd58e` — SDS resubmit + ZIP+4 + Update Caspio Claim Submitted:** Staff can reopen/resubmit SDS claims individually after a failed upload (Shannon Daniel PKs 23958–23960, Perez Carlos PK 24128). Billing N4 uses ZIP+4 `922625353`. After SDS upload, **Update Caspio · Claim Submitted** writes `Claim_Status` and today’s `Claim_Submit_Date_To_MCP`. Files: `kaiser-t2038-claim-audit/page.tsx`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-t2038-claim-audit.ts`, `t2038-claims.ts`, `kaiser-sds-t2038-claims.ts`, `x12-837p.ts`, `handoff.md`.

- **Commit `c15b5ac4` — SDS 837P add required Submitter EDI Contact Information (PER):** SDS rejected uploads with “Required segment (Submitter Edi Contact Information) missing, PER”. Loop 1000A now emits `PER*IC*{org}*TE*8003305993*EM*calaim@carehomefinders.com` immediately after `NM1*41`. Files: `x12-837p.ts`, `kaiser-sds-t2038-claims.ts`, `handoff.md`.

- **Commit `cb20cf22` — Kaiser T2038 claim audit cards selectable + SDS download fix:** Top summary cards (Incomplete / No claims yet / Complete / All) and value cards filter the member list with a selected ring. **No claims yet** opens the filtered queue and **SDS prepare** for members who already have blank Claim_Status Caspio rows. SDS EDI download appends the `<a>` to the DOM (detached clicks were a no-op); EDI builder falls back to member-cache DOB/MRN when claim body fields are blank. Files: `kaiser-t2038-claim-audit/page.tsx`, `kaiser-t2038-connections-claim-submit.ts`, `kaiser-t2038-claim-submit/route.ts`, `handoff.md`.

- **Commit `f1cae99b` — Kaiser T2038 SDS selection + Health Net exclusion + blank-status DOS rules:** Member clicks open SDS checkmarks for all blank-status rows (not only Shannon Daniel); SDS batch pre-selects inventory; Health Net (e.g. 10979) dropped from SDS via claim MCP / member CalAIM_MCO; blank Claim_Status queue limited to last 3 months, DOS ≤ today, ≥30 days after last claimed DOS. Files: `kaiser-t2038-claim-audit/page.tsx`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-t2038-claim-audit/route.ts`, `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-connections-claim-submit.ts`, `handoff.md`.

- **Commit `fe05cf4b` — Staff sign-in speed + T2038 blank Claim_Status fixes:** Faster admin login (shorter claim wait, lighter admin-session, deferred Action Items listeners). Blank-status queue ignores unlinked Caspio orphans (e.g. Ganguet), force-scrapes on Refresh from Caspio, and limits blank Claim_Status / SDS to the last 3 months. Files: `AdminLoginClient.tsx`, `admin-session/route.ts`, `use-admin.ts`, `layout.tsx`, `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-claim-audit/page.tsx`, `kaiser-t2038-claim-audit/route.ts`, `kaiser-t2038-claim-submit/route.ts`, `handoff.md`.

## Changes 2026-11-25

- **Commit `cab24062` — MCP address polish + Applications submenu + Kaiser On-Hold:** MCP section renamed **MCP Address, City, State, Zip** (blank until staff enter; Name optional). High-use submenu: **Applications** after Create Application; removed SW ISP Assignments. Kaiser Status pre-push includes **On-Hold**. Files: `EligibilityCheckQuickAction.tsx`, `PushToCaspioDialog.tsx`, `shared.tsx`, `KaiserStatusQuickAction.tsx`, `page.tsx`, `layout.tsx`, `handoff.md`.

- **Commit `950ccfef` — Kaiser auth-request MCP / Normal Housing at eligibility:** For T2038 **auth request** apps (not auth-already-received), Eligibility check lets staff manually enter managed care plan address before Caspio push: `Normal_Housing_Name`, `Street`, `City`, `State`, `Zip`. Saved on the application (also customary aliases), required on Push to Caspio (non-skeleton), and push-cs-summary writes those Caspio fields for claims. Auth-from-Kaiser intake still uses values from the auth packet. Files: `EligibilityCheckQuickAction.tsx`, `page.tsx` (application detail), `PushToCaspioDialog.tsx`, `push-cs-summary/route.ts`, `handoff.md`.

- **Commit `0ab8c51d` — Assigned staff full Kaiser/HN list for reassignment:** Dropdown was Admin/Super Admin ∩ plan-staff only (often empty / missing Melissa). Now lists **all** users marked Kaiser staff (or Health Net staff), shows current assignee, reassign via dropdown, re-notify same staff. Files: `StaffAssignmentDropdown.tsx`, `AssignedStaffQuickAction.tsx`, `handoff.md`.

- **Commit `04f03fe1` — Assigned staff dropdown blank + H2022 Requested column order:** When `assignedStaffId` was set but the person was no longer in the eligible Admin + Kaiser/HN staff list, Radix Select rendered empty — keep the current assignee in the options (and allow re-notify). Also moved **H2022 Requested** (and per-row Caspio refresh) immediately after **Kaiser Status**. Files: `StaffAssignmentDropdown.tsx`, `h2022-claim-checker/page.tsx`, `handoff.md`.

- **Commit `23c990b2` — Kaiser T2038 Auth ended / H2022 still claimable queue:** “No longer authorized” previously excluded **H2022** (treated as active), so auth-ended H2022 with remaining gaps were hidden. Queue is now **Auth ended — still claimable**: T2038 auth dates ended (includes H2022), billed before, with open gaps or unpushed claimable months in the last 3 months. Blank Claim_Status still under H2022 not sent / Inputted. File: `kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Commit `70f61d9b` — Kaiser T2038 already inputted → SDS only (no Caspio re-insert):** Claims already in Caspio with blank Claim_Status are **not** re-pushed as new rows. Workflow: **Already inputted → SDS batch** / queue **SDS batch** → select PK rows → download 837P (`edi_unsubmitted`) → after SDS transmit, set **Claim_Submit_To_MCP** date and **Mark Claim Submitted** (`mark_sds_submitted`) which updates Caspio `Claim_Status=Claim Submitted` + `Claim_Submit_To_MCP`, refreshes claim inventory, and appends Firestore `kaiser_t2038_sds_submit_log` (+ activity). New months still use Preview/Push insert. Tool-pushed log remains for claims this app inserted. API: `list_unsubmitted` | `edi_unsubmitted` | `mark_sds_submitted` | `list_sds_submitted`. Files: `kaiser-t2038-claim-submit/route.ts`, `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-claim-audit/page.tsx`, `ClaimableClaimSubmitModal.tsx`, `handoff.md`.

- **Commit `8d0882f0` — Kaiser T2038 claim push: no future DOS / 30-day lock / pushed log / SDS select:** Cannot push to Caspio or SDS when Date_of_Service is after today (e.g. Rachel Breton suggested 12/30/2026) or when &lt;30 days since last claimed DOS. Claim preview skips not-ready months (no modal for future/waiting claims — shows **Not yet**). **Claimable for preview** = Caspio-pushed months with blank Claim_Status (Preview shows all for that member); leaves the list once Claim_Status is any non-blank value. **Inputted · no Claim_Status** coverage filter + queue lists all Caspio-inputted rows with blank Claim_Status — card **rows** vs badge **members**. Blank-status count no longer double-counts dual Client_ID2/name indexes (Daniel Shannon showed 14 instead of Caspio’s 7); saved snapshots normalize count to unique DOS on load. Prefer primary Date_of_Service when collecting DOS. CSV download on Members + unsubmitted queue (name, DOB, MRN, DOS, statuses). Ready-to-push (notes on file + timing OK) stays on **Preview & push ready to Caspio**. Already-pushed months stay locked unless staff override with a reason. Every successful push appends to Firestore `kaiser_t2038_claims_pushed_log`. **Pushed claims log / SDS batch** lets staff select logged claims and download 837P for SDS testing. Files: `kaiser-t2038-connections-claim-submit.ts`, `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-claim-submit/route.ts`, `ClaimableClaimSubmitModal.tsx`, `kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Commit `c47bc187` — H2022 RCFE lookup per-member Caspio refresh visible:** Sticky leftmost **Caspio** refresh column on Kaiser no-H2022 / no-RCFE lookup (was easy to miss at the far right). Row refresh still updates/removes that member from the cached list. Files: `h2022-claim-checker/page.tsx`, `handoff.md`.

- **Commit `0f394bf1` — RCFE Bulk Email manual recipients + log:** Gmail recipient list supports **Add to list & log** (comma/space emails + optional note). Manual adds stay when Caspio list is rebuilt; removable chips; Firestore log `rcfe_bulk_email_additional_logs` + send audit when bulk includes manual emails. Files: `rcfe-bulk-email/page.tsx`, `rcfe-bulk-email/route.ts`, `rcfe-bulk-email/additional-log/route.ts`, `handoff.md`.

- **Commit `827369a5` — flag Active H2022 incomplete (missing dates/RCFE):** Flags when H2022 is Active/established — text **Active** on `H2022_Status` or `Kaiser_H2022_Status`, or a legacy established **date** in `H2022_Status` — and any of start date / end date / `RCFE_Name` is missing. Active-incomplete filter skips Default Kaiser Status hide so Non-active rows are not buried. Files: `h2022-claim-checker/page.tsx`, `handoff.md`.

- **Commit `5f5ec1a3` — Batch Eligibility Log Not eligible CalAIM filter (Kaiser):** Not eligible list has **CalAIM Status** filter: Authorized / H2022 / Pending (default for Kaiser) vs All. Separate CSV downloads for **Authorized/H2022/Pending** and **all statuses**. RCFE owner-email grouping follows the on-screen filter. Files: `batch-eligibility-log/page.tsx`, `handoff.md`.

- **Commit `94cdf1a0` — H2022 RCFE lookup hard-excludes Inactive + On-Hold:** No-H2022 / no-RCFE lookup never includes Kaiser_Status **Inactive** / **Non-active** or **On-Hold** (plus Need First Contact / Unreachable / R&B Requested). Files: `h2022-status/route.ts`, `h2022-claim-checker/page.tsx`, `handoff.md`.

- **Commit `bc8f7ef0` — H2022 RCFE lookup member search, blank RCFE, Kaiser excludes:** Auth Dates and RCFE lookup **Search member**. Includes Authorized/H2022 with no RCFE_Name even when dates exist (Burma Taylor). Hard-excludes Kaiser_Status **T2038 received, Need First Contact**, **T2038 received, Unreachable**, **R&B Requested**. Files: `h2022-status/route.ts`, `h2022-claim-checker/page.tsx`, `handoff.md`.

- **Commit `ac3913ef` — MIF Consolidator authorize email Open member record link:** Staff/claims emails used fallback host `calaimtracker.com` (dead). Now builds absolute Member 360 links via `resolveAppPathUrl` → `https://connectcalaim.com/admin/members/{clientId2}`. Files: `push-auth-fields/route.ts`, `handoff.md`.

- **H2022 Status — RCFE lookup includes no RCFE_Name:** Lookup Kaiser RCFE with no H2022 dates now includes Authorized/H2022 members with blank or placeholder RCFE (facility not registered yet), not only rows with a real `RCFE_Name`. CalAIM must be Authorized or H2022. New **RCFE name** filter: All / Has RCFE_Name / No RCFE_Name yet. Files: `h2022-status/route.ts`, `h2022-claim-checker/page.tsx`, `handoff.md`.

- **Commit `a98563be` — Push inactive CalAIM + Monthly MIF RTF consolidator match + Create App skeleton list:** Push no longer requires only Authorized/Pending. Staff can push **Member Died**, **Not Interested**, Closed, Denied, Non-Active (and Kaiser **Not interested**) so Caspio + ILS Monthly MIF RTF reflect true outcomes. Monthly MIF → RTF matches uploaded rows to the **MIF Consolidator latest master list** first, then Kaiser cache; return list includes Authorized + Not interested + Member Died / other inactive (engagement code 4). Create App lists skeletons awaiting Caspio push with cache/targeted verify. Kaiser assign staff = Admin ∩ Kaiser. Files: `inactive-calaim-status.ts`, `shared.tsx`, `push-cs-summary/route.ts`, `PushToCaspioDialog.tsx`, `KaiserStatusQuickAction.tsx`, `ApplicationProgressSummaryCard.tsx`, `applications/[applicationId]/page.tsx`, `ils-mif-monthly-report/page.tsx`, `ils-mif-rtf-cs.ts`, `create/page.tsx`, `MifPullPanel.tsx`, `applications/page.tsx`, `StaffAssignmentDropdown.tsx`, `handoff.md`.

- **Create Application — skeletons awaiting Caspio push list:** After Refresh Consolidated Run, Create App shows a linked list of Southern/Sacramento members who already have a skeleton but are still not in Caspio (the “already have skeleton” slice of Not in Caspio). Each row links to the skeleton; **Filter on Applications** opens `/admin/applications?caspioPush=skeleton_not_pushed`. Verify uses **Kaiser cache fallback** when live refresh 429s (was falsely keeping everyone “not in Caspio”), then **targeted** `/api/admin/caspio/pre-push-exists` for leftovers (Linda Biddle: Client_ID2 11642 — MCP_CIN holds MRN). Marks master/run when found. Files: `create/page.tsx`, `MifPullPanel.tsx`, `create-application-types.ts`, `applications/page.tsx`, `handoff.md`.

- **Applications — filter skeletons not pushed to Caspio:** New Caspio push filter (and `?caspioPush=skeleton_not_pushed`) shows ILS/Kaiser skeletons with no `caspioSent` / `clientId2`. Selecting it switches the summary view to All so drafts are not hidden. Files: `applications/page.tsx`, `handoff.md`.

- **Application pathway — Kaiser assign staff = active Admin ∩ Kaiser staff:** Assignment dropdown requires both an active `roles_admin` / `roles_super_admin` entry and Staff Management **Kaiser staff** (`isKaiserStaff`). Former admins with a leftover Kaiser flag (Leidy/Rosa/Beverly, etc.) are excluded. Health Net uses the same rule with **Health Net staff**. Files: `StaffAssignmentDropdown.tsx`, `AssignedStaffQuickAction.tsx`, `handoff.md`.

- **Create Application — Not in Caspio total matches consolidator:** Card shows consolidator total (`need skeleton` + `already have skeleton`), not only Create App–ready rows. Run totals now persist `notInCaspioAll` / `alreadyHaveSkeleton`. Picker still loads need-skeleton only. Files: `create/page.tsx`, `MifPullPanel.tsx`, `ils-mif-parse.ts`, `ils-mif-consolidator/page.tsx`, `handoff.md`.

- **ILS MIF consolidator — Caspio update log above filtered list:** Moved `CaspioUpdateLog` above the master/filtered member list for quicker access after Update Caspio pushes. File: `ils-mif-consolidator/page.tsx`, `handoff.md`.

- **Commit `4f6f47f2` — ILS MIF consolidator Update Caspio Pending→Authorized + staff assign/email:** When a Pending member needs Authorized (newer MIF auth end **or** auth already on file with matching dates), **Update Caspio** opens an assignment dialog (shows **No staff assigned** or current `Kaiser_User_Assignment`), requires staff before push, writes auth fields + `CalAIM_Status=Authorized` + `Kaiser_User_Assignment` + `Kaiser_Status=T2038 received, doc collection` (Caspio exact casing) + today’s `Kaiser_T2038_Received`, appends a member note (includes notifying `alberto@carehomefinders.com` to begin submitting claims), emails assigned staff **and** Alberto for claims, and clears the old **Authorize in Caspio** badge. (Not `Kaiser_T2038_Received_Date` — that field does not exist on CalAIM_tbl_Members.) Files: `ils-mif-caspio-authorize-push.ts`, `push-auth-fields/route.ts`, `ils-mif-parse.ts`, `ils-mif-consolidator/page.tsx`, `MasterRowsTable.tsx`, `AuthDetailDialog.tsx`, `handoff.md`.

- **ILS MIF consolidator — super-admin upload, staff Load Latest:** Only super admins can upload MIFs, **global** Re-check Caspio / Save master, delete upload history or runs, or Start over. All staff can **Load Latest Master List** and still **Re-check Caspio / Update Caspio member-by-member** on the table (patches that row in the shared cache). Files: `ils-mif-consolidator/page.tsx`, `ConsolidatorWorkflowCard.tsx`, `UploadedFilesCard.tsx`, `ConsolidationRunsCard.tsx`, `handoff.md`.

- **H2022 Status — RCFE lookup H2022_Status:** Lookup Kaiser RCFE with no H2022 dates pulls Caspio `H2022_Status` (renamed from `Kaiser_H2022_Established`; old key still accepted for cache) as the **H2022 Status** column with color badges. H2022 Start/End sit right after Kaiser_User_Assignment; **H2022 already requested** date shows under Kaiser Status. Excludes CalAIM Status **Not interested** and **Authorized on hold**. Caspio refresh resets Assignment/H2022 Status filters. Files: `h2022-status/route.ts`, `h2022-claim-checker/page.tsx`, `handoff.md`.

- **ILS MIF consolidator — “last updated” vs Load Latest:** The green **Master last saved** stamp is `_meta.updatedAt` from upload / Save master now / Re-check Caspio (which auto-saves). **Load Latest** rechecks Caspio and does **not** bump that stamp — so Nov 30 stayed visible after later Load Latest clicks. UI now labels it **Master last saved**, shows a separate **Last Caspio check** (persisted as `_meta.lastCaspioCheckAtIso`), and notes that the date in a MIF filename is Kaiser’s generated date, not upload time. Robust Firestore Timestamp→ISO parsing. Files: `ils-mif-consolidator/page.tsx`, `ConsolidatorWorkflowCard.tsx`, `UploadedFilesCard.tsx`, `handoff.md`.

- **Commit `87b0be39`:** Currently Health Net on MIF compare + member file cards; MCP_CIN resolve; SDS/ours-only Excel polish.

- **ISP Workflow — Sync from Caspio felt like a no-op:** Ported Cover Sheet sync UX — immediate “Syncing…” toast, timeout, 503/504 hint, success before live preview, Sync not blocked by Load. Files: `src/app/admin/tools/isp-workflow/page.tsx`, `handoff.md`.

- **ISP Workflow — Load vs Sync scoped correctly:** Autoloads Firestore cache on open. **Refresh from Caspio** pulls only `CalAIM_MCO=Kaiser` + `Kaiser_Status='RN Visit Needed'` (not full Kaiser) via `kaiserStatusFilter`. Prominent **Last Caspio refresh** badge shows when RN Visit Needed was last updated. Files: `src/app/api/caspio/members-cache/sync/route.ts`, `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/admin/tools/isp-workflow/components/isp-workflow-helpers.ts`, `MemberListCard.tsx`, `handoff.md`.

- **ISP Workflow — no auto-open ISP / SW on autoload:** Autoload no longer auto-selects the first Kaiser member (`filteredMembers[0]` / `loadedMembers[0]` removed). SW banner and Active intake / existing ISP only appear after an intentional member selection (or deep link). Empty RN Visit Needed cache shows an amber hint + toast to Refresh from Caspio or switch to All. Files: `src/app/admin/tools/isp-workflow/page.tsx`, `handoff.md`.

- **ISP Workflow — any Kaiser member + optional RN Visit Needed filter:** Default list filter is **All** (not RN Visit Needed). **Refresh from Caspio** pulls the full Kaiser roster (`mcoFilter: ['Kaiser']`, no status lock). RN Visit Needed remains an optional filter chip. Files: `src/app/admin/tools/isp-workflow/page.tsx`, `MemberListCard.tsx`, `handoff.md`.

- **2FA email codes:** Confirmed path is Email code → `POST /api/auth/2fa-send` → Resend (`RESEND_API_KEY`, from `EMAIL_FROM` or `noreply@carehomefinders.com`). Authenticator app is TOTP-only and does not email. Fix: send via Resend **before** writing Firestore cooldown/`lastSentAt`, so a failed send does not lock retries for 60s. Files: `src/app/api/auth/2fa-send/route.ts`, `handoff.md`.

- **Eligibility results — Health Net vs Kaiser columns:** Results table is plan-aware: Health Net shows **Caspio status** (no Kaiser line, no “Not matched to Caspio cache” unmatched badges). Kaiser keeps **Caspio / Kaiser status** + unmatched hints. RCFE / RCFE owner email columns get min widths so they are not squeezed. Files: `eligibility-results-card.tsx`, `batch-eligibility-log/page.tsx`, `handoff.md`.

- **Eligibility RCFE columns empty:** Members GET was projecting without `RCFE_Registered_ID` and never joining `CalAIM_tbl_New_RCFE_Registration` contacts. Fix: select/write `RCFE_Registered_ID`, join `caspio_rcfe_registration_cache` (live Caspio fallback), and fall back to member RCFE_Name / admin / owner emails. Files: `batch-eligibility/members/route.ts`, `batch-eligibility/pull-caspio/route.ts`, `handoff.md`.

- **271 Decoder — RCFE owner fields from CalAIM_tbl_Members:** Pull/select/map `RCFE_Name`, `CalAIM_RCFE_Owner_Email`, `CalAIM_RCFE_Owner_First`, `CalAIM_RCFE_Owner_Last` (same as RCFE Bulk Email). Results/log show owner name + email; CSV includes owner columns. Decode auto-loads plan members when cache is empty so Caspio/RCFE columns populate. Files: `batch-eligibility.ts`, `rcfe-bulk-email-fields.ts`, `batch-eligibility/members/route.ts`, `batch-eligibility/pull-caspio/route.ts`, `members-cache/sync/route.ts`, `batch-eligibility-results.ts`, `eligibility-results-card.tsx`, `batch-eligibility-checker/page.tsx`, `kaiser-batch-eligibility.tsx`, `batch-eligibility-log/page.tsx`, `handoff.md`.

- **271 Decoder — copyable MRN / Medi-Cal line:** Member column shows a monospace select-all ID with one-click copy (Kaiser: MRN primary; Health Net: Medi-Cal primary; secondary ID when Caspio has both). Files: `eligibility-results-card.tsx`, `handoff.md`. Commits `c57d310c`, `0767c2f0`.

- **271 Decoder — Confirm inactive for owner email list:** Checkbox column on Inactive / Rejected-not found / Unclear rows (header selects all visible). **Download confirmed for owner email** exports RCFE name + owner first/last/email + member/eligibility fields for outreach. Files: `eligibility-results-card.tsx`, `batch-eligibility-results.ts`, `handoff.md`.

- **Batch Eligibility Log — Unclear download:** Decode runs get an **Unclear (N)** CSV download next to Eligible / Not eligible. Files: `batch-eligibility-log/page.tsx`, `handoff.md`.

- **Eligibility CSV filenames:** Filtered / outcome downloads use `{MCO} - {filter} - {yyyy-MM-dd}.csv` (run date when reopening a log run, else today). Files: `batch-eligibility-results.ts`, `eligibility-results-card.tsx`, `batch-eligibility-log/page.tsx`, `batch-eligibility-checker/page.tsx`, `handoff.md`.

- **Eligibility list downloads → Excel with wide columns:** Result / owner-email downloads are `.xlsx` with auto column widths (not narrow CSV). Dropped unused **Plans / entities** and **Messages** columns. Files: `batch-eligibility-results.ts`, `handoff.md`. Commit `8f38bc84`.

- **Kaiser 271 decode — Kaiser_Status column + header filter:** Dedicated `Kaiser_Status` column (Inactive highlighted). Column heading has a dropdown to filter by Caspio Kaiser_Status (counts update with outcome filter). Filtered downloads include the status in the filename. Files: `eligibility-results-card.tsx`, `handoff.md`.

- **271 decode table — CalAIM_Status + drop Plan begin:** Status column labeled `CalAIM_Status`; removed Plan begin. Files: `eligibility-results-card.tsx`, `handoff.md`.

- **271 decode — fix false “Not matched to Caspio”:** Match index loads `plan=all` in the background (MCO label variants). Stronger MRN id keys (digit-only + last-8) and REF member IDs. Column labeled **Caspio CalAIM_Status**. Files: `batch-eligibility-results.ts`, `batch-eligibility-checker/page.tsx`, `kaiser-batch-eligibility.tsx`, `eligibility-results-card.tsx`, `handoff.md`.

- **271 decode — CalAIM Status highlight + sort:** Column renamed **CalAIM Status**; status shown as color badges (Authorized green, inactive/red, on-hold amber). Click header to sort A→Z / Z→A. Files: `eligibility-results-card.tsx`, `handoff.md`. Commit `a04aff0f`.

- **Kaiser RCFE · no H2022 lookup:** Download Excel (name, DOB, MRN, H2022 already requested) with sized columns; **Refresh Caspio list** at top; DOB from Birth_Date; clearer H2022 already requested column. Files: `h2022-claim-checker/page.tsx`, `h2022-status/route.ts`, `handoff.md`.

- **Kaiser Tracker Sync faster:** Default **Sync from Caspio** is incremental (changed rows only). **Full rebuild** remains for empty/broken cache. Sync no longer propagates CalAIM_MCO to every application on a full Kaiser pull (only MCO deltas). Post-sync cache reload is non-blocking. Files: `kaiser-tracker/page.tsx`, `members-cache/sync/route.ts`, `handoff.md`. Commit `e1618873`.

- **H2022 Status — Kaiser-only under Tools → Kaiser:** Moved nav link into the Kaiser Tools section (out of Health Net). Page/API pull Kaiser only; removed Health Net plan scope, filters, summary card, and HN Next Auth column. Added filterable **Kaiser_User_Assignment** column (header dropdown + sort) on the main table and RCFE lookup; Excel export includes the field. Files: `layout.tsx`, `h2022-claim-checker/page.tsx`, `h2022-status/route.ts`, `datapage-tools/page.tsx`, `handoff.md`. Commit `15040e7d`.

- **H2022 Status — Kaiser_H2022_Status column:** Added filterable/sortable **Kaiser_H2022_Status** on main table + RCFE lookup (and Excel). Pulled from Caspio via `h2022-status` route. Files: `h2022-claim-checker/page.tsx`, `h2022-status/route.ts`, `handoff.md`. Commit `15040e7d`.

- **H2022 Status — RCFE lookup primary button:** **Look up Kaiser RCFE · no H2022 dates** uses the same primary (blue) button style as Pull H2022 Dates. File: `h2022-claim-checker/page.tsx`, `handoff.md`. Commit `088b5b3a`.

- **H2022 Status — Pull first, then choose work view:** Pull H2022 Dates stays at top. After pull, two chooser cards open either **H2022 / T2038 Authorization Dates** (search/filters + per-member refresh) or **Lookup Kaiser RCFE with no H2022 dates** (with refresh). Files: `h2022-claim-checker/page.tsx`, `handoff.md`. Commit `e83e6885`.

- **H2022 Status — Firestore cache + no clipped columns:** Auth dates and RCFE no-H2022 lists save to `h2022_status_cache` (chunked) with last Caspio pull + stored timestamps. Page auto-loads cache; Caspio refresh is on demand. Per-member refresh patches cache. RCFE/auth tables use horizontal scroll so the last column is not cut off. Files: `h2022-status/route.ts`, `h2022-claim-checker/page.tsx`, `handoff.md`. Commit `e83e6885`.

- **Application On Hold pauses reminder emails:** Pathway summary + Reminder settings dialog can place an application on hold (`remindersOnHold` + `adminProcessingStatus: On Hold`). Auto document/status/CS reminder crons and send APIs skip on-hold apps; AdminActions On Hold also sets the pause. Resume restores In Process. Files: `application-reminders-hold.ts`, `update-notification-settings/route.ts`, `cron/reminders`, `manage-reminders.ts`, `send-document-reminder`, `send-family-status-reminder`, `send-cs-reminder`, `document-reminders.ts`, `cs-summary-reminders.ts`, `ApplicationProgressSummaryCard.tsx`, `ReminderSettingsDialog.tsx`, `AdminActions.tsx`, `definitions.ts`, `handoff.md`.

- **Bulk email — no duplicate sends for shared contacts:** Kaiser inactive RCFE notices now merge selected facilities by unique admin email before send (`mergeKaiserInactiveGroupsByEmail`). One contact spanning multiple RCFEs gets a single combined notice (members deduped by Client_ID2; body lists all facilities). RCFE Bulk Email also normalizes + Set-dedupes recipients on the client and API. Files: `src/lib/kaiser-inactive-rcfe-notice.ts`, `src/app/api/admin/batch-eligibility/kaiser-inactive-notify/route.ts`, `src/app/admin/tools/batch-eligibility-log/page.tsx`, `src/app/admin/rcfe-bulk-email/page.tsx`, `src/app/api/rcfe-bulk-email/route.ts`, `handoff.md`.

- **RCFE Bulk Email — Load Health Net RCFE emails:** One-click buttons fill unique emails for registered RCFEs with authorized Health Net members. From `CalAIM_tbl_New_RCFE_Registration` includes `RCFE_Registered_User_Email` and `RCFE_Administrator_Email` / `RCFE_Admin_Email` (multi-address cells split), plus owner emails. Default uses Firestore members cache; **Live pull members (Caspio)** calls `/api/all-members?refresh=1` (`maxDuration` 300s). Files: `src/app/admin/rcfe-bulk-email/page.tsx`, `src/lib/rcfe-bulk-email-fields.ts`, `src/app/api/all-members/route.ts`, `handoff.md`.

- **Batch eligibility checker — Pull latest rewrite:** Caspio pull itself was OK (~13s / 2225 HN) but felt broken because post-pull Firestore reload took 30–60s on fat cache docs. **Fix:** pull returns UI-ready `members` and the client applies them immediately (no await on members GET); members GET uses Firestore `.select(...)` projection. Slim writes + parallel commits; 180s client timeout. Files: `pull-caspio/route.ts`, `members/route.ts`, `page.tsx`, `kaiser-batch-eligibility.tsx`.
- **QoL item 2 — data-matching consolidation:**
  - **Shared county rules:** new `src/lib/caspio-county.ts` (`normalizeCountyDisplay`, `countyMatchKey` with the San Juaquin/San Joaquin and "Does Not Live in ALW County" phrasing fixes, `deriveInAlwCountyFromAlwCounties`, `findKaiserCoverCountyOption`). The cover-sheet route (`src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`) now imports these instead of its own copies. Behavior unchanged.
  - **Declined / Sacramento exemption:** `isServedCountyForDeclineExemption(county, city)` in `src/lib/ils-create-app-declined.ts`, used at all four places in `create/page.tsx` that repeated the served-county check. The MRN/CIN declined match at skeleton create stays separate on purpose (it's a different rule).
  - **Admin report:** `/admin/tools/alw-county-quality` (linked from Data & Setup and DataPage Tools) → `GET /api/admin/tools/alw-county-quality` (admin auth, read-only, counts only). Shows blank `ALW_Counties`, "does not live in ALW county", unmatched values to fix in Caspio, blank `In_ALW_County` with a county. Logic in `src/lib/alw-county-quality.ts`.
  - **Tests:** `src/lib/caspio-county.test.ts`, added to `npm run test:smoke`.
  - Not done: the ~3,000 blank `ALW_Counties` members are a Caspio data-entry task; the report shows them but does not fill them.
- **Pathway page → Not-in-Caspio list link:** `/admin/applications/[applicationId]` header has a new "Back to Not-in-Caspio List" button → `/admin/applications/create?intake=ils_mif&focus=not-in-caspio#create-app-mif-member-picker`. `create/page.tsx` handles `focus=not-in-caspio` once (after Firestore + ILS intake are ready) by calling `focusNotInCaspioMembers({ forceReload: true })` (reloads latest MIF run, switches to "Pull from MIF" so the picker is visible, turns on "Show only rows not in Caspio", picks first row, scrolls to the picker). Files: `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/admin/applications/create/page.tsx`. Commit `e47f6eef` (link). Follow-up fix: the deep link previously left the intake path unset, so the picker stayed hidden and the list only appeared after a manual refresh; it now always reloads on arrival.

- **Quality-of-life batch 1 (CI gates, shared helpers, workflow shortcut, line endings):**
  - **CI / lint gate:** `npm run lint` now scopes to `src/` (`next lint --dir src`) and `deploy.yml` no longer ignores lint errors (`|| true` removed). Fixed the 13 errors that were in `src/` (unused imports/vars in `layout.tsx`, `RealTimeNotifications.tsx`, `kaiser-t2038-claim-audit`, `NotificationSettings.tsx`, `PrintableKaiserReferralForm.tsx`, `kaiser-t2038-connections-claim-submit.ts`, `StaffAssignmentDropdown.tsx`). `functions/` and `scripts/` lint errors are out of scope for the app gate.
  - **CI tests:** `deploy.yml` test step now runs `npm run test:smoke` (previously `npm test --if-present`, which did nothing).
  - **Failure alert:** `deploy.yml` notify job posts to the Slack/Teams incoming webhook in repo secret `TEAMS_WEBHOOK_URL` when lint, build or tests fail. Until the secret is set, the step only prints a warning.
  - **Clean builds:** `prebuild` runs `scripts/clean-next.mjs` to remove stale `.next` before `npm run build`.
  - **Shared helpers (create page):** `src/lib/ils-create-app-declined.ts` (`buildDeclinedKeySet`, `buildRemovedKeySet`) replaces three copies of the declined/removed key logic in `create/page.tsx`.
  - **Navigation hook:** `navigateWithHardFallback` moved to `src/hooks/use-hard-fallback-navigation.ts`.
  - **Workflow shortcut:** When staff choose "Stay on this page" after a skeleton is created, the picker selects the next member, scrolls the picker into view, and the toast offers "Parse next member". Picker filters/search are parent state and already persist across decline/refresh.
  - **Line endings:** `.gitattributes` adds `* text=auto` (repo files are stored as LF; `git status` shows only intended changes).
  - **Local build failure root cause (resolved):** `npm run build` failed with `PageNotFoundError` for `/admin/alft-view/[id]` / `/admin/alft-verification` (and once with a missing `.next/types/...` file) because a running `next dev` shares `.next` and rewrites its manifests/types (dev manifest had only 8 routes). The ALFT pages are fine. Verified: `npm run build:check` (isolated `.next-check`, production config incl. the server chunk workaround) → BUILD OK with all routes. **Do not run `npm run build` while `npm run dev` is running** (the `prebuild` clean also wipes `.next`); use `npm run build:check`, or `npm run safe-push -- --build`.
  - **New:** `NEXT_DIST_DIR` support in `next.config.ts` (unset on App Hosting → `.next`), `scripts/build-check.mjs` (restores `tsconfig.json` afterwards), `.next-check` in `.gitignore`, `safe-push --build` flag.
  - Files: `package.json`, `next.config.ts`, `scripts/build-check.mjs`, `scripts/clean-next.mjs`, `.github/workflows/deploy.yml`, `.gitattributes`, `src/lib/ils-create-app-declined.ts`, `src/hooks/use-hard-fallback-navigation.ts`, `src/app/admin/applications/create/page.tsx`, `src/app/admin/layout.tsx`, `src/components/RealTimeNotifications.tsx`, `src/components/NotificationSettings.tsx`, `src/components/forms/PrintableKaiserReferralForm.tsx`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `src/lib/kaiser-t2038-connections-claim-submit.ts`, `src/app/admin/applications/[applicationId]/components/StaffAssignmentDropdown.tsx`, `handoff.md`. (Uncommitted.)

- **Push safety / error detection:** `npm run safe-push` = fetch + behind check → `tsc --noEmit` → push → verify `git ls-remote` HEAD equals local, with a clear PUSH OK / PUSH FAILED banner (terminal bell on failure) and `push-status.log`. `.githooks/pre-push` blocks `git push` when TypeScript errors would fail the App Hosting build (enable once per clone: `npm run setup-hooks`; bypass: `--no-verify`). Added `npm run typecheck`; `.gitignore` now ignores `firebase-debug.log` and `push-status.log`. Remote build failures still surface via the existing GitHub Actions `deploy.yml` / App Hosting rollout.
  - Files: `scripts/safe-push.mjs`, `.githooks/pre-push`, `package.json`, `.gitignore`, `handoff.md`. (Commit `aaac78fc` = previous Create App / pathway changes.)

- **Application Pathway — Back to Create Application link:** Added a "Back to Create Application" button next to "Back to Applications" in the sticky header (`/admin/applications/create`).
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`, `handoff.md`. (Uncommitted.)

- **Create Application — post-skeleton prompt:** After creating a Kaiser-auth skeleton (single create from the picker), a dialog asks **Go to Application Pathway** or **Stay on this page** so staff can create more skeletons before leaving. Batch/skipNavigate flows unchanged; success toast no longer says "Redirecting".
  - Files: `src/app/admin/applications/create/page.tsx`, `handoff.md`. (Uncommitted.)

- **Create Application spreadsheet picker — decline removes member:** After a decline notice is sent to ILS, the member is removed from the spreadsheet member picker immediately (rows, selection, picked row). "Refresh Caspio + MIF Match" now also drops members on the Declined list (and any declined this session); Sacramento/served-county members keep the existing exemption on refresh. Existing refresh buttons (Refresh Caspio + MIF Match / Refresh Consolidated Run) unchanged.
  - Files: `src/app/admin/applications/create/page.tsx`, `handoff.md`. (Uncommitted.)

- **Rollout fix — SDS claims page build error (commit `f81bd917`):** App Hosting rollout failed on a TypeScript error in `kaiser-sds-claims/page.tsx` (nested backticks inside a template-literal toast description made `built.edi` parse as a property of a string). Removed the inner backticks. `tsc --noEmit` and `next build` compile + type-check pass.
  - Files: `src/app/admin/tools/kaiser-sds-claims/page.tsx`, `handoff.md`.

- **Commit `b8de2f00`:** Kaiser cover sheet county / In ALW County from Caspio; MIF Not in Caspio = S. CA + Sacramento only.

- **Kaiser ISP cover sheet — In ALW County (Dropdown9 auth / Dropdown21 reauth):** Uses Caspio `In_ALW_County` (accepts Yes/No variants like "Yes - ..."). If blank, derived from Caspio `ALW_Counties` (a county → Yes; "Member Does Not Live in ALW County" → No) so it no longer stays on "Select from drop down". Still placeholder only when both Caspio fields are blank.
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `handoff.md`. (Uncommitted.)

- **ILS MIF consolidator — Not in Caspio = S. California + Sacramento only:** Northern CA counties (non-Sacramento) no longer appear in the Not in Caspio card/list/count or Create App candidate count; they stay only under **Northern not in Caspio**. Card subtitle and list banner say "S. California and Sacramento only". New helper `isIlsMifRowSouthernNotInCaspio` in `ils-mif-parse.ts`.
  - Files: `src/lib/ils-mif-parse.ts`, `ils-mif-consolidator/page.tsx`, `components/ConsolidatorWorkflowCard.tsx`, `components/consolidator-types.ts`, `handoff.md`. (Uncommitted.)

- **Kaiser ISP cover sheet — county from `ALW_Counties` (auth + reauth):** Caspio value `Member Does Not Live in ALW County` did not match PDF option `Member does not live in an ALW county` (the "an"), so the dropdown stayed on "Select from drop down". County match key now normalizes that phrase; if any Caspio `ALW_Counties` value still isn't in the PDF list, it is added as an option and selected. Note: ~3,000 members have blank `ALW_Counties` in Caspio — those still show the placeholder until Caspio is filled.
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `handoff.md`. (Uncommitted.)

- **MIF compare — Health Net status (orange + list):** Portal Kaiser rows still on Caspio Health Net show orange **Currently Health Net**. Card count includes Member Died / Non-Active; opening the Health Net list forces status filter to **all** so card count matches rows shown. Name match when portal CIN ≠ Caspio `MCP_CIN` warns to verify.
  - Files: `resolve-cin/route.ts`, `kaiser-mif-compare.ts`, `kaiser-mif-compare/members/route.ts`, `kaiser-mif-compare/page.tsx`, `handoff.md`.

- **Currently Health Net (Kaiser authorized, Caspio MCO still HN):** Badge/stats say **Currently Health Net** while Caspio `CalAIM_MCO` is still Health Net (MCP_CIN match); **Formerly Health Net** only after MCO flips. MIF compare loads Health Net from members cache, maps `MCP_CIN` as `cin`, and shows the flag on the stats card + portal-only line item.
  - Files: `formerly-health-net.ts`, `kaiser-mif-compare.ts`, `kaiser-mif-compare/members/route.ts`, `kaiser-mif-compare/page.tsx`, applications file cards/table/record, `handoff.md`.

- **Ours-only Excel — auto-expand columns:** `ILS-Kaiser-ours-only-missing-from-portal-*.xlsx` sets SheetJS `!cols` widths from content so Excel opens with readable columns (not collapsed).
  - Files: `kaiser-mif-compare.ts`, `handoff.md`.

- **Kaiser auth + Caspio MCO still HN badge:** Persist `formerlyHealthNet` + `caspioCalAIM_MCO` from ILS create (CIN match), Client_ID2 confirm/pull, and members-cache sync; show on file cards / list / record.
  - Files: `formerly-health-net.ts`, `members-cache/sync/route.ts`, `applications/create/page.tsx`, `kaiser-ils-import-helpers.ts`, UI cards/table/record, `handoff.md`.

- **Kaiser MIF compare — CIN crosswalk to Health Net / other MCO:** Portal-only rows now also match Caspio members under non-Kaiser `CalAIM_MCO` by **CIN** (then name+DOB). UI shows the existing Client_ID2 and prompts to **add the portal Kaiser MRN** to that record instead of creating a duplicate. Excel export includes MCO + reuse hint.
  - Files: `kaiser-mif-compare.ts`, `kaiser-mif-compare/members/route.ts`, `kaiser-mif-compare/page.tsx`, `handoff.md`.

- **SDS batch claims (837P) — manual portal upload:** Staff download `.edi` from Kaiser SDS Claims / T2038 audit and **upload manually in the SDS claims portal** (FTP not needed). **Sender ID / Receiver ID not required** yet; files must still be valid 837. App no longer blocks 837 download on missing Sender/Receiver (uses tax ID/NPI + `SDS` placeholders in ISA/GS).
  - Files: `x12-837p.ts`, `kaiser-sds-claims/page.tsx`, `kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

## Changes 2026-11-24

- **Fix App Hosting builds failing since Nov 20:** `next build` typecheck failed on (1) `authz.response` (does not exist on `AdminApiAuthFailure`) in T2038 claim-audit activity route, (2) dead `Claim_Status` compare in Connections claim submit. Local `npm run build` now passes.
  - Files: `kaiser-t2038-claim-audit/activity/route.ts`, `kaiser-t2038-connections-claim-submit.ts`, `handoff.md`.

- **Kaiser ISP cover sheet county = Caspio `ALW_Counties` (hard fix):** Pulls `ALW_Counties` only; auto-refreshes on open; repairs County/Dropdown17 options. Corrects Kaiser PDF typo **San Juaquin → San Joaquin** so the cover sheet matches Caspio spelling.
  - Files: `kaiser-cover-sheet-tier-rates.ts`, `kaiser-isp-cover-sheet/page.tsx`, `printable/page.tsx`, `template/route.ts`, `kaiser-members/route.ts`, `handoff.md`.

- **Kaiser ISP cover sheet reauth — county + tier mismatch gate:** Tier mismatch blocks generate unless Change in condition is **Yes… clinical reassessment**. (County city-inference from this pass was reverted — use `ALW_Counties`.)
  - Files: `kaiser-isp-cover-sheet/template/route.ts`, `kaiser-isp-cover-sheet/printable/page.tsx`, `kaiser-isp-cover-sheet/page.tsx`, `handoff.md`.

- **Kaiser ISP cover sheet reauth — county + At ALW** (`836e23f1`): Reauth was leaving “Which county…” / “living in an ALW facility?” on Select from drop down. Fixes: match PDF typo `San Juaquin`↔`San Joaquin`; derive county from RCFE city/ZIP when `ALW_Counties` blank; default At ALW to **No** on reauth when Caspio blank; re-assert after Yes/No option repair.
  - Files: `kaiser-isp-cover-sheet/template/route.ts`, `kaiser-isp-cover-sheet/page.tsx`, `handoff.md`.

## Changes 2026-11-23

- **Kaiser T2038 audit hardening** (`25215941`): 3-month gap window; no-notes months not claimable unless confirmed override; expandable activity log; pushed claims leave the queue / advance last DOS.
  - Files: `kaiser-t2038-claim-audit.ts`, `kaiser-t2038-connections-claim-submit.ts`, `activity/route.ts`, `kaiser-t2038-claim-audit/route.ts`, `kaiser-t2038-claim-submit/route.ts`, `page.tsx`, `handoff.md`.

- **Kaiser T2038 claim push — lock after push + selectable DOS** (`ad95ac16`): Already-pushed months cannot be opened/pushed again (API hard-blocks re-push). Claim preview includes a **Date_of_Service** date picker; staff can change DOS before Confirm, and the selected value is written to Caspio / stored on the justification.
  - Files: `ClaimableClaimSubmitModal.tsx`, `kaiser-t2038-claim-submit/route.ts`, `kaiser-t2038-claim-audit.ts`, `page.tsx`, `handoff.md`.

- **Caspio push — flag “already in Caspio” before Confirm:** Opening Push to Caspio runs `/api/admin/caspio/pre-push-exists` (Client_ID2 → MRN → Medi-Cal, with leading-zero variants). If a match is found, an amber banner shows the existing profile and requires acknowledgement; push is locked to update-existing. Success persists `caspioAlreadyExistedAtPush` / `caspioMatchedByAtPush`; progress card shows **Caspio: Updated existing**. Push MRN lookup also uses `identityTokenLookupKeys`.
  - Files: `src/app/api/admin/caspio/pre-push-exists/route.ts`, `PushToCaspioDialog.tsx`, `push-cs-summary/route.ts`, `ApplicationProgressSummaryCard.tsx`, `handoff.md`.

## Changes 2026-11-20

- **Kaiser T2038 future claims — last DOS + ≥30 days:** After past claimables are cleared, audit shows **Last DOS**, days since, **Next eligible**, and a **Next claim due** queue/filter. Preview/Push is offered only when ≥30 days (1 month) since last Date_of_Service; Connections push still enforces the same spacing.
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 claim push — match live CalAIM_Claim_Submit_T2038 fields:** Fixed FieldNotFound (`Gender`→`Sex`, `Current_Location_Name`→`Current_Location_Name_Var` + `RCFE_Name`, `Connections_T2038_Total_Charges`→`Total_Charges` / PMPM / `MCO_T2038_Amount`, `Diagnostic_Code1`→`Diagnostic_Code_1`, etc.).
  - Files: `src/lib/kaiser-t2038-connections-claim-submit.ts`, `ClaimableClaimSubmitModal.tsx`, `handoff.md`.

- **Kaiser T2038 claim push — surface real Caspio errors + harden insert:** Toast no longer shows bare `HTTP 200` when push fails; API returns `error` / `results[].error`. Insert uses `?response=rows`, normalizes `RCFE_State` to CA, omits blank `Claim_Status`.
  - Files: `ClaimableClaimSubmitModal.tsx`, `src/app/api/admin/kaiser-t2038-claim-submit/route.ts`, `src/lib/kaiser-t2038-connections-claim-submit.ts`, `handoff.md`.

- **Kaiser T2038 claim push — User_First / User_Last / User_IDfk from Kaiser Staff:** Preview/push resolves the logged-in pusher against `connect_tbl_usersregistration` (Firestore `caspio_usersregistration_cache`, else Caspio) by email then Kaiser Staff name (`staff-directory` / auth display name) → `User_First`, `User_Last`, `User_IDfk` (= `User_ID`).
  - Files: `src/app/api/admin/kaiser-t2038-claim-submit/route.ts`, `handoff.md`.

- **Kaiser T2038 claim preview modal — scrollable + sticky Push:** Dialog anchors to top of viewport (`max-h: 100dvh - 2rem`), scrolls the field list, sticky header/footer so **Push this claim** stays reachable on short screens.
  - Files: `ClaimableClaimSubmitModal.tsx`, `handoff.md`.

- **Kaiser T2038 claim preview — Birth_Date + Medi-Cal CIN:** `Client_Birthdate` maps from CalAIM_tbl_Members `Birth_Date` (then DOB fallbacks). `MCP_CIN` falls back to `MediCal_Number` / `Medi_Cal_Number` / `Medical_Number` / `CIN` when MCP_CIN is blank.
  - Files: `src/lib/kaiser-t2038-connections-claim-submit.ts`, `handoff.md`.

- **Kaiser T2038 claim DOS — ≥30 days after last claimed claim:** Claimable Connections Claim Submission `Date_of_Service` is the 1st of the month (or later) and always **≥30 days after** the member’s last *claimed* claim (submitted `Claim_Status`, or already pushed from this tool). Unsubmitted Caspio-only rows do not count. Multi-month batches chain the rule; blocked if that date falls after Auth_End.
  - Files: `src/lib/kaiser-t2038-connections-claim-submit.ts`, `src/app/api/admin/kaiser-t2038-claim-submit/route.ts`, `handoff.md`.

- **Kaiser T2038 Claim Audit — single-line month row actions:** Each claim month is one fixed-height row: Month · status · No claim · Claimable · Preview · Push.
  - Files: `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — per-month Preview/Push + SDS EDI:** Each claimable month row has **Preview** / **Push** beside the checkboxes. Successful push stores `caspioPushedAt` on the justification, toasts, and marks the month **pushed** (not pushable again). **SDS EDI for pushed** builds 837P for all pushed claimable months for Smart Data Solutions manual upload. Connections Claim Submission insert still uses `CalAIM_Claim_Submit_T2038` (Connections_or_RCFE_Claim fixed; payee/service location Connections).
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/lib/kaiser-t2038-connections-claim-submit.ts`, `src/app/api/admin/kaiser-t2038-claim-submit/route.ts`, `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `ClaimableClaimSubmitModal.tsx`, `page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — selectable claimable / no-work queues:** Gap summary lists **Claimable · notes on file**, **Not claimable · no work**, and **H2022 not sent** members (with months + why). Click a row (or a $432 value card) to filter Members and expand that person so staff can see note evidence.
  - Files: `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — notes decide claimability + $432 summary:** Gap months with **no member-notes that month** auto-mark **not claimable (no work)**; months **with notes** auto-mark **claimable**. Members with claimable months stay on the member table (even after other gaps are satisfied) and show which months are claimable. Summary card: **H2022 not sent** (blank Claim_Status), **not claimable / no work**, **claimable / notes on file**, each with count × **$432**.
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — member Notes + blue statuses:** Each member row has **Notes** (same `MemberNotesModal` / Caspio sync as Kaiser Tracker). **CalAIM_Status** and **Kaiser_Status** render in blue badges/text.
  - Files: `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — Firestore snapshot + manual Caspio refresh:** Page opens from **saved Firestore** again. Global **Refresh from Caspio** / **Full rebuild** and per-member **Refresh claims** (as claims are submitted in Caspio). Header shows **Last Firestore stored** and **Last Caspio refresh** (persisted on state as `firestoreStoredAt` / `lastCaspioRefreshAt`).
  - Files: `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `src/lib/kaiser-t2038-claim-audit.ts`, `handoff.md`.

- **Kaiser MRN · non-Kaiser MCO — skip Health Net / MCP_CIN:** Jean Gillis (`Health Net`, CIN `000014664919`) was a false positive — Medi-Cal CINs often start with 0. Scan now **excludes Health Net** and does **not** treat `MCP_CIN` alone as a Kaiser MRN (only `Kaiser_MRN` / `Member_MRN` / `MRN`).
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/KaiserMrnMcoMismatchCard.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — show CalAIM_Status on member rows:** Members list now shows a **CalAIM_Status** badge (distinct **H2022** vs **Authorized** colors) on every row, plus `CalAIM_Status` labeled in the detail line.
  - Files: `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — Mooney / Alderette claim attach (systemic):** Same false “No claims yet” for Stephen Mooney (`9418`, member MRN `110018730553` vs claim CIN `110018738553`) and Alderette (`8957`, `…149993` vs `…139993`). Hardened matching: trust real Client_ID2; **1-digit MRN/CIN near-match**; **name** (`Client_Last`+`Client_First`) index; Caspio live pull tries `Client_ID2`/`client_ID2`, MCP_CIN, then name. Per-member Refresh passes first/last.
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — Buchanan false “No claims yet”:** Auth-period DOS filter treated Jan–Nov 2026 Payment Received rows as outside a new **12/01/2026** T2038 auth, so Michael Buchanan (`9519` / `000015745059`) looked empty. Fix: **any** clearinghouse-submitted claim on the member clears `noClaimsYet`; gap grid still prefers claims on/after current auth start; if billed before but auth **not started**, show history first-claim date with no gap grid (not “no claims yet”).
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — Kaiser MRN on non-Kaiser MCO card:** Separate page component (not part of the claim-gap list) flags members whose MRN looks Kaiser (usually starts with **0** or **1**, or populated `Kaiser_MRN`) but `CalAIM_MCO` does not say Kaiser. **Excludes** CalAIM_Status **Closed**, **Member Died**, **Non_Active** / Inactive. Auto-scan uses member cache; **Refresh from Caspio** (`forceCaspio=true`) re-pulls live.
  - Files: `src/lib/kaiser-t2038-claim-audit.ts` (`looksLikeKaiserMrn`, `findKaiserMrnNonKaiserMcoMembers`, `isIgnoredCalaimStatusForMrnMcoMismatch`), `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/KaiserMrnMcoMismatchCard.tsx`, `page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — unsubmitted vs no claims (Authorized / H2022):** Clarified two queues. **Unsubmitted** = `Claim_Status` blank (entered in Caspio only, not sent to clearinghouse). **No claims yet** = zero clearinghouse-submitted rows **during the T2038 auth period** for CalAIM_Status **Authorized** or **H2022** (blank-status rows do not clear the flag; they increment `unsubmittedClaimCount`). H2022 members now enter the audit; default status filter is **Authorized + H2022**. Submitted/unsubmitted claim matching is scoped to DOS inside auth start→end when dates exist.
  - Files: `src/lib/kaiser-t2038-claim-audit.ts` (`isClaimAuditActiveCalaimStatus`, auth-period claim filter), `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `handoff.md`.

- **Kaiser T2038 Claim Audit — fresh claims on demand (false “No claims yet”):** Page used to paint a **stale Firestore snapshot** (`mode=saved`) and never hit Caspio on open. **Update new claims** (`incremental`) only pulled `PK_ID` after the saved max PK, so older **Payment Received / Claim Submitted** rows never arrived. Targeted live pulls for open-auth `noClaimsYet` members were **skipped when there were more than ~40** such members and inventory was large — Kathleen / Daniel stayed wrong after Update.
  - **API:** Always batch live Caspio pulls for all open-auth (and expired) `noClaimsYet` members on incremental / non-force full rebuild — Client_ID2 first, then **MCP_CIN / MRN** if empty; concurrency ~8, up to 500 members (no hard skip at 40). New `mode=refresh_member&clientId2=&mrn=` merges one member into inventory and rebuilds the saved run.
  - **UI:** No auto-load; manual **Refresh from Caspio** / **Full rebuild** / per-member **Refresh claims** only.
  - **Verify (lib):** Synthetic Kathleen + Daniel claim rows (`Claim Submitted` / `Payment Received`, including placeholder Client_ID2 `10000` matched by CIN) → `noClaimsYet: false`.
  - Files: `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `src/lib/kaiser-t2038-claim-audit.ts` (`KaiserT2038ClaimAuditRunMode` += `refresh_member`), `handoff.md`.

## Changes 2026-11-19

- **CS Summary Section 2 — placement agency fields:** Added Yes/N/A “Is user submitting placement agency?” plus Contact / Phone / Email when Yes. Form fields: `placementAgency`, `placementAgencyContact`, `placementAgencyPhone`, `placementAgencyEmail` ↔ Caspio `Placement_Agency`, `Placement_Agency_Contact`, `Placement_Agency_Phone`, `Placement_Agency_Email`. Wired into schema, Step1 UI, printable EN/ES/VI, filled PDF sections, review + admin/pathway quick views, Caspio pull allowlist/inferred map, caspio-api + single-publisher payloads, field-mapping templates. **Locked mappings saved as Draft3** (staff). Commit: `d22196b9`.
  - Files: `src/app/forms/cs-summary-form/schema.ts`, `components/Step1.tsx`, `CsSummaryFormCore.tsx`, `review/page.tsx`, `printable/PrintableCsSummaryFormContent.tsx`, `src/components/forms/PrintableCsSummaryForm*.tsx`, `src/lib/cs-summary-pdf-sections.ts`, `src/lib/definitions.ts`, `src/lib/caspio-api.ts`, `src/lib/caspio-single-publisher.ts`, `src/app/api/admin/caspio/pull-cs-summary-preview/route.ts`, `src/app/admin/caspio-field-mapping/page.tsx`, `src/app/admin/caspio-test/page.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/admin/applications/components/AdminApplicationsTable.tsx`, `src/app/pathway/page.tsx`, `handoff.md`.

## Changes 2026-11-16

- **App Hosting rollouts failing — firebase-admin type error:** `next build` typecheck failed on `databaseURL: firebaseConfig.databaseURL || …` (`Record<string, unknown>` not assignable to `string | undefined`). Coerce to string/undefined. File: `src/firebase-admin.ts`. (commit `179ba6d4`)
- **Kaiser cover sheet download — never abort PDF when archive fails:** Staff still hit “Could not archive this downloaded form. Download aborted.” on production. Archive now tries default + both bucket names, uses the same `contentType` save shape as ALFT ISP archives, and **always returns the PDF** if generation succeeded (archive/log/attach best-effort; warning header + log fields on failure). File: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`. (commit `eb68cf6c`)
- **Kaiser cover sheet download — “Could not archive this downloaded form”:** Same Admin Storage bucket issue as ISP/See Files: archive used bare `adminStorage.bucket()` (throws when Admin init lacked `storageBucket`), so download aborted. Switched cover-sheet archive/template/redownload/ZIP/upgrade/send/delete to `getAdminBucket()`. Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `download-log/*`, `send/route.ts`. (commit `98da7cca`)
- **Repo-wide Storage bucket hardening:** Searched for bare `adminStorage.bucket()` / `getStorage().bucket()` (throws without storageBucket). Converted remaining call sites to `getAdminBucket()` (or explicit bucket name in Cloud Functions ERA parser). Affected: Kaiser referral send/template, ALFT signatures sign/download + workflow send-completed + med-list upload + cover-sheet package upload/send, room-board signature save, batch eligibility runs, eligibility-checks process, open-upload, Kaiser referral/cover template uploaders, misdirected resend, SW ISP tools upload, send-email attachment pull, attach-generated-form signed URLs, `functions/src/era-parser.ts`. (commit `98da7cca`)
- **See Files — CS Summary / Waivers download “File URL unavailable”:** Generated CS Summary and Waivers PDFs have no Storage URL. Download failed because (1) `member-file-download` constructed `adminStorage.bucket()` before inline PDF generation (can throw without storageBucket), (2) pdf-lib Helvetica rejected bullet `•` in headers, then client fell through to URL resolve. Fix: generate inline PDFs first; use `getAdminBucket()` only for stored files; sanitize WinAnsi text; don’t URL-fallback for inline PDFs. Same bucket hardening on ZIP. Files: `src/app/api/admin/member-file-download/route.ts`, `src/app/api/admin/member-files-zip/route.ts`, `src/lib/cs-summary-download-pdf.ts`, `src/lib/waivers-full-text-pdf.ts`, `src/app/admin/applications/[applicationId]/page.tsx`. (commit `98da7cca`)
- **CS Summary filled printable — always show full RCFE area:** PDF no longer drops empty RCFE fields. Dedicated **RCFE** section always includes Has Preferred RCFE, name, address, cities, and admin fields. When **No** / none selected, values show **None selected** (or **—** / Not provided). Also wraps long labels so they don’t overlap values. Files: `src/lib/cs-summary-pdf-sections.ts`, `src/lib/cs-summary-download-pdf.ts`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/components/forms/PrintableCsSummaryForm.tsx`. (commit `20e08ec7`)
- **Kaiser referral email — initial vs re-authorization wording:** When Step 1 service usage is **Yes (reauthorization)**, subject/body say **re-authorization**; **No (initial referral)** says **initial authorization**. Auto-updates the editable email description only when it still matches a default template. File: `src/components/forms/PrintableKaiserReferralForm.tsx`. (commit `20e08ec7`)
- **Kaiser referral Caspio note — drop portal URL + tag:** On send-intake, the member Caspio note no longer includes the Kaiser community-providers portal line or `[kaiser-referral-generated]`. Keeps generated/sent stamp, member, sender, and To. File: `src/app/api/forms/kaiser-referral/send-intake/route.ts`. (commit `20e08ec7`)
- **H2022 Status — Kaiser RCFE / no H2022 lookup refresh + denser layout:** Each lookup row has a Caspio **refresh** icon (pull latest status/dates; rows that no longer match RCFE + missing H2022 drop off). RCFE name (blue) / county show under the member. Kaiser Status filter lists every status from the pull; **default hides Non-active and T2038 Received, doc collection**. Files: `src/app/admin/h2022-claim-checker/page.tsx`. (commit `20e08ec7`)
- **Create Application — undecline Northern CA member:** When **Create Kaiser Skeleton Application** hits “Declined to serve (Northern CA)”, staff can confirm **Undecline and create**. Clears `ils_mif_declined_members` (+ master declined flags) via `undeclineIlsMifMemberService`, then continues skeleton create. Decline email already sent is not recalled. Files: `src/lib/ils-mif-consolidator-sync.ts`, `src/app/admin/applications/create/page.tsx`. (commit `9ca03417`)
- **H2022 Status — Kaiser lookup RCFE with no H2022 dates:** New **Lookup: Kaiser RCFE with no H2022 dates** section pulls Kaiser Caspio members who have a real `RCFE_Name` (excludes CalAIM Use) but missing H2022 authorization start/end — any CalAIM status. Lookup table is Kaiser-only (no Plan column), with sortable **Kaiser Status** / **H2022 Requested** (plus Member, CalAIM Status, RCFE, H2022/T2038 dates). **Kaiser Status** filter (lookup + main list) defaults to **Hide Non-active**. Main-list filter/card **Kaiser RCFE · no H2022** after a normal pull. Files: `src/app/api/admin/h2022-status/route.ts`, `src/app/admin/h2022-claim-checker/page.tsx`. (commits `4822bcf3`, `cb186d49`)
- **ISP download — “Bucket name not specified or invalid”:** Staff (Approved and download) hit “Could not download packet” because `/api/alft/download-log` called `adminStorage.bucket()` after another module had already initialized Firebase Admin **without** `storageBucket` (notably `src/ai/firebase.ts` and bare `admin.initializeApp()` routes). Fix: always resolve an explicit bucket via `getAdminBucket()` (default `studio-2881432245-f1d94.firebasestorage.app`, strips `gs://`); ISP download-log archive/read/delete uses it; AI firebase init now sets `storageBucket` on all paths. Files: `src/firebase-admin.ts`, `src/ai/firebase.ts`, `src/app/api/alft/download-log/route.ts`, `src/lib/storage-download-url-server.ts`. (commit `b9cfdf8c`)
- **Fix App Hosting / deploy build:** `next build` failed typecheck because `src/app/api/admin/kaiser-sds-claims/runs/route.ts` exported `KAISER_SDS_CLAIM_RUNS_COLLECTION` (invalid Route export). Constant is now file-local. Commit: `02e372f6`.
- **Kaiser T2038 Claim Audit UI:** Expanded member view is months-only (claimed / not claimed / no claim / claimable + DOS). Removed the redundant Caspio claims-on-file table. Added **Last name** and **MRN** filters (MRN from `Kaiser_MRN` / `Member_MRN` / `MRN` / `MCP_CIN`, leading-zero tolerant); MRN shows on expanded rows. Older saved runs need **Update new claims** or **Full rebuild** to populate MRN. (commit `696f8318`)
- **H2022 Reauth Visits — View member notes (Kaiser Tracker modal):** Each row has a **Notes** button (and clickable member name) that opens the same `MemberNotesModal` as Kaiser Tracker via `/api/member-notes?clientId2=…` (load saved notes; Sync in modal pulls from Caspio). File: `src/app/admin/tools/h2022-reauth-visits/page.tsx`. (commit `57e4be61`)
- **Kaiser referral form — MRN follows CS Summary / application; jason@ email; PDF to member files:** Autosaved referral drafts were keeping the old MRN and overwriting the launcher value after CS Summary MRN edits. Draft hydration now prefers `prefill.memberMrn` / `memberMediCal`; form also syncs when that prefill changes. Referrer email always `jason@carehomefinders.com` (replaces deydry@). **Download Complete Document** archives/attaches **Kaiser Referral Form** to member files. Files: `PrintableKaiserReferralForm.tsx`, `kaiser-referral/printable/page.tsx`, `KaiserReferralQuickAction.tsx`, `applications/[applicationId]/page.tsx`, `api/forms/kaiser-referral/template/route.ts`. (commit `450e8376`)
- **Kaiser Cover Sheet Generator — search immediate again (no forced 1–2 min sync):** Page had stopped auto-loading members (“nothing loads automatically”), so staff had to click **Sync from Caspio** (full `members-cache/sync`, 1–2 min) before search worked. Restored **Load from cache on open** (Firestore Kaiser mirror, seconds) + **Load from cache** button; Sync remains optional for rebuilding the cache and no longer blocks searching the already-loaded list. File: `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`. (commit `b1abea71`)
- **Kaiser T2038 Claim Audit — stored blank Claim_Status still counted as submitted:** Compact Firestore writes used to omit empty `Claim_Status`, and `isClaimRowSubmitted` treated a missing key as submitted — so after **Update new claims** the page only showed Jean Gillis (true zero rows) while ~85 Authorized members with entered-but-blank rows looked claimed. `isClaimRowSubmitted` now requires a non-blank `Claim_Status` (missing key = not submitted). Live Caspio: ~88 Authorized no-claims-yet (85 open auth). Run **Update new claims** or **Full rebuild** once so the saved run recalculates. File: `src/lib/kaiser-t2038-claim-audit.ts`. (commit `001486c8`, with H2022 Status eligibility change below)
- **H2022 Status — refresh drops members who no longer need H2022:** Per-row Caspio refresh already worked, but Kaiser `Authorized` members stayed on the list forever (e.g. Adrienne Gammage / Client_ID2 `10594`: H2022 ended 2026-05-31, T2038 active through 2027-08-14, no H2022 request). `rowMatchesPlanScope` now requires `kaiserStillNeedsH2022`: keep if status `H2022`, or `Authorized` with missing/current/ending-soon H2022, ended+requested, or ended with no active T2038; drop when H2022 ended + active T2038 + no request. Toast explains the removal. Full pull uses the same rule. Files: `src/app/api/admin/h2022-status/route.ts`, `src/app/admin/h2022-claim-checker/page.tsx`.
- **Kaiser T2038 Claim Audit — blank Claim_Status = not submitted (root cause of "No claims yet = 0"):** Live Caspio check (11/17/2026): 976 Kaiser members, 4,868 Kaiser claim rows; 369 rows have blank `Claim_Status` (entered by staff, not yet submitted), 87 Authorized members had *only* blank rows, so the audit treated them as claimed. Now `isClaimRowSubmitted` (non-blank `Claim_Status`) gates "submitted"; blank rows surface as **entered, not submitted** (`unsubmittedClaimCount` / `unsubmittedClaimDates` on rows, `unsubmittedDates` on months). Result on live data: Authorized no-claims 1 → 88. Incremental / fast rebuild re-reads stored blank-status rows by `PK_ID IN (...)` (`fetchClaimsByPks`) so they flip once Caspio marks them submitted. Stored claims now keep blank `Claim_Status`; storage schema bumped to 3 → next **Full rebuild** re-pulls all Kaiser claims once. Note: the DOS field's actual API name is `Date_0f_Service` (zero); it's matched by the generic service-date detector. This entry and the four below it (member cursor, no-claims coverage + ex-authorized gaps, filtered summary cards, MCP_CIN matching / DOS) shipped in commit `8b0587b4`.
- **Kaiser T2038 Claim Audit — member list via PK_ID cursor:** Kaiser members came only from `fetchAllCalAIMMembers`, which pages `CalAIM_tbl_Members` with `q.pageNumber` (Caspio can repeat/skip pages; dedupe by Client_ID2 then hides the skipped members — likely why new Authorized members with no claims never appeared). Route now also pulls `CalAIM_tbl_Members` with `CalAIM_MCO LIKE '%Kaiser%'` + `PK_ID` cursor (`fetchKaiserMembersByCursor`), merged with the cached list (`mergeMemberRecords`). Response includes `membersFromCursor` / `membersFromCache`, shown on the page's Last run line. Run **Full rebuild**. Shared `fetchCaspioRecords` still uses pageNumber (other pages may have the same gap).
- **Kaiser T2038 Claim Audit — no-claims coverage + ex-authorized gaps:** (1) Members without a Client_ID2 are no longer dropped (dedupe on MRN/name; claims match via MCP_CIN). (2) `noClaimsYet` now also fires for CalAIM_Status Authorized with zero claims even when T2038 auth dates/number are blank. (3) Merged claims sorted by DOS so first claim is correct after MRN matching. (4) Summary panel adds **No longer authorized — recent gaps** (billed before, CalAIM_Status not Authorized, open gaps in the 6-month window; ignores filters) showing CalAIM_Status, Kaiser_Status, auth, first/last claim, gap months. Gap / no-claims lists show CalAIM + Kaiser status; no-claims list notes members hidden by filters with a "Show all statuses" shortcut. Needs **Full rebuild** for (1)–(3). Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`.
- **Kaiser T2038 Claim Audit — summary cards follow filters:** Top cards (members in scope, incomplete, no claims yet, complete) were whole-run totals while the gap panel used CalAIM_Status / auth filters (e.g. 42 vs 0). Cards now use `cardSummary` = summary of rows matching the same filters, with the unfiltered total noted on the first card. File: `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`.
- **Kaiser T2038 Claim Audit — claim matching / DOS fix (e.g. Seong Ahn):** Claim rows can carry a placeholder `Client_ID2` (Seong Ahn's are all `10000`), so they never attached to the member. Rows now also match by MCP_CIN / MRN (leading-zero tolerant via `normalizeMrnKey`); Client_ID2 matches with a *different* CIN are dropped. Months come from `Date_of_Service` (plus other service-day columns); `Claim_Date` (submission date) is only a fallback when a row has no service date — previously it was mixed in and marked submission months as claimed. Claims are pulled with all columns (no `q.select`), and stored records keep `MCP_CIN` / MRN. Stored claim records carry `_claimSchema: 2`; the next **Full rebuild** re-pulls all Kaiser claims once when stored rows predate it. Fresh Caspio rows now win over stored rows when merging. Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`.

- **New Tools page — Kaiser MIF Compare.** Upload the new Kaiser portal MIF Excel and compare against Caspio **Authorized** Kaiser members. Shows portal-only, ours-only, and matched; annotates portal-only rows found in Caspio under another status; export discrepancies workbook. Nav under **Tools → Kaiser**.
  - Files: `src/lib/kaiser-mif-compare.ts`, `src/app/api/admin/kaiser-mif-compare/members/route.ts`, `src/app/admin/tools/kaiser-mif-compare/page.tsx`, `src/app/admin/layout.tsx`, `src/lib/caspio-api-utils.ts`, `handoff.md`.
  - Route: `/admin/tools/kaiser-mif-compare`.
  - Commits: `eb0bcc86` (initial), `aee2c10f` (MRN zeros / ILS export).
  - **MRN / sheet parse fix:** Portal `*_MIF_CS.xlsx` files put members on the **CS_MIF** tab; the first tab is often **Lists** (no MRN/CIN). Compare now uses the same CS_MIF parser as ILS MIF consolidator, preserves leading-zero MRNs, and matches Caspio with/without zero-padding.
  - **Status filter:** Discrepancy list can hide / include / show-only rows whose Caspio `Kaiser_Status` or `CalAIM_Status` is **Member Died** or **Non-Active** (default: hide). Notes and export include both status fields.
  - **Full roster match + Authorized ours-only:** Matching uses **all** Caspio Kaiser members (every `CalAIM_Status`) so portal-only means not in Caspio. **Ours only** is limited to current **CalAIM_Status Authorized** members missing from the portal MIF.
  - **Portal-only false positives:** Stronger identity match (zero-pad MRN keys, cross MRN/CIN/`MCP_CIN`/`MediCal_Number`/`Member_MRN`, `Birth_Date`) plus merge of live Caspio + `caspio_members_cache` so members like Vicki McClain (`000001732688` / `99851593H`) match instead of false portal-only.
  - **Our roster filter:** Discrepancy list defaults to **Currently Authorized only** (optional: all CalAIM_Status). Matching still uses the full Caspio Kaiser roster so portal-only stays accurate.
  - **ILS ours-only export:** Download button builds an Excel of Authorized Caspio members missing from the portal MIF (Member Name, MRN, Authorization Start/End, Birthdate + cover note) to send to ILS. Browser-safe XLSX write (no `.buffer.slice` crash). When Caspio stores the same padded ID in MRN and MediCal Number, keep it as MRN for the export. Short/numeric Caspio MRNs are padded to 12 digits; Excel MRN column is forced to text so leading zeros are preserved.
  - **Firestore portal uploads:** Each portal Excel upload is saved to `kaiser_portal_mif_uploads` (members + meta). UI lists saved uploads, diffs baseline vs newer (added/removed), downloads the diff workbook, and can reload a saved list to re-compare against Caspio. API: `/api/admin/kaiser-mif-compare/uploads`.

- **New Tools page — Kaiser T2038 Claim Audit.** Lists authorized Kaiser members (including ended authorizations), matches **Kaiser-only** `CalAIM_Claim_Submit_T2038` rows (`MCP LIKE '%Kaiser%'`) by `Client_ID2` / DOS, flags missing months, and lets staff justify gaps. **Gap window starts at the first submitted claim** through auth end/today; also flags **new auths with no claims yet**. **Ignores gap months in 2025 (or earlier) and gaps older than 6 months.** Expanded month rows use simple **No claim** / **Claimable** checkmarks (`disposition` in `kaiser_t2038_claim_month_justifications`; claimable reserved for future Caspio batch submit). Filters include **CalAIM_Status**, Gaps only / No claims only. **Firestore-persisted runs** (`kaiser_t2038_claim_audit_claims` / `_runs` / `_state`). Page opens from **saved** snapshot. Nav under **Tools → Kaiser**.
  - Files: `src/lib/kaiser-t2038-claim-audit.ts`, `src/app/api/admin/kaiser-t2038-claim-audit/route.ts`, `src/app/admin/tools/kaiser-t2038-claim-audit/page.tsx`, `src/app/admin/layout.tsx`, `src/lib/t2038-claims.ts`, `handoff.md`.
  - Route: `/admin/tools/kaiser-t2038-claim-audit`.
  - Commits: `4b33721f`, `119ae6f7` (gap UX / No-claim·Claimable dispositions).

## Changes 2026-11-13

- **Kaiser cover sheet — viewable is staff-only; KP auto-fill is for downloaded Acrobat PDF.** Removed the temporary KP Tier viewable-preview control. Internal preview keeps KP blank. Kaiser picks tier on the **downloaded** fillable PDF in Adobe Acrobat; Max Tier Expenses + Total Costs auto-fill there (Keystroke/Format/Validate/MouseUp/Blur + `calculateNow()`).
  - Files: `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`, `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/lib/kaiser-cover-sheet-upgrade.ts`, `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`, `handoff.md`.
  - Prior Acrobat auto-fill commit: `affab0be`.

## Changes 2026-11-12

- **ISP Tracker — remove test reminder email box.** Dropped the “Test reminder email (dummy inbox)” UI now that delivery is confirmed; real Follow-up / action reminders remain.
  - Files: `src/app/admin/tools/isp-tracker/page.tsx`, `handoff.md`.
  - Commit: `11e287e0`.

- **2FA session length — 10 hours.** After a successful 2FA verify, `2faSessionExpiry` is now **10 hours** (was 8) in Next.js `/api/auth/2fa-verify` and the Cloud Function `two-factor-auth`.
  - Files: `src/lib/server-2fa.ts`, `functions/src/two-factor-auth.ts`, `functions/lib/two-factor-auth.js`, `handoff.md`.
  - Commit: `11e287e0`.

- **ISP Tracker / Workflow log — show SW/RN reminder sends.** Reminder emails now appear in the ISP member activity log as “Reminder emailed to SW/RN/Admin (…)”, update the open Details panel immediately after send, and show under ISP Workflow → Reminder history.
  - Files: `src/lib/isp-workflow-activity.ts`, `src/app/admin/tools/isp-tracker/page.tsx`, `src/app/admin/tools/isp-workflow/components/isp-workflow-helpers.ts`, `src/app/admin/tools/isp-workflow/components/SwInviteActivityLog.tsx`, `src/app/api/alft/reminders/send-action-needed/route.ts`, `src/app/api/cron/isp-daily-action-reminders/route.ts`, `handoff.md`.
  - Commit: `11e287e0`.

- **ISP Caspio member notes for workflow milestones.** Caspio `connect_tbl_clientnotes` now logs: SW invite (existing), manual ISP Tracker reminders (`isp-action-reminder-sent`), SW submit → admin (`isp-submitted-to-admin`), admin → RN (`isp-sent-to-rn`), RN signed → admin final (`isp-rn-signed-to-admin-final` / `isp-routed-to-admin-final`), and final admin approval (`isp-finally-approved`).
  - Files: `src/app/api/alft/reminders/send-action-needed/route.ts`, `src/app/api/alft/submit/route.ts`, `src/app/api/alft/signatures/request/route.ts`, `src/app/api/alft/signatures/sign/route.ts`, `src/app/api/alft/workflow/route-to-final-manager/route.ts`, `src/app/api/alft/workflow/final-review/route.ts`, `handoff.md`.
  - Commit: `a90bb554`.

- **Kaiser ISP cover sheet — Facility vetted/SCA contracted always Yes.** Initial authorization and reauthorization PDFs always set vetted/SCA to **Yes**. Fixed 07/2026 field map: auth **Dropdown8** / reauth **Dropdown34** are vetted (not Dropdown9/21); those are In-ALW County. Preview cache buster includes `vettedYes`.
  - Files: `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/lib/kaiser-isp-cover-sheet-template.ts`, `handoff.md`.
  - Commits: `e7d7fd07`, `859e4f8d`.

- **Service Request parse — Plan ID → Member MRN (fix KPSA/CIN bleed).** Table header `MRN : CIN : Plan ID` was capturing **CIN** as MRN; product codes like **KPSA** were not treated as placeholders. Parser now rejects those, extracts Plan ID (e.g. `000007643032`), and always maps a valid Plan ID into `memberMrn`.
  - Files: `src/lib/kaiser-region.ts`, `src/app/admin/applications/create/components/service-request-parsing.ts`, `src/app/api/admin/parse-service-request-vision/route.ts`, `handoff.md`.
  - Commit: `ee5a3da5`.

- **Kaiser SDS claims — RCFE_Name + placed filter.** 837 download list shows Caspio `RCFE_Name` and filters Placed / Not placed / All (CalAIM Use treated as not placed). Default view is **Placed** for claim batches; not-placed = may still need auth/placement.
  - Files: `src/lib/kaiser-sds-t2038-claims.ts`, `src/app/admin/tools/kaiser-sds-claims/page.tsx`, `handoff.md`.
  - Commit: `b4db6eb7`.

- **T2038 / Kaiser claim billing defaults.** EIN `87-2746305`, charge `$432.00` PMPM, Kaiser diagnosis always **R69**, CPT **T2038**, Mod1 **U4**, POS **13** (Assisted Living), ILS payer **81397**. SDS 837P uses `HC:T2038:U4` and payer 81397 (not regional eligibility IDs).
  - Files: `src/lib/t2038-claims.ts`, `src/lib/x12-837p.ts`, `src/lib/kaiser-sds-t2038-claims.ts`, `src/app/admin/tools/kaiser-sds-claims/page.tsx`, `src/app/admin/tools/t2038-claims/page.tsx`, `handoff.md`.

- **Kaiser SDS Batch T2038 Claims (837P).** New admin datapage lists Authorized Kaiser members with open T2038 auth, builds an X12 837P `.edi` for Smart Data Solutions portal upload (MRN as subscriber ID, North/South payer from eligibility EDI settings, procedure T2038). Reuses T2038 billing Firestore doc + SDS `kaiser-270` envelope. No Claim.MD upload; downloads are audited in `kaiser_sds_claim_runs`.
  - Files: `src/lib/x12-837p.ts`, `src/lib/kaiser-sds-t2038-claims.ts`, `src/app/api/admin/kaiser-sds-claims/{members,settings,runs}/route.ts`, `src/app/admin/tools/kaiser-sds-claims/page.tsx`, `src/app/admin/layout.tsx`, `handoff.md`.
  - Path: `/admin/tools/kaiser-sds-claims`.
  - Commit: `60305623`.

## Changes 2026-11-11

- **2FA login — Preferences failed / Failed to fetch no longer blocks sign-in.** Clicking “Set up authenticator app” was hard-stopping when `/api/auth/2fa-preferences` failed with a browser network error. Preference save is now best-effort; authenticator setup uses same-origin `/api/auth/2fa-totp-setup` instead of the Cloud Function callable (CORS/status-0 risk). Clearer network error text; Email code still works as a fallback.
  - Files: `src/components/TwoFactorAuth.tsx`, `src/lib/client-2fa.ts`, `src/app/api/auth/2fa-totp-setup/route.ts`, `handoff.md`.
  - Commit: `c6c8c03f`.

## Changes 2026-11-10

- **Kaiser eligibility — always include Authorization on Hold + reauth flag.** Kaiser batches include all living members (Member Died excluded). Authorization / Authorized on Hold is **always forced into the SDS 270** (checkbox locked). When a 271 comes back **active** for an on-hold CalAIM status, results flag **`auth_hold_reauth`**: “Authorization on Hold in Caspio, now active — do reauthorization visits” (Needs review / CSV / sky badge).
  - Files: `src/lib/batch-eligibility.ts`, `src/lib/batch-eligibility-results.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `handoff.md`.
  - Commit: `bb2fff1f`.

- **Fix App Hosting / Deploy build — ES2017 regex in cover-sheet upgrade.** `next build` failed typecheck on `/^\((.*)\)$/s` (`dotAll` needs ES2018+; tsconfig target is ES2017). Replaced with `[\s\S]*`.
  - Files: `src/lib/kaiser-cover-sheet-upgrade.ts`, `handoff.md`.
  - Commit: `3a124209`.

- **Kaiser Cover Sheet — restore Yes/No on facility vetted (not Tier levels).** Generator/upgrade repair `Dropdown9`/`Dropdown21` (and related Yes/No fields) back to Select/Yes/No if they were wrongly given Tier 1–5. KP tier repair never touches Yes/No field names; legacy `Dropdown8` is only used as KP tier when it already has tier options.
  - Files: `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/lib/kaiser-cover-sheet-upgrade.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `handoff.md`.
  - Commit: `210b51ab`.

- **Kaiser Cover Sheet — KP Tier Level blank + Tier 1–5; Auto Calculated = room & board; downloads color/filter.** KP dropdown forced to **Select from drop down** + Tier 1–5 (clears stale Yes/No). Never treat current-template `Dropdown8` as KP tier. **Auto Calculated Total Costs** starts as member room & board; KP tier adds in Acrobat. Downloads list: sky/amber Initial vs Reauth badges + cover-type filter; removed **New Total Costs** badge. Ran full finished-cover upgrade 2026-11-10 (~270s).
  - Files: `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/lib/kaiser-cover-sheet-upgrade.ts`, `src/lib/kaiser-isp-cover-sheet-template.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/route.ts`, `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`, `handoff.md`.
  - Commit: `8166c7bd`.

- **Kaiser Cover Sheet — reauth Auto Calculated on old + new templates.** Newer PDFs use `Text23`; pre-07/2026 archives (e.g. Alcantar) use `Text10` (max `Text4`, KP tier `Dropdown8`, room & board `Text3`). Upgrade writes all aliases. **Force-upgraded 179 archived finished covers** (0 failed; 3 still $0.00 with no room & board on PDF/Caspio). Download-log search deep-scans history.
  - Files: `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/lib/kaiser-cover-sheet-upgrade.ts`, `src/lib/kaiser-isp-cover-sheet-template.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/route.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/upgrade/route.ts`, `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`, `handoff.md`.
  - Commit: `f9911b8d`.

- **Kaiser Cover Sheet Downloads — upgrade all finished PDFs for room & board Total Costs.** Added **Upgrade all finished cover sheets** (paginated archive scan, skips already-upgraded). Matching date-range upgrade kept as **Upgrade matching dates**. Archived PDFs get Auto Calculated Total Costs = room & board (+ KP-tier Acrobat scripts).
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/download-log/upgrade/route.ts`, `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`, `handoff.md`.
  - Commit: `f9911b8d`.

## Changes 2026-11-09

- **Kaiser eligibility failsafe — all living + active-again flag.** Kaiser batches now include all living members (except Member Died). Decoded results flag Caspio-inactive members who are active again on the 271 as **Inactive in Caspio, active again — resume H2022 six-month visits**.
  - Files: `src/lib/batch-eligibility.ts`, `src/lib/batch-eligibility-results.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-log/page.tsx`, `handoff.md`.
  - Commit: `f9911b8d`.

- **Eligibility — exclude CalAIM_Status Member Died.** Deceased members are omitted from Kaiser/Health Net eligibility batches and dropped from decoded 271 result tables/CSV (matched via plan=all cache, then filtered).
  - Files: `src/lib/batch-eligibility.ts`, `src/lib/batch-eligibility-results.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `handoff.md`.
  - Commit: `f9911b8d`.

- **Kaiser eligibility checker — Authorized or H2022 + Kaiser_Status display.** Kaiser Claim.MD / SDS batches include `CalAIM_Status` Authorized or H2022. Tables/CSV also show Caspio `Kaiser_Status`, with a red **Kaiser: Inactive** badge when inactive.
  - Files: `src/lib/batch-eligibility.ts`, `src/lib/batch-eligibility-results.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `src/app/admin/tools/batch-eligibility-log/page.tsx`, `handoff.md`.
  - Commit: `ce876bbd`.

- **ISP Workflow — remap ISP Client_ID2 (Raquel Lara 11470 → 11461).** When the same MRN has duplicate Caspio ids, admins can move Firestore ISP assignment/intakes/signature requests from the retired Client_ID2 to the surviving one and delete the stale members-cache doc. **Executed locally for Raquel Lara:** ISP now under Client_ID2 `11461`; stale `11470` cache row removed.
  - Files: `src/app/api/alft/assignment/remap-client-id/route.ts`, `src/app/admin/tools/isp-workflow/page.tsx`, `handoff.md`.
  - Commit: `96386361`.

- **Kaiser Cover Sheet Sync — fix public HTTP 503.** App Hosting was killing `/api/caspio/members-cache/sync` (timeout/OOM → empty-body 503). Raised route `maxDuration` to 300s, bumped App Hosting `runConfig` memory to 1024 MiB, skipped heavy RCFE admin map on scoped Kaiser syncs, and improved Sync failure toasts + fallback Load Cache.
  - Files: `src/app/api/caspio/members-cache/sync/route.ts`, `src/app/api/cron/caspio-members-sync/route.ts`, `apphosting.yaml`, `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`, `src/app/admin/kaiser-tracker/page.tsx`, `handoff.md`.
  - Commit: `fe478c1a`.

- **SW ISP assign — blank Caspio state is California.** Empty `ISP_Contact_State` / `ISP_Current_State` no longer blocks social-worker visit assignment; readiness and form apply treat missing state as `CA`.
  - Files: `src/lib/isp-visit-location.ts`, `src/app/admin/alft-tracker/page.tsx`, `handoff.md`.
  - Commit: `a24d5d4e`.

- **Remove Electron desktop app entirely (web-only).** Deleted `desktop/`, desktop GitHub workflows, installer script, Electron admin pages/APIs (`electron-controls`, `desktop-installer`, notification/chat windows, presence beacon), and all web bridges (`window.desktopNotifications`, presence map, mothballed Electron UI). Staff notifications stay web-only (Action Items / My Notifications). `tsc --noEmit` passes.
  - Files: `desktop/**` (deleted), `.github/workflows/desktop-*.yml` (deleted), `package.json`, `tsconfig.json`, admin layout/staff-management/notification settings, RealTimeNotifications, ReviewNotificationPoller, and related helpers/docs/`handoff.md`.
  - Commit: `f450461c`.

- **ALFT tracker final review — green Completed + RN suggested tier banner.** At the top of the member ISP/ALFT review form (Final / Download), show a green status card with **Status: Completed** and **RN suggested tier** (notes that admin may request a different tier later). Also used as a small App Hosting build-smoke change.
  - Files: `src/app/admin/alft-tracker/components/IspTrackerProgression.tsx`, `src/app/admin/alft-tracker/page.tsx`, `handoff.md`.
  - Commit: `aa0ad4c9`.

- **App Hosting — stop weeks of ESLint-killed deploys.** Remaining Errors fixed (`prefer-const` in batch eligibility checker; unused `ispRcfeComparison` in ISP workflow). Set `eslint.ignoreDuringBuilds: true` so App Hosting no longer fails the whole framework build on unused-vars / prefer-const; TypeScript build errors still fail. Use `npm run lint -- --quiet` before push to catch Errors locally.
  - Files: `next.config.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/isp-workflow/page.tsx`, `handoff.md`.
  - Commit: `bf825756`.

- **Kaiser application duplicate check API.** Auth-required `POST /api/applications/check-duplicate` looks up MRN across root + collectionGroup applications, blocks same-person Kaiser duplicates, and can return a single linkable admin seed instead of a hard block.
  - Files: `src/lib/application-duplicate-check.ts`, `src/app/api/applications/check-duplicate/route.ts`, `handoff.md`.
  - Commit: `0bc80cd4`.

- **App Hosting build — unused `yesNo` in waivers PDF.** Removed unused helper so Next.js ESLint no longer fails the Firebase App Hosting framework build.
  - Files: `src/lib/waivers-full-text-pdf.ts`, `handoff.md`.
  - Commit: `98c13f96`.

- **Kaiser ISP Cover Sheet — Auto calculated Total Costs no longer stuck at $0.00.** Total Costs still starts as member room & board, then adds the KP-approved tier rate when Kaiser picks the tier. Acrobat Calculate scripts now bake the room & board amount and try multiple field-name aliases, so production PDFs do not wipe Total Costs to `$0.00` when `getField` fails. Catch paths fall back to baked room & board instead of `$0.00`.
  - Files: `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/lib/kaiser-cover-sheet-upgrade.ts`, `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`, `handoff.md`.
  - Commit: `cd2f6c1c`.

## Changes 2026-11-06

- **Batch Eligibility Log — MCP on runs + not-eligible RCFE list + Kaiser inactive RCFE email.** Log table shows MCP (Health Net / Kaiser) on every run. **Not eligible** opens the inactive member list with Caspio `RCFE_Name` + `RCFE_Admin_Email` (supports multiple emails) plus owner/registration contacts — same sources as RCFE Bulk Email. 271 matching prefers Caspio rows that have RCFE name/email when IDs collide. CSV export. For Kaiser runs: NCAL/SCAL guest eligibility buttons (new window) plus per-row Check by region; group by RCFE; send/resend inactive Medi-Cal notice (member/POA call Kaiser to reinstate); always CC `jason@carehomefinders.com`. Decode results table also shows RCFE columns.
  - Files: `src/lib/kaiser-inactive-rcfe-notice.ts`, `src/lib/rcfe-bulk-email-fields.ts`, `src/app/api/admin/batch-eligibility/kaiser-inactive-notify/route.ts`, `src/app/admin/tools/batch-eligibility-log/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/lib/batch-eligibility-results.ts`, `src/lib/batch-eligibility.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `handoff.md`.
  - Commits: `05da876c`, `61439271`.

- **Kaiser Referral Step 1 — yellow/green field highlighting.** Only the required inputs/selects/checkboxes highlight: soft yellow until filled, green when complete (no full section color blocks). Softened Best Contact callout on the generator page.
  - Files: `src/app/forms/kaiser-referral/printable/page.tsx`, `src/app/admin/kaiser-referral-generator/page.tsx`, `handoff.md`.
  - Commit: `e0961dd7`.

- **Kaiser Referral printable Step 1 — highlight fields needed to proceed.** Incomplete required Step 1 items (living location, ALF usage Yes/No, Best Contact confirm, current cost, ALF name/confirm) show amber “Needed” rings/badges; completed ones turn green. “Still needed to proceed” list sits at top of Step 1.
  - Files: `src/app/forms/kaiser-referral/printable/page.tsx`, `handoff.md`.
  - Commit: `07268ef7`.

- **Kaiser Referral Generator — Best Contact confirm more visible.** Unconfirmed Best Contact block uses stronger amber ring/border, “Required — check below” badge, and a larger checkbox row so the confirm step is hard to miss before Generate.
  - Files: `src/app/admin/kaiser-referral-generator/page.tsx`, `handoff.md`.
  - Commit: `7a358ec7`.

## Changes 2026-11-04

- **Proof of Income multi-upload unique names.** Each Proof of Income file gets a distinct title/filename (`Proof of Income 1 - YYYY-MM-DD`, `Proof of Income 2 - …`) on portal and admin upload. Files view uniquifies legacy rows; download names no longer double the member prefix.
  - Files: `src/lib/proof-of-income-file-names.ts`, `src/app/pathway/page.tsx`, `src/app/admin/applications/components/AdminApplicationsTable.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `handoff.md`.
  - Commit: `70c1dc6a`.

- **H2022 Reauth Visits tools datapage.** Manual-load Kaiser-only report of real-RCFE placements (`CalAIM Use` excluded). Summary shows placed count and **T2038 still valid**; charge-candidate / H2022 missing-expired filters for unpaid reauth review. CSV export.
  - Files: `src/lib/h2022-reauth-visits.ts`, `src/app/api/admin/h2022-reauth-visits/route.ts`, `src/app/admin/tools/h2022-reauth-visits/page.tsx`, `src/app/admin/layout.tsx`, `handoff.md`.
  - Commit: `81bfa8f4`.

## Changes 2026-11-02

- **View Files — CS Summary + full-text Waivers PDFs (no printable).** Removed Printable Forms. CS Summary and Waivers & Authorizations generate on demand as `Last, First - MRN - ….pdf`. Waivers download includes the full signed legal text (HIPAA, liability, FOC, room & board/SOC) plus acknowledgments/signature—not a short summary.
  - Files: `src/lib/cs-summary-pdf-sections.ts`, `src/lib/waivers-pdf-sections.ts`, `src/lib/waivers-full-text-pdf.ts`, `src/app/api/admin/member-file-download/route.ts`, `src/app/api/admin/member-files-zip/route.ts`, `src/app/admin/applications/components/AdminApplicationsTable.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `handoff.md`.
  - Commit: `9e2dc7e1`.

- **Batch Eligibility results — health plan next to each member.** Decode table and CSV show Caspio `CalAIM_MCO` (and Kaiser region when set) beside the name; unmatched rows fall back to the 271 payer name.
  - Files: `src/lib/batch-eligibility.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/lib/batch-eligibility-results.ts`, `handoff.md`.
  - Commit: `4fc8879b`.

- **Batch Eligibility recent runs — time order + MCP from payer ID.** Recent runs stay newest-first by `createdAtIso`. MCP is Kaiser when payer ID is `94135`/`94134`/`81397`, Health Net when `95567` (saved on decode; older decode runs are corrected on list load by peeking the 271).
  - Files: `src/lib/batch-eligibility.ts`, `src/app/api/admin/batch-eligibility/runs/route.ts`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `handoff.md`.
  - Commit: `4fc8879b`.

- **Batch Eligibility Checker — main flow is member list → download → decode.** Claim.MD format + column mapping collapses to one line at the top (expand only when changing setup). Primary steps: **1** choose members, **2** download CSV, **3** decode 271, plus **Recent runs**. Removed first-10-row preview. Runs API accepts `?limit=`.
  - Files: `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/api/admin/batch-eligibility/runs/route.ts`, `handoff.md`.
  - Commit: `4fc8879b`.

- **Batch Eligibility 271 — false “Not matched” + simpler Active display.** Decode was only loading the Health Net cache in practice, so Kaiser 271s (KP MEDICARE / MRNs like `000011923520`) showed “Not matched” even when members were in Caspio. Matching now loads `plan=all` (full `caspio_members_cache`), normalizes IDs (leading zeros, 12-digit pad, last-8 MRN), and DOB/name. Results table shows Active/Inactive coverage briefly with a single **Plan begin** date (no long historical date lists).
  - Files: `src/app/api/admin/batch-eligibility/members/route.ts`, `src/lib/batch-eligibility-results.ts`, `src/lib/x12-271.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-log/page.tsx`, `handoff.md`.
  - Commit: `4fc8879b`.

- **Batch Eligibility 271 — false “Not matched to our members” (first pass).** Matching normalizes IDs (leading zeros), names, and DOBs (including Firestore Timestamps), indexes MRN + Medi-Cal CIN + Client_ID2. Superseded by `plan=all` fix above.
  - Files: `src/lib/batch-eligibility-results.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `handoff.md`.
  - Commit: `4fc8879b`.

- **Batch Eligibility 271 decode — Needs review filter + download filtered list.** Re-check “Needs review / Unclear / Rejected” buttons filter the table to matching members (and select them). **Download filtered list** sits next to re-check and in a banner above the table when a filter is active.
  - Files: `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `handoff.md`.
  - Commit: `70d292ac`.

- **Kaiser Tracker — closed / unpushed draft still under staff (Catherine Tan) + notes 400.** Drafts no longer inherit `draftSubmittedByStaffName` as Staff Assigned. Closed/cancelled drafts and drafts whose MRN already exists in Caspio are excluded. Case Closed buckets under Case Closed, not a staff card. Notes sync skips `draft-*` Client_IDs (Caspio 400) and logs errors as strings so Next.js doesn’t show a fake unhandled overlay.
  - Files: `src/app/api/kaiser-members/route.ts`, `src/app/admin/kaiser-tracker/page.tsx`, `src/app/api/member-notes/route.ts`, `handoff.md`.
  - Commit: `038fd131`.

- **ISP Tracker — deleted member still visible to staff (e.g. Marilyn Brown).** Intake “Delete & start over” soft-deleted the intake but left `alft_assignments` with `swInviteSent: true`, so other staff still saw an invite row. Delete now soft-removes the assignment too; load hides old start-over ghosts until a real new invite; local UI drops all rows for that member.
  - Files: `src/app/api/alft/intake/delete/route.ts`, `src/app/admin/tools/isp-tracker/page.tsx`, `handoff.md`.
  - Commit: `198cac0d`.

- **ISP Tracker — stuck on “Loading ISP Tracker data…”.** Load no longer waits for every reauth member’s H2022 Caspio-cache `getDoc` before rendering. Rows paint after intake/assignment merge; H2022 warnings enrich in small batches afterward. Stale loads are ignored; a 40s watchdog clears the spinner if Firestore is slow.
  - Files: `src/app/admin/tools/isp-tracker/page.tsx`, `handoff.md`.
  - Commit: `f72b2141`.

- **Batch Eligibility — Kaiser Claim.MD CSV.** Routine check list is **Authorized / H2022** only. Claim.MD subscriber/member ID uses **Kaiser MRN** (not Medi-Cal CIN — CIN gets Rejected / Invalid subscriber ID). `payerid` by region **North `94135` / South `94134`** or ILS **`81397`**. Members missing MRN are left out of the download by default. Same CSV layout as Health Net. SDS 270 optional.
  - Files: `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `src/lib/batch-eligibility.ts`, `src/lib/x12-270.ts`, `src/app/api/admin/batch-eligibility/template/route.ts`, `handoff.md`.
  - Commit: `face537f`.

- **Kaiser Cover Sheet — Total Costs appearance for staff browsers.** Final PDF pass re-applies room & board + Auto Calculated Total and rebuilds appearances so Chrome no longer shows stale `$0.00`. Generator UI also shows the expected Total Costs above the preview and cache-busts the iframe.
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`.
  - Commit: `f74e3561`.

- **Kaiser Cover Sheet — Open Cover Sheet stays in the same tab.** When all required fields are green, **Open Cover Sheet** uses in-app navigation instead of `window.open`/`_blank`, so a second browser window/tab is not created.
  - Files: `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`.
  - Commit: `63be5b08`.

- **UIS RCFE Notice tool.** Upload Health Net UIS / undocumented Medi-Cal ID Excel → match Caspio members → list RCFEs to email → send Health Net Jan 1, 2027 FFS transition notice (with member CSV attachment per RCFE). Links: Health Net home + provider UIS transition page (`…/providers/medi-cal-ffs-uis-member-transition.html`).
  - Files: `src/app/admin/tools/uis-rcfe-notice/page.tsx`, `src/lib/uis-rcfe-notice.ts`, `src/app/api/admin/uis-rcfe-notice/match/route.ts`, `src/app/api/admin/uis-rcfe-notice/send/route.ts`, `src/app/admin/layout.tsx`.
  - Commit: `682e800e`.

- **Kaiser Cover Sheet downloads — upgrade today’s PDFs + ZIP for ILS.** On `/admin/tools/kaiser-isp-cover-downloads`: **Today’s covers**, **Upgrade to new Total Costs** (patches archived PDFs in place: Total = room & board first + Acrobat scripts), and **Download all as ZIP for ILS**. Upgrade now rewrites field **appearances** (so Chrome no longer shows stale `$0.00`) and backfills blank room & board from Caspio/cache.
  - Files: `src/lib/kaiser-cover-sheet-upgrade.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/upgrade/route.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/zip/route.ts`, `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/route.ts`.
  - Commit: `f0e08780`.

- **Kaiser Cover Sheet — Total Costs starts as member room & board, then adds KP tier.** On generate, **Total Costs** prefills the member’s financial responsibility (not `$0.00`). **Max Tier Level Expenses** still stays blank until Kaiser selects KP Tier Level; then Total = room & board + approved tier rate.
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`.
  - Commit: `48cf0d6b`.

- **Batch Eligibility Log — Eligible / Not eligible CSV from each 271 run.** Decode runs show **Eligible** and **Not eligible** download buttons that pull the saved 271, decode it, and export Active vs Inactive member rows (with Caspio match fields) without opening the full results table first.
  - Files: `src/app/admin/tools/batch-eligibility-log/page.tsx`, `src/lib/batch-eligibility-results.ts`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`.
  - Commit: `1004c828`.

- **Batch eligibility 271 — one CSV for Needs review + Unclear + Rejected.** Decode results card adds **Download Needs review + Unclear + Rejected** exporting the full combined checklist (not just the current filter), with a **Review status** column plus eligibility result / Caspio / needs-review detail so staff can work each row.
  - Files: `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`.
  - Commit: `8b95ba87`.

- **Kaiser Cover Sheet — Max KP expenses only after Kaiser selects approved tier.** ILS requested tier no longer prefills Max Tier Level Expenses / Total Costs (Kaiser may authorize a different level). Those fields stay blank/$0 until KP Tier Level (`Dropdown15` / `Dropdown25`) is selected in Adobe Acrobat, then auto-fill from rates T1 $2,871 · T2 $3,430 · T3 $3,989 · T4 $5,387 · T5 $8,124 (+ room & board for Total). Keystroke uses `event.change` so amounts update immediately on dropdown pick (not only after tabbing to the next field).
  - Files: `src/lib/kaiser-cover-sheet-tier-rates.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`.
  - Commit: `d6cf8479` (keystroke-immediate: `8b95ba87`).

## Changes 2026-10-29

- **Kaiser Cover Sheet — Open Cover Sheet Flow stays empty until left-list select + live Caspio.** No auto-select of first member on Load Cache. Switching members clears green Ready fields immediately; required-field greens only show after live Caspio returns for that Client_ID2.
  - Files: `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx` (also prior refresh/cache fixes in `src/lib/fetch-kaiser-members.ts`, `src/app/api/kaiser-members/route.ts`).
  - Commit: `e168aef3`.

- **ISP location — no invented addresses; step 5 red until Caspio is complete.** ISP snapshots / SW invite no longer fall back to RCFE or application `currentAddress` (e.g. fake “100 Sterling Court”). Empty Caspio `ISP_Contact_*` stays empty. ISP Workflow step 5 is red and blocked until street/city/state/zip/(name or type) are filled; at RCFE still requires match + confirm date. SW email preview shows MISSING and blocks send.
  - Files: `src/lib/isp-visit-location.ts`, `src/app/admin/tools/isp-workflow/components/IspLocationStep.tsx`, `src/app/admin/tools/isp-workflow/components/RcfeDetailsStep.tsx`, `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/api/alft/workflow/start/route.ts`, `src/app/admin/alft-tracker/page.tsx`, `src/app/admin/alft-tracker/components/SwEmailPreviewDialog.tsx`.
  - Commit: `70252a6f`.

- **Kaiser Cover Sheet Downloads — View PDF no longer opens Google search.** Chrome was treating `window.open(blob:…, noopener)` as a search query (`google.com/search?q=blob:http://localhost…`). View now opens the archived cover sheet in an in-page PDF preview; Download still saves the file.
  - Files: `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`.
  - Commit: `eb88dc9f`.

- **Kaiser Cover Sheet — SW no longer with us (name required, email optional).** When Caspio has no ISP Social Worker, staff can check **SW no longer with us**, enter the SW name (email optional), and open the cover sheet. That satisfies the required ISP Social Worker field (mutually exclusive with RN-administered override). Name/email are passed into the cover sheet URL as `ISP_Social_Worker` / `SW_email` when provided.
  - Files: `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`.
  - Commit: `332073a9`.

- **ALFT Q28 — spell out SUD specify label.** `p7_sud_specify` label is now “Substance use disorder — specify type of substance abuse (if indicated)” (was “SUD specify”), with a short placeholder for substance type.
  - Files: `src/lib/alft/exact-alft-pages-data.ts`, `src/components/alft/ExactAlftQuestionnaire.tsx`.
  - Commit: `4a82aa51`.

- **ISP Workflow reauth — Current Physical Location confirmed (usually RCFE).** Choosing **Review (reassessment)** defaults to **At RCFE** when Caspio has `RCFE_Name`, fills ALFT Q3 Current Physical Location from RCFE fields, and step 5 asks staff to confirm Current Physical Location (match RCFE + recent ISP confirm date). Copy/buttons say “Current Physical Location” instead of only “ISP location” for reauth.
  - Files: `src/app/admin/tools/isp-workflow/components/RcfeDetailsStep.tsx`, `src/app/admin/tools/isp-workflow/components/IspLocationStep.tsx`, `src/app/admin/tools/isp-workflow/page.tsx`.
  - Commit: `33426d07`.

- **ISP Workflow — Sync from Caspio pulls live SW; MSW is always the default.** Step 1 no longer restores RN from a prior Firestore `alft_assignments` record. Opening a member, Sync from Caspio, and member change all default to **MSW / Social Worker** and load `Social_Worker` / `SW_email` from **live Caspio**. RN only applies when staff explicitly picks **Override: RN does ALFT**. Sync from Caspio still updates the members cache, then refreshes the selected member checklist from live Caspio.
  - Files: `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/admin/tools/isp-workflow/components/RequiredCaspioFieldsPanel.tsx`.
  - Commit: `006ddec1`.

- **ISP Workflow — MSW / Social Worker no longer flipped back to RN by Firestore.** After live Caspio load, a prior `alft_assignments.assessorRole=rn` was re-applied on every refresh, wiping Caspio `Social_Worker` / `SW_email` and leaving step 1 stuck on “Override: RN does ALFT” (e.g. Javier Delgadillo). Choosing **MSW / Social Worker** (or Refresh while on MSW) now keeps MSW and loads SW from Caspio; the choice is soft-persisted so the next open does not flip back. Refresh from Caspio passes the current assessor type and labels which Caspio fields step 1 uses.
  - Files: `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/admin/tools/isp-workflow/components/RequiredCaspioFieldsPanel.tsx`.
  - Commit: `4bcde4d8`.

- **SW User Management — Social Workers from Caspio table no longer cuts off columns.** Table uses fixed column widths (Name 24%, Email 28%, Assigned 10%, Status / Access 38%); long emails wrap instead of widening the table; access badge, Suspend switch, and action buttons sit in one wrapping row instead of a tall stack.
  - Files: `src/app/admin/sw-user-management/page.tsx`.
  - Commit: `c507cb18`.

## Changes 2026-10-28

- **ISP Workflow step 5 — member at RCFE requires current ISP location.** Placed members were getting outdated pre-placement ISP data (e.g. old SNF) into the ALFT form and SW invite, because the invite reads `ISP_Contact_*` first and step 5 only soft-warned on an RCFE mismatch. When step 4 says the member is **at RCFE**, step 5 now hard-requires: `ISP_Contact_Location` / `ISP_Contact_Address` match `RCFE_Name` / `RCFE_Address`, and `ISP_Contact_Confirm_Date` (Caspio DATE/TIME) within `ISP_CONFIRM_MAX_AGE_DAYS` = 30. The fix button **Use RCFE as ISP location & confirm today** copies RCFE → ISP fields and stamps `ISP_Contact_Confirm_Date` = today (PT). Saved setups that restore step 5 as verified are un-verified if live Caspio fails the check. `/api/alft/workflow/start` enforces the same rule server-side (409). Members not yet at RCFE (`isp_location`) are unchanged.
  - Note: the real Caspio column is `ISP_Contact_Confirm_Date`; `ISP_Contact_Confirm_Field` (used in members-cache sync select / kaiser-members) does not exist — sync falls back to select-all so the cache still has the date.
  - Files: `src/lib/isp-visit-location.ts` (`evaluateIspLocationReadiness`, `getIspConfirmDate`, `todayCaspioConfirmDate`), `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/admin/tools/isp-workflow/components/IspLocationStep.tsx`, `src/app/api/alft/isp-location/sync-from-rcfe/route.ts`, `src/app/api/alft/workflow/start/route.ts`.
  - Commit: `bc53bcd0`.
- **ISP Tracker — Final done = Completed, hidden from active tracker.** Once Final is approved + downloaded (`final_download` step Completed), the member leaves the active tracker, stage counts, and action counts. Previously rows only left when marked Sent to ILS. Completed ISPs remain findable via Global / name search (green **Completed** badge, or teal **Sent to ILS** if marked), and via a new **Completed** filter (counts bar + Stage dropdown). Sent to ILS archive and Mark ILS / Send to ILS links are unchanged.
  - Files: `src/app/admin/tools/isp-tracker/page.tsx` (`isFinalCompleteRow`, `isCompletedRow`, `showCompletedList`).
  - Commit: `0106fe67`.
- **ISP Tracker — soft-delete stickiness.** Invite-only members (e.g. Cedric Brown / Marilynn Brown) could be deleted, then immediately reappear. The list treated any historical `swEmailDeliveryLog` status `sent` as “invite still active,” so soft-removed rows came back on the next Firestore refresh. Loader now keeps soft-deletes hidden unless a **new** invite was sent after removal. Remove API also sets `ispTrackerSoftDeleted`, deactivates `workflowInvites`, and records cancel timestamps; restore clears those flags.
  - Files: `src/app/admin/tools/isp-tracker/page.tsx`, `src/app/api/alft/assignment/remove-from-tracker/route.ts`, `src/app/api/alft/assignment/restore-to-tracker/route.ts`.
  - Commit: `0057911a`.

## Changes 2026-10-27

- **ILS MIF consolidator — old and new MIF formats both load via "1) Upload MIFs".** The new ILS workbook (tabs `Lists, Instructions, CS_MIF, CS_RTF, Change Log, Validation Reference`) has the same headers as the old MIF, so no separate header-compare section is needed. Members load from the `CS_MIF` tab; `CS_RTF` is kept as a companion sheet for the later status send-back.
  - **Stale Excel `!ref` fix:** ILS `CS_MIF` sheets can store member cells beyond a header-only dimension (`A1:BO1` while data is on rows 2–26). `repairWorksheetUsedRange` in `src/lib/ils-mif-parse.ts` expands `!ref` from actual cell addresses before `sheet_to_json` (main parse + companion sheets). `1508537325_20261027_MIF_CS (2).xlsx` now loads 25 members.
  - Clearer empty-sheet error: when the MIF tab has headers but 0 member rows, the error names the tab and any other tabs that do have rows (replaces "spreadsheet has no data rows").
  - First/Last name ingest aliases added (`First Name`/`MemberFirstName`, `Last Name`/`MemberLastName`).
  - A trial header-compare panel was built and then removed at the user's request (never committed).
- **ILS MIF consolidator — collapsible logs.** "Caspio update log" (`components/CaspioUpdateLog.tsx`) and "MIF audit log" (`page.tsx`) now start collapsed; click the title to open. Collapsed headers still show counts (updated/skipped/failed, recent event count). Caspio log CSV/Refresh buttons show only when open; the log still loads in the background so counts stay current.
  - Commit: `1acd8611`.

## Changes 2026-10-26

- **Health Net LA ZIP counts datapage.** New admin tool that counts authorized Health Net members in Los Angeles County by ZIP only (no names or IDs). ZIP prefers `RCFE_Zip`, then member/home ZIP fields. CSV export included.
  - Files: `src/lib/health-net-la-zip-counts.ts`, `src/app/api/admin/tools/health-net-la-zip-counts/route.ts`, `src/app/admin/tools/health-net-la-zip-counts/page.tsx`, nav + DataPage Tools links in `src/app/admin/layout.tsx` and `src/app/admin/tools/datapage-tools/page.tsx`.
  - Open at `/admin/tools/health-net-la-zip-counts`.
  - Commit: `56a61461`.

## Changes 2026-10-23

- **TypeScript clean + build type checking on.** Fixed all 12 `tsc` errors and set `typescript.ignoreBuildErrors: false`, so `next build` now fails on type errors. ESLint is still skipped during builds (~1,270 existing lint errors to work through separately).
  - Pathway requirements get an explicit `PathwayRequirement` type (optional `editHref` / `links`) instead of relying on the first array element's inferred shape.
  - `applicationInactiveCalaimStatus` accepts any object (the all-optional param type was rejected as a weak type for `Application`).
  - Kaiser cover sheet template calls `field.disableReadOnly()` directly instead of an invalid `DropdownFieldLike` cast.
  - Files: `next.config.ts`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/lib/inactive-calaim-status.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`.
  - Commit: `13bbe4e0`.
- **Removed leftover test/debug pages and unused test APIs.** Deleted public pages `/test-billy`, `/test-reset`, `/test-simple`, `/test-working`, `/debug-login`, `/login-debugger`; admin pages `/admin/client-notes-demo` and the orphaned duplicate `/admin/daily-tasks-new`; unreferenced APIs `/api/test`, `/api/debug/list-applications`, `/api/caspio/test`, `/api/test-caspio`, `/api/test-google-maps`; empty `password-guesser`, `test-auth-fields`, `debug-caspio-fields` folders. `/swvisit` “View Your Assignments” now links to `/sw-portal/roster` (was the mock `test-billy` page with a hard-coded “60 members” badge). Kept: allowlisted test APIs used by admin tools, the admin Development & Testing hub, and legacy redirect pages (`california-map`, `sw-claims`, `sw-claims-tracking`).
  - Files: `src/app/swvisit/page.tsx`, `src/app/api/auth/simple-password-reset/route.ts`, `CLIENT_NOTES_SYSTEM.md`, deleted routes above.
  - Commit: `13bbe4e0`.
- **Application detail page split (pass 1).** Moved the module-level helpers and sub-components out of `admin/applications/[applicationId]/page.tsx` (~17.2k → ~15.5k lines) with no logic changes: `application-detail-helpers.ts` (intro email / staff assignment timestamps + log entries), `StaffAssignmentDropdown.tsx`, `application-status-config.ts` (Health Net/Kaiser status lists, upload rules, `getPathwayRequirements`), `StaffApplicationTracker.tsx` (`StatusIndicator`, `quickStatusItems`), `IntroductoryEmailDialog.tsx`, `AdminActions.tsx`. Unused page imports pruned. Next pass: break up `ApplicationDetailPageContent` itself.
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/admin/applications/[applicationId]/components/*` (6 new files).
  - Commit: `b0d289ab`.
- **Removed Twilio / SMS 2FA.** SMS codes were unused (app 2FA goes through `/api/auth/2fa-send`, email only; UI already mapped `sms` → email). `send2FACode` no longer binds `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER`, so `firebase deploy --only functions` no longer prompts for them. Stored `2faPreferredMethod: 'sms'` is read as email. Dropped the `twilio` package from functions.
  - Files: `functions/src/two-factor-auth.ts`, `functions/package.json`, `functions/package-lock.json`, `src/app/api/auth/2fa-status/route.ts`, `src/lib/fetch-2fa-status.ts`, `src/components/TwoFactorAuth.tsx`.
  - Commit: `15261d19`.
- **ESLint clean + lint enforced on build.** Fixed all ~1,270 `next lint` errors and set `eslint.ignoreDuringBuilds: false` in `next.config.ts`, so `next build` now fails on lint errors too. 243 files touched (~4.5k lines of dead code removed). Commit: `22ffffc2`.
  - **Rules of hooks (real bugs):** `NotificationSystem`, `PushNotificationManager`, `StaffNotificationBell` now do their early `return null` in an outer wrapper and keep hooks in an inner `*Content` component; `NotificationBell` gates its effect with `webAlertsActive` instead of returning before hooks. `use-social-worker.ts` keeps its conditional hook with a documented disable comment.
  - **No `require()`:** `api/admin/ils-permissions` and `api/member-notes` use static `@/firebase-admin` imports.
  - **Missing keys** in `info/eligibility`; Spanish/Vietnamese printable CS summary forms switched from `createElement` to JSX.
  - **Mechanical:** `prefer-const`, escaped JSX entities (`'` → `&apos;` etc.), removed unused imports/variables/functions, unused params prefixed `_`, unused `catch (error)` → `catch {`.
  - `.eslintrc.json`: `no-unused-vars` ignores `_`-prefixed args and rest siblings.
- **Application detail page split (pass 2).** `admin/applications/[applicationId]/page.tsx` 15,494 → 11,734 lines. The main JSX blocks moved into prop-driven components under `components/`: `IntakeUploadPickerDialog`, `RoomBoardWorkspaceDialog`, `ApplicationProgressSummaryCard`, `DocumentPreviewDialog`, `PathwayRequirementsGrid`, `MemberPortalLoginLog`, `MemberDocumentsQuickActions`, `KaiserReferralQuickAction`, `EligibilityCheckQuickAction`, `AssignedStaffQuickAction`, `KaiserStatusQuickAction`, `CaspioReversePullQuickAction`, `PrePushNotesQuickAction`, `EmailRemindersQuickAction`, `ApplicationProgressionDialog`, `ReminderSettingsDialog`, `AuthorizationUploadsDialog`, `IndividualServicePlansDialog`. State and handlers still live in the page and are passed down as props (no behavior change). Also new: `components/dynamic-dialogs.ts` (the lazily loaded dialogs) and `components/application-detail-types.ts` (types that were declared inside the component). Commit: `790b972a`.
  - `admin/tools/isp-sw-roster/page.tsx`: `searchParams` typed as `Promise<SearchParams>` only. Next 15's route type check rejected the `| SearchParams` union and failed `next build`; `npm run build` now passes end to end.
- **Four more large pages split.** Same approach: top-level helpers moved to a module under the page's `components/`, then the large JSX blocks extracted into prop-driven components (state and handlers stay in the page; no behavior change). Commit: `7a42a52a`.
  - `admin/applications/create/page.tsx` 8,425 → 5,003. New: `pdf-loader.ts`, `create-application-types.ts`, `service-request-parsing.ts`, `member-data-helpers.ts`, `kaiser-ils-import-helpers.ts`, `IntakeTypeSelector`, `SingleAuthPdfPanel`, `MifPullPanel`, `SpreadsheetMemberPicker`, `PrimaryContactSection`, `CreateApplicationSubmitBar`.
  - `admin/tools/ils-mif-consolidator/page.tsx` 8,259 → 5,584. New: `consolidator-types.ts`, `ConsolidatorWorkflowCard`, `UploadedFilesCard`, `ConsolidationRunsCard`, `DeclinedMembersPanel`, `MasterRowsToolbar`, `MasterRowsTable`, `DeclineComposerDialog`, `DeclinedMemberEmailDialog`, `NorthernBatchEmailDialog`, `AuthDetailDialog`.
  - `admin/tools/isp-workflow/page.tsx` 8,078 → 5,418. New: `isp-workflow-helpers.ts`, `MemberListCard`, `RequiredCaspioFieldsPanel`, `ConfirmAssessorStep`, `ConfirmRnStep`, `RcfeDetailsStep`, `IspLocationStep`, `MemberUploadsStep`, `CaspioPrefillStep`, `SwInviteActivityLog`, `SentToIlsPanel`, `ActiveIntakeReviewCard`, `IspAssessmentFormCard`, `ResendReasonDialog`.
  - `admin/alft-tracker/page.tsx` 6,415 → 4,241. New: `alft-tracker-helpers.ts`, `AlftTrackerTableCard`, `SwEmailPreviewDialog`, `IspTrackerProgression`, `PreSubmissionWorkflowQueue`, `EditRowSummary`, `EditActionBar`, `RejectDialog`.
  - Verified with `tsc` and `next lint` (both clean). A full `next build` could not complete because the dev server was running against the same `.next`; re-run `npm run build` with the dev server stopped.
- **Still open:** the remaining page size is mostly state + handlers (the application detail page is still ~11.7k lines of logic); next step there would be moving related state/handlers into custom hooks. Deploy the CORS changes in `functions/` after `firebase login --reauth`.

## Changes 2026-10-22

- **Registered Users / AuthGuard 2FA sync.** User list APIs require an active Firestore 2FA session; AuthGuard now re-checks on route change and tab focus (so React state cannot stay “verified” after expiry). Verify writes both uid + email user docs; status reads either.
  - Files: `src/components/AuthGuard.tsx`, `src/app/api/auth/2fa-status/route.ts`, `src/app/api/auth/2fa-verify/route.ts`, `src/app/admin/registered-users/page.tsx`.
  - Commit: `86ac5464`.
- **Nav: RCFE Bulk Email under Tools → Health Net.** Moved from Super Admin submenu to Tools / Health Net (still super-admin only).
  - Files: `src/app/admin/layout.tsx`.
  - Commit: `34e01504`.
- **NotificationSettings: stop Next overlay on Firebase `internal [0]`.** Soft-log callable failures (CORS from localhost), prefer cached settings, still persist locally if cloud save fails. Added CORS on notification-settings Cloud Functions (deploy when CLI reauthed).
  - Files: `src/components/NotificationSettings.tsx`, `functions/src/notification-settings.ts`, `src/components/RealTimeNotifications.tsx`.
  - Commit: `34e01504`.
- **AuthGuard/2FA: fix localhost `internal [0]` (CORS).** 2FA status/send/verify/preferences now use same-origin Next APIs (`/api/auth/2fa-*`) so localhost is not blocked by Cloud Function callable CORS (HTTP status 0 → FirebaseError internal). Cloud Function 2FA callables also get explicit localhost CORS (needs `firebase login --reauth` + deploy when CLI is ready).
  - Files: `src/app/api/auth/2fa-status/route.ts`, `src/app/api/auth/2fa-send/route.ts`, `src/app/api/auth/2fa-verify/route.ts`, `src/app/api/auth/2fa-preferences/route.ts`, `src/lib/server-2fa.ts`, `src/lib/client-2fa.ts`, `src/lib/fetch-2fa-status.ts`, `src/components/AuthGuard.tsx`, `src/components/TwoFactorAuth.tsx`, `functions/src/two-factor-auth.ts`.
  - Commit: `34e01504`.
- **ISP Plan ID always = member MRN.** On import, Caspio prefill/refresh, intake load, and MRN edits, `p1_plan_id` is forced to the member MRN (MCP_CIN / selected member / intake). Fixes blank Plan ID after completed-PDF import.
  - Files: `src/lib/isp-alft-field-rules.ts`, `src/app/admin/tools/isp-workflow/page.tsx`.
  - Commit: `946dbb9b`.
- **ISP import: clear false Oxygen/Hospice when notes deny therapies.** If Section F says “No current therapies or specialty care…”, drop all `p8_services`, oxygen liters/type, and hospice from `p7_conditions`. Always drop bare liters “2”/“3” (and similar) when oxygen type is empty, and drop the Oxygen checkbox itself unless type or non-weak liters support it.
  - Files: `src/lib/alft/parse-alft-completed-pdf.ts`, `src/app/api/alft/parse-completed-pdf/route.ts`, `src/app/admin/tools/isp-workflow/page.tsx`.
  - Commit: `946dbb9b`.
- **Kaiser Referral Generator: Jan 2026 Chronic Conditions form.** Replaced built-in `public/Templates/Kaiser Referral Form.pdf` with Kaiser’s Jan 2026 Chronic Conditions Referral Form (16 pages). Generator field mapping updated for renamed AcroForm fields (`2.1`/`2.2`, `2.2 Facility Name`, `Referrer relationship`, ECM/respite comment names, etc.) with old-name fallbacks. Template upload/activate/revert remains available for future Kaiser revisions.
  - Files: `public/Templates/Kaiser Referral Form.pdf`, `public/Templates/Kaiser Referral Form Jan 2026.pdf`, `src/lib/kaiser-referral-template.ts`, `src/app/api/admin/kaiser-referral-template/route.ts`, `src/app/admin/kaiser-referral-generator/template-uploader-card.tsx`, `src/app/admin/kaiser-referral-generator/page.tsx`, `src/app/api/forms/kaiser-referral/template/route.ts`.
  - Commit: `b3538c1d`.
- **Kaiser Referral printable HTML: match Jan 2026 (16 pages).** On-screen packet still said “Updated October 2025 / Page X of 15” even after the PDF template upgrade. Footer updated to January 2026 / 16 pages; added Community or Home Transition 3.2 facility/admission/safety page so the interactive preview matches the new PDF page count.
  - Files: `src/components/forms/PrintableKaiserReferralForm.tsx`.
  - Commit: `8bace048`.
- **Kaiser Cover Sheet Downloads rename + last 10 list.** Renamed “ALFT Cover Downloads Page” to “Kaiser Cover Sheet Downloads” in nav, generator/package/printable links, download filenames, and related messages. Downloads page defaults to showing the last 10 downloads with a clear section heading and Show all matching control.
  - Files: `src/app/admin/tools/kaiser-isp-cover-downloads/page.tsx`, `src/app/admin/layout.tsx`, `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`, `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`, `src/app/admin/tools/alft-cover-sheet-package/page.tsx`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/route.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/download-log/redownload/route.ts`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`.
  - Commit: `b3538c1d`.
- **ISP completed-PDF import: fix ADL/IADL radio overwrites.** Import was asking Gemini for every select/radio on every 2-page batch, then last-wins merge let later pages hallucinate ADL answers and overwrite correct Q26/Q27 marks. Schema is now page-windowed; merge keeps first fill unless the batch is authoritative for that field (ADL/IADL only on the early-middle PDF band). ADL scale matching also handles % parentheticals and rejects bare “assistance”.
  - Files: `src/lib/alft/parse-alft-completed-pdf.ts`, `src/app/api/alft/parse-completed-pdf/route.ts`, `src/app/admin/tools/isp-workflow/page.tsx`.
  - Commit: `b755b0ba`.
- **ISP completed-PDF import: stop Q30 oxygen/detail hallucinations.** Vision was copying printed “Nasal Cannula” / “Mask” labels into `p8_oxygen_type` even when Oxygen was unchecked. Post-parse refine now drops oxygen/wound/visit/catheter detail fields unless the parent checkbox is present; prompt forbids treating empty printed labels as answers.
  - Files: `src/lib/alft/parse-alft-completed-pdf.ts`, `src/app/api/alft/parse-completed-pdf/route.ts`, `src/app/admin/tools/isp-workflow/page.tsx`.
  - Commit: `b755b0ba`.
- **Kaiser cover sheet: keep KP tier dropdowns selectable.** Generator never prefills or locks KP-only fields (`Dropdown15`, `Dropdown25`). After fill/appearance rebuild they are reset to “Select from drop down”, forced non-read-only, and skipped by fuzzy dropdown matching. Preview copy notes Kaiser should open the downloaded PDF in Adobe Acrobat (browser viewers often cannot use combo boxes).
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `src/lib/kaiser-isp-cover-sheet-template.ts`, `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`.
  - Commit: `ec536a99`.
- **ISP Workflow Firestore write-rate hardening.** Client writes were hitting `resource-exhausted` (request/document write rate). Routing autosave now uses backoff retries, skips overlapping saves, pauses for 1 minute after a rate-limit error, and no longer reloads the intake on quiet autosave (that reload was amplifying write thrash).
  - Files: `src/lib/firestore-batch-throttle.ts`, `src/app/admin/tools/isp-workflow/page.tsx`.
  - Commit: `ec536a99`.

## Changes 2026-10-21

- **Single-auth Service Request parse: SNP ≠ MRN.** Kaiser Service Request forms often put plan type `SNP` in the MRN box; the real Kaiser MRN is Plan ID (e.g. `110005643409`). Parser now treats SNP/DSNP/HMO placeholders as non-MRNs and prefers Plan ID. Vision prompt updated the same way; Elk Grove city infers Sacramento County when county is blank.
  - Files: `src/lib/kaiser-region.ts`, `src/app/admin/applications/create/page.tsx`, `src/app/api/admin/parse-service-request-vision/route.ts`.
  - Commit: `2314d05f`.
- **Create Application: Sacramento not blocked as Northern decline.** Sacramento was incorrectly included in `NORTHERN_COUNTIES`, so Sacramento members on the declined list could not create a Kaiser skeleton. Sacramento is removed from the northern-decline county list (Connections serves it). Skeleton create and Create App eligibility now exempt Sacramento (and other `ILS_SERVED_COUNTIES`) even if an older decline mark remains.
  - Files: `src/lib/ils-mif-parse.ts`, `src/app/admin/applications/create/page.tsx`.
  - Commit: `2314d05f`.
- **Resend → RN for new signature.** ISP Workflow (and ALFT Detail Tracker manager actions) can resend to RN after she already signed. Staff confirm edits, enter a required note, and confirm; the API clears the prior RN electronic signature, resets workflow to awaiting RN, and emails a fresh signature link. The old “Resend again” button stayed disabled once RN signed — it now offers **Resend → RN (new signature)**.
  - Files: `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/admin/alft-tracker/page.tsx`, `src/app/api/alft/signatures/request/route.ts`.
  - Commit: `2314d05f`.
- **ISP import Q28 false positives (Alzheimer’s / Hospice).** Completed-PDF vision parse was marking Alzheimer’s/Dementia and Hospice when the paper ISP only had Memory Impairment, Judgement Moderate, and Incontinence Both. Prompt now requires the primary checkbox for each Q28 row (no inferring Alzheimer’s from Memory, no Hospice bleed from nearby Incontinence). Post-sanitize drops Alzheimer’s without a dementia severity mark, drops Hospice when that Alzheimer’s false-positive pattern co-occurs with memory + incontinence and no palliative/pain, and adds parent Judgement/Alzheimer’s when severity was extracted.
  - Files: `src/app/api/alft/parse-completed-pdf/route.ts`, `src/lib/alft/parse-alft-completed-pdf.ts`.
  - Commit: `e5c3d6ae`.
- **ISP import: MSW admin override → Send to RN.** Importing a completed/signed ISP (completed PDF or “SW no longer with us”) auto-stamps MSW admin override so staff can **Approve → Send to RN** without asking the social worker to e-sign again. Signature request API also honors `p14_admin_override_msw` / existing SW signed timestamps.
  - Files: `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/api/alft/signatures/request/route.ts`.
  - Commit: `e5c3d6ae`.
- **ALFT action-item dedupe.** Removed the redundant `ALFT Admin` / `ALFT RN` action pills. They pointed at the same queues as **ALFT Detail Tracker** (admin/RN review). Keep the Detail Tracker dropdown (and the compact ALFT plan badge).
  - Files: `src/app/admin/layout.tsx`.
  - Commit: `e2e764ba`.
- **Per-file delete on pathway cards.** Proof of Income (and other upload cards) X buttons now remove the clicked file. Deletes write the updated `forms` array to every linked admin + family application doc so portal merge cannot union the file back. Every upload card lists files with an individual remove control (including waivers).
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`.
  - Commit: `37578f42`.
- **Application Log fix + auto-reminder entries.** Fixed duplicate React keys (`…-status-…`) that broke the member Application Log (same app under `applications/` and `users/…/applications/`). Embedded log loads only that application. Auto reminders now appear in the log: pending-document emails, proof-of-income age emails, and family status emails (including history already on the app). New sends also append `memberActionLog`.
  - Files: `src/components/admin/ActivityLog.tsx`, `src/lib/member-action-log.ts`, `src/app/api/cron/reminders/route.ts`, `src/app/api/cron/proof-income-age-reminders/route.ts`, `src/app/api/admin/send-family-status-reminder/route.ts`.
  - Commit: `37578f42`.
- **Proof of Income / document open hardening.** Staff click-to-view on pathway cards (including Proof of Income) no longer fails on a single-bucket miss. `POST /api/admin/documents/open-upload` normalizes paths, tries both Firebase Storage bucket names, recovers same-folder filename matches, and can use `downloadURL`. The application page falls back to `member-file-download` if open-upload still fails. If the object truly never landed in storage, the same re-upload guidance is shown.
  - Files: `src/app/api/admin/documents/open-upload/route.ts`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/pathway/page.tsx`.
  - Commit: `37578f42`.

## Changes 2026-10-20

- **ALFT current physical location state uppercase.** Q3 Current Physical Location State (`p2_current_state`) is normalized like home/mail state (e.g. `ca` → `CA`) on prefill, blur, packet capitalization, and while typing 1–2 letter codes.
  - Files: `src/lib/alft-proper-case.ts`, `src/components/alft/SwStyleAlftEditor.tsx`, `src/app/sw-portal/alft-upload/page.tsx`, `src/lib/isp-visit-location.ts`, `src/app/admin/alft-tracker/dummy-preview/page.tsx`.
  - Commit: `354efcf7`.
- **Chase RCFE payee Excel columns.** Super Admin → Chase ACH Vendor Payees downloads an Excel file with only four columns in this order: Payee, Account, Routing, Checking. Every row is Checking. No TIN. Excel is built in the browser from the loaded list so Download no longer re-calls Caspio.
  - Files: `src/app/api/admin/chase-vendor-payees/route.ts`, `src/app/admin/super-admin-tools/chase-vendor-payees/page.tsx`.
  - Commit: `601b1d38`.

## Changes 2026-10-19

- **Chase RCFE payee Excel.** Super Admin → Chase ACH Vendor Payees downloads an Excel file with only four columns: RCFE_Name, Bank_Routing_Number, Bank_Account_Number, TIN. Routing and account numbers are written in full.
  - Files: `src/app/api/admin/chase-vendor-payees/route.ts`, `src/app/admin/super-admin-tools/chase-vendor-payees/page.tsx`.
  - Commit: `83c92499`.
- **Social Worker forgot-password email.** SW reset uses clearer Social Worker Portal email copy, better inactive/missing-portal errors, and falls back to Firebase Auth’s reset email when Resend fails. Success screen tells users to check spam for noreply@carehomefinders.com.
  - Files: `src/lib/password-reset.ts`, `src/lib/sw-auth-provision.ts`, `src/components/emails/PasswordResetEmail.tsx`, `src/app/reset-password/page.tsx`.
  - Commit: `2c8489d3`.
- **Chase vendor payee export.** Super Admin → Chase Vendor Payees compiles `CalAIM_tbl_New_RCFE_Registration` (RCFE name, routing number, account number, TIN, EIN or SSN, NPI, bank name) into an Excel file for a Chase vendor upload. The on-screen list masks routing and account numbers.
  - Files: `src/app/admin/super-admin-tools/chase-vendor-payees/page.tsx`, `src/app/api/admin/chase-vendor-payees/route.ts`, `src/app/admin/layout.tsx`, `src/app/admin/super-admin-tools/page.tsx`.
  - Commit: `133acf4e`.
- **One ISP confirm-and-download.** The ALFT editor keeps a single “confirm edits” checkbox and one Download latest edits button. The second green confirm-and-download box was removed. ISP Download Archive stays next to that download button.
  - Files: `src/app/admin/alft-tracker/page.tsx`.
  - Commit: `2327b1a3`.
- **Kaiser Referral Generator from status.** When Kaiser status is T2038 Requested or CalAIM status is Pending, the application shows a Kaiser Referral Generator link. The link pulls that member from Caspio by Client_ID2 after the member has been pushed.
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/admin/kaiser-referral-generator/page.tsx`.
  - Commit: `7643db8a`.

- **Staff pathway print-and-upload waivers.** On the application pathway, Waivers & Authorizations can be printed for the member or authorized representative to sign, then the signed copy is uploaded back on that card.
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`.
  - Commit: `eec8c21b`.

## Changes 2026-10-16

- **Member log Kaiser_Status lookup.** Pull latest Kaiser status reads `Kaiser_Status` from `CalAIM_tbl_Members`. The Kaiser MRN on that table is `MCP_CIN`, so the lookup matches Client ID, `MCP_CIN` (including leading zeros), Medi-Cal number, or name.
  - Files: `src/app/api/admin/member-log/route.ts`, `src/app/admin/member-log/page.tsx`.
  - Commit: `d835dd0d`.
- **Portal waiver options.** Users can fill out Waivers & Authorizations electronically, or download the form for the member or authorized representative to sign and upload that signed copy in the portal.
  - Files: `src/app/pathway/page.tsx`, `src/app/forms/waivers/page.tsx`.
  - Commit: `25e4ba3f`.
- **Pathway cards, upload-only new items log, and member log.** Requirement cards stack the title, revision badge, and review control so they no longer overlap. The new items log tracks uploads from the app and leaves out generated authorization requests and cover sheets. Operations → Member Log lists each application item for a member and can pull the latest Caspio Kaiser_Status.
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`, `src/lib/review-queue.ts`, `src/app/admin/layout.tsx`, `src/app/admin/member-log/page.tsx`, `src/app/api/admin/member-log/route.ts`.
  - Commit: `25e4ba3f`.
- **SNF Facesheet only for SNF Transition.** Uploads and the pathway checklist do not ask for an SNF Facesheet unless the pathway is SNF Transition. Changing the pathway to SNF Transition under Edit adds that required form.
  - Files: `src/lib/snf-residency.ts`, `src/app/pathway/page.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`.
  - Commit: `25e4ba3f`.
- **CS Summary Edit uses the shared application.** Staff Edit no longer opens a blank family copy when the completed CS Summary is on the admin application. Quick View, Files, and Edit show the same submitted member, documents, and form answers.
  - Files: `src/app/forms/cs-summary-form/components/CsSummaryFormCore.tsx`, `src/lib/merge-application-forms.ts`.
  - Commit: `25e4ba3f`.
- **Proof of income document date and Kaiser reminders.** Families must enter the date printed on the proof of income, not today's date. Staff track that one date. For Kaiser, when that date is within two months of one year old, or older than one year, the primary contact is emailed that a new proof of income is needed for the authorization renewed every six months. Auto reminders show that person and can be turned off. File view opens the document instead of starting a download. The staff waiver card no longer has Download/Print Waiver Form.
  - Files: `src/app/pathway/page.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/lib/proof-income-age.ts`, `src/lib/merge-application-forms.ts`, `src/app/api/cron/proof-income-age-reminders/route.ts`, `.github/workflows/proof-income-age-reminders.yml`.
  - Commit: `25e4ba3f`.
- **Completed waivers appear in Files.** When Waivers & Authorizations is complete, the application pathway Files list includes that form as a PDF with the acknowledgments, income, and electronic signature. Download All includes it.
  - Files: `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/api/admin/member-file-download/route.ts`, `src/app/api/admin/member-files-zip/route.ts`.
  - Commit: `25e4ba3f`.
- **Shared form status and full review log.** Staff see the same CS Summary, document, and waiver status, including checkmarks and the electronic signature, because application copies are merged. The new items log can show the full list or be filtered by staff and item, and each row says Reviewed or Not reviewed. Member name links to that member's application. Plan and pathway sit under the time as plain text. Reviewed asks for confirmation before the item leaves the list. Operations includes a New Items Log link.
  - Files: `src/lib/merge-application-forms.ts`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/admin/forms/waivers/page.tsx`, `src/app/forms/waivers/page.tsx`, `src/app/admin/page.tsx`, `src/app/admin/layout.tsx`.
  - Commit: `bb9173e6`.
- **Review inbox staff filter, clear, and one daily email.** Clicking a staff action item such as Leidy shows only that staff member’s review rows. Reviewed on a row asks for confirmation, then removes it from action items and the review inbox. Assigned staff get one email at 12:30 PM Eastern listing documents received that day, by member and item name.
  - Files: `src/app/admin/page.tsx`, `src/app/api/admin/review-inbox/clear/route.ts`, `src/app/api/cron/pending-document-staff-reminders/route.ts`, `.github/workflows/pending-document-staff-reminders.yml`, `.github/workflows/kaiser-unassigned-docs-digest.yml`.
  - Commit: `bb9173e6`.
- **Unassigned Kaiser documents for Kaiser CS/docs managers.** New documents on Kaiser members with no assigned staff are emailed at 12:30 PM Eastern to staff with Manager notify: Kaiser CS/docs. The email lists each member and document. Those unreviewed documents, plus a member’s first forms from a new portal user, stay on that manager’s Kaiser CS/docs action item. The review log is full width, shows assigned staff, and can filter Assigned or Unassigned.
  - Files: `src/app/api/cron/kaiser-unassigned-docs-digest/route.ts`, `.github/workflows/kaiser-unassigned-docs-digest.yml`, `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`.
  - Commit: `bdeaed90`.

- **Staff Gmail copy of the primary-contact email.** When a family mailbox blocks the app email, Email Primary Contact can email that same message to the assigned staff and the signed-in staff member, with the family address, subject, and body. Staff send it from their own Gmail as a new message. This does not mark the family introduction as sent.
  - Files: `src/app/api/admin/send-introductory-email/route.ts`, `src/app/admin/applications/[applicationId]/email-primary-contact/page.tsx`, `src/lib/member-action-log.ts`.
  - Commit: `d953537d`.

- **Already in Caspio also matches Kaiser MRN.** ILS MIF, create-application, push, and confirm-push treat a Kaiser MRN (`Member_MRN`, `Kaiser_MRN`, `MRN`, `Medical_Record_Number`, and `MCP_CIN` when the MRN was stored there) as an existing-member hit even when the Caspio Medi-Cal number does not match. MRN is checked before Medi-Cal on push and confirm-push.
  - Files: `src/lib/ils-mif-parse.ts`, `src/app/admin/applications/create/page.tsx`, `src/app/api/admin/caspio/push-cs-summary/route.ts`, `src/app/api/admin/caspio/confirm-push/route.ts`.
  - Commit: `1fbc10d6`.

- **T2038 claims: Health Net ICD, plan filter, 30-day claim check, billing provider.** Health Net `diag_1` is Caspio `Diagnostic_ICD_Code_1`. Patient account (`pcn`) is `Client_ID2`. Batch list filters Health Net vs Kaiser. Last claim comes from `CalAIM_Claim_Submit_T2038` service dates; members with no claim or a last claim more than 30 days ago are flagged Claim due. Billing/facility defaults to Connections Care Home Consultants, 1763 East Sandalwood Drive, Palm Springs, CA 92262, taxonomy 251B00000X.
  - Files: `src/lib/t2038-claims.ts`, `src/app/api/admin/t2038-claims/members/route.ts`, `src/app/admin/tools/t2038-claims/page.tsx`.
  - Commit: `d54b1e6c`.

- **Inactive applications.** CalAIM statuses Closed, Denied, Member Died, Non-Active, and Not Interested (set on the application or synced from Caspio) move the member to an **Inactive** tab on All Applications. They stay searchable by name and stay out of Total, Complete, In Process, On Hold, and the Progress Tracker. The application page and member pathway show a large **INACTIVE** banner with the status.
  - Files: `src/lib/inactive-calaim-status.ts`, `src/app/admin/applications/page.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/admin/progress-tracker/page.tsx`, `src/app/pathway/page.tsx`.
  - Commit: `d54b1e6c`.

- **T2038 claims: Health Net Claim.MD payer ID default `95567`.** Empty saved profiles fall back to this ID.
  - Files: `src/lib/t2038-claims.ts`.
  - Commit: `d7de2938`.

- **T2038 claims tool (Health Net + Kaiser).** Tools → Health Net → T2038 Claims (Claim.MD). Lists Caspio **Authorized** Health Net and Kaiser members and counts who are inside `Authorization_Start_Date_T2038` / `Authorization_End_Date_T2038`. Flags authorizations ending within the saved warning window (default 30 days). Downloads a tracker Excel and a Claim.MD professional CSV (procedure T2038, prior auth, one row per claim). Upload selected sends that CSV to `https://svc.claim.md/services/upload/` using server env `CLAIMMD_ACCOUNT_KEY` (not stored in Firestore or the client). Billing profile (NPI, tax ID, payer IDs, charge, diagnosis) is Firestore `admin-settings/t2038-claimmd`.
  - Files: `src/lib/t2038-claims.ts`, `src/app/admin/tools/t2038-claims/page.tsx`, `src/app/api/admin/t2038-claims/members/route.ts`, `src/app/api/admin/t2038-claims/settings/route.ts`, `src/app/api/admin/t2038-claims/upload/route.ts`, `src/app/admin/layout.tsx`, `.env.example`.
  - Commit: `d7de2938`.

## Changes 2026-10-15

- **New tool: ALW Waitlist (Sierra CCA).** Under Tools → Health Net. Lists all Caspio **Authorized** Health Net members with counts (authorized / excluded / Drive package). Builds filled DHCS ALW Waitlist Request PDFs (CCA: Sierra Hospice Care, Inc), previews one form when a member is selected, and downloads a **Google Drive ZIP** (filled PDFs folder + Excel summary + README) to upload/share with Sierra — no email send. Residence/address from `RCFE_*`. Upload roster Excel: only **Is the Member on the ALW Waitlist? = YES** rows are excluded. Caspio `On_ALW_Waitlist=Yes` also excluded. Exclusion list in Firestore `admin-settings/alw-waitlist-exclusions`. Legal authority: if Caspio `Authorized_Party_*` is present, form marks **Other** and fills name (relationship), phone, and email; otherwise **Applicant**, with Caspio `Best_Contact_*` written on the Other line labeled **Best contact** (for Sierra outreach to RCFE / member / best contact). “Legal representative notified?” left unchecked (Yes/No blank). No official-PDF template upload — generated layout only.
  - Files: `src/lib/alw-waitlist.ts`, `src/lib/alw-waitlist-form-pdf.ts`, `src/app/admin/tools/alw-waitlist/page.tsx`, `src/app/api/admin/alw-waitlist/members/route.ts`, `src/app/api/admin/alw-waitlist/download/route.ts`, `src/app/api/admin/alw-waitlist/exclusions/route.ts`, `src/app/api/admin/alw-waitlist/form-preview/route.ts`, `src/app/api/admin/alw-waitlist/forms-zip/route.ts`, `src/app/admin/layout.tsx`.
  - Commit: `4f9fe0c1` (legal-rep notified blank: `20c5de31`).

- **CC secondary / portal people on primary-contact emails.** Emails to the primary contact now auto-CC `secondaryContactEmail` and other non-primary `portalAccessPeople`. Covers intro email (preview CC field + send), document reminders, family status updates, automated missing-doc reminders, and form revision / redo emails when the recipient is the primary contact.
  - Files: `src/lib/portal-access.ts`, `src/app/actions/send-email.ts`, `src/app/api/admin/send-introductory-email/route.ts`, `src/app/api/admin/send-document-reminder/route.ts`, `src/app/api/admin/send-family-status-reminder/route.ts`, `src/ai/flows/manage-reminders.ts`, `src/app/admin/applications/[applicationId]/page.tsx`.
  - Commit: `4f9fe0c1`.

- **Email primary contact: remove portal people without a valid email.** Remove no longer requires `@` (so malformed list entries can be cleaned up). Primary contact also gets a Remove button; removing them clears matching `bestContactEmail` / secondary / linked fields so they do not reappear on reload. Add access still requires a normal email.
  - Files: `src/app/api/admin/applications/portal-access/route.ts`, `src/components/admin/PortalAccessManager.tsx`.
  - Commit: `4f9fe0c1`.

- **ILS MIF consolidator: indicate skeleton when not yet in Caspio.** Rows with `skeletonApplicationId` and no Caspio match show a sky “Skeleton on file” badge in Status (with “Not in Caspio yet”), the same badge under CalAIM Status “Not in Caspio”, and an **Open skeleton** link instead of Create App.
  - Files: `src/app/admin/tools/ils-mif-consolidator/page.tsx`.
  - Commit: `4f9fe0c1`.

- **ILS MIF consolidator: denied members stay under Northern not in Caspio only.** “Not in Caspio” no longer counts or lists denied members (they were inflating that card with “denied still listed”). Denied rows remain on **Northern not in Caspio** and **Declined list** with Denied service + date; Create Application still excludes them.
  - Files: `src/app/admin/tools/ils-mif-consolidator/page.tsx`.
  - Commit: `4f9fe0c1`.

- **ILS MIF: Not interested / no longer interested → Services Discontinued (RTF code 4).** Caspio “Not interested” (and “no longer interested”) was not mapped, so monthly RTF treated those members as still in outreach, and the consolidator kept showing Pending / T2038 update badges. Now: engagement code **4**, included on the monthly return list with a Services discontinued count, consolidator shows “Not interested · services discontinued” (no authorize/T2038 push badges). Refresh Caspio on the row after updating Caspio.
  - Files: `src/lib/ils-mif-rtf-cs.ts`, `src/lib/ils-mif-parse.ts`, `src/lib/kaiser-not-interested.ts`, `src/lib/kaiser-status-progression.ts`, `src/app/api/kaiser-members/route.ts`, `src/app/admin/tools/ils-mif-monthly-report/page.tsx`, `src/app/admin/tools/ils-mif-consolidator/page.tsx`.
  - Commit: `4f9fe0c1`.

- **Fix ILS MIF “Update Caspio” Failed to fetch.** Auth field discovery was calling Caspio `GET /tables/.../fields` (371 columns), which can take ~60s and get killed by App Hosting — the browser then shows “Failed to fetch”. Now probes the known T2038 columns with a fast `q.select` + `q.limit=1` (~100ms), and only falls back to full `/fields` if that fails. Also set `maxDuration=120` on the push routes and a clearer network/timeout toast.
  - Files: `src/lib/ils-mif-caspio-authorize-push.ts`, `src/app/api/admin/ils-mif/push-auth-fields/route.ts`, `src/app/api/admin/ils-mif/push-t2038-requested-to-received/route.ts`, `src/app/admin/tools/ils-mif-consolidator/page.tsx`.
  - Commit: `fae8ad9e`.

- **SNF Facesheet card when member is at a SNF.** Portal (user pathway) and staff application detail now show the SNF Facesheet upload when pathway is SNF Transition **or** CS Summary `currentLocation` is Skilled Nursing / SNF. Non-SNF members do not get the card. Shared helper `requiresSnfFacesheet` / `isMemberAtSnf` in `src/lib/snf-residency.ts`. Trackers, CS confirm, and intro-email missing-docs use the same rule.
  - Files: `src/lib/snf-residency.ts`, `src/app/pathway/page.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/components/admin/ApplicationTrackerInline.tsx`, `src/app/admin/progress-tracker/page.tsx`, `src/app/admin/missing-documents/page.tsx`, `src/app/api/admin/confirm-cs-summary/route.ts`, `src/app/api/admin/send-introductory-email/route.ts`.
  - Commit: `4fbd65a8`.

- **Create Application: remove ILS Accept button.** On `/admin/applications/create`, staff can still Decline (deny services & notify ILS) from the single-auth PDF section and from each Kaiser ILS import row. The Accept / “notify ILS we started services” action is removed here because acceptance happens later when working through the pathway. API/types still support `accept` for historical decision logs.
  - Files: `src/app/admin/applications/create/page.tsx`.
  - Commit: `6a92e7b1`.

## Changes 2026-10-14

- **Caspio REST v2 → v3 clean-up.** Audit result: every live Caspio data call already used `/integrations/rest/v3/...`. The shared helpers (`getCaspioServerConfig`, `buildCaspioConfig`, `normalizeCaspioRestBaseUrl`, `getCaspioCredentialsFromEnv`) strip any `/rest/v2` from `CASPIO_BASE_URL`, and no code sends a v2 request. The fixes are for the few stragglers:
  - Table URLs missing the v3 path, which were hitting `https://<acct>.caspio.com/tables/...`:
    - `src/lib/caspio-api.ts`: splits the OAuth origin and the v3 REST base. Used by the AI Caspio sync flow.
    - `functions/src/authorization-tracker.ts`: member fetch now uses `buildCaspioConfig().restBaseUrl`.
    - `src/app/api/member-notes/route.ts`: staff user registration lookup.
    - `src/lib/caspio-single-publisher.ts`: four publish URLs.
  - v3 rejects `q.pageSize` outside 5–1000 with a 400 "IncorrectQueryParameter" error (verified live 2026-10-14). `q.limit` silently caps at 1000 rows. Four `q.pageSize=1` lookups now use `q.limit=1`:
    - `src/lib/caspio-client-notes.ts` and `src/app/api/member-notes/route.ts` (latest note author).
    - `src/app/api/cron/kaiser-rcfe-weekly-confirm/route.ts`.
    - `src/app/api/admin/caspio/sw-hold-backfill/route.ts` (field probe).
  - Docs: `.cursorrules`, `CASPIO_SETUP.md` and `CLIENT_NOTES_SYSTEM.md` now show `CASPIO_BASE_URL` as the account origin with no `/rest/v2`.
  - Reviewed against Caspio's v3 change list, no further code changes needed:
    - The app does not use the files, views, bridgeApplications, dataImportExportTasks, outgoing webhooks or directories endpoints, and never PUTs table design.
    - `GET /tables/{t}/fields` is used by `push-cs-summary`, `ils-mif-caspio-authorize-push` and `caspio-table-fields`, which read only `Name`. v3 returns `Name, Type, Unique, Editable, Description, DisplayOrder, Label, UniqueAllowNulls, IsFormula` (371 fields on `CalAIM_tbl_Members`). The 24 non-editable ones are autonumber, timestamp and formula fields, and none of them are written.
    - v3 errors look like `{Code, Message, Resource, RequestId}`. A bad `q.select` is a 400 with `SqlServerError` and "Invalid column name …", which the members-cache fallback still matches.
    - No List-type fields are written.
  - Commit: `d8f4eaee`.

- **Kaiser 270: only Authorized, Pending and H2022.** Step 2 of the Kaiser tab now shows just those three CalAIM statuses (`KAISER_CHECK_STATUSES`), all ticked by default: 433 + 49 + 81 = 563 on 2026-10-14. Other statuses are no longer offered. The file name lists the statuses included (e.g. `Kaiser 270 eligibility - Authorized + Pending + H2022 - date.edi`), and runs are logged with list `statuses`.
  - Files: `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `src/app/admin/tools/batch-eligibility-log/page.tsx`.
  - Commit: `a75fbef2`.

- **Batch Eligibility Checker: Kaiser tab builds an X12 270 for Smart Data Solutions.**
  - New `src/lib/x12-270.ts` (`build270`, `missingEdiSettings`, `edi270Problems`, `payerIdForMember`). It builds 005010X279A1 files with ISA/GS/ST…SE/GE/IEA, one HL 20 payer → HL 21 provider (NM1*1P, NPI) → HL 22 subscriber per member (TRN*1 = Client_ID2, NM1*IL MI = Kaiser MRN or Medi-Cal CIN, DMG, DTP*291 today, EQ*30).
  - Members are grouped by payer ID per Kaiser region (`resolveKaiserRegion` from county/city/MRN) and split into transactions of at most N members (default 99).
  - Envelope settings are saved in Firestore `batch_eligibility_templates/kaiser-270` via the new `GET/POST /api/admin/batch-eligibility/edi-settings`. The step 1 card collapses once complete. Fields: sender/receiver ID and qualifier, GS codes, payer name, payer IDs North/South, provider name, NPI (default 1508537325), originator ID, member ID source (MRN default), usage P/T, max per ST, one segment per line. **Smart Data Solutions sender/receiver IDs, Kaiser payer ID(s) and our organization name still need to be entered.**
  - Step 2 shows Kaiser members with status checkboxes (Authorized by default; 433 on 2026-10-14: 358 South, 75 North). Members without an ID, name or DOB are listed and left out. It also has Reload and "Pull latest from Caspio".
  - Step 3 previews the first 3 members and downloads `Kaiser 270 eligibility - Authorized - date.edi`, also saved to the log.
  - Step 4 decodes SDS 271s (same results card, plan `kaiser`).
  - Members API, Kaiser: `medicalId` = `MediCal_Number` (Kaiser cache stores the MRN in `MCP_CIN`), `mrn` = `memberMrn`/`MCP_CIN` without separators, plus a `region` field.
  - The results card now matches by TRN trace number = Client_ID2 first, then by member ID / MRN, then by last name + DOB. Plan names show in its text.
  - The log page has Health Net / Kaiser plan buttons. Re-check stays Health Net only.
  - Verified with 3 real authorized members: ISA is 106 characters, SE counts are correct, and North/South go to separate STs.
  - Files: `src/lib/x12-270.ts`, `src/lib/batch-eligibility.ts`, `src/app/api/admin/batch-eligibility/edi-settings/route.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `src/app/admin/tools/batch-eligibility-checker/kaiser-batch-eligibility.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/tools/batch-eligibility-log/page.tsx`.
  - Commit: `12ebdb71`.

- **Batch Eligibility Log (new Tools page) — every batch file and 271 decode is saved.**
  - Downloading a batch CSV on the checker now also saves it as a "batch" run. The summary holds member count, list, statuses included, members left out, and the cache sync time.
  - Uploading 271 files now also saves them as a "decode" run. The summary holds responses, active / inactive / rejected / unclear, lost / gained / unmatched and need review.
  - Files go to Storage at `batch-eligibility/{plan}/{runId}/{n}-{name}`; run records go to Firestore `batch_eligibility_runs`.
  - New page `/admin/tools/batch-eligibility-log`, linked from the checker header ("Batch & decode log") and the Tools menu. It lists runs newest first with type filters, re-downloads any saved file, and "Open results" re-decodes the saved 271 files into the same results view, matched against current Caspio status.
  - API: `GET/POST /api/admin/batch-eligibility/runs`; `GET /api/admin/batch-eligibility/runs/[runId]` (the run, or `?file=n` for the file contents). Admin auth on all of them.
  - Checker step 2 ("What goes in each column") is collapsed by default. The header shows a one-line summary (date format and the fixed values, e.g. payerid 95567, prov_npi 1508537325, pat_rel 18), and clicking the header expands it. It stays open while there are unsaved mapping changes or a required column is empty.
  - The second list is now **Inactive**: only CalAIM status Non_Active / Non-Active / Inactive (`isInactiveStatus`; 186 members on 2026-10-14). It replaces the earlier "Not authorized" (every non-Authorized status). The internal key is still `not-authorized`, so log entries stay consistent, and the log shows it as "Inactive".
  - **Re-check loop:**
    - The decoded results table has checkboxes plus quick selects: "Needs review", "Unclear", "Rejected / not found", and clear.
    - "Make re-check batch from N selected" creates a third **Re-check** list in step 3, stored in sessionStorage under `RECHECK_STORAGE_KEY`. It's available from the checker and from "Open results" on the log page, which redirects to the checker.
    - Responses not matched to a Health Net member can't be included; the card shows how many.
    - The Re-check list shows each member's CIN, DOB, name and status, with missing values in red, and has a "Clear re-check list" button.
    - New step 3 button **Pull latest from Caspio** runs the existing `/api/caspio/members-cache/sync` in `incremental` mode, which fetches records modified since the last sync, then reloads members, so Caspio fixes are picked up before downloading the re-check CSV.
    - Re-check batch runs are logged with list `recheck`.
  - `EligibilityResultsCard` also takes `onRecheck(clientIds)`. It now takes `plan`, `getIdToken` (saves uploads to the log), `preloaded` (saved files, no upload button) and `title`.
  - Files: `src/lib/batch-eligibility.ts`, `src/app/api/admin/batch-eligibility/runs/route.ts`, `src/app/api/admin/batch-eligibility/runs/[runId]/route.ts`, `src/app/admin/tools/batch-eligibility-log/page.tsx`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/layout.tsx`.
  - Commit: `12ebdb71`.

- **Batch Eligibility Checker: step 5 decodes Claim.MD 271 results.** On the Health Net tab you can upload one or more 271 eligibility response files. They're decoded in the browser by the new `src/lib/x12-271.ts`, which reads the delimiters from each ISA header, handles several interchanges per file, and walks the subscriber/dependent HL loops: NM1*IL, DMG, DTP, REF, AAA and EB with its DTP/MSG/NM1. Each response is classed as Active (EB01 1–5), Inactive (EB01 6–8), Rejected / not found (AAA, with plain-English reject reasons, e.g. 75 = subscriber not found), or Unclear. Responses are matched to Health Net members by Medi-Cal ID, falling back to last name + DOB. "Needs review" flags members who are Authorized in Caspio but not active, and members not authorized in Caspio who are now active. The results card has filters, search, expandable benefit lines and raw segments, and a CSV download of the filtered results. Nothing is saved server-side. Tested with a synthetic Health Net 271 (active / inactive / not found).
  - Files: `src/lib/x12-271.ts`, `src/app/admin/tools/batch-eligibility-checker/eligibility-results-card.tsx`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`.
  - Commit: `a08c8a9c`.

- **Member pathway: Proof of Income upload no longer asks for a month.** The document is either an annual Social Security award letter or 3 months of recent bank statements, so the "Proof of Income month" dialog (month and year pickers) was removed. Files now upload immediately like every other requirement and are titled plain "Proof of Income". Older uploads that were saved with a month still show it on the admin page and applications table.
  - Files: `src/app/pathway/page.tsx`.
  - Commit: `51968fce`.

- **New Tools page: Batch Eligibility Checker (Health Net; Kaiser tab is "coming soon").** `/admin/tools/batch-eligibility-checker` (Tools menu, under Health Net) builds a Claim.MD Batch Eligibility (CSV) file. Steps: (1) upload Claim.MD's example CSV/Excel. The header row gives the columns and the second row gives example values. It's parsed in the browser with `xlsx` and saved per plan in Firestore `batch_eligibility_templates/{plan}`. (2) Column mapping, auto-guessed and editable: each column is filled from a member field (name, DOB, sex, Medi-Cal CIN, MRN, Client_ID2, status, auth dates, county), a fixed value (defaults to the example value, for payer ID, NPI, tax ID, relationship, service type), today's date (DOS columns), or left blank. A date format is detected from the example. (3) Health Net members come from `caspio_members_cache` (`CalAIM_MCO == 'Health Net'`, excluding `deletedFromCaspio`), with CalAIM status checkboxes and counts. All statuses are included by default except died/deceased. Members missing CIN, DOB, or name are left out unless that box is unticked. (4) A preview of the first 10 rows, and a download of `Health Net batch eligibility YYYY-MM-DD.csv`. Claim.MD returns the results as 271 responses, so no results import yet.
  - Two Health Net lists in step 3, each downloaded as its own CSV (`Health Net batch eligibility - Authorized|Not authorized - date.csv`). **Authorized** is Caspio status exactly "Authorized" (1,159 on 2026-10-14), to find members who lost eligibility. **Not authorized** is every other status, to find members who are now eligible. Its status checkboxes default to everything except Member Died (925 of 1,040). "Authorized on hold" (15) falls in the Not authorized list.
  - Step 1 also accepts Claim.MD's "Supported Column Definitions" sheet: `parseTemplateSheet` in `src/lib/batch-eligibility.ts` detects its "Field Name" column and uses those rows as the CSV columns. Each field's description, Required flag, data type and allowed values are stored in `columnInfo` and shown in the mapping table, and the download is blocked while any required column is blank. Saved Health Net format (from `C:\ConnectionsILOS\Claim MD Batch Eligibility Rules\Supported Column Definitions.xlsx`): `pat_name_l, pat_name_f, pat_dob, payerid, ins_number, prov_npi, pat_rel, ins_name_l, ins_name_f, ins_dob`. Dates are YYYYMMDD, `pat_rel` is fixed at 18 (Self) and `ins_number` is the Medi-Cal CIN. Health Net fixed values (`PLAN_FIXED_VALUES` in `src/lib/batch-eligibility.ts`, applied on every format upload and saved to the current format): `payerid` 95567, `prov_npi` 1508537325, `pat_rel` 18 (Self, the member is the policyholder).
  - Files: `src/lib/batch-eligibility.ts`, `src/app/api/admin/batch-eligibility/template/route.ts`, `src/app/api/admin/batch-eligibility/members/route.ts`, `src/app/admin/tools/batch-eligibility-checker/page.tsx`, `src/app/admin/layout.tsx`.
  - Commit: `15b01c83`.

- **Application pathway: steps 5 and 6 blocked while Kaiser status is "T2038 Requested".** "5. Email ILS: service started" and "6. Email claims department" are disabled (with an explanation under each) for Kaiser members whose Kaiser status is T2038 Requested, since service can't start before the T2038 authorization. New optional `disabledReason` prop on `IlsServiceStartedEmailDialog` and `ClaimsDepartmentEmailDialog`; the page computes `serviceStartEmailsBlockedReason`. Other statuses unchanged.
  - Files: `src/app/admin/applications/[applicationId]/components/IlsEmailDialogs.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`.
  - Commit: `15b01c83`.

- **MRN without hyphens.** New `stripMrnSeparators` in `src/lib/kaiser-region.ts` (removes hyphens/dashes/spaces). CS Summary Step 1 MRN + confirm MRN inputs strip them as typed (help text: "No hyphens needed"); admin application pathway header and member `/pathway` display MRN without them; Caspio push (`push-cs-summary` `canonicalizeApplicationData`) strips them from all MRN keys before mapping/validation. Data cleanup 2026-10-14: scanned all 283 `applications` (collection group); only Frances Fike (`users/uYqrXY16OtUClZDxIqS46k1FaS62/applications/ji6HrhxGkKnDwjqhL3bF`) had a hyphen — `memberMrn` and `confirmMemberMrn` updated from `00-0026942029` to `000026942029` (not yet pushed to Caspio).
  - Files: `src/lib/kaiser-region.ts`, `src/app/forms/cs-summary-form/components/Step1.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`, `src/app/pathway/page.tsx`, `src/app/api/admin/caspio/push-cs-summary/route.ts`.
  - Commit: `9840821e`.

- **Kaiser ALFT cover sheet: new 07/2026 template + dropdowns stay live for ILS.** `public/Templates/Kaiser Cover Sheet.pdf` replaced with Kaiser's `ALF Transitions Cover Page_v.072026.pdf`. Pages 2 and 5 are unchanged; pages 3 and 6 renamed fields, so the generator now fills the new names and keeps the old ones as fallbacks: auth R&B checklist `Check Box14` (was `Check Box12`), reauth R&B checklist `Check Box27` (was `Check Box5`), reauth R&B amount `Text22` (was `Text3`), reauth ILS preliminary tier `Dropdown35` with "Tier N" options (was `Dropdown7` "Tier Level N"). KP-completed fields (`Dropdown15`, `Dropdown25`, tier-expense/auto-calc text) stay blank. New "Admission Agreement" checklist boxes (`Check Box13` auth, `Check Box26` reauth) are left unchecked for staff.
  - Fixed: reauth "change in condition" (`Dropdown16`) was never actually selected for "No" (option text has "reauthorize **member** at current tier level"); the two-line overlay made it look filled but the dropdown value stayed "Select from drop down". Now selected directly; overlay text matches the option.
  - Consistent 9pt text: ~10 template fields (e.g. `Dropdown6/17/18/21/34/35`, `Assessment Date`) have no DA and some (e.g. `Dropdown9` 12pt, `County` 10pt) set size on the widget, so answers rendered oversized. Generator now sets `/Helv 9 Tf 0 g` on field and widget DA for every non-checkbox field except the long-option dropdowns (`Dropdown5`, `Dropdown19`, `Dropdown16`), which keep auto size so Acrobat can shrink a long option if ILS re-selects it; their initial appearance is always custom-drawn at 9pt (two lines for long answers, one line otherwise). Checked by rendering pages 2 and 5.
  - Verified generated auth + reauth PDFs: all 19 dropdowns remain real, editable dropdowns with full option lists, none read-only, not flattened.
  - Files: `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`, `public/Templates/Kaiser Cover Sheet.pdf`.
  - Commit: `9840821e`.
- **Kaiser cover sheet generator: template PDF uploader.** New "Cover sheet template" card at the bottom of `/admin/tools/kaiser-isp-cover-sheet`. Upload a fillable PDF → saved to Storage `templates/kaiser-isp-cover-sheet/…`, logged in Firestore `kaiser_isp_cover_sheet_templates` with a field summary (pages, fields, dropdowns + options, read-only, and any generator-filled fields missing). Not used until a Super Admin clicks "Use this template" (writes `admin-settings/kaiser-isp-cover-sheet-template.activeStoragePath`); "Switch back to built-in template" clears it. The generator loads the active uploaded template first, falling back to env path/URL, then `public/Templates`.
  - Fixed first upload failing with Firestore "Cannot use undefined" (`summary.fields[].options` was `undefined` on non-dropdown fields; now omitted).
  - To inspect an uploaded form: read `kaiser_isp_cover_sheet_templates` (newest `uploadedAtIso`) for `summary`, or download `storagePath` with firebase-admin.
  - Files: `src/lib/kaiser-isp-cover-sheet-template.ts` (field map + `summarizeCoverSheetTemplate`), `src/app/api/admin/kaiser-isp-cover-sheet-template/route.ts` (GET list / POST upload / POST JSON activate|revert), `src/app/admin/tools/kaiser-isp-cover-sheet/template-uploader-card.tsx`, `page.tsx`, generator `template/route.ts`.
  - Commit: `9840821e`.

## Changes 2026-10-13

- **Income estimate split into three pages (Kaiser / Health Net / Consolidated).** The single page was confusing, so:
  - `/admin/super-admin-tools/kaiser-income-estimate` is the original Kaiser-only page (restored from `ebe0d5ff`), with Health Net forced to $0 (`healthNetYtdPaid: 0`).
  - New `/admin/super-admin-tools/health-net-income`: HN inputs (paid so far, through month, lag, decline, end month, prior-year gross), run rate, 2026 total on a cash basis and an accrual basis, remaining months table, and comparison with last year.
  - New `/admin/super-admin-tools/consolidated-income`: the combined page from `e102ebbe` (summary table: combined vs each payer, 2026 tax year, cash balance, taxes). The view switcher was removed; everything below the summary is combined.
  - Health Net page pulls currently authorized Health Net members from Caspio (live, cache fallback) via `/api/admin/kaiser-income-estimate?plan=healthnet` (route now takes `plan=kaiser|healthnet`; Kaiser default unchanged). Count uses new `isCurrentlyAuthorizedHealthNetMember` (status Authorized + T2038 window covers today) and also shows the status-only Authorized count; shows run rate per authorized member. Cache check 2026-10-13: 2,199 HN records, 1,161 status Authorized, 652 with a current T2038 window.
  - Consolidated page "Fixed staff payroll" card spans the full width with a min 10rem name column (names were cut off in the half-width card).
  - Shared link bar `src/app/admin/super-admin-tools/income-estimate-nav.tsx` on all three; admin Finance menu entries added in `src/app/admin/layout.tsx`. Inputs are per-page state (not shared between pages).
  - Commit: `13909243`.

- **Income estimate: Health Net YTD + combined annual for taxes / cash balance.** Super-admin Monthly Income Estimate now has a Health Net section (defaults: HN YTD $4.48M, Kaiser cash YTD $734k, 1.5 mo payment lag; prior-year HN $1.8M + Kaiser $186k → $1.5M taxable). Annualizes YTD cash as `YTD ÷ (through month − lag)` for the starting monthly rate, then applies **−20%/mo decline through December program end** (then $0). Combined HN + Kaiser census revenue feeds operating profit, cash balance, CA entity tax, and owner taxes.
  - Files: `src/lib/kaiser-income-estimate.ts`, `src/app/admin/super-admin-tools/kaiser-income-estimate/page.tsx`.
  - Commit: `e102ebbe`.
- **Income estimate: Combined / Kaiser only / Health Net only views + cash balance room.** A Revenue view switcher drives every section on the page, and a comparison table shows all three side by side (revenue, profit, cash balance room, taxes, owner after-tax). Each view keeps full payroll/business costs. Cash balance now shows the age-based max, profit available before cash balance, and a planning contribution = the lower of the two (`cashBalanceProfitRoomAnnual`, `cashBalanceSuggestedAnnual`).
  - Files: `src/lib/kaiser-income-estimate.ts`, `src/app/admin/super-admin-tools/kaiser-income-estimate/page.tsx`.
  - Commit: `e102ebbe`.
- **Income estimate: calendar-year 2026 tax view, staff end dates, state grant.** New "tax year estimate" card (follows the revenue view) = HN/Kaiser YTD cash ($4.48M / $734k) + rest of year from the projection, on cash basis (default; cash expected by Dec 31 given payment lag) or accrual. Staff rows have "Last day worked" (Leidy 2026-09-15, Tang 2026-08-28 — Tang salary still $0, needs entry); ended staff drop out of the forward 12-month payroll and are prorated in the tax year. Per-person "Grant $/yr" (Leidy $60k, Nick $70k, Deydry $65k, Monica $80k, Jason $28k) × 8 months (grant ended Aug 30), counted as taxable income by default (toggle). Shows business taxable income vs last year, cash balance room, federal/state/total taxes, and a per-person wages/grant table. The Revenue view comparison table now shows a "2026 tax year (incl. YTD paid)" section above the "Next 12 months (forward only)" section, so YTD Health Net cash ($4.48M) is visible alongside the forward projection.
  - Files: `src/lib/kaiser-income-estimate.ts` (`buildCalendarYearTaxEstimate`, `calendarYear` on result), `src/app/admin/super-admin-tools/kaiser-income-estimate/page.tsx`.
  - Commit: `e102ebbe`.
- **Denied members stay on MIF consolidator monthly updates with date.** Declining services (single-auth or Create App Accept/Decline) now writes `ils_mif_declined_members` via `markIlsMifMemberServiceDeclined`. On consolidator, denied members remain visible on Master / Not in Caspio / Northern lists with a **Denied service** badge and denial date (not hidden after denial). Still excluded from Create Application and from new bulk-denial selection until Undecline.
  - Files: `src/lib/ils-mif-consolidator-sync.ts`, `src/lib/ils-mif-parse.ts`, `src/app/admin/applications/create/page.tsx`, `src/app/admin/tools/ils-mif-consolidator/page.tsx`.
  - Commit `903f2589`.
- **Single-auth sheet: Accept/Decline → ILS (same as MIF consolidator).** Create Application single-auth flow now has **Accept — notify ILS we started services** and **Decline — deny services & notify ILS**, with editable subject/body preview, same recipients, and `/api/admin/ils-service-delivery-decision` (`sourceType: single_auth_pdf`). County comes from `memberCustomaryCounty`.
  - Files: `src/app/admin/applications/create/page.tsx`.
  - Commit `903f2589`.
- **False MRN duplicate: Kenyatta White ≠ Penny Tatoowi.** MRN/CIN hits whose names clearly differ are no longer treated as the same person. Warning is amber (“names do not match”); skeleton create is allowed after confirm. Only same-name (or incomplete-name) matches block create.
  - Files: `src/lib/ils-mif-consolidator-sync.ts` (`applicationNamesClearlyDifferent`, `partitionExistingApplicationMatches`), `src/app/admin/applications/create/page.tsx`.
  - Commit `903f2589`.
- **Create Application duplicate check: ignore soft-deleted apps + show open link.** Skeleton create was blocked by Firestore apps that were soft-deleted (`isDeleted` / `deletedAt`) and therefore hidden from the Applications list — so staff saw “Already has application” but couldn’t find the member. Duplicate matching now uses the same inactive rules as the Applications list. The red warning links to `/admin/applications/{id}` with name + match reason (MRN/CIN).
  - Files: `src/lib/ils-mif-consolidator-sync.ts`, `src/app/admin/applications/create/page.tsx`.
  - Commit `b65dcfee`.
- **Kaiser income estimate: year-end federal/state tax totals + 3% 401(k) for eligible FT staff only.**
  - Employer 401(k) default is **3%** of eligible salaries (not all payroll). Eligible by default: James, Monica, Nick, Jason, Alberto, Deydry (FT + 1 year). Alberto added to staff list (salary editable; default $65k CA). Checkboxes on each staff/owner row toggle eligibility.
  - New **Year-end estimated federal & state taxes** card: employer federal FICA/FUTA, employer state UI, CA entity tax, combined owner federal + net state + employee FICA, and a grand total for the projection year (from expenses/salary model).
  - Files: `src/lib/kaiser-income-estimate.ts`, `src/app/admin/super-admin-tools/kaiser-income-estimate/page.tsx`.
  - Commit `ebe0d5ff`.
- **Kaiser ISP cover sheet: move-in date is always numeric MM/DD/YYYY.** “What date did member move into facility?” now normalizes Caspio/ISO/`MM-DD-YYYY` values to `MM/DD/YYYY` on generator prefill, Caspio refresh, typing (when complete), and blur. PDF template uses the same normalization. Hint text: “Use numeric format MM/DD/YYYY.”
  - Files: `src/app/forms/kaiser-isp-cover-sheet/printable/page.tsx`, `src/app/admin/tools/kaiser-isp-cover-sheet/page.tsx`, `src/app/api/forms/kaiser-isp-cover-sheet/template/route.ts`.
  - Commit `8dfccde1`.

---

## Changes 2026-10-12

- **Kaiser Intake Routing: allow override when selected North/South does not match detection** (e.g. Leonard Smith — SoCal member detected as North). Previously a mismatch showed a hard error and disabled the “I confirm…” checkbox with no override. Now an amber **Override** checkbox appears on mismatch; after override is checked, routing confirm unlocks and send is allowed. Same rule on `/api/forms/kaiser-referral/send-intake`.
- **Fix false Kaiser North detection from street names.** Old address parser matched short North county tokens (`lake`, `kings`, `glenn`, etc.) anywhere in the address, so SoCal streets like “Lake Ave” could force North. Detection now uses `"X County"` and `City, ST ZIP` / city lookup only (`src/lib/kaiser-region.ts` `getKaiserRegionFromAddress`). Form + send route use the shared helper.
  - Files: `src/lib/kaiser-region.ts`, `src/components/forms/PrintableKaiserReferralForm.tsx`, `src/app/api/forms/kaiser-referral/send-intake/route.ts`.
  - Commit `62696b18`.

---

## Changes 2026-10-11

- **Kaiser referral Step 1 (yellow box) asks staff to confirm the Caregiver/Support Person from Caspio Best Contact.** Shows `Best_Contact_First` + `Best_Contact_Last`, `Best_Contact_Phone`, `Best_Contact_Email`, `Best_Contact_Relationship` and asks "Is this Best Contact the member's Caregiver/Support Person?" **Yes** fills Section A Caregiver/Support Person Name and Contact (`phone | email | Relationship: x`); **No** restores the authorized-representative prefill (or blank). The answer is required before View/Download PDF whenever a Best Contact exists; if none, the box says so and nothing is required. The caregiver default rule (authorized rep only, never auto-fill from primary contact) is unchanged — Best Contact is only used after staff say Yes.
  - Files: `src/lib/kaiser-referral-caregiver.ts` (`resolveReferralBestContactParams`, `caregiverFromBestContact`), `src/app/forms/kaiser-referral/printable/page.tsx` (question, gating, reminders), `src/components/forms/PrintableKaiserReferralForm.tsx` (caregiver fields now follow prop changes after mount), launchers pass `bestContact*` query params: `src/app/admin/kaiser-referral-generator/page.tsx` (Caspio `Best_Contact_*`), `src/app/admin/applications/[applicationId]/page.tsx` (both referral buttons; application `bestContact*`).
  - The email-log "reopen referral" link and H2022 renewal cron link do not pass Best Contact, so they show "No Best Contact on file".
  - Commit `4edcbbb1`.
- **Best Contact confirm moved into the Generate Form preview (standalone generator) and simplified to confirm-only.**
  - Generator (`src/app/admin/kaiser-referral-generator/page.tsx`): the Field Check panel has one "Best Contact (Caregiver/Support Person)" row listing Name (`Best_Contact_First`/`Last`), Phone, Email, Relationship, plus a **Confirm Best Contact** checkbox. Row is red with no Best Contact, amber until confirmed, green when confirmed. Generate is blocked until it is green. On generate, caregiver name/contact come from Best Contact and `caregiverBestContactConfirmed=1` is passed.
  - Referral form Step 1 (`src/app/forms/kaiser-referral/printable/page.tsx`): the Yes/No select is replaced by a single "Confirm Caregiver/Support Person" checkbox box, placed directly under "1) Current service usage" (pre-checked and green when coming from the generator). Unchecking restores the authorized-rep prefill or blank.
  - No manual caregiver entry: `PrintableKaiserReferralForm` gets `caregiverReadOnly` (set by the printable page), making Section A Caregiver Name/Contact read-only and ignoring saved-draft caregiver values.
  - Commit `a8359dc7`.

---

## Changes 2026-10-09

- **Application pathway notes pushed to Caspio now name the staff member who pushed them.** The note appended to `connect_tbl_clientnotes` ends with `[Admin push by <staff name>: <application ref>]` instead of `[Admin push: <ref>]`. Applies to both the full member push and the notes-only push. The name is the signed-in user's display name (or email); if missing, the tag falls back to `[Admin push]`. The ILS/claims workflow field update (`src/lib/caspio-ils-claims-workflow.ts`) does not send a name and keeps the plain tag.
  - Files: `src/app/api/admin/caspio/push-cs-summary/route.ts` (reads `pushedByName` from the request body, passes it to `syncPrePushNoteToClientNotes`), `src/app/admin/applications/[applicationId]/components/PushToCaspioDialog.tsx` (sends `pushedByName` on both push calls). Commit `35219459`.
- **ISP SW Roster redirect** (`src/app/admin/tools/isp-sw-roster/page.tsx`): simplified to `await searchParams` before redirecting to `/admin/tools/isp-assignment` (Next 15 always passes a Promise).
  - Note: an earlier chat on 2026-10-09 made other updates that were lost (Cursor chat-history database lock, nothing committed); only this item was re-implemented.

---

## Changes 2026-10-08

### API auth lockdown (`805c256a`)
- `/api/members` was already guarded (`1b586a4d`), but ~40 other routes had **no auth**. Added guards:
  - **Admin token** (`requireAdminApiAuth`, `requireTwoFactor: false`): admin/all-notes, eligibility-checks (+process), eligibility-verification, remove-duplicate-applications, send-document-reminder, send-staff-assignment-email, system-notes, update-notification-settings, alft/parse-completed-pdf, all-members, daily-tasks, member-tasks, notifications/mark-read, rcfe-bulk-email, rcfe-registrations, rcfe-locations-fallback, staff/* (add-note, followups/list, my-notes, notes, notifications), staff-assignment, staff-members, staff-notifications, super-admin/global-followups, forms/kaiser-referral/autosave, kaiser-members/update-status + update-workflow, member-notes/health, reminders/send, send-activity-notification, sw-visits/signoffs, admin/mark-form-complete, admin/statistics/staff-assignments. `forms/kaiser-referral/pdf-session` POST also allows ILS portal users (GET stays open; unguessable 10-min id).
  - **Super admin**: auth/check-user, caspio-push-applications, admin/cleanup-member-last-name-suffixes, admin/ils-permissions, test-emails.
  - **Any signed-in user** (new `requireSignedInApiAuth` in `src/lib/admin-api-auth.ts`): email/send (was an open relay), notifications/health-net, pathway/sw-assignment, alft/template-fill-preview, geo/reverse, sw-visits/login-tracking, fcm-token.
- Client: new `firebaseAuthHeaders()` in `src/lib/admin-fetch.ts` (waits for `authStateReady()` so fresh tabs still send a token); ~70 `fetch` calls now spread it into headers.
- Server-to-server: `staff-assignment` forwards the caller's `Authorization` to `staff-notifications`; `admin/send-cs-reminder` calls `sendCsSummaryReminderEmail` directly (old HTTP path never passed `to`, so the reminder had no recipient).
- **Watch after deploy:** any caller missed will now get 401 — check browser consoles / logs.

### Stop saving tokened download URLs on family-readable applications (`805c256a`)
- New staff uploads on `admin/applications/[applicationId]` (single + consolidated medical), `pathway` uploads, and `admin/standalone-uploads/assign` into a `users/{uid}/applications` doc now store `filePath` with `downloadURL: null`. Staff open via `/api/admin/documents/open-upload` or an in-memory `getDownloadURL`. Eligibility screenshots unchanged (their links are emailed).
- `src/lib/storage-download-url-server.ts` (new): `mintStorageDownloadUrl` / `resolveFormFileDownloadUrl` build a link from `filePath` at send time. Used by `src/lib/room-board-ils-dispatch.ts` (ILS room & board email no longer requires a stored `downloadURL`).
- `admin/kaiser-room-board-docs`: lists path-only files; Download opens via `open-upload`.
- `api/admin/security/clear-upload-download-urls`: fixed (used undefined `adminDb`), now also clears `forms[].uploadedFiles[].downloadURL`. Not run yet — super admin + 2FA, POST `{ dryRun: true }` first.

### TypeScript: full `tsc --noEmit` now 0 errors (was 762) (`805c256a`)
- `useSearchParams() ?? new URLSearchParams()` / `usePathname() ?? ''` at declarations (nullable because `src/pages/_document.tsx` turns on Next's compat navigation types). `Application` gained optional `medicalRecordNumber`, `hasMediCal`, `shareOfCost`, `additionalNotes`, `specialInstructions`. `src/types/qrcode.d.ts` added. Deleted dead `admin/daily-tasks/page-old.tsx`.
- **Real bugs fixed along the way:**
  - ALFT view (`alft-view/[id]`): med-list appendix never rendered (early return).
  - `api/staff/tasks`: out-of-scope `staffFirstNameLower` threw and silently dropped staff notification tasks — they now appear.
  - `kaiser-tracker-daily-log/pull-all`: `success` was overwritten by the count (0 ⇒ failure); now `successCount`.
  - `src/lib/california-cities.ts`: duplicate keys mapped Fremont/Hayward → Contra Costa, Modesto → Tuolumne, Turlock → Merced, Redlands → LA; now Alameda / Stanislaus / San Bernardino.
  - Missing imports: client-notes (Card), sw-claims-management (Alert, Loader2), `api/admin/ils-member-access` (`isBlockedPortalEmail`).
  - `applications/create`: undefined `appUserId` stopped staff assignment emails; "Select Only Not In Caspio" crashed (click event passed as rows).
  - `[applicationId]`: eligibility screenshot packet PDF never built (`new File` hit the lucide icon) → `globalThis.File`.
  - `api/admin/users/update`: every role change 500'd (`serverTimestamp` called as a function).
  - `api/staff-members`: Firebase admins never included (`adminDb.FieldPath`); `caspio-note-webhook` `Timestamp` import (webhook still suspended).
  - `useAuth()` misuse (user always undefined) → `useUser()` in MemberListModal, PushNotificationManager, StaffNotesInterface/Manager, StaffNotificationSettings, use-activity-tracking, use-login-tracking (its provider isn't mounted); SuperAdminNoteLog High Priority card; `CaspioAuthService.isConnected()` crash; Caspio notes/members hook method names.
  - SW portal desktop Sign Out passed the click event as the redirect; authorization-tracker Clear button.
  - **Behavior change (approved):** `src/lib/ils-mif-parse.ts` `pickMifExportValue` now honors its third fallback, so 6 CS MIF export columns fill from fallback fields instead of blank.
  - ILS MIF consolidator (`tools/ils-mif-consolidator/page.tsx`): save now reads `markKaiserInactive` from existing master rows, so a saved "Kaiser Inactive" mark is no longer lost on re-save.
  - Login tracking (`use-login-tracking`, 2-hour inactivity logout) intentionally left unmounted (`LoginTrackingProvider` not used).
- **Reported, not fixed:** `src/lib/caspio-api.ts` schema expects `HasPrefRCFE` but sends `Has_Selected_RCFE` (writes already disabled); `useCaspioMembers.updateMemberRecord` doesn't exist; `notification-demo` page calls hooks with wrong shapes; `ils-report-editor/printable` `showH2022EndDateColumn` always false (stale card keys).

## Changes 2026-10-06

### Kaiser referral Step 2 — remove Download PDF (use Step 6 only) (commit `51374294`)
- Step 2 keeps **View PDF** only; download stays on Step 6 **Download Complete Document**.
- **File:** `src/components/forms/PrintableKaiserReferralForm.tsx`.

### Kaiser referral Step 2 — list what still needs filling to activate View PDF (commit `9f459874`)
- When View PDF is disabled, Step 2 now lists the remaining required items (Section 2.2 living location / ALF name + confirm / Section 1 usage / current cost, plus Kaiser North/South routing confirm or address mismatch).
- **Files:** `src/app/forms/kaiser-referral/printable/page.tsx`, `src/components/forms/PrintableKaiserReferralForm.tsx`.

### SW ALFT invite — schedule visit date in portal; show on ISP Tracker (commit `9f459874`)
- Invite email / ISP Workflow preview now tells the social worker to log into the SW Portal, open the member, and enter **Expected visit date** (visible to staff on ISP Tracker), then complete the ALFT after the visit.
- SW Portal shows a top “Schedule the member visit” date control; draft save promotes `expectedVisitDate` / `alftExpectedVisitDate` on `alft_assignments` and logs `expected_visit_date_set`.
- ISP Tracker shows Visit scheduled on the row, Details panel, and invite-phase status badge.
- **Files:** `src/app/actions/send-email.ts`, `src/app/admin/tools/isp-workflow/page.tsx`, `src/app/api/alft/sw-draft/route.ts`, `src/app/sw-portal/alft-upload/page.tsx`, `src/app/admin/tools/isp-tracker/page.tsx`, `src/lib/isp-workflow-activity.ts`.

### Kaiser auth referral Section 2.2 — prefill facility name + address from Caspio (commit `0fa5f6dc`)
- **Facility Name** from `Name_Where_Residing`; **Address** from `Current_Address` + `Current_City` + `Current_State` + `Current_Zip` (falls back to ISP_Current_* / ISP_Contact_*).
- Launchers pass `currentLocationName` again (standalone generator + application Generate PDF / quick actions). Printable form accepts the query prefill.
- Caspio members-cache sync + `/api/kaiser-members` expose those fields.
- **Files:** `src/lib/kaiser-referral-addresses.ts`, `src/app/api/caspio/members-cache/sync/route.ts`, `src/app/api/kaiser-members/route.ts`, `src/app/admin/kaiser-referral-generator/page.tsx`, `src/app/forms/kaiser-referral/printable/page.tsx`, `src/app/admin/applications/[applicationId]/page.tsx`.

### Kaiser Tracker — stop 2FA error overlay when loading status list (commit `a5f120aa`)
- **Problem:** `/api/admin/kaiser-statuses/list` required active 2FA; without it the client threw/logged an Error and Next.js showed “Active two-factor authentication is required” over the tracker (even though a built-in fallback status list already exists).
- **Fix:** list endpoint uses `requireTwoFactor: false` (read-only dropdown data; sync still requires 2FA). Client catch logs a string via `console.warn` instead of `console.error(Error)`.
- **Files:** `src/app/api/admin/kaiser-statuses/list/route.ts`, `src/app/admin/kaiser-tracker/page.tsx`.

### CS Summary — Program Information links show full URLs (commit `a99bd765`)
- Online CS Summary Step 4 (Sections 8 & 9) and printable English / Spanish / Vietnamese CS Summary forms now display full `https://connectcalaim.com/info/payments` and `https://connectcalaim.com/info/eligibility` instead of relative `/info/...` paths (so printed copies remain usable).
- **Files:** `src/app/forms/cs-summary-form/components/Step4.tsx`, `src/components/forms/PrintableCsSummaryForm.tsx`, `PrintableCsSummaryFormSpanish.tsx`, `PrintableCsSummaryFormVietnamese.tsx`, `src/app/forms/cs-summary-form/printable/PrintableCsSummaryFormContent.tsx`.

### ISP Tracker / Workflow — SW reassignment log, 2nd-SW invite warning, Details follow-up & cancel (commit `53ec8169`)
- **SW assignment history:** `alft_assignments.swAssignmentHistory[]` logs email/name changes when routing is saved, when an invite is sent to a different SW, or when Caspio contact refresh changes the SW. Shown under ISP Tracker **Details** and ISP Workflow activity log. Older members without history still synthesize transitions from invite delivery logs (`src/lib/sw-assignment-history.ts`).
- **2nd SW invite warning:** ISP Workflow blocks Preview/Send with a confirm dialog when a prior invite went to a different email than the current SW.
- **Details actions:** ISP Tracker Details adds **Follow-up to SW** (existing action-reminder compose) and **Cancel SW invite** (optional cancellation email to the SW). Cancel also available from ISP Workflow with the same notify option.
- **Files:** `src/lib/sw-assignment-history.ts`, `src/lib/isp-workflow-activity.ts`, `src/app/actions/send-email.ts` (`sendAlftSwInviteCancelledEmail`), `src/app/api/alft/assignment/cancel-sw-invite/route.ts`, `src/app/api/alft/workflow/start/route.ts`, `src/app/api/alft/refresh-sw-contacts/route.ts`, `src/app/admin/tools/isp-tracker/page.tsx`, `src/app/admin/tools/isp-workflow/page.tsx`.

### Proof of Income (and other upload cards) reviewable while a revision request is open (commit `8922108b`)
- **Problem:** after staff used "Request additional info" on Proof of Income, the uploaded files stayed but the card was forced to Pending (`revisionRequestedAt`/`Reason`), which hid the Reviewed checkbox and "Mark as Reviewed" button — staff were stuck until the family re-uploaded.
- **Fix (`src/app/admin/applications/[applicationId]/page.tsx`):** upload cards that have files (`filePath` / `downloadURL` / `uploadedFiles`) now always show the Reviewed controls (`canReviewCard`); badge reads "Needs review (revision open)". `handleFormReviewed(checked=true)` on a card with files and an open revision sets status `Completed` and clears the `revisionRequested*` / `revisionEmail*` fields (revision history is kept).

### Resend misdirected Kaiser South referrals + health fixes (commit `1b586a4d`)
- **Problem:** Jul 8 – Oct 6, 2026 (`596bb825` → fixed in `494dbc27`) every Kaiser South referral went to the misspelled `RegCareCoorCaseMgmt@kp.org`. ILS (`kpreferrals@ilshealth.com`) was CC'd and got them; Kaiser did not.
- **New API** `src/app/api/admin/kaiser-referrals/misdirected-resend/route.ts` (super admin only, no 2FA):
  - `GET`: `emailLogs` with `template = 'kaiser-referral-intake'`, success, not test, `to` contains the misspelled address. Deduped per member (MRN → Client_ID2 → name, latest send kept, `sendCount`). Current Kaiser status from `caspio_members_cache` (doc id Client_ID2, else `MCP_CIN`). `alreadyResent` when the log has `misdirectedResentAt` or a later success send to the correct South address exists. `preselect` only when not resent, PDF stored, and status is T2038 Requested or earlier / unknown (inactive statuses and later statuses are not preselected). Also lists Storage files under `kaiser-cover-sheets/` created Sep 18 – Oct 6 (cover sheet sends with the bad address were never logged; region not recorded — review only).
  - `POST { logIds }` (max 100): downloads the original PDF from `metadata.pdfStoragePath`, emails To `RegCareCoordCaseMgmt@kp.org`, CC the staff member who sent the original auth request (`metadata.submitterEmail`) + `kpreferrals@ilshealth.com` + jason + the staff resending (deydry removed — see below), subject `Resend - corrected address: <original>`. Logs a new `emailLogs` row (`source` = this route, `metadata.misdirectedResendOf`), stamps `misdirectedResentAt` / `misdirectedResentBy` / `misdirectedResentProviderMessageId` on the source log, appends a Caspio client note (`kaiser-referral-misdirected-resend`). **Does not** change `kaiserReferralSubmission`, `kaiserStatus`, or the submission count. Failures are logged as failure rows.
- **UI** `admin/email-logs/kaiser-referrals/components/MisdirectedSouthResendCard.tsx`, shown to super admins at the top of the Kaiser Referral DataPage: checkbox list (member → Member 360, MRN/ID, original date + sender, Kaiser status, preselect reason), Resend selected (confirm), per-row results, show/hide already resent, cover sheets to review. History rows show “Resent {date}” / “Corrected resend” tags; hover text flags misspelled-address sends.
- **To run:** after deploy, open `/admin/email-logs/kaiser-referrals` as a super admin, review the pre-selection, click Resend selected. Record the counts here.

### Kaiser auth request — Section 2.2 facility name no longer prefilled
- Problem: the generator prefilled the 2.2 facility name from Caspio (application current location → RCFE_Name → ISP name), so e.g. a SNF member showed “Valley Manor Board and Care Inc” as the SNF name and in the ALF/Board and Care name box on the PDF.
- Now the name is **never prefilled** (standalone generator `admin/kaiser-referral-generator/page.tsx`, application page Kaiser referral + QA launch in `admin/applications/[applicationId]/page.tsx`). The address is still prefilled.
- **SNF (A) needs no name:** the name + confirm checkbox are only shown/required for **C (Assisted Living / Board and Care)**, where staff type the name by hand. Picking A or B clears any name. Updated in `forms/kaiser-referral/printable/page.tsx` (Step 1 panel, View/Download PDF checks, reminders) and `PrintableKaiserReferralForm.tsx` (send check, asterisk, placeholder).
- Follow-up: the name still appeared because (1) autosaved drafts held the old Caspio name and the form restored it, and (2) old links (daily tasks, H2022 renewal alerts) carried `currentLocationName`. Now: `PrintableKaiserReferralForm` saves `facilityNameTypedByStaff` in the draft and only restores the name when it is true (older drafts load blank); typing in either the form or Step 1 box sets it; the Step 1 box syncs into the form like current cost. The printable page ignores a `currentLocationName` URL param except for `email_log_reopen` / `submitted_view_reopen`. `api/cron/h2022-rn-renewal-alerts` no longer puts `RCFE_Name` in the link.

### Deydry no longer notified (Kaiser auth requests + ALFT/ISP workflow) (commit `0d79f14a`)
- Removed `deydry@carehomefinders.com` from CC on: Kaiser auth request sends (`api/forms/kaiser-referral/send-intake`, `PrintableKaiserReferralForm` `KAISER_REFERRAL_CC_RECIPIENTS`), ISP cover sheet sends (`api/forms/kaiser-isp-cover-sheet/send`), misdirected South resends (route + confirm text).
- `api/alft/workflow/final-review`: no more Deydry staff_notification (`alft_ready_for_deydry_send`) or stage email. Routing is now `nextStepKey: 'send_to_jocelyn'` with no named recipient; assigned staff + ALFT reviewers still get the in-app "final review complete" alert.
- `api/alft/submit`: fallback reviewer when no staff manager is assigned is now Jason (was Deydry).
- `api/cron/alft-rn-reminders`: default final managers are Jason only.
- `admin/alft-tracker`: "Deydry send step" labels → neutral "Send step" / "Kaiser staff (ILS package)".
- **Not changed (not notifications):** Deydry as default referrer name/email on the Kaiser auth form; RCFE weekly confirm "Email update to Deydry" reply links; authorization-expiry in-app alert on the application page (`admin/applications/[applicationId]/page.tsx`, finds staff named Deydry); `send-completed` still lets Deydry (or any admin) mark the send step. If she is on review-notification settings or flagged as an ALFT reviewer / Kaiser assignment manager in Firestore, uncheck her there too.

### Kaiser emails — no To/CC block in the body (commit `22c04094`)
- The Kaiser auth request email (`send-intake`, plus the preview in `PrintableKaiserReferralForm`), the ISP cover sheet email and the misdirected resend email no longer list "Kaiser region emailed / To / CC" in the body. Recipients appear only in the email's To/CC headers. The "Kaiser provider portal" line and link are also removed from these emails (the in-app form still shows the portal link for staff).

### CS Summary Section 8 (NMOHC) shortened — full detail moved to Program Information (commit `a6806838`)
- Section 8 is now one paragraph that points to Program Information (`/info/payments`) in the online form (`cs-summary-form/components/Step4.tsx`) and all printables (`PrintableCsSummaryForm.tsx`, `cs-summary-form/printable/PrintableCsSummaryFormContent.tsx`, Spanish and Vietnamese printables).
- The "Program Information Pathways" detail (SSI, SSA/SSDI, the "Gap" strategy, how it works) was only in the application. It is now in Program Information page 3 (`info/payments/page.tsx`) and the English Program Information printables (`info/components/PrintableProgramInfo.tsx`, `components/forms/PrintableProgramInfoForm.tsx`). The Spanish/Vietnamese Program Information printables were not updated.

### Keep original Caspio-pushed notes visible on application pathway (commit `a6806838`)
- After a notes push, the editable Notes box still strips the original ILS/MIF dump so later pushes only send updates. Staff could no longer see what was originally pushed.
- `src/lib/ils-admin-notes.ts`: `resolveOriginalNotesPushedToCaspio` reads `caspioOriginalNotesPushed`, then earliest `caspioNotesPushHistory` entry, then admin intake notes for older apps.
- `PushToCaspioDialog.tsx`: on first member-push or notes-only push, saves `caspioOriginalNotesPushed` (never overwritten).
- Application pathway / Quick Actions Notes section: one green read-only "Notes pushed to Caspio" block shows the original pushed notes, then each later push from `caspioNotesPushHistory` (date + who; duplicates of earlier text skipped, via `resolveLaterNotesPushedToCaspio`). The separate blue "Imported admin intake notes" box only shows before anything has been pushed. Textarea is for new/updated notes only.

### Application pathway picker next to the pathway badge (commit `e90c9e4f`)
- `src/app/admin/applications/[applicationId]/page.tsx`: when the pathway is not set (or the app is still a skeleton/draft), a "Set pathway…" dropdown (SNF Transition / SNF Diversion) shows next to the badge. Saving writes `pathway`, `pathwaySetAtIso`, `pathwaySetBy` on the application, so the pathway-specific checklist (SNF Facesheet vs Declaration of Eligibility) updates immediately.

### Auto-create Service Request Form for single auth intakes too (commit `ded28106`)
- Before: the generated Service Request Form PDF (Member Files / Drive export) was only auto-created for MIF spreadsheet intakes (single create and batch). Single authorization sheet intakes only kept the uploaded ILS PDF.
- `src/lib/mif-service-delivery-form.ts`: added `isIlsAuthIntakeApplication` (MIF or single auth) and `isGeneratedMifServiceRequestForm`. `applicationMifServiceDeliveryNeedsRefresh` now covers all ILS auth intakes and never replaces a Service Request Form that staff uploaded themselves. The PDF shows "Source: ILS single authorization sheet" plus the source file for single auth instead of the MIF date.
- `src/app/admin/applications/create/page.tsx`: every Kaiser-auth-via-ILS create (MIF or single auth PDF) now generates the Service Request Form into `forms` + `serviceDeliveryForm`. Single auth uses `sourceType: 'single_auth_pdf'` and skips MIF filenames for the date.
- `src/app/admin/applications/[applicationId]/page.tsx`: the on-open backfill now also runs for single auth apps (labels source correctly) and only replaces generated forms. Opening an existing single auth app without one will create it automatically.

### Kaiser tracker vs Caspio count mismatch — label app intakes not in Caspio (commit `32cdc48e`)
- Why counts differ: `/api/kaiser-members` merges the Caspio members cache with Kaiser applications in Firestore that are not pushed to Caspio yet (`appendDraftKaiserMembers`, `source: 'application-draft'`). Those default to "T2038 Received, Need First Contact" when auth was received via ILS and use the app's `assignedStaffName`, so they count under the staff card but do not exist in a Caspio search. The tracker also merges "Need"/"Needs First Contact" spellings, and reads the cache (stale until the next sync).
- `kaiser-tracker/components/shared.ts`: `isNotInCaspioYet`, `getRawKaiserStatusIfDifferent`.
- Staff card status rows show "(N not in Caspio)". Member list modal header shows "X in Caspio · Y app intakes not pushed"; each such member gets a "Not in Caspio yet (app intake)" badge and an "Open application to push to Caspio" link; Caspio members show "Caspio value: …" when the raw status text differs from the grouped label.

### Misdirected South resend — skip members on current MIF consolidated list (commit `7c5c3df2`)
- Preselect now also excludes anyone on `ils_mif_master_members` (matched by Client_ID2, MRN/Medi-Cal, or name — same rules as the consolidator). Reason shows "Already on current MIF consolidated list"; UI badge "On MIF list". They remain visible for manual select if needed.

### Kaiser auth request — SNF uses Caspio Current Location, not MCP (commit `c4d32a20`)
- Problem: section 2.2 address was prefilling from MCP Member Address (e.g. "1030 N Unruh…") because `/api/kaiser-members` filled empty `ISP_Current_Address` from `Member_Address`, and `resolveKaiserReferralCurrentLocation` preferred application `currentAddress`.
- Fix: `ISP_Current_*` / `ISP_Contact_*` address fields no longer fall back to MCP. For SNF members, section 2.2 uses Caspio Current Location only (`resolveCaspioCurrentLocationFields`). Generator sets `alft22Choice=A` when SNF is detected. H2022 renewal links use the same helper (no more `RCFE_Address || memberAddress`).

### Kaiser auth send — remove pre-send test email step (commit `851d2143`)
- Removed the "Recommended before final send" / "Send Test Email to Staff" UI from `PrintableKaiserReferralForm` (dialog + Step 4 panel). No more prompt if a test was not sent.
- Staff review To (Kaiser intake + ILS) and CC (jason + the logged-in sender), then send. A valid staff email is required so the sender is always CC'd.

### Health fixes
- `components/RealTimeNotifications.tsx` `NotificationBadge`: used an undefined `db`; now `useFirestore()`.
- `/api/members` (GET + POST) now requires admin auth (`requireAdminApiAuth`, no 2FA). Callers switched to `adminFetch`: admin header search (`admin/layout.tsx`), `admin/member-notes`, `admin/standalone-uploads`.
- `/api/caspio-table-fields` no longer accepts any `calaim_admin_session` cookie value; requires a verified admin ID token (callers already sent one).
- Verified: unauthenticated GET to all three routes → 401; `npm run test:smoke` passes.

---

## Changes 2026-10-02 (sitewide review items 1–12 + follow-ups)

### Commits (oldest → newest)
| Commit | Summary |
|---|---|
| `34c5ca9d` | Removed MIF consolidator Pending → Authorized Caspio **status** push (staff authorize in Caspio so assigned staff are informed). Deleted `api/admin/ils-mif/push-pending-to-authorized`. |
| `d4d73912` | Fixed JSX arrow text in Kaiser daily logs that broke project-wide type checking. |
| `f87f6d50` | Cut redundant data loads: lighter admin badge listeners, cached Caspio token, session-reused Kaiser member list, targeted single-member Caspio pulls. |
| `4ca19c6a` | Items 4–12 (details below): Member 360, unified change log, server-side `/admin` guard, in-app dialogs, shared date/status helpers, application detail split, nav regroup, `adminFetch`, two email bug fixes. |
| `48205b90` | RN signature date auto-filled when the RN signs, with admin override (ISP editor + packets). |
| `907f2fa2` | `apphosting.yaml` references the `ADMIN_SESSION_SECRET` secret. |
| `c5b26c3c` | MIF consolidator: T2038 Received flag requires a MIF auth; Update Caspio pushes auth # + dates only. |
| `4393b3da` | Added this `handoff.md`. |
| `8b02c132` | MIF: Update Caspio uses real Caspio field names; badge wording by Caspio auth dates; Authorized-without-dates tag; requested-only members hidden; monthly ILS return limited to Authorized members. |

### Navigation / shared plumbing (item 4–6)
- `src/app/admin/layout.tsx`: Tools nav regrouped (`NAV_SECTION_LABELS`), dead links removed, notes chip links to member notes. Dashboard renamed “Review Inbox” (`src/app/admin/page.tsx`). Dead cards removed from `super-admin-tools/page.tsx`.
- `src/lib/admin-fetch.ts` (new): `adminFetch(url, { method, user, json })` — attaches Firebase ID token, parses JSON, throws on `success:false` / non-2xx. Used by MIF consolidator, Global Change Log, Member 360, etc.
- `global-change-log/page.tsx` and `notification-settings/page.tsx`: `useAuth` → `useUser` (fixed broken hook).

### Member 360 + header search (item 7)
- New page `src/app/admin/members/[clientId2]/page.tsx`: Caspio details (`caspio_members_cache`), applications, recent `client_notes`, full change history (Global Change Log filtered by member) with category filter, quick links to Kaiser tracker / member notes / ISP workflow / ALFT / MIF / applications.
- New API `src/app/api/admin/members/[clientId2]/route.ts` (any admin, no 2FA): member from cache, applications via root + collectionGroup on `client_ID2|clientId2|Client_ID2|caspioClientId2` (string and numeric), notes.
- `src/app/api/members/route.ts`: search also matches `Client_ID2 = x` and `MCP_CIN LIKE` (falls back to name-only on Caspio 400); returns `memberMrn`. Admin auth added later (`1b586a4d`).
- Header search (layout): “Name, MRN, or Client_ID2…”; result click → Member 360; Enter → exact Client_ID2/MRN match or single result, else applications search.

### In-app dialogs instead of alert/confirm (item 8)
- `src/components/AppDialogHost.tsx` (new): `appConfirm(string | {title, description, confirmText, cancelText, destructive})` → `Promise<boolean>`, `appAlert(...)` → `Promise<void>`. Host mounted in `src/app/AppProviders.tsx`; falls back to `window.confirm/alert` if no host.
- `window.confirm`/`window.alert` replaced in ~20 files (MIF consolidator, Kaiser referral form/printable, email-logs Kaiser referrals, SW visit tracking, Kaiser MemberListModal, applications create/list/detail, staff management, RCFE facility list, ALFT tracker, Caspio users registration, follow-up notes, ISP workflow). Handlers that now `await` were made `async`. Bare `confirm(`/`alert(` (without `window.`) were not touched.

### Unified Global Change Log (item 9)
- Collection `global_change_log`; each event has `memberKeys` (lowercased `[clientId2, mrn, applicationId]` for `array-contains`) and `sourceRef` (`collection/docId` of the legacy row it mirrors).
- `src/lib/global-change-log.ts`: `sourceRef`, `buildGlobalChangeMemberKeys`.
- `src/lib/global-change-log-mappers.ts` (new): `mapMemberActivityLog`, `mapMifAuditLog`, `mapEmailLog`, `mapCoverSheetLog`, `mapAlftDownloadLog`, `mapKaiserReferralGenerationLog`, `toChangeEventInput`.
- `src/lib/global-change-log-server.ts` (new, server only): `writeChangeEvent` (never throws), `mirrorLegacyLog`, `addAndMirror(db, collection, payload, mapper)`, `writeChangeEvents` (batched 400).
- `src/lib/log-change-event.ts` (new, client): `logChangeEvent` (fire-and-forget POST), `addIlsMifAuditDoc` (writes `ils_mif_audit_log` + mirrors). Used in `ils-mif-consolidator-sync.ts`, applications create, MIF consolidator.
- Mirrored server writers: `actions/send-email.ts` (`emailLogs`), Kaiser referral send-intake, welcome email, introductory email, `caspio-staff` (member_activities), ALFT download-log, Kaiser ISP cover-sheet download-log, ILS MIF save-master, member-activity/log, members-cache sync (batched). Not mirrored: password-reset emails, SYSTEM sync summary, cover-sheet template archive.
- `src/app/api/admin/global-change-log/route.ts`: GET reads unified log + legacy sources, de-dupes legacy rows already mirrored (`sources.legacyAlreadyMirrored`); `memberKey` param lets **any admin** read one member’s history (full log stays super admin). POST: any admin, staff identity from auth (not body).
- Older history is stitched in from legacy collections; the unified log is complete going forward only.

### Server-side /admin protection (item 10)
- **Middleware moved** `middleware.ts` → `src/middleware.ts`. With `src/app`, Next only loads `src/middleware.ts`; the root file had **never run** (including its debug-API guard).
- `src/lib/admin-session-token.ts` (new): cookie `calaim_admin_session` = `v1.<b64url uid>.<role>.<expSec>.<HMAC-SHA256>` (Web Crypto, Edge-safe), 30-day max age, roles `super|admin|ils`. Signing enabled when `ADMIN_SESSION_SECRET` (≥16 chars) is set; otherwise legacy value `'1'`.
- Middleware (matcher `/admin`, `/admin/:path*`, `/api/:path*`): missing cookie → redirect `/admin/login?redirect=…`; invalid → redirect + clear cookie; valid non-super on `/admin/super-admin-tools` → `/admin`; legacy `'1'` still accepted. Exempt paths: login, my-notes, ILS report/editor/package-review/status-check/monthly-report, H2022 checker, desktop windows.
- Debug/test API guard (production only, needs `x-debug-api-key` = `DEBUG_API_KEY`) now active; allowlisted because UI calls them: `/api/alft/reminders/send-test`, `/api/test-emails`, `/api/caspio-simple-test`, `/api/caspio-single-client-test`, `/api/test-caspio-note`.
- `src/app/api/auth/admin-session/route.ts` issues signed cookie with role. `AdminLoginClient.tsx`: with `?redirect=` and an existing admin Firebase session, silently re-issues the cookie (“Restoring your admin session…”) and returns. Layout re-POSTs admin-session once per browser session (sessionStorage `calaim_admin_session_refreshed_uid`).
- **`ADMIN_SESSION_SECRET` is set** in App Hosting (Secret Manager, backend granted, `apphosting.yaml` entry — commit `907f2fa2`). Local dev: optional `.env.local` value.
- Known (pre-existing): cookie path is `/admin`, so API routes never receive it.

### Page split (item 11 — first page only)
- `src/app/admin/applications/[applicationId]/page.tsx` 19,035 → ~16,400 lines. Extracted to `components/shared.tsx` (helpers/constants), `components/PushToCaspioDialog.tsx`, `components/IlsEmailDialogs.tsx` (`IlsServiceStartedEmailDialog`, `ClaimsDepartmentEmailDialog`); loaded via `next/dynamic` (`ssr:false`).
- Next candidates: applications create, MIF consolidator, ISP workflow, ALFT tracker.

### Shared helpers (item 12)
- `src/lib/format-date.ts` (new): `toDateMs`, `formatDate` (`10/02/2026`), `formatDateTime`, `formatTime`, `formatRelative` — Intl, `America/Los_Angeles`.
- `src/components/StatusBadge.tsx` (new): `<StatusBadge status domain="kaiser|application|calaim|generic" />`, `getStatusBadgeClass`.

### Bug fixes found during typecheck
- Application detail `AdminActions` “send status update” email always threw (`getManagerSignatureMeta` undefined in that component) — local helper added.
- ALFT manager workflow email always threw (`managerName` undefined in `actions/send-email.ts`) — now from payload, fallback “there”.
- `ils-mif-consolidator-sync.ts` missing `addDoc` import restored.

### RN signature date (commit `48205b90`)
- `api/alft/signatures/sign/route.ts`: on RN sign also sets `alftForm.exactPacketAnswers.p14_rn_date` (MM-DD-YYYY, Pacific).
- `components/alft/SwStyleAlftEditor.tsx`: “RN signature date” always shown; editable for admins (override, e.g. actual ISP date); read-only otherwise. Falls back to the date of `p14_rn_signed_at` for older packets. Editing the date does **not** change the electronic signed-at timestamp (except existing admin-override behavior).
- Packets prefer `p14_rn_date`: `sw-portal/alft-upload/page.tsx`, `admin/alft-tracker/dummy-preview/page.tsx`; `lib/alft/build-alft-form-pdf.ts` adds an RN “Date:” line.

### MIF consolidator (commit `c5b26c3c`)
- `lib/ils-mif-parse.ts`: new `ilsMifRowNeedsT2038ReceivedUpdate(row)` — Caspio still T2038 Requested **and** MIF auth number on the row. Used by `ilsMifNeedsStatusUpdate`, badges, counts, banner. Members only requested in Caspio (no MIF auth) no longer appear under “Caspio updates needed”.
- Removed Kaiser_Status T2038 Requested → Received push buttons (row, session table, bulk, auth dialog) and the push results dialog. API `push-t2038-requested-to-received` still exists but is unused by the UI.
- **Update Caspio** restored as auth-only push: new `pushIlsMifAuthFieldsToCaspio` (`lib/ils-mif-caspio-authorize-push.ts`) + API `api/admin/ils-mif/push-auth-fields` (admin + 2FA, respects Caspio read-only guard). Writes only the T2038 auth number/start/end (field names: see `8b02c132` below); **never** CalAIM_Status / Kaiser_Status. Skips if Caspio already has a later auth end. Logged to Global Change Log.
- Button shows on master rows and in auth-details dialog when: Caspio checked, member matched, full MIF auth (number/start/end), and MIF auth end is after Caspio’s. Row stays listed with a reminder note until staff set the status in Caspio and click Refresh Caspio.

### MIF consolidator + monthly ILS return (commit `8b02c132`)
- **Update Caspio 404 fix** (`FieldNotFound`): the real `CalAIM_tbl_Members` fields are `Authorization_Number_T2038`, `Authorization_Start_Date_T2038`, `Authorization_End_Date_T2038` (the table also has `Next_Auth_*_T2038` and `Auth_Ext_*`, which are not touched). `resolveIlsMifCaspioAuthFieldNames(baseUrl, token)` reads `GET /tables/CalAIM_tbl_Members/fields` (cached 30 min): preferred names first, then a regex fallback that skips next/ext fields. If no auth-number field is found, dates are still pushed and the result carries `noteError`. Legacy payload/select names were corrected too.
- **Badges** (`lib/ils-mif-parse.ts`):
  - Pending in Caspio + MIF auth: “Pending → Authorized · MIF auth extends past Caspio” only when Caspio has auth dates (`ilsMifRowHasCaspioAuthDates`); otherwise just “Pending → Authorized” (e.g. Sylvia Thaxton).
  - New `ilsMifRowNeedsAuthExtensionUpdate`: Authorized in Caspio + MIF auth number + MIF end later than Caspio’s (or Caspio has no end). Shows “Authorized · MIF auth extends past Caspio”, or “Authorized · no auth dates in Caspio”. Included in `ilsMifNeedsStatusUpdate`, so these rows get Update Caspio.
- **Requested-only members hidden** from the consolidator (new `listedRows` memo feeding `totals` and `visibleRows`): a Caspio-matched member who is not Authorized, has no MIF auth number, and no MIF source data is not listed (e.g. Debra Lovett, Sandra Tyson, Evanda King, Laura Boragno). They show under T2038 Requested on the Kaiser Tracker.
- **Monthly ILS return** (`admin/tools/ils-mif-monthly-report/page.tsx`): the list, search, counts and Excel export use only members **Authorized in Caspio** (`reportRows`). Pending, not-in-Caspio, and other statuses are excluded; their RTF cells stay blank in the exported workbook. First card is now “On return list” with excluded counts. Caspio auth end lookup now checks `Authorization_End_Date_T2038` first.

### MIF consolidator Caspio update log (commit `3bb11894`)
- New card **“Caspio update log”** on the MIF consolidator (above “MIF audit log”), component `admin/tools/ils-mif-consolidator/components/CaspioUpdateLog.tsx`. Lists every Caspio member update made from the consolidator: date/time, member (links to Member 360, with MRN / Client_ID2), update type, before → after values, result (updated / skipped / failed), staff, MIF file. Search, result filter, CSV export, Refresh; reloads automatically after each Update Caspio click.
- New API `GET /api/admin/ils-mif/caspio-update-log?limit=` (any admin, no 2FA). Reads `global_change_log` where `action in [...]` (no composite index needed, sorted in memory) plus un-mirrored legacy rows from `ils_mif_audit_log`. Actions: `mif_auth_fields_pushed`, `mif_auth_fields_push_skipped`, `mif_auth_fields_push_failed`, and the old-tool `mif_pending_to_authorized_push`, `mif_t2038_requested_to_received_push`.
- `push-auth-fields` route now logs skipped and failed attempts too (with reason), and `details` on every entry: MIF values tried, CalAIM status, MIF file, and for updates the Caspio values **before** (`previousAuthorization*T2038`) and **after** (`newAuthorization*T2038`) plus `caspioPkId`.
- `pushIlsMifAuthFieldsToCaspio` selects the current Caspio auth number/start/end before writing and returns them as `previousAuthorization*T2038`. Entries logged before this change show only the new values.

### Family portal uploads — physician's report (commit `44d2f15b`)
- Report: a family member could not upload the LIC 602A Physician’s Report on the Pathway page (`src/app/pathway/page.tsx`).
- **Revision uploads after submit:** once an application is `Completed & Submitted` / `Approved`, every family upload button was disabled (`isUploadLockedByReadOnly`), even on cards staff marked **Needs revision** — the button looked faded with no explanation. New `isRequirementUploadLocked(formInfo)` keeps submitted apps locked except cards with an open revision request; used for the card upload buttons and the SNF residency-days input/save. Locked cards now show a short note explaining why.
- **File types:** all pathway file inputs have `accept=` (PDF, Word, JPG, PNG), so iPhones convert HEIC photos to JPEG on pick. Files with an empty/generic browser MIME type are accepted by extension, and the upload is sent with the correct `contentType`. HEIC files get a clear message with workarounds instead of `File type "" is not supported`.
- **Size limit raised 10 MB → 25 MB per file** (`PATHWAY_UPLOAD_MAX_MB`; Storage rules have no size cap). Over-limit files get a message with how to shrink them: black & white / 150–200 dpi scan, compress the PDF, or split into parts. Card hint text uses the constant.
- Storage/Firestore rules unchanged (owner writes already allowed).

### Caspio update log — compact rows (commit `44d2f15b`)
- `CaspioUpdateLog.tsx`: table replaced by one-line rows (date · member · first change line · result · staff) that expand on click to show member link + MRN/ID, update type, all before → after lines, summary, staff, MIF file. List height 280px. Result badge no longer wraps.
- `caspio-update-log` route: old-tool batch summaries like “Pushed 0 member(s) … - 1 failed” are now **failed** (or skipped if no failure) instead of updated. Batch rows show “Batch” as the member.

### Daily application Kaiser/CalAIM status check + manual step 3 (commit `2e65e9f9`)
- **Before:** Caspio → application status only flowed when it *changed* (nightly `syncCaspioMembersCacheIncremental` Firebase function 9pm ET → `/api/caspio/members-cache/sync` propagates only cache deltas; `caspioWebhook`; live cache listener on the open app page, which skips pre-push statuses). Apps already out of line with Caspio were never corrected.
- **Daily check:** `src/lib/application-caspio-status-check.ts` → `runDailyApplicationStatusCheck`: every application with `caspioSent` + Client_ID2 is compared to `caspio_members_cache` and `kaiserStatus`/`Kaiser_Status`, `caspioCalAIMStatus`/`CalAIM_Status` are updated where different (empty Caspio values never wipe; active `kaiserStatusManualLockUntilMs` respected). Sets `*SyncedFromCaspioAt` + `*SyncSource: 'daily_caspio_status_check'`, logs each change to the Global Change Log (`member_status` / `application_status_synced_from_caspio`, before → after), saves the run summary to `admin-settings/application-caspio-status-check`.
- Cron route `GET /api/cron/application-status-check` (Bearer `CRON_SECRET`, `?dryRun=1` supported). Scheduled as the last step of `.github/workflows/daily-updates.yml` (see below).
- **Check Caspio now:** `POST /api/admin/applications/caspio-status-check` `{ docPath }` (any admin): live Caspio lookup of `Kaiser_Status`/`CalAIM_Status` by Client_ID2, updates the app (ignores manual lock), sets `caspioStatusCheckedAt`, refreshes the members-cache doc, logs changes. Button under steps 3/4 on the application page (shown once pushed to Caspio) with “Last synced …”.
- **Step 3 dropdown** (`admin/applications/[applicationId]/page.tsx`): was blank when Caspio’s spelling differed (e.g. “T2038 received, doc collection” vs option “T2038 Received, doc collection”) or the status was a later one. Now matches case/punctuation-insensitively, lists “Before Caspio push” plus “All Kaiser statuses” (`KAISER_STATUS_PROGRESSION`), and shows any unlisted current value. After push: no “Required before Push” warnings, step counts as done when a status is set, note that manual app changes are reverted by the daily check unless also changed in Caspio. Step 4 shows a non-Authorized/Pending Caspio CalAIM_Status as text.

### Staff document access on the Pathway page (commit `2e65e9f9`)
- **Problem:** staff links on `src/app/pathway/page.tsx` relied on client-side `getDownloadURL`, which depends on Storage-rule role docs and was skipped for non-`Upload` cards, so staff often saw no link ("locked"). Family uploads store `downloadURL: null` (owners can't read their own uploads), so there was nothing to fall back to.
- **Fix:** `StaffDocumentLinks` lists every file on a card (`uploadedFiles[]`, else `filePath`) as a button. Clicking opens a tab and streams the file through new `POST /api/admin/documents/open-upload` `{ filePath }` (`requireAdminApiAuth`, only `user_uploads/` / `admin_uploads/` paths, no `..`, `Content-Disposition: inline`, `Cache-Control: private, no-store`). Falls back to the stored `downloadURL`. Works on submitted/locked apps too.
- **Families:** never shown a link — only "Document submitted - accessible by staff only". Storage rules already deny family reads of `user_uploads/**`.
- **Admin application page** (`admin/applications/[applicationId]/page.tsx`): files with a `filePath` but no `downloadURL` (browser `getDownloadURL` failed or the importer never saved a URL) showed "No file available to view (this item was marked complete without an upload)" even though a file name existed. Now they show green and open through the same `open-upload` route into the preview dialog (`openStoredFileViaServer`). A 404 shows "File is not in storage" — only the name was saved, the upload never finished. Entries with a name but no `filePath` say that instead of "marked complete without an upload". The route also allows `documents/` (staff-created `admin_app_*` applications store files under `documents/applications/{id}/`).
- Residual (resolved 2026-10-08 for new uploads): staff uploads no longer save a tokened `downloadURL`; legacy docs can be cleaned with `clear-upload-download-urls`.

### Daily updates: Kaiser notes + status cache, one workflow, admin page (commits `2e65e9f9`, `e22284d3`, `f3d1ad5f`)
- `/api/cron/kaiser-morning-notes-sync` existed (Kaiser members cache sync + latest Caspio notes per Kaiser member) but **nothing scheduled it**; `kaiser-midnight-preload` is also unscheduled. The DataPage Tools page claimed a nightly Kaiser preload ran — corrected.
- The notes route is now **batched** (`offset`/`limit`, default 150, returns `nextOffset`) because App Hosting requests stop at 300s; the members sync runs only on the first batch. Progress is accumulated in `daily_update_runs/kaiser-cache-refresh.currentRun` and the final batch records the run.
- **Workflow:** `.github/workflows/daily-updates.yml` (replaces `application-status-check.yml`), `30 11 * * *` UTC (~4:30am PT): loops the Kaiser cache refresh until `nextOffset` is null, then runs the application status check (runs even if the refresh failed). Needs repo secrets `APP_BASE_URL`, `CRON_SECRET` + `jq` (preinstalled on ubuntu runners).
- **Registry:** `src/lib/daily-updates.ts` → `DAILY_UPDATE_JOBS` (every scheduled job: name, schedule, GitHub Actions vs Firebase scheduler, what it does, endpoint, run-now allowed) + `recordDailyUpdateRun(adminDb, jobId, run)` → `daily_update_runs/{jobId}` (`lastRun`, `lastSuccessAt`/`lastFailureAt`) + `history` subcollection. Recorded by: Kaiser cache refresh, application status check, social-worker cache sync. Members cache last run is read from `admin-settings/caspio-members-sync`.
- **Page:** `/admin/super-admin-tools/daily-updates` (Super Admin menu → "Daily Updates (Scheduled Jobs)"; DataPage Tools shows a link to super admins only). Shows schedule, runner, description, last run result/summary; **Run now** for the cache/status jobs (batched jobs loop on the page with progress). Email reminder jobs are list-only. API: `GET/POST /api/admin/daily-updates` (super admin only; POST calls the job handlers in-process with `CRON_SECRET`).
- When adding a new scheduled job, add it to `DAILY_UPDATE_JOBS` and call `recordDailyUpdateRun` from its route.

### LIC 602A blank form link (commit `893cb919`)
- Families couldn't download the 602 from the Pathway page: the CDSS URL `cdss.ca.gov/cdssweb/entres/forms/english/lic602a.pdf` now redirects to a 404 (CDSS moved its forms).
- New shared constant `LIC_602A_FORM_URL` in `src/lib/form-links.ts` (Connections-hosted Squarespace copy of LIC 602A Medical Assessment) used by the Pathway page, admin application page, CS summary review page and admin create-application page. `resolveFormHref()` swaps the dead CDSS URL on older saved form entries; used on the Pathway "Download/Print Blank Form" button.

### Kaiser authorization request — South address fix, ILS in To, regional provider portal (commit `494dbc27`)
- **South intake address was misspelled.** Commit `596bb825` (Jul 8 2026) changed it to `RegCareCoorCaseMgmt@kp.org`; the correct address (confirmed by Jason, matches Kaiser's PDFs) is `RegCareCoordCaseMgmt@kp.org`. Every Kaiser South auth request / ISP cover sheet sent since then went to the wrong address (bounces go to `noreply@carehomefinders.com`, so nobody saw them). Fixed in `send-intake` route, `kaiser-isp-cover-sheet/send` route, `PrintableKaiserReferralForm.tsx`, `forms/kaiser-referral/printable/page.tsx`. Kaiser referral email log page still maps the misspelled address to Kaiser South so the affected sends can be found and resent.
- **To line:** now Kaiser regional intake **and** `kpreferrals@ilshealth.com` (moved from CC), so staff see both in To. CC: jason, deydry, sending staff. Same in the ISP cover sheet send. Send dialog lists "Kaiser North/South intake: … · portal link" and "ILS: kpreferrals@ilshealth.com"; success alert names both.
- Originally: the auth request email didn't say which Kaiser provider portal it went to; nothing named or linked the region's portal.
- `src/lib/kaiser-region.ts`: `KAISER_NORTH_PROVIDER_PORTAL_URL` / `KAISER_SOUTH_PROVIDER_PORTAL_URL` (KP community-provider portals) + `getKaiserProviderPortal(region)` → `{ label: 'NCAL - Provider Portal' | 'SCal Provider Portal', url }`.
- `send-intake` route: "Kaiser provider portal" link added to the Kaiser email and the staff test email; also in the Caspio client note. `kaiser-isp-cover-sheet/send`: same link in its email.
- `PrintableKaiserReferralForm.tsx`: provider portal shown under To in the routing panel and send dialog, in the email preview text, and the page-1 / page-15 portal tables are now real links.
- **Follow-up:** resend Kaiser South referrals sent Jul 8 – Oct 2026 — tool added 2026-10-06 (see “Resend misdirected Kaiser South referrals”).

### ISP Workflow — false “SW does not have portal access” (commit `61cd234f`)
- La Tonya Buchanan showed Access granted in SW User Management (`tonyat25@yahoo.com`, SW_ID 383) but ISP Workflow said she had no portal access.
- Cause: portal check used `socialWorkers.where(email).limit(1)` and took the first doc’s `isActive`. Duplicate UID-keyed docs (some inactive) could win over the active email-keyed doc that SW User Management uses.
- Fix: `isSocialWorkerPortalActive()` prefers `socialWorkers/{email}`, then any active email/SW_ID match. New `GET /api/admin/sw-portal/check-access`; ISP confirm/invite and prefill resolve use it. Error text now includes the email checked.

### MIF consolidator — CalAIM Pending clarity + viewing banner (commit `a59bd8af`)
- **Judy Skov-type case:** “CalAIM Status Pending” means Caspio `CalAIM_Status` is still Pending — it is not the authorize queue. When MIF auth end does not extend past Caspio, the member is correctly **not** under Caspio updates needed; badge/note now say “Pending · auth already in Caspio (set CalAIM Authorized)” and explain Refresh Caspio after flipping status. A brand-new auth only queues Pending→Authorized when a MIF has a later end date than Caspio.
- **Viewing banner:** above the member table, a indigo “Viewing category” strip shows which category card is active (name + count) and a short plain-language description of what that list includes.

### SW ISP med-list upload (commit `abc4dbac`)
- Social workers could not upload medication lists on the ISP/ALFT form: client uploads to `admin_uploads/alft-med-lists/{memberId}/` depend on Storage rules that allow the assigned SW, but those rules were never successfully deployed (`firebase login --reauth` still required), so uploads fail with `storage/unauthorized`.
- Fix: `POST /api/alft/med-list-upload` (multipart `memberId` + `file`) verifies the caller is the assigned SW (email / uid / SW_ID claim) or an admin, then writes the file with Admin Storage + download token and merges `medListAttachment` onto `alft_assignments/{memberId}`. `AlftMedListUpload` now uses this API instead of client `uploadBytesResumable`.
- Storage rules comment/null-safe email check updated for a future deploy; App Hosting deploy alone is enough for SW uploads now.

### Create Application — no MIF-list confirm (commit `2118381c`)
- Skeleton create no longer asks “appears on the latest consolidated MIF master list… Create anyway?” Being on the MIF list is expected for new apps (member often not in Caspio yet). Still blocks declined / already-in-Applications; still confirms when already in Caspio. MIF lookup remains so form fields can be prioritized from the master.

### Open follow-ups
- After deploy: run the `Daily Updates` workflow once via workflow_dispatch (or Run now on the page) and check timings; lower `limit` if batches near 300s.
- Browser-test: dialogs, `/admin` deep link from a fresh tab (session restore), Member 360, Global Change Log, RN date, MIF Update Caspio.
- Run the misdirected Kaiser South resend after deploy and review the Sep 18–23 cover sheet list.
- Split remaining large pages incrementally.
- Full `npx tsc --noEmit -p tsconfig.json` is clean as of 2026-10-08 — keep it at 0 (builds still set `ignoreBuildErrors`).

---

## Overall goal

**Connect CalAIM** is Connections Care Home Consultants’ operations portal for CalAIM Community Supports (Assisted Transitions — Health Net and Kaiser).

It lets members/families apply and track documents, while staff run day-to-day work in a large admin portal: applications, ALFT/ISP clinical workflow, Caspio member sync, ILS packaging, SW visits/claims, RCFE tools, and related reporting.

**Stack:** Next.js 15 + React/TypeScript/Tailwind · Firebase Auth / Firestore / Storage / Functions (Node 22) · Caspio (system of record for members) · Google Drive migration tooling · Resend email.

**Firebase project:** `studio-2881432245-f1d94` (see also production host `connectcalaim.com`).

---

## Features successfully implemented

### Member / family portal
- Signup/login, application pathway, document uploads, eligibility / CS summary / waivers flows
- Intro emails and claim of admin-started applications

### Admin portal (role-gated)
- Applications list/detail/create, intake processing, missing docs, standalone uploads
- Staff management with designations (Kaiser / Health Net / claims / ILS / full tools / Kaiser assignment manager)
- Daily tasks, action items, staff notifications, maps/stats, email logs, desktop presence
- Kaiser Tracker, Not Interested log, referral generator, cover sheet, H2022 Status / Claim Checker, Authorization Tracker
- RCFE tools, ILS MIF consolidator / monthly RTF, ERA parser, SW visits & claims management

### ALFT / ISP clinical workflow (actively used)
- Assign SW → SW digital form/submit → staff pre-RN review → RN signatures → Kaiser manager final → send/package to ILS
- Admin: ALFT Detail Tracker, assignment, documents, view/sign
- ISP Tools: Workflow, SW Assignments, Tracker (incl. **Sent to ILS**), Activity Log, Download Archive
- **Queue exit rule:** leave admin review only when there is a **Sent to ILS date** — either ILS package / cover-sheet send **or** manual checkmark **plus** date. Download alone does **not** clear the queue (`src/lib/alft-workflow-status.ts`)
- Downloads use **live edits** with confirm-then-download; silent PDF via iframe `dummy-preview?silent=1`
- Download filenames use 12-hour timestamps without seconds (e.g. `10-59 PM`)
- Back-to-top on long admin pages

### ILS package
- ILS Package Checklist → email package; marks Sent to ILS (`alft_cover_sheet_packages`)
- Veronica-style ILS Package Review portal with limited nav (`isIlsStaff` / `canAccessIlsPackagePortal`)

### Caspio integration
- OAuth2 client-credentials; member sync / cache (`caspio_members_cache`); webhooks; field mapping / test tools; push from applications; Kaiser status wiring

### Google Drive
- Service-account Functions for scan/migrate/match; admin migrate-drive UI  
- **Note:** full 800+ folder migration still treated as incomplete / incremental-test territory

### Auth & sessions
- Firebase Auth; admins via hardcoded emails + `roles_admin` / `roles_super_admin`
- Separate SW portal session isolation; 2FA Functions; app-access via `system_settings`
### Form separator
- UI exists but still largely **mock/beta** page separation — do not treat as production PDF splitting

### Smoke check (2026-09-17)
- `npm run test:smoke` — pass  
- ALFT audience / Sent-to-ILS date logic (6 cases) — pass  
- Key routes on `:3000` — **200**; unauth `/api/alft/download-log` — **401** (expected)

---

## Firestore schema (collections)

**Deployed rules:** root `firestore.rules` (via `firebase.json`).  
**Do not deploy** the divergent copy at `src/firestore.rules` unless intentionally reconciled.

### Core
| Collection | Purpose |
|---|---|
| `applications` | Admin-created / shared application records |
| `users` | Profiles; flags like `isIlsStaff`, `isKaiserAssignmentManager`, signing profile |
| `users/{uid}/applications/{id}` | Member-owned applications (dual storage with root) |
| `users/{uid}/staffTrackers/{id}` | Per-app staff tracker state |
| `users/{uid}/admin_settings/{id}` | Per-user admin drafts/settings |
| `roles_admin` / `roles_super_admin` | Role grants (doc id = uid or email) |
| `socialWorkers` / `syncedSocialWorkers` | SW profiles / Caspio-synced SW data |
| `caspio_members_cache` | Denormalized Caspio members |
| `admin-settings` | Shared admin config (e.g. Caspio field maps, `sw-isp-tools`) |
| `system_settings` | Global config (`app_access`, `ils_member_access`, notifications, etc.) |

### ALFT / ISP
| Collection | Purpose |
|---|---|
| `standalone_upload_submissions` | **Primary** ALFT/ISP intake + workflow record (`toolCode: 'ALFT'`, `alftForm`, `workflowStatus`, Sent-to-ILS fields, manager review blocks, files) |
| `alft_assignments` | Member → SW assignment + routing mirrors (key often `memberId`) |
| `alft_signature_requests` | RN/MSW signature sessions |
| `alft_cover_sheet_packages` | ILS package checklist / send artifacts |
| `alft_isp_download_logs` / `kaiser_isp_cover_sheet_download_logs` | Download archives |

**High-signal Sent-to-ILS fields on uploads:** `sentToIls`, `sentToIlsAtIso` / `sentToIlsAt` / `sentToIlsMarkedAt`, `coverSheetPackageSentAt` / `coverSheetPackageSentAtIso`.

### ILS MIF / Kaiser intake
`ils_mif_master_members`, `ils_mif_consolidation_runs` (+ `members`, `removed`), `ils_mif_declined_members`, `ils_mif_northern_decline_batches`, `ils_mif_removed_members`, `ils_mif_audit_log`, `ils_mif_uploaded_files` (+ `members`), `ils_mif_companion_sheets`, `ils_mif_skeleton_creates`, `ils_mif_create_app_excluded`, `ils_spreadsheet_upload_logs`, `ils_change_log`, `ils_member_comments`, `ils_service_delivery_decision_logs`, `ils_weekly_tracker_snapshots`, `kaiser_not_interested_members`, …

### SW visits / claims / RCFE
`sw_visit_records`, `sw-claims`, `sw_claim_events`, overrides/signoffs/monthly rollups, `rcfe_*`, `admin_tool_state`, …

### Notes / tasks / notifications / auth / other
`client_notes`, `memberNotes`, `memberTasks`, `staff_notifications`, `loginLogs`, `activeSessions`, `2fa-*`, `desktop_presence`, `emailLogs`, `chat_conversations` (+ `messages`), `eligibilityChecks` / `eligibilityVerifications`, ERA cache, Caspio note/API usage logs, …

Fuller catalog: **`ARCHITECTURE.md` §5**.

---

## Firestore security rules (summary)

**Model:** default deny (`match /{document=**}` → false), then explicit allows.

| Area | Access |
|---|---|
| **Admin** | Signed-in + email in hardcoded set **or** doc in `roles_admin` / `roles_super_admin` |
| **`users` / nested apps** | Owner or admin |
| **Root `applications`** | Admin CRUD; collectionGroup read/list admin |
| **`standalone_upload_submissions`** | Admin read/update/delete; any signed-in **create** |
| **`alft_assignments`** | Admin full; SW get/list/update if `assignedSwEmail` (lowercased) or `assignedSwUid` matches |
| **`admin-settings`** | Admin R/W; SW can read doc `sw-isp-tools` |
| **`staff_notifications` / `loginLogs` / `activeSessions`** | Scoped self + admin |
| **`sw-claims`** | SW create/read own; update/delete limited to hardcoded super email in rules |
| **`chat_conversations` (+ messages)** | Admin or participants |
| **ILS MIF family / spreadsheet logs** | Many rules allow **any signed-in** read/write (broad) |
| **`emailLogs`** | Any signed-in **read**; create false; admin update/delete |
| **`socialWorkers`** | Effectively open to any authenticated user (write allowed) |
| **`test_writes`** | Any signed-in |

**Implications**
- Much sensitive write traffic goes through **Admin SDK API routes** (bypasses client rules) — fine for server paths, but client-side rules gaps still matter if the SDK is used from the browser.
- ILS staff limited portal is enforced mainly by **API + admin layout**, not by dedicated Firestore role docs on package collections.
- Keep root `firestore.rules` as the source of truth for deploys.

---

## Suggestions for tomorrow’s session (system health)

Tomorrow’s chat is framed as **system health**. Suggested focus order:

1. **Production vs local parity** — Confirm App Hosting / Functions deploy status, env secrets (Caspio, Resend, Drive, cron secrets), and that production is on the commits above for ALFT/ISP download + Sent-to-ILS behavior.
2. **ALFT/ISP regression pass (manual)** — Ready-to-send packet: edit → confirm → download (live answers, not stale archive); assert admin queue still shows until package send **or** manual ILS checkmark+date.
3. **Silent PDF path** — Spot-check `dummy-preview?silent=1` / iframe download; auth bypass in admin layout is easy to break during refactors.
4. **ILS Package Review (Veronica)** — Limited nav + decision/write path for `isIlsStaff` users.
5. **Firestore rules hygiene** — Decide whether to tighten MIF / `socialWorkers` / `emailLogs` to admin-only if those collections are still client-written; reconcile or delete stale `src/firestore.rules`.
6. **Auth / session health** — Staff login after password reset, portal isolation (admin vs SW vs ILS), app-access `system_settings`.
7. **Caspio sync health** — Cache freshness, webhook noise, CIN/MRN matching edge cases (leading zeros / `appDocsMatched: 0` style failures).
8. **Error & email surface** — Spot-check `emailLogs`, failed notifications, cron endpoints (`ils-weekly-list`, H2022 renewal-style jobs) with secrets present.
9. **Drive migration** — Only if needed: limited-folder scan before any large sync; don’t assume full 800+ migration is production-ready.
10. **Docs to open first in the new chat** — This file, then `ARCHITECTURE.md` §5–14, `RUNBOOK.md`, and recent `git log` on `main`. Prefer those over stale `.cursorrules` “pending” bullets where they disagree.

### Quick commands
```bash
npm run dev
npm run test:smoke
# Key pages: /admin/alft-tracker?managerActions=1
#            /admin/tools/isp-workflow
#            /admin/tools/isp-tracker
#            /admin/tools/alft-cover-sheet-package
#            /admin/ils-package-review
```

### Explicit non-goals unless requested
- Form separator production PDF pipeline  
- Committing/pushing without an explicit ask (“commit and push”)  
- MIF consolidator pushing CalAIM_Status / Kaiser_Status to Caspio (staff do this manually)  
- Drive full-fleet migration in one shot
