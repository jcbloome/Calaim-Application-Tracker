// Config-driven component splitter: state hook + contiguous logic-block hooks.
// usage (from repo root): node <this file> cfg.json
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const ts = require('typescript');

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const pagePath = cfg.page;
const dir = path.dirname(pagePath);
const raw = fs.readFileSync(pagePath, 'utf8');
const eol = raw.includes('\r\n') ? '\r\n' : '\n';
const src = raw.replace(/\r\n/g, '\n');
const parse = (text) => ts.createSourceFile('p.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const sf = parse(src);

const importMap = new Map();
for (const s of sf.statements) {
  if (!ts.isImportDeclaration(s) || !s.importClause) continue;
  const spec = s.moduleSpecifier.text;
  const c = s.importClause;
  const typeDecl = !!c.isTypeOnly;
  if (c.name) importMap.set(c.name.text, { spec, typeDecl, kind: 'default', imported: 'default', specType: false });
  if (c.namedBindings) {
    if (ts.isNamespaceImport(c.namedBindings)) importMap.set(c.namedBindings.name.text, { spec, typeDecl, kind: 'ns', imported: '*', specType: false });
    else for (const el of c.namedBindings.elements) importMap.set(el.name.text, { spec, typeDecl, kind: 'named', imported: (el.propertyName || el.name).text, specType: !!el.isTypeOnly });
  }
}

const skipName = (n) => {
  const p = n.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === n) return true;
  if (ts.isPropertyAssignment(p) && p.name === n) return true;
  if (ts.isJsxAttribute(p) && p.name === n) return true;
  if (ts.isPropertySignature(p) && p.name === n) return true;
  if (ts.isMethodDeclaration(p) && p.name === n) return true;
  if (ts.isQualifiedName(p) && p.right === n) return true;
  if (ts.isBindingElement(p) && p.propertyName === n) return true;
  if (ts.isEnumMember(p) && p.name === n) return true;
  return false;
};
const identsOf = (nodes) => {
  const out = new Set();
  const walk = (n) => {
    if (ts.isIdentifier(n) && !skipName(n)) out.add(n.text);
    ts.forEachChild(n, walk);
  };
  nodes.forEach(walk);
  return out;
};
const bindingNames = (name, out = []) => {
  if (ts.isIdentifier(name)) out.push(name.text);
  else name.elements.forEach((e) => { if (!ts.isOmittedExpression(e)) bindingNames(e.name, out); });
  return out;
};
const declared = (s) => {
  if (ts.isVariableStatement(s)) return s.declarationList.declarations.flatMap((d) => bindingNames(d.name));
  if (ts.isFunctionDeclaration(s) && s.name) return [s.name.text];
  return [];
};
const fullText = (s) => src.slice(s.getFullStart(), s.end);

const comp = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === cfg.component);
const stmts = [...comp.body.statements];
const existing = !!cfg.stateHook.existing;
const isStateStmt = (s) => {
  if (existing) return false;
  if (!ts.isVariableStatement(s) || s.declarationList.declarations.length !== 1) return false;
  const init = s.declarationList.declarations[0].initializer;
  if (!init || !ts.isCallExpression(init) || !ts.isIdentifier(init.expression)) return false;
  return ['useState', 'useRef'].includes(init.expression.text) && !(cfg.stateExclude || []).includes(declared(s)[0]);
};
const stateIdx = stmts.map((s, i) => (isStateStmt(s) ? i : -1)).filter((i) => i >= 0);
const stateStmts = stateIdx.map((i) => stmts[i]);
const stateNames = existing ? cfg.stateHook.destructureIdx.flatMap((i) => declared(stmts[i])) : stateStmts.flatMap(declared);
const stateSet = new Set(stateNames);

const importLines = (names, selfNames = new Set()) => {
  const bySpec = new Map();
  [...names].filter((n) => importMap.has(n) && !selfNames.has(n)).sort().forEach((n) => {
    const m = importMap.get(n);
    const key = m.spec + '|' + m.typeDecl;
    if (!bySpec.has(key)) bySpec.set(key, { spec: m.spec, typeDecl: m.typeDecl, def: null, ns: null, named: [] });
    const e = bySpec.get(key);
    if (m.kind === 'default') e.def = n;
    else if (m.kind === 'ns') e.ns = n;
    else e.named.push((m.specType ? 'type ' : '') + (m.imported === n ? n : `${m.imported} as ${n}`));
  });
  const lines = [];
  for (const e of bySpec.values()) {
    const t = e.typeDecl ? 'type ' : '';
    if (e.ns) lines.push(`import ${t}* as ${e.ns} from '${e.spec}';`);
    if (e.def || e.named.length) {
      const parts = [];
      if (e.def) parts.push(e.def);
      if (e.named.length) parts.push(`{ ${e.named.join(', ')} }`);
      lines.push(`import ${t}${parts.join(', ')} from '${e.spec}';`);
    }
  }
  return lines;
};

