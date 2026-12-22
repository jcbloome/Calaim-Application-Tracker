'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { EXACT_ALFT_PAGES } from '@/components/alft/ExactAlftQuestionnaire';
import { AlftMedListUpload, type AlftMedListAttachment } from '@/components/alft/AlftMedListUpload';
import { AlftCommentaryEditor } from '@/components/alft/AlftCommentaryEditor';
import { Button } from '@/components/ui/button';
import type { IspLayoutMode } from '@/lib/isp-layout-mode';
import { normalizeAlftFieldCapitalization, alftOptionValueMatches, canonicalizeAlftCodedAnswer } from '@/lib/alft-proper-case';
import {
  ALFT_DATE_FIELD_IDS,
  formatAlftElectronicSignedAt,
  isAlftMmDdYyyy,
  normalizeAlftDateInputOnBlur,
  toAlftMmDdYyyy,
} from '@/lib/alft-dates';
import {
  ALFT_ALWAYS_REQUIRED_FIELD_IDS,
  ALFT_PAGE_MOVED_FIELD_IDS,
  ALFT_PAGE_MOVED_FIELDS,
  applyAlftDiabetesFollowupGate,
  isAlftCognitiveFollowupLocked,
  isAlftConditionallyRequiredField,
  isAlftQuestionVisible,
} from '@/lib/alft-form-rules';
import { isIspAlftLockedField } from '@/lib/isp-alft-field-rules';
import { formatDate } from '@/lib/format-date';
import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { ALFT_PAGE_LAYOUT, selectAlftQuestionsForLayout } from '@/lib/alft/alft-page-layout';
import { ALFT_TIER_OPTIONS, ALFT_COMMENTARY_STAFF_HELPER, isAlftTierOption } from '@/lib/alft-tier-recommendation';
import {
  DEFAULT_ALFT_RN_LICENSE_NUMBER,
  isDefaultAlftRnName,
  resolveAlftRnLicenseNumber,
} from '@/lib/alft-rn-defaults';

type AnswerValue = string | string[];
type AnswerMap = Record<string, AnswerValue>;
type Question = {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'radio' | 'select' | 'checkboxGroup';
  rows?: number;
  placeholder?: string;
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
};
type SourcePage = { id: string; title: string; questions: Question[] };

const SOURCE = EXACT_ALFT_PAGES as SourcePage[];
const MOVED_TEXT_FIELDS = ALFT_PAGE_MOVED_FIELDS;
const MOVED_TEXT_FIELD_IDS = ALFT_PAGE_MOVED_FIELD_IDS;
const ALWAYS_REQUIRED_SET = new Set<string>(ALFT_ALWAYS_REQUIRED_FIELD_IDS);
const isQuestionRequired = (q: Question, answers?: Record<string, unknown> | null) =>
  Boolean(q.required) || ALWAYS_REQUIRED_SET.has(q.id) || isAlftConditionallyRequiredField(q.id, answers);
const QUESTION_BY_ID: Record<string, Question> = SOURCE.reduce<Record<string, Question>>((acc, page) => {
  page.questions.forEach((q) => {
    acc[q.id] = q;
  });
  return acc;
}, {});
const PAGE_LAYOUT = ALFT_PAGE_LAYOUT;

const asText = (v: AnswerValue | undefined) => (Array.isArray(v) ? v.join(', ') : String(v || ''));
const isLongText = (q: Question) => q.type === 'textarea' || q.label.toLowerCase().includes('notes') || q.label.toLowerCase().includes('summary');
const formatElectronicTimestamp = (raw: unknown) => formatAlftElectronicSignedAt(raw);

