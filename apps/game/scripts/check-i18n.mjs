// Checks the Italian locale against the source code:
// - no duplicate keys in the locale JSON files (a duplicate silently replaces the earlier block);
// - every translation key used in src/ exists in the locale.
// Keys are collected from the first argument of t(...) / i18n.t(...) calls and from i18nKey props.
// String literals anywhere in that argument count (so `t(i ? 'a' : 'b')` checks both);
// template literals become patterns that must match at least one key.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const srcDir = join(root, 'src');
const i18nDir = join(srcDir, 'i18n');
const errors = [];

// --- Locale loading with duplicate-key detection -------------------------------------------

function parseJsonStrict(file) {
  const text = readFileSync(file, 'utf8');
  const sf = ts.parseJsonText(file, text);
  const visit = (node, path) => {
    if (ts.isObjectLiteralExpression(node)) {
      const seen = new Set();
      for (const prop of node.properties) {
        const name = prop.name.text;
        const full = [...path, name].join('.');
        if (seen.has(name)) {
          const { line } = sf.getLineAndCharacterOfPosition(prop.getStart(sf));
          errors.push(`${relative(root, file)}:${line + 1}: duplicate key "${full}"`);
        }
        seen.add(name);
        visit(prop.initializer, [...path, name]);
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((el, i) => visit(el, [...path, String(i)]));
    }
  };
  visit(sf.statements[0].expression, []);
  return JSON.parse(text);
}

// Mirrors the resources built in src/i18n/index.ts.
const resources = {
  ...parseJsonStrict(join(i18nDir, 'it.json')),
  tournaments: parseJsonStrict(join(i18nDir, 'it.tournaments.json')),
};

const keys = new Set();
const flatten = (obj, prefix) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    keys.add(key);
    if (v && typeof v === 'object') flatten(v, key);
  }
};
flatten(resources, '');

// i18next plural and context suffixes: t('x', { count }) resolves x_one, x_other, ...
const SUFFIX = /_(zero|one|two|few|many|other)$/;
const hasKey = (key) => keys.has(key) || [...keys].some((k) => k.replace(SUFFIX, '') === key);

// --- Source scan ----------------------------------------------------------------------------

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) yield p;
  }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let checked = 0;

function checkKeyExpr(expr, sf) {
  const where = () => {
    const { line } = sf.getLineAndCharacterOfPosition(expr.getStart(sf));
    return `${relative(root, sf.fileName)}:${line + 1}`;
  };
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      checked++;
      if (!hasKey(node.text)) errors.push(`${where()}: missing key "${node.text}"`);
    } else if (ts.isTemplateExpression(node)) {
      checked++;
      const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
      const re = new RegExp(`^${parts.map(escapeRe).join('[^.]+')}$`);
      const shown = node.getText(sf);
      if (![...keys].some((k) => re.test(k) || re.test(k.replace(SUFFIX, '')))) {
        errors.push(`${where()}: no key matches ${shown}`);
      }
    } else if (ts.isConditionalExpression(node)) {
      // Only the branches are keys, not the strings compared in the condition.
      visit(node.whenTrue);
      visit(node.whenFalse);
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind !== ts.SyntaxKind.BarBarToken
      && node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) {
      // Comparisons and arithmetic do not produce keys.
    } else if (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      // A computed value (e.g. a lookup table): its strings are not keys themselves.
    } else {
      ts.forEachChild(node, visit);
    }
  };
  visit(expr);
}

for (const file of walk(srcDir)) {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length) {
      const callee = node.expression;
      const isT = (ts.isIdentifier(callee) && callee.text === 't')
        || (ts.isPropertyAccessExpression(callee) && callee.name.text === 't');
      if (isT) checkKeyExpr(node.arguments[0], sf);
    }
    if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'i18nKey' && node.initializer) {
      checkKeyExpr(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer, sf);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (errors.length) {
  console.error(`i18n check failed (${errors.length}):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`i18n check passed: ${checked} key references, ${keys.size} keys in the Italian locale.`);