const sh = cfg.stateHook;
const keptDeclared = new Set();
const blockOfIdx = new Map();
cfg.hooks.forEach((h, bi) => { for (let i = h.from; i <= h.to; i++) if (!isStateStmt(stmts[i])) blockOfIdx.set(i, bi); });
stmts.forEach((s, i) => { if (!isStateStmt(s)) declared(s).forEach((n) => keptDeclared.add(n)); });
if (!existing) {
  const used = identsOf(stateStmts);
  const bad = [...used].filter((n) => keptDeclared.has(n) && !stateSet.has(n));
  if (bad.length) console.warn('WARN state initializers reference non-state names:', bad.join(', '));
  const lines = importLines(used);
  const body = stateStmts.map(fullText).join('');
  const text = `${lines.join('\n')}\n\nexport function ${sh.name}() {${body}\n\n  return {\n${stateNames.map((n) => `    ${n},`).join('\n')}\n  };\n}\n\nexport type ${sh.type} = ReturnType<typeof ${sh.name}>;\n`;
  fs.writeFileSync(path.join(dir, sh.file + '.ts'), text.replace(/\n/g, eol));
  console.log(`${sh.name}: ${stateNames.length} state values`);
}

const blocks = [];
cfg.hooks.forEach((h, bi) => {
  const moves = cfg.moves || [];
  const idxs = [];
  for (let i = h.from; i <= h.to; i++) if (!isStateStmt(stmts[i]) && !moves.some((m) => m.index === i && m.toHook !== bi)) idxs.push(i);
  moves.filter((m) => m.toHook === bi && !idxs.includes(m.index)).forEach((m) => idxs.push(m.index));
  idxs.sort((a, b2) => a - b2);
  const nodes = idxs.map((i) => stmts[i]);
  const decls = nodes.flatMap(declared);
  const used = identsOf(nodes);
  blocks.push({ ...h, bi, idxs, nodes, decls, used, local: new Set(decls) });
});
blocks.forEach((b, bi) => {
  const earlier = blocks.slice(0, bi);
  const later = blocks.slice(bi + 1);
  const laterNames = new Set(later.flatMap((x) => x.decls));
  const fwd = [...b.used].filter((n) => laterNames.has(n) && !b.local.has(n));
  if (fwd.length) console.warn(`WARN ${b.hookName} forward refs (declared in later hooks):`, fwd.join(', '));
  const keptRef = [...b.used].filter((n) => keptDeclared.has(n) && !b.local.has(n) && !stateSet.has(n) && !(cfg.baseTypes && cfg.baseTypes[n]) && !earlier.some((e) => e.decls.includes(n)) && !laterNames.has(n));
  if (keptRef.length) console.warn(`WARN ${b.hookName} refs kept-in-page names:`, keptRef.join(', '));

  const stateUsed = [...b.used].filter((n) => stateSet.has(n) && !b.local.has(n));
  const fromEarlier = earlier.map((e) => ({ e, names: [...b.used].filter((n) => e.decls.includes(n) && !b.local.has(n)) })).filter((x) => x.names.length);
  const baseUsed = Object.keys(cfg.baseTypes || {}).filter((n) => b.used.has(n));
  const typeImports = [];
  const params = ['state'];
  const types = [`state: ${sh.type}`];
  typeImports.push(`import type { ${sh.type} } from './${sh.file}';`);
  fromEarlier.forEach(({ e }) => {
    params.push(e.objName);
    types.push(`${e.objName}: ReturnType<typeof ${e.hookName}>`);
    typeImports.push(`import type { ${e.hookName} } from './${e.file}';`);
  });
  baseUsed.forEach((n) => { params.push(n); types.push(`${n}: ${cfg.baseTypes[n]}`); });
  const typeUsedNames = new Set();
  baseUsed.forEach((n) => (cfg.baseTypes[n].match(/[A-Za-z_]\w*/g) || []).forEach((w) => typeUsedNames.add(w)));
  const impLines = importLines(new Set([...b.used, ...typeUsedNames].filter((n) => !b.local.has(n))));
  const bodyText = b.nodes.map(fullText).join('');
  const destr = [];
  if (stateUsed.length) destr.push(`  const { ${stateUsed.join(', ')} } = state;`);
  fromEarlier.forEach(({ e, names }) => destr.push(`  const { ${names.join(', ')} } = ${e.objName};`));
  const text = `${typeImports.join('\n')}\n${impLines.join('\n')}\n\nexport function ${b.hookName}({ ${params.join(', ')} }: { ${types.join('; ')} }) {\n${destr.join('\n')}${bodyText}\n\n  return {\n${b.decls.map((n) => `    ${n},`).join('\n')}\n  } as const;\n}\n`;
  let hasJsx = false;
  const jw = (n) => { if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) hasJsx = true; ts.forEachChild(n, jw); };
  b.nodes.forEach(jw);
  fs.writeFileSync(path.join(dir, b.file + (hasJsx ? '.tsx' : '.ts')), text.replace(/\n/g, eol));
  b.params = params;
  console.log(`${b.hookName}: ${b.nodes.length} statements, ${bodyText.split('\n').length} lines, returns ${b.decls.length}${hasJsx ? ' (tsx)' : ''}`);
});