const toMmDdYyyyToday = () => {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}-${dd}-${d.getFullYear()}`;
};

/** Build a noon-local ISO timestamp from an ALFT mm-dd-yyyy (or similar) date. */
const signedAtIsoFromAlftDate = (raw: unknown): string => {
  const normalized = toAlftMmDdYyyy(raw);
  const m = normalized.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return new Date().toISOString();
  const isoLocal = `${m[3]}-${m[1]}-${m[2]}T12:00:00`;
  const ms = Date.parse(isoLocal);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString();
};

const isAdminOverrideOn = (value: unknown) => {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase();
  return raw === 'yes' || raw === 'true' || raw === '1';
};

/** Show date fields as typed; only auto-format complete ISO/other stored values for display. */
const displayDateFieldValue = (value: AnswerValue | undefined) => {
  const raw = String(value ?? '');
  if (!raw.trim()) return '';
  // Partial / user-typed MM-DD-YYYY (or with slashes) — never re-pad while editing.
  if (/^\d{1,2}([\/\-]\d{0,2}([\/\-]\d{0,4})?)?$/.test(raw.trim())) {
    return raw;
  }
  const normalized = toAlftMmDdYyyy(raw);
  return isAlftMmDdYyyy(normalized) ? normalized : raw;
};

const displayAnswerValue = (id: string, value: AnswerValue | undefined) => {
  if (ALFT_DATE_FIELD_IDS.has(id)) return displayDateFieldValue(value);
  return String(value || '');
};
const formatLabel = (label: string) => {
  const raw = String(label || '').trim();
  const qMatch = raw.match(/^Q(\d+)\s*:?\s*(.+)$/i);
  if (qMatch) return `${qMatch[1]}. ${qMatch[2]}`;
  const nMatch = raw.match(/^(\d+)\.\s*(.+)$/);
  if (nMatch) return `${nMatch[1]}. ${nMatch[2]}`;
  return raw || label;
};

function getRenderedQuestionsForPage(layoutNumber: number, baseQuestions: Question[]): Question[] {
  const pageMoves = MOVED_TEXT_FIELDS.filter((item) => item.targetPage === layoutNumber);
  const nextQuestions = baseQuestions.filter((q) => !MOVED_TEXT_FIELD_IDS.has(q.id));
  if (!pageMoves.length) return nextQuestions;

  const rendered: Question[] = [];
  const movedInserted = new Set<string>();

  nextQuestions.forEach((q) => {
    rendered.push(q);
    pageMoves
      .filter((move) => move.afterQuestionId === q.id)
      .forEach((move) => {
        const sourceQuestion = QUESTION_BY_ID[move.questionId];
        if (!sourceQuestion) return;
        rendered.push({ ...sourceQuestion, label: move.label });
        movedInserted.add(move.questionId);
      });
  });

  pageMoves.forEach((move) => {
    if (movedInserted.has(move.questionId)) return;
    const sourceQuestion = QUESTION_BY_ID[move.questionId];
    if (!sourceQuestion) return;
    rendered.push({ ...sourceQuestion, label: move.label });
  });

  return rendered;
}

const normalizeDisplayMemberName = (raw: string) => {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.includes(',')) {
    const [ln, fn] = value.split(',', 2).map((part) => String(part || '').replace(/\s+\d+$/, '').trim());
    const combined = `${fn || ''} ${ln || ''}`.trim();
    return combined || value.replace(/\s+\d+$/, '').trim();
  }
  return value.replace(/\s+\d+$/, '').trim();
};

const CASPIO_HIGHLIGHT =
  'border-green-400 bg-green-50 text-green-950 ring-1 ring-green-200';
const DEFAULT_FIELD = 'border-zinc-300 bg-white';
const LOCKED_FIELD = 'border-zinc-200 bg-zinc-100 text-zinc-600 cursor-not-allowed';

export function SwStyleAlftEditor({
  answers,
  onChange,
  memberName,
  memberMrn,
  readOnly = false,
  sectionClassName = '',
  highlightedFieldIds,
  disabledFieldIds,
  layoutMode = 'desktop',
  memberId,
  medListAttachment = null,
  onMedListAttachmentChange,
  /** Hide mid-form signature name inputs — SW signs only at the final submit panel. */
  omitSignatureInputs = false,
  /** Show signature fields as read-only electronic notice. */
  signatureReadOnly = false,
  /** Admin can mark MSW/RN as already electronically signed (e.g. uploaded completed ISP). */
  allowAdminSignatureOverride = false,
}: {
  answers: AnswerMap;
  onChange: (id: string, value: AnswerValue) => void;
  memberName?: string;
  memberMrn?: string;
  readOnly?: boolean;
  sectionClassName?: string;
  /** Field IDs filled from member data — rendered with green highlight. */
  highlightedFieldIds?: ReadonlySet<string> | string[];
  /** Field IDs that cannot be edited (e.g. ISP mailing + financial sections). */
  disabledFieldIds?: ReadonlySet<string> | string[];
  /** Mobile mode: one page at a time, larger touch targets, single column. */
  layoutMode?: IspLayoutMode;
  memberId?: string;
  medListAttachment?: AlftMedListAttachment | null;
  onMedListAttachmentChange?: (next: AlftMedListAttachment | null) => void;
  omitSignatureInputs?: boolean;
  signatureReadOnly?: boolean;
  allowAdminSignatureOverride?: boolean;
}) {
  const isMobile = layoutMode === 'mobile';
  const [mobilePage, setMobilePage] = useState(1);

  useEffect(() => {
    if (!isMobile) return;
    setMobilePage(1);
  }, [isMobile]);

  // Always stamp Leslie Lopez's license when she is the RN print name.
  useEffect(() => {
    if (readOnly) return;
    const rnName = String(answers.p14_rn_print_name || '');
    if (!isDefaultAlftRnName(rnName)) return;
    if (String(answers.p14_license_number || '').trim() === DEFAULT_ALFT_RN_LICENSE_NUMBER) return;
    onChange('p14_license_number', DEFAULT_ALFT_RN_LICENSE_NUMBER);
  }, [answers.p14_rn_print_name, answers.p14_license_number, onChange, readOnly]);

  const rnSignatureDate =
    String(answers.p14_rn_date || '').trim() || formatDate(answers.p14_rn_signed_at).replace(/\//g, '-');

  const highlightSet = (() => {
    if (!highlightedFieldIds) return null;
    if (highlightedFieldIds instanceof Set) return highlightedFieldIds;
    return new Set(highlightedFieldIds);
  })();
  const disabledSet = (() => {
    if (!disabledFieldIds) return null;
    if (disabledFieldIds instanceof Set) return disabledFieldIds;
    return new Set(disabledFieldIds);
  })();

  const effectiveDisabledSet = (() => {
    return new Set<string>(disabledSet ? Array.from(disabledSet) : []);
  })();

  const isPurposeFilled = Boolean(normalizeIspAssessmentPurpose(answers.p1_purpose));
  const isHighlighted = (id: string) => Boolean(highlightSet?.has(id));
  const isFieldDisabled = (id: string) => {
    // Purpose must stay editable when blank/invalid so staff can set Initial / Change of Condition / Review.
    if (id === 'p1_purpose' && !isPurposeFilled) return Boolean(readOnly);
    return (
      readOnly || Boolean(effectiveDisabledSet.has(id)) || isAlftCognitiveFollowupLocked(id, answers)
    );
  };
  const textSize = isMobile ? 'text-[15px]' : 'text-[12px]';
  const labelSize = isMobile ? 'text-[15px]' : 'text-[12px]';
  const controlSize = isMobile ? 'h-5 w-5' : 'h-3.5 w-3.5';
  const inputHeight = isMobile ? 'h-11' : 'h-8';
  const fieldClass = (id: string, extra = '') => {
    const lockedIsp = isIspAlftLockedField(id);
    const locked = Boolean(effectiveDisabledSet.has(id));
    const tone = lockedIsp
      ? LOCKED_FIELD
      : locked && id === 'p1_purpose'
        ? CASPIO_HIGHLIGHT
        : locked
          ? LOCKED_FIELD
          : isHighlighted(id)
            ? CASPIO_HIGHLIGHT
            : DEFAULT_FIELD;
    return `mt-1 w-full rounded px-2.5 ${textSize} ${tone} ${extra}`.trim();
  };

  const onSafeChange = (id: string, value: AnswerValue) => {
    if (isFieldDisabled(id)) return;
    if (id === 'p1_purpose') {
      const purpose = normalizeIspAssessmentPurpose(value);
      onChange(id, purpose || String(value || ''));
      return;
    }
    if (id === 'p3_memory_diagnosis') {
      onChange(id, value);
      return;
    }
    if (id === 'p7_conditions') {
      onChange(id, value);
      const gated = applyAlftDiabetesFollowupGate<AnswerMap>({ ...answers, [id]: value });
      const nextSelfAdmin = gated.p8_diabetes_self_administer;
      if (answers.p8_diabetes_self_administer !== nextSelfAdmin) {
        onChange('p8_diabetes_self_administer', (nextSelfAdmin ?? '') as AnswerValue);
      }
      return;
    }
    if (id === 'p14_rn_print_name') {
      onChange(id, value);
      const license = resolveAlftRnLicenseNumber(value, answers.p14_license_number);
      if (isDefaultAlftRnName(value) && String(answers.p14_license_number || '').trim() !== license) {
        onChange('p14_license_number', license);
      }
      return;
    }
    if ((id === 'p2_current_type' || id === 'p2_assessment_site') && typeof value === 'string') {
      onChange(id, canonicalizeAlftCodedAnswer(id, value) || value);
      return;
    }
    if (
      (id === 'p2_current_state' || id === 'p2_home_state' || id === 'p2_mail_state') &&
      typeof value === 'string' &&
      /^[A-Za-z]{0,2}$/.test(value.trim())
    ) {
      onChange(id, value.trim().toUpperCase());
      return;
    }
    onChange(id, value);
  };

  const onSafeBlurText = (id: string, value: string) => {
    if (isFieldDisabled(id)) return;
    let next = value;
    if (ALFT_DATE_FIELD_IDS.has(id)) {
      next = normalizeAlftDateInputOnBlur(value);
    }
    next = normalizeAlftFieldCapitalization(id, next);
    if (next !== value) onChange(id, next);
  };

  const pagesToRender = isMobile
    ? PAGE_LAYOUT.filter((layout) => layout.number === mobilePage)
    : PAGE_LAYOUT;

  return (
    <div className={isMobile ? 'space-y-4 pb-24' : 'space-y-5'}>
      {isMobile ? (
        <div className="sticky top-0 z-20 -mx-1 rounded-md border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur">
          <div className="mb-2 flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 px-3"
              disabled={mobilePage <= 1}
              onClick={() => setMobilePage((page) => Math.max(1, page - 1))}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Prev
            </Button>
            <div className="text-center text-sm font-semibold text-slate-800">
              Page {mobilePage} of {PAGE_LAYOUT.length}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 px-3"
              disabled={mobilePage >= PAGE_LAYOUT.length}
              onClick={() => setMobilePage((page) => Math.min(PAGE_LAYOUT.length, page + 1))}
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
          <select
            value={mobilePage}
            onChange={(e) => setMobilePage(Number(e.target.value) || 1)}
            className="h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
            aria-label="Jump to ISP page"
          >
            {PAGE_LAYOUT.map((layout) => (
              <option key={layout.number} value={layout.number}>
                {layout.number}. {layout.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {pagesToRender.map((layout) => {
        const source = SOURCE.find((p) => p.id === layout.sourceId);
        const questions = selectAlftQuestionsForLayout(source?.questions || [], layout);
        const renderedQuestions = getRenderedQuestionsForPage(layout.number, questions);
        return (
          <section
            key={layout.number}
            className={`rounded border border-zinc-300 bg-white ${isMobile ? 'p-3' : 'p-4'} ${sectionClassName}`.trim()}
            style={sectionClassName.includes('alft-page') ? { height: 'auto', maxHeight: 'none', overflow: 'visible' } : undefined}
          >
            <div className={`mb-3 border-b border-zinc-300 ${isMobile ? 'pb-3' : 'pb-2'}`}>
              {!isMobile ? (
                <div className="flex flex-col items-center gap-1">
                  <img src="/ils-logo.png" alt="Independent Living Systems" className="h-[36px] w-auto object-contain" loading="eager" />
                  <div className="text-center text-[14px] font-semibold tracking-wide">ALF TRANSITION ASSESSMENT</div>
                </div>
              ) : (
                <div className="text-center text-base font-semibold tracking-wide">ALF TRANSITION ASSESSMENT</div>
              )}
              <div className={`mt-1.5 flex items-center justify-between text-zinc-700 ${textSize}`}>
                <span>{normalizeDisplayMemberName(memberName || '') || 'Member'} {memberMrn ? `• MRN: ${memberMrn}` : ''}</span>
                {!isMobile ? <span>Page {layout.number} of {PAGE_LAYOUT.length}</span> : null}
              </div>
              <div className={`mt-1 font-semibold uppercase tracking-wide ${isMobile ? 'text-sm' : 'text-[12px]'}`}>
                {layout.title}
              </div>
            </div>

            <div
              className={`grid grid-cols-1 ${textSize} ${
                isMobile ? 'gap-3' : renderedQuestions.length <= 14 ? 'gap-3.5 md:grid-cols-2' : 'gap-2 md:grid-cols-2'
              }`}
            >
              {renderedQuestions.filter((q) => isAlftQuestionVisible(q.id, answers)).map((q) => (
                <div
                  key={q.id}
                  id={`alft-field-${q.id}`}
                  className={`rounded-sm border ${
                    isMobile ? 'px-3 py-3' : renderedQuestions.length <= 14 ? 'px-2.5 py-3' : 'px-2.5 py-1.5'
                  } ${
                    isQuestionRequired(q, answers) &&
                    !isIspAlftLockedField(q.id) &&
                    !isAlftCognitiveFollowupLocked(q.id, answers) &&
                    !isFieldDisabled(q.id) &&
                    !String(answers[q.id] || '').trim()
                      ? 'border-amber-400 bg-amber-50/60'
                      : isHighlighted(q.id)
                        ? 'border-green-400 bg-green-50/70'
                        : 'border-zinc-300'
                  } ${!isMobile && isLongText(q) ? 'md:col-span-2 print:break-inside-auto' : 'print:break-inside-avoid'}`}
                >
                  <div className={`${labelSize} font-semibold leading-snug`}>
                    {formatLabel(q.label)}
                    {isQuestionRequired(q, answers) && !isIspAlftLockedField(q.id) && !isAlftCognitiveFollowupLocked(q.id, answers) ? (
                      <span className="ml-1 font-semibold text-red-600" title="Required">
                        *
                      </span>
                    ) : null}
                    {isIspAlftLockedField(q.id) ? (
                      <span className="ml-1 font-normal text-zinc-500">(N/A — not required for ISP)</span>
                    ) : null}
                    {q.id === 'p1_purpose' &&
                    disabledSet?.has(q.id) &&
                    isPurposeFilled &&
                    isFieldDisabled(q.id) ? (
                      <span className="ml-1 font-normal text-zinc-500">(from ISP workflow setup)</span>
                    ) : null}
                    {isAlftCognitiveFollowupLocked(q.id, answers) ? (
                      <span className="ml-1 font-normal text-zinc-500">(Skipped — no cognitive impairment)</span>
                    ) : null}
                  </div>
                  {q.id === 'p13_commentary_section' ? (
                    <div className="mb-2 rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] leading-snug text-sky-950 print:hidden">
                      {ALFT_COMMENTARY_STAFF_HELPER}
                    </div>
                  ) : null}

                  {q.type === 'text' ? (
                    <input
                      value={displayAnswerValue(q.id, answers[q.id])}
                      onChange={(e) => onSafeChange(q.id, e.target.value)}
                      onBlur={(e) => onSafeBlurText(q.id, e.target.value)}
                      readOnly={isFieldDisabled(q.id)}
                      disabled={isFieldDisabled(q.id)}
                      placeholder={
                        ALFT_DATE_FIELD_IDS.has(q.id) ? 'MM-DD-YYYY' : q.placeholder || undefined
                      }
                      inputMode={ALFT_DATE_FIELD_IDS.has(q.id) ? 'numeric' : undefined}
                      autoComplete={ALFT_DATE_FIELD_IDS.has(q.id) ? 'off' : undefined}
                      required={Boolean(isQuestionRequired(q, answers))}
                      aria-required={Boolean(isQuestionRequired(q, answers))}
                      className={fieldClass(
                        q.id,
                        `${inputHeight} ${
                          q.id === 'p1_assessment_date' && !isAlftMmDdYyyy(answers[q.id])
                            ? 'border-amber-400'
                            : isQuestionRequired(q, answers) && !String(answers[q.id] || '').trim() && !isFieldDisabled(q.id)
                              ? 'border-amber-400'
                              : ''
                        }`
                      )}
                    />
                  ) : null}

                  {q.type === 'textarea' && q.id === 'p13_commentary_section' ? (
                    <AlftCommentaryEditor
                      value={String(answers[q.id] || '')}
                      onChange={(next) => onSafeChange(q.id, next)}
                      readOnly={isFieldDisabled(q.id)}
                      disabled={isFieldDisabled(q.id)}
                      rows={isMobile ? 12 : 20}
                      showLivePreview
                      textareaClassName={fieldClass(
                        q.id,
                        `py-2 h-auto max-h-none overflow-visible ${isMobile ? 'min-h-[240px] text-base' : 'min-h-[280px]'}`
                      )}
                    />
                  ) : null}

                  {q.type === 'textarea' && q.id !== 'p13_commentary_section' ? (
                    (() => {
                      const text = String(answers[q.id] || '');
                      const isNotesOrSummary =
                        /notes|summary|section_[b-i]|commentary/i.test(`${q.id} ${q.label}`);
                      const estimatedRows = isNotesOrSummary
                        ? Math.min(30, Math.max(q.rows || 4, Math.ceil(text.length / 70) + 3))
                        : Math.min(Math.max(q.rows || 3, isMobile ? 4 : 3), isMobile ? 8 : 6);
                      return (
                        <>
                          <textarea
                            value={text}
                            onChange={(e) => onSafeChange(q.id, e.target.value)}
                            readOnly={isFieldDisabled(q.id)}
                            disabled={isFieldDisabled(q.id)}
                            rows={estimatedRows}
                            className={fieldClass(
                              q.id,
                              `py-2 h-auto max-h-none overflow-visible print:hidden ${
                                isNotesOrSummary ? 'min-h-[120px]' : ''
                              }`
                            )}
                          />
                          <div
                            className={`mt-1 hidden whitespace-pre-wrap break-words border border-zinc-400 bg-white p-2 text-zinc-900 print:block print:h-auto print:max-h-none print:overflow-visible ${textSize}`}
                          >
                            {text || ' '}
                          </div>
                        </>
                      );
                    })()
                  ) : null}

                  {q.id === 'p13_medication_table' ? (
                    <div className="mt-2 print:mt-3">
                      <AlftMedListUpload
                        memberId={memberId}
                        attachment={medListAttachment || null}
                        onChange={onMedListAttachmentChange || (() => undefined)}
                        readOnly={readOnly || !onMedListAttachmentChange}
                      />
                    </div>
                  ) : null}

                  {(q.type === 'radio' || q.type === 'select') && q.options?.length ? (
                    <div
                      className={`mt-1.5 ${isMobile ? 'grid grid-cols-1 gap-2' : 'flex flex-wrap gap-x-3 gap-y-1.5'} ${
                        isQuestionRequired(q, answers) &&
                        !isFieldDisabled(q.id) &&
                        !(q.id === 'p1_purpose'
                          ? normalizeIspAssessmentPurpose(answers[q.id])
                          : canonicalizeAlftCodedAnswer(q.id, answers[q.id]) ||
                            String(answers[q.id] || '').trim())
                          ? 'rounded border border-amber-400 bg-amber-50/40 p-1.5'
                          : ''
                      }`}
                    >
                      {q.options.map((opt) => {
                        const checked =
                          q.id === 'p1_purpose'
                            ? normalizeIspAssessmentPurpose(answers[q.id]) === opt.value
                            : alftOptionValueMatches(q.id, answers[q.id], opt.value);
                        return (
                          <label
                            key={`${q.id}-${opt.value}`}
                            className={`inline-flex items-center gap-2 leading-snug ${labelSize} ${
                              isMobile ? 'min-h-11 rounded-md border border-zinc-200 bg-white px-3' : ''
                            }`}
                          >
                            <input
                              type="radio"
                              name={`alft-edit-${q.id}`}
                              checked={checked}
                              onChange={() =>
                                onSafeChange(
                                  q.id,
                                  q.id === 'p1_purpose' ? opt.value : opt.value
                                )
                              }
                              disabled={isFieldDisabled(q.id)}
                              className={`${controlSize} accent-green-700`}
                              aria-label={opt.label}
                            />
                            <span>{opt.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : null}

                  {q.type === 'checkboxGroup' && q.options?.length ? (
                    <div className={`mt-1.5 ${isMobile ? 'grid grid-cols-1 gap-2' : 'flex flex-wrap gap-x-3 gap-y-1.5'}`}>
                      {q.options.map((opt) => {
                        const selected = Array.isArray(answers[q.id]) && (answers[q.id] as string[]).includes(opt.value);
                        const onToggle = () => {
                          const current = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
                          const next = current.includes(opt.value) ? current.filter((v) => v !== opt.value) : [...current, opt.value];
                          onSafeChange(q.id, next);
                        };
                        return (
                          <label
                            key={`${q.id}-${opt.value}`}
                            className={`inline-flex items-center gap-2 leading-snug ${labelSize} ${
                              isMobile ? 'min-h-11 rounded-md border border-zinc-200 bg-white px-3' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={onToggle}
                              disabled={isFieldDisabled(q.id)}
                              className={`${controlSize} accent-green-700`}
                              aria-label={opt.label}
                            />
                            <span>{opt.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : null}

                  {!q.options?.length && q.type !== 'text' && q.type !== 'textarea' ? (
                    <div className={`mt-1 border-b border-zinc-500 pb-0.5 text-zinc-900 whitespace-pre-wrap ${textSize}`}>
                      {asText(answers[q.id]) || ' '}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            {layout.number === 13 && !omitSignatureInputs ? (
              <div className={`mt-3 space-y-2 ${textSize}`}>
                <div className="rounded border border-zinc-300 p-2">
                  <div className={`mb-2 font-semibold uppercase tracking-wide ${labelSize}`}>Signature Section</div>
                  <div className={`grid grid-cols-1 gap-2 ${isMobile ? '' : 'md:grid-cols-2'}`}>
                    <div className="rounded border border-zinc-200 p-2">
                      <div className={`font-semibold text-zinc-700 ${labelSize}`}>MSW Signature</div>
                      <label className="mt-1 block text-[11px] text-zinc-600">Print Name</label>
                      <input
                        value={String(answers.p14_print_name || '')}
                        onChange={(e) => onSafeChange('p14_print_name', e.target.value)}
                        readOnly={readOnly || signatureReadOnly}
                        disabled={readOnly || signatureReadOnly}
                        className={`mt-0.5 w-full rounded border border-zinc-300 bg-white px-2.5 ${inputHeight} ${textSize}`}
                      />
                      <label className="mt-1 block text-[11px] text-zinc-600">Date</label>
                      <input
                        value={displayDateFieldValue(answers.p14_date)}
                        onChange={(e) => {
                          const next = e.target.value;
                          onSafeChange('p14_date', next);
                          // Only sync electronic notice once a complete MM-DD-YYYY is entered.
                          if (
                            allowAdminSignatureOverride &&
                            isAdminOverrideOn(answers.p14_admin_override_msw) &&
                            isAlftMmDdYyyy(next)
                          ) {
                            const signedAt = signedAtIsoFromAlftDate(next);
                            onSafeChange('p14_sw_signed_at', signedAt);
                            onSafeChange(
                              'p14_electronic_notice',
                              `Electronically signed on ${formatElectronicTimestamp(signedAt)} (admin override — completed ISP)`
                            );
                          }
                        }}
                        onBlur={(e) => {
                          const normalized = normalizeAlftDateInputOnBlur(e.target.value);
                          if (normalized !== e.target.value) onSafeChange('p14_date', normalized);
                          if (
                            allowAdminSignatureOverride &&
                            isAdminOverrideOn(answers.p14_admin_override_msw) &&
                            isAlftMmDdYyyy(normalized)
                          ) {
                            const signedAt = signedAtIsoFromAlftDate(normalized);
                            onSafeChange('p14_sw_signed_at', signedAt);
                            onSafeChange(
                              'p14_electronic_notice',
                              `Electronically signed on ${formatElectronicTimestamp(signedAt)} (admin override — completed ISP)`
                            );
                          }
                        }}
                        readOnly={readOnly || (signatureReadOnly && !allowAdminSignatureOverride)}
                        disabled={readOnly || (signatureReadOnly && !allowAdminSignatureOverride)}
                        placeholder="MM-DD-YYYY"
                        inputMode="numeric"
                        autoComplete="off"
                        className={`mt-0.5 w-full rounded border border-zinc-300 bg-white px-2.5 ${inputHeight} ${textSize}`}
                      />
                      {allowAdminSignatureOverride && !readOnly ? (
                        <p className="mt-1 text-[10px] text-zinc-600">
                          For uploaded/completed ISPs, set this to the actual ISP date (example: 06-23-2026). The
                          electronic signature notice updates to match.
                        </p>
                      ) : null}
                      <div className="mt-2 rounded border border-emerald-200 bg-emerald-50/80 px-2 py-1.5 text-[11px] text-emerald-950">
                        <div className="font-medium">Electronic signature notice</div>
                        <div className="mt-0.5 text-[10px] leading-snug">
                          {String(answers.p14_electronic_notice || '').trim() ||
                            (formatElectronicTimestamp(answers.p14_sw_signed_at)
                              ? `Electronically signed on ${formatElectronicTimestamp(answers.p14_sw_signed_at)}${
                                  isAdminOverrideOn(answers.p14_admin_override_msw) ? ' (admin override)' : ''
                                }`
                              : 'Pending — appears when MSW approves electronic signature at the end')}
                        </div>
                        {allowAdminSignatureOverride && !readOnly ? (
                          <label className="mt-2 flex items-start gap-2 rounded border border-emerald-300/70 bg-white/70 px-2 py-1.5 text-[10px] text-emerald-950">
                            <input
                              type="checkbox"
                              className="mt-0.5 accent-emerald-700"
                              checked={isAdminOverrideOn(answers.p14_admin_override_msw)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                if (checked) {
                                  const signedAt = new Date().toISOString();
                                  onSafeChange('p14_admin_override_msw', 'yes');
                                  onSafeChange('p14_sw_signed_at', signedAt);
                                  onSafeChange(
                                    'p14_electronic_notice',
                                    `Electronically signed on ${formatElectronicTimestamp(signedAt)} (admin override — completed ISP)`
                                  );
                                  if (!String(answers.p14_date || '').trim()) {
                                    onSafeChange('p14_date', toMmDdYyyyToday());
                                  }
                                } else {
                                  onSafeChange('p14_admin_override_msw', '');
                                  onSafeChange('p14_sw_signed_at', '');
                                  onSafeChange('p14_electronic_notice', '');
                                }
                              }}
                            />
                            <span>
                              <span className="font-medium">Admin override:</span> MSW already electronically signed
                              (uploaded/completed ISP)
                            </span>
                          </label>
                        ) : null}
                      </div>
                    </div>

                    <div className="rounded border border-zinc-200 p-2">
                      <div className={`font-semibold text-zinc-700 ${labelSize}`}>RN Signature</div>
                      <label className="mt-1 block text-[11px] text-zinc-600">License Number</label>
                      <input
                        value={
                          isDefaultAlftRnName(answers.p14_rn_print_name)
                            ? DEFAULT_ALFT_RN_LICENSE_NUMBER
                            : String(answers.p14_license_number || '')
                        }
                        onChange={(e) => onSafeChange('p14_license_number', e.target.value)}
                        readOnly={readOnly || isDefaultAlftRnName(answers.p14_rn_print_name)}
                        disabled={readOnly || isDefaultAlftRnName(answers.p14_rn_print_name)}
                        title={
                          isDefaultAlftRnName(answers.p14_rn_print_name)
                            ? 'Leslie Lopez license is fixed as 95357474'
                            : undefined
                        }
                        className={`mt-0.5 w-full rounded border border-zinc-300 bg-white px-2.5 ${inputHeight} ${textSize}`}
                      />
                      <label className="mt-1 block text-[11px] text-zinc-600">Print Name</label>
                      <input
                        value={String(answers.p14_rn_print_name || '')}
                        onChange={(e) => onSafeChange('p14_rn_print_name', e.target.value)}
                        readOnly={readOnly}
                        disabled={readOnly}
                        className={`mt-0.5 w-full rounded border border-zinc-300 bg-white px-2.5 ${inputHeight} ${textSize}`}
                      />
                      <label className="mt-1 block text-[11px] text-zinc-600">RN signature date</label>
                      {allowAdminSignatureOverride && !readOnly ? (
                        <>
                          <input
                            value={displayDateFieldValue(rnSignatureDate)}
                            onChange={(e) => {
                              const next = e.target.value;
                              onSafeChange('p14_rn_date', next);
                              if (
                                isAdminOverrideOn(answers.p14_admin_override_rn) &&
                                isAlftMmDdYyyy(next)
                              ) {
                                onSafeChange('p14_rn_signed_at', signedAtIsoFromAlftDate(next));
                              }
                            }}
                            onBlur={(e) => {
                              const normalized = normalizeAlftDateInputOnBlur(e.target.value);
                              onSafeChange('p14_rn_date', normalized);
                              if (
                                isAdminOverrideOn(answers.p14_admin_override_rn) &&
                                isAlftMmDdYyyy(normalized)
                              ) {
                                onSafeChange('p14_rn_signed_at', signedAtIsoFromAlftDate(normalized));
                              }
                            }}
                            placeholder="MM-DD-YYYY"
                            inputMode="numeric"
                            autoComplete="off"
                            className={`mt-0.5 w-full rounded border border-zinc-300 bg-white px-2.5 ${inputHeight} ${textSize}`}
                          />
                          <p className="mt-1 text-[10px] text-zinc-600 print:hidden">
                            Filled in automatically when the RN signs. Edit to override (e.g. the actual ISP date).
                          </p>
                        </>
                      ) : (
                        <input
                          value={displayDateFieldValue(rnSignatureDate)}
                          readOnly
                          disabled
                          placeholder="Set when RN signs"
                          className={`mt-0.5 w-full rounded border border-zinc-300 bg-white px-2.5 ${inputHeight} ${textSize}`}
                        />
                      )}
                      <div className="mt-1 print:hidden">
                        <label className="block text-[11px] text-zinc-600">RN agree / suggest tier</label>
                      </div>
                      {allowAdminSignatureOverride && !readOnly ? (
                        <select
                          value={
                            isAlftTierOption(answers.p14_rn_recommended_tier)
                              ? String(answers.p14_rn_recommended_tier)
                              : ''
                          }
                          onChange={(e) => {
                            const tier = String(e.target.value || '').trim();
                            onSafeChange('p14_rn_recommended_tier', tier);
                            if (tier && !isAdminOverrideOn(answers.p14_admin_override_rn)) {
                              // Selecting a tier with admin override mode implies RN sign-off for uploaded ISPs.
                              const signedAt =
                                String(answers.p14_rn_signed_at || '').trim() || new Date().toISOString();
                              onSafeChange('p14_admin_override_rn', 'yes');
                              onSafeChange('p14_rn_signed_at', signedAt);
                            }
                          }}
                          className={`mt-0.5 w-full rounded border border-violet-300 bg-white px-2.5 font-semibold text-violet-950 ${inputHeight} ${textSize}`}
                        >
                          <option value="">Select tier 1–5…</option>
                          {ALFT_TIER_OPTIONS.map((tier) => (
                            <option key={tier} value={tier}>
                              Tier {tier}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          value={
                            String(answers.p14_rn_recommended_tier || '').trim()
                              ? `Tier ${String(answers.p14_rn_recommended_tier || '').trim()}`
                              : ''
                          }
                          readOnly
                          disabled
                          placeholder="Set when RN signs"
                          className={`mt-0.5 w-full rounded border border-violet-200 bg-violet-50/70 px-2.5 font-semibold text-violet-950 print:hidden ${inputHeight} ${textSize}`}
                        />
                      )}
                      <label className="mt-1 block text-[11px] text-zinc-600 print:hidden">Admin approved tier</label>
                      <input
                        value={
                          String(answers.p14_admin_approved_tier || '').trim()
                            ? `Tier ${String(answers.p14_admin_approved_tier || '').trim()}`
                            : ''
                        }
                        readOnly
                        disabled
                        placeholder="Set when admin final-approves tier"
                        className={`mt-0.5 w-full rounded border border-emerald-200 bg-emerald-50/70 px-2.5 font-semibold text-emerald-950 print:hidden ${inputHeight} ${textSize}`}
                      />
                      <div
                        className={`mt-2 rounded border px-2 py-1.5 text-[11px] ${
                          formatElectronicTimestamp(answers.p14_rn_signed_at)
                            ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                            : 'border-amber-200 bg-amber-50/80 text-amber-950'
                        }`}
                      >
                        <div className="font-medium">Electronic signature notice</div>
                        <div className="mt-0.5 text-[10px] leading-snug">
                          {formatElectronicTimestamp(answers.p14_rn_signed_at)
                            ? `Electronically signed on ${formatElectronicTimestamp(answers.p14_rn_signed_at)}${
                                isAdminOverrideOn(answers.p14_admin_override_rn) ? ' (admin override)' : ''
                              }`
                            : 'Not signed yet — name/license above are for RN use; “Electronically signed” appears only after RN signs and submits'}
                        </div>
                        {allowAdminSignatureOverride && !readOnly ? (
                          <label className="mt-2 flex items-start gap-2 rounded border border-emerald-300/70 bg-white/70 px-2 py-1.5 text-[10px] text-emerald-950">
                            <input
                              type="checkbox"
                              className="mt-0.5 accent-emerald-700"
                              checked={isAdminOverrideOn(answers.p14_admin_override_rn)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                if (checked) {
                                  const signedAt = new Date().toISOString();
                                  onSafeChange('p14_admin_override_rn', 'yes');
                                  onSafeChange('p14_rn_signed_at', signedAt);
                                  if (!String(answers.p14_rn_date || '').trim()) {
                                    onSafeChange(
                                      'p14_rn_date',
                                      toAlftMmDdYyyy(answers.p14_date) || toMmDdYyyyToday()
                                    );
                                  }
                                } else {
                                  onSafeChange('p14_admin_override_rn', '');
                                  onSafeChange('p14_rn_signed_at', '');
                                }
                              }}
                            />
                            <span>
                              <span className="font-medium">Admin override:</span> RN already electronically signed
                              (uploaded/completed ISP). Use the RN recommended tier dropdown above when the completed
                              ISP includes a tier.
                            </span>
                          </label>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        );
      })}

      {isMobile ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              disabled={mobilePage <= 1}
              onClick={() => setMobilePage((page) => Math.max(1, page - 1))}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Previous
            </Button>
            <Button
              type="button"
              className="h-11 flex-1"
              disabled={mobilePage >= PAGE_LAYOUT.length}
              onClick={() => setMobilePage((page) => Math.min(PAGE_LAYOUT.length, page + 1))}
            >
              Next page
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
