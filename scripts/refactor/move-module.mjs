// Move top-level non-import statements [from..to] (indices in sf.statements) of a page into a helpers file.
// usage (repo root): node <this file> <page.tsx> <helpersFileBaseName> <from> <to>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const ts = require('typescript');
const [pagePath, helperBase, fromS, toS] = process.argv.slice(2);
const from = Number(fromS), to = Number(toS);
const dir = path.dirname(pagePath);
const raw = fs.readFileSync(pagePath, 'utf8');
const eol = raw.includes('\r\n') ? '\r\n' : '\n';
const src = raw.replace(/\r\n/g, '\n');
const parse = (t) => ts.createSourceFile('p.tsx', t, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const sf = parse(src);

const skipName = (n) => {
  const p = n.parent;
  if (!p) return false;
  return (
    (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) ||
    (ts.isJsxAttribute(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n) ||
    (ts.isMethodDeclaration(p) && p.name === n) || (ts.isQualifiedName(p) && p.right === n) ||
    (ts.isBindingElement(p) && p.propertyName === n) || (ts.isEnumMember(p) && p.name === n)
  );
};
const identsOf = (nodes) => { const out = new Set(); const w = (n) => { if (ts.isIdentifier(n) && !skipName(n)) out.add(n.text); ts.forEachChild(n, w); }; nodes.forEach(w); return out; };
const bindingNames = (name, out = []) => { if (ts.isIdentifier(name)) out.push(name.text); else name.elements.forEach((e) => { if (!ts.isOmittedExpression(e)) bindingNames(e.name, out); }); return out; };
const declaredOf = (s) => {
  if (ts.isVariableStatement(s)) return s.declarationList.declarations.flatMap((d) => bindingNames(d.name));
  if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) return [s.name.text];
  return [];
};

const importMap = new Map();
for (const s of sf.statements) {
  if (!ts.isImportDeclaration(s) || !s.importClause) continue;
  const spec = s.moduleSpecifier.text; const c = s.importClause; const typeDecl = !!c.isTypeOnly;
  if (c.name) importMap.set(c.name.text, { spec, typeDecl, kind: 'default', imported: 'default', specType: false });
  if (c.namedBindings) {
    if (ts.isNamespaceImport(c.namedBindings)) importMap.set(c.namedBindings.name.text, { spec, typeDecl, kind: 'ns', imported: '*', specType: false });
    else for (const el of c.namedBindings.elements) importMap.set(el.name.text, { spec, typeDecl, kind: 'named', imported: (el.propertyName || el.name).text, specType: !!el.isTypeOnly });
  }
}
const moved = sf.statements.slice(from, to + 1);
if (moved.some((s) => ts.isImportDeclaration(s))) throw new Error('range contains an import');
const names = moved.flatMap(declaredOf);
const used = identsOf(moved);
const remainingModuleDecl = new Set(sf.statements.filter((s, i) => !ts.isImportDeclaration(s) && (i < from || i > to)).flatMap(declaredOf));
const bad = [...used].filter((n) => remainingModuleDecl.has(n) && !names.includes(n));
if (bad.length) console.warn('WARN moved statements reference module-level names that stay in the page:', bad.join(', '));
const nonDecl = moved.filter((s) => declaredOf(s).length === 0);
if (nonDecl.length) console.warn('WARN', nonDecl.length, 'moved statements declare no names (kept in helpers file unexported)');

// helpers file
const bySpec = new Map();
[...used].filter((n) => importMap.has(n) && !names.includes(n)).sort().forEach((n) => {
  const m = importMap.get(n); const key = m.spec + '|' + m.typeDecl;
  if (!bySpec.has(key)) bySpec.set(key, { spec: m.spec, typeDecl: m.typeDecl, def: null, ns: null, named: [] });
  const e = bySpec.get(key);
  if (m.kind === 'default') e.def = n; else if (m.kind === 'ns') e.ns = n; else e.named.push((m.specType ? 'type ' : '') + (m.imported === n ? n : `${m.imported} as ${n}`));
});
const lines = [];
for (const e of bySpec.values()) {
  const t = e.typeDecl ? 'type ' : '';
  if (e.ns) lines.push(`import ${t}* as ${e.ns} from '${e.spec}';`);
  if (e.def || e.named.length) { const parts = []; if (e.def) parts.push(e.def); if (e.named.length) parts.push(`{ ${e.named.join(', ')} }`); lines.push(`import ${t}${parts.join(', ')} from '${e.spec}';`); }
}
let hasJsx = false;
const jw = (n) => { if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) hasJsx = true; ts.forEachChild(n, jw); };
moved.forEach(jw);
const body = moved.map((s) => {
  let t = src.slice(s.getFullStart(), s.end);
  const exported = s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  if (!exported && declaredOf(s).length) {
    const start = s.getStart(sf) - s.getFullStart();
    t = t.slice(0, start) + 'export ' + t.slice(start);
  }
  return t;
}).join('');
const hasUseClient = /^\s*['"]use client['"]/.test(src);
const helperText = `${lines.join('\n')}\n${body}\n`;
const helperFile = path.join(dir, helperBase + (hasJsx ? '.tsx' : '.ts'));
fs.writeFileSync(helperFile, helperText.replace(/\n/g, eol));

// page: remove moved, add import of all moved names
let page = src;
const cutStart = moved[0].getFullStart(), cutEnd = moved[moved.length - 1].end;
page = page.slice(0, cutStart) + page.slice(cutEnd);
const exportedNames = names;
const impLine = `import { ${exportedNames.join(', ')} } from './${helperBase}';`;
const sf2 = parse(page);
const lastImport = sf2.statements.filter(ts.isImportDeclaration).pop();
page = page.slice(0, lastImport.end) + '\n' + impLine + page.slice(lastImport.end);
fs.writeFileSync(pagePath, page.replace(/\n/g, eol));
console.log(`moved ${moved.length} statements (${names.length} names) -> ${path.basename(helperFile)}; page ${src.split('\n').length} -> ${page.split('\n').length} lines`);