const lastStmt = stmts[stmts.length - 1];
const keptNodes = stmts.filter((s, i) => !isStateStmt(s) && !blockOfIdx.has(i));
const keptUsed = identsOf(keptNodes);
const calls = new Map();
const so = cfg.stateObj || 'pageState';
if (!existing) {
  const used = stateNames.filter((n) => keptUsed.has(n));
  calls.set(stateIdx[0], `\n  const ${so} = ${sh.name}();\n${used.length ? `  const { ${used.join(', ')} } = ${so};\n` : ''}`);
}
blocks.forEach((b) => {
  const used = b.decls.filter((n) => keptUsed.has(n));
  const args = b.params.map((p) => (p === 'state' ? `state: ${so}` : p));
  calls.set(b.idxs[0], `\n  const ${b.objName} = ${b.hookName}({ ${args.join(', ')} });\n${used.length ? `  const { ${used.join(', ')} } = ${b.objName};\n` : ''}`);
});
let body = '';
stmts.forEach((s, i) => {
  if (calls.has(i)) body += calls.get(i);
  if (isStateStmt(s) || blockOfIdx.has(i)) return;
  body += fullText(s);
});
let page = src.slice(0, comp.body.getStart(sf) + 1) + body + src.slice(lastStmt.end);
{
  const newImports = [
    ...(existing ? [] : [`import { ${sh.name} } from './${sh.file}';`]),
    ...blocks.map((b) => `import { ${b.hookName} } from './${b.file}';`),
  ];
  const sf2 = parse(page);
  const imports = sf2.statements.filter(ts.isImportDeclaration);
  const used2 = identsOf(sf2.statements.filter((s) => !ts.isImportDeclaration(s)));
  const edits = [];
  imports.forEach((s) => {
    const c = s.importClause;
    if (!c) return;
    const keepDefault = c.name && used2.has(c.name.text) ? c.name.text : null;
    let named = [];
    let ns = null;
    if (c.namedBindings) {
      if (ts.isNamespaceImport(c.namedBindings)) ns = used2.has(c.namedBindings.name.text) ? c.namedBindings.name.text : null;
      else named = c.namedBindings.elements.filter((el) => used2.has(el.name.text)).map((el) => el.getText(sf2));
    }
    const t = c.isTypeOnly ? 'type ' : '';
    let line = null;
    if (ns) line = `import ${t}${keepDefault ? keepDefault + ', ' : ''}* as ${ns} from '${s.moduleSpecifier.text}';`;
    else if (keepDefault || named.length) {
      const parts = [];
      if (keepDefault) parts.push(keepDefault);
      if (named.length) parts.push(`{ ${named.join(', ')} }`);
      line = `import ${t}${parts.join(', ')} from '${s.moduleSpecifier.text}';`;
    }
    edits.push({ start: s.getStart(sf2), end: s.end, line });
  });
  edits.sort((a, b) => b.start - a.start).forEach((e) => {
    page = page.slice(0, e.start) + (e.line === null ? '' : e.line) + page.slice(e.end);
  });
  const sf3 = parse(page);
  const last = sf3.statements.filter(ts.isImportDeclaration).pop();
  page = page.slice(0, last.end) + '\n' + newImports.join('\n') + page.slice(last.end);
  const lastNew = newImports[newImports.length - 1];
  const cut = page.indexOf(lastNew) + lastNew.length;
  page = page.slice(0, cut).replace(/\n{3,}/g, '\n\n') + page.slice(cut);
}
fs.writeFileSync(pagePath, page.replace(/\n/g, eol));
console.log('page lines', src.split('\n').length, '->', page.split('\n').length);
