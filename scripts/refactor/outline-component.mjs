// usage (from repo root): node <this file> <page.tsx> [minLines]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const ts = require('typescript');
const [pagePath, minLines = '0'] = process.argv.slice(2);
const src = fs.readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n');
const sf = ts.createSourceFile('p.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const lc = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
console.log('total lines', lc(src.length));
sf.statements.forEach((s, i) => {
  if (ts.isImportDeclaration(s)) return;
  const kind = ts.SyntaxKind[s.kind];
  let name = '';
  if (ts.isFunctionDeclaration(s)) name = s.name?.text;
  else if (ts.isVariableStatement(s)) name = s.declarationList.declarations.map((d) => d.name.getText(sf).slice(0, 40)).join(',');
  else if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) name = s.name.text;
  const a = lc(s.getStart(sf)), b = lc(s.end);
  if (b - a >= Number(minLines) || ts.isFunctionDeclaration(s)) console.log(`${i}\t${a}-${b}\t${kind}\t${name}`);
  if (ts.isFunctionDeclaration(s) && b - a > 800) {
    console.log('  --- body statements:', s.body.statements.length);
    s.body.statements.forEach((t, j) => {
      const ta = lc(t.getStart(sf)), tb = lc(t.end);
      let n = '';
      if (ts.isVariableStatement(t)) n = t.declarationList.declarations.map((d) => d.name.getText(sf).slice(0, 60)).join(',');
      else if (ts.isExpressionStatement(t)) n = t.expression.getText(sf).slice(0, 50).replace(/\n/g, ' ');
      else if (ts.isReturnStatement(t)) n = 'return';
      console.log(`  ${j}\t${ta}-${tb}\t${ts.SyntaxKind[t.kind]}\t${n}`);
    });
  }
});
