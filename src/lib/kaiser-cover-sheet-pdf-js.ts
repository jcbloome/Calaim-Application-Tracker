import { PDFDocument, PDFHexString, PDFName, PDFNumber } from 'pdf-lib';

type PdfDictLike = {
  set?: (key: any, value: any) => void;
  lookup?: (key: any) => { asNumber?: () => number } | undefined;
};

type AcroFieldLike = {
  acroField?: {
    dict?: PdfDictLike;
    getWidgets?: () => Array<{ dict?: PdfDictLike }>;
  };
  disableReadOnly?: () => void;
};

const COMBO_FLAG = 0x20000;
const READ_ONLY_FLAG = 0x1;

/**
 * pdf-lib PDFString writes Acrobat JS as a literal string and does not escape
 * backslashes. Acrobat then drops `\s` / `\b` from the Keystroke scripts, which
 * can stop KP Tier Level combo boxes from committing a selection.
 * Document-level pdf-lib scripts already use hex; field actions must do the same.
 */
export function makeKaiserPdfJavaScriptAction(pdfDoc: PDFDocument, script: string) {
  return pdfDoc.context.obj({
    Type: 'Action',
    S: 'JavaScript',
    JS: PDFHexString.fromText(script),
  });
}

export function attachKaiserPdfJavaScriptActions(
  pdfDoc: PDFDocument,
  field: AcroFieldLike | null | undefined,
  actions: Record<string, string>
) {
  try {
    const dict = field?.acroField?.dict;
    if (!dict || typeof dict.set !== 'function') return;
    const entries: Record<string, ReturnType<typeof makeKaiserPdfJavaScriptAction>> = {};
    for (const [key, script] of Object.entries(actions)) {
      if (!script) continue;
      entries[key] = makeKaiserPdfJavaScriptAction(pdfDoc, script);
    }
    const aa = pdfDoc.context.obj(entries as any);
    dict.set(PDFName.of('AA'), aa);
    for (const widget of field?.acroField?.getWidgets?.() || []) {
      widget?.dict?.set?.(PDFName.of('AA'), aa);
    }
  } catch {
    // Keep generating if one widget cannot accept an action.
  }
}

function forceComboEditable(dict: PdfDictLike | undefined) {
  if (!dict || typeof dict.set !== 'function') return;
  const current = dict.lookup?.(PDFName.of('Ff'));
  const flags = current && typeof current.asNumber === 'function' ? current.asNumber() : 0;
  dict.set(PDFName.of('Ff'), PDFNumber.of((flags | COMBO_FLAG) & ~READ_ONLY_FLAG));
}

/** Keep KP Tier Level as a live combo box Kaiser can open after download. */
export function ensureKaiserKpTierDropdownInteractive(field: unknown) {
  try {
    const typed = field as AcroFieldLike | null | undefined;
    typed?.disableReadOnly?.();
    forceComboEditable(typed?.acroField?.dict);
    for (const widget of typed?.acroField?.getWidgets?.() || []) {
      forceComboEditable(widget?.dict);
    }
  } catch {
    // Keep generating even if one KP widget cannot be unlocked.
  }
}
