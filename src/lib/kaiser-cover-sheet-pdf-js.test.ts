import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { upgradeKaiserCoverSheetPdf } from './kaiser-cover-sheet-upgrade';
import {
  KAISER_COVER_AUTH_KP_TIER_FIELD,
  KAISER_COVER_KP_TIER_OPTIONS,
  KAISER_COVER_REAUTH_KP_TIER_FIELD,
} from './kaiser-cover-sheet-tier-rates';

function readJs(field: { acroField: { dict: { lookup: (key: unknown) => any } } }, key: string): string {
  const aa = field.acroField.dict.lookup(PDFName.of('AA'));
  const action = aa?.lookup?.(PDFName.of(key));
  const js = action?.lookup?.(PDFName.of('JS'));
  return js?.decodeText?.() || '';
}

const run = async () => {
  const templatePath = path.join(process.cwd(), 'public', 'Templates', 'Kaiser Cover Sheet.pdf');
  const upgraded = await upgradeKaiserCoverSheetPdf(readFileSync(templatePath), {
    roomBoardAmount: '$1,444',
    coverPageType: 'authorization',
  });
  const doc = await PDFDocument.load(upgraded.bytes, { ignoreEncryption: true });
  const form = doc.getForm();

  for (const name of [KAISER_COVER_AUTH_KP_TIER_FIELD, KAISER_COVER_REAUTH_KP_TIER_FIELD]) {
    const field = form.getDropdown(name);
    assert.equal(field.isReadOnly(), false, `${name} must stay editable`);
    assert.deepEqual(field.getOptions(), [...KAISER_COVER_KP_TIER_OPTIONS]);
    assert.equal(field.getSelected()[0], 'Select from drop down');
    const ff = field.acroField.dict.lookup(PDFName.of('Ff')) as unknown as { asNumber?: () => number } | undefined;
    const flags = ff && typeof ff.asNumber === 'function' ? ff.asNumber() : 0;
    assert.equal(Boolean(flags & 0x20000), true, `${name} must stay a combo box`);
    assert.equal(Boolean(flags & 0x1), false, `${name} must not be read-only`);

    const keystroke = readJs(field as any, 'K');
    const format = readJs(field as any, 'F');
    const validate = readJs(field as any, 'V');
    assert.match(keystroke, /\\s/, `${name} Keystroke JS must keep regex backslashes`);
    assert.match(keystroke, /\\b/, `${name} Keystroke JS must keep word-boundary regex`);
    assert.match(format, /event\.value\s*=/, `${name} Format JS must write event.value`);
    assert.match(validate, /event\.rc\s*=\s*true/, `${name} Validate JS must keep event.rc true`);
  }
};

run()
  .then(() => {
    console.log('kaiser-cover-sheet-pdf-js tests passed');
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
