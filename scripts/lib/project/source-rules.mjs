// Source rules: musts a syntax check can take over (APP-1988). Each file is
// parsed with the project's own TypeScript, so comments, strings, regexes and
// JSX text never trip a rule; check-project loads it from the scanned repo and
// skips these rules when it is not installed. Biome would give editor feedback,
// but apps merge the baseline fragment by hand, so a rule there reaches no
// repo. The src/ui boundary and literal font sizes are left to
// check-mobile-structure.mjs (mobile-structure.md), which every app runs.

const CODE = /\.(c|m)?[jt]sx?$/;
export const SKIP_DIRS = new Set(['node_modules', '_generated', 'dist', 'build', '.output', '.expo', '.turbo', '.next', 'coverage', '__tests__', '__fixtures__', '__mocks__', 'prototypes', 'ios', 'android']);
const SKIP_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/;

// Module specifiers: import and export declarations, `import x = require()`,
// dynamic `import()` and `require()` with a literal argument.
function specifiers(ts, node, found) {
  const literal = expression => expression && (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) ? expression : undefined;
  let spec;
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) spec = literal(node.moduleSpecifier);
  else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) spec = literal(node.moduleReference.expression);
  else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) spec = literal(node.arguments[0]);
  if (spec) found.push({ node: spec, spec: spec.text });
}

const name = node => node && (node.text ?? node.escapedText);

export const SOURCE_RULES = [
  {
    id: 'deep-generated',
    standard: 'repo-layout',
    files: path => /^apps\/mobile\/(src|app)\//.test(path) && path !== 'apps/mobile/src/convex/api.ts',
    visit: (ts, node, hit) => { const found = []; specifiers(ts, node, found); for (const { node: at, spec } of found) if (/(^|\/)convex\/_generated(\/|$)/.test(spec)) hit(at); },
    message: 'imports convex/_generated directly; import api, Doc and Id from apps/mobile/src/convex/api.ts',
  },
  {
    id: 'ctx-auth',
    standard: 'convex',
    // The auth helpers live in convex/lib (lib/auth.ts, and a scope-aware
    // reader beside it in some apps); a read anywhere else is a public
    // function resolving its caller on its own, whatever its context is named.
    files: path => path.startsWith('convex/') && path !== 'convex/lib.ts' && !path.startsWith('convex/lib/'),
    visit: (ts, node, hit) => {
      if ((ts.isPropertyAccessExpression(node) || ts.isBindingElement(node)) && name(node.propertyName ?? node.name) === 'getUserIdentity') hit(ts.isPropertyAccessExpression(node) ? node.name : node);
    },
    message: 'reads the identity (getUserIdentity) outside convex/lib; resolve the caller with requireUserId or getOptionalUserId from convex/lib/auth.ts',
  },
  {
    id: 'react-in-domain',
    standard: 'i18n',
    files: path => /^packages\/[^/]+\/src\//.test(path),
    visit: (ts, node, hit) => { const found = []; specifiers(ts, node, found); for (const { node: at, spec } of found) if (spec === 'react' || spec === 'react-native') hit(at); },
    message: 'a pure domain module imports React; take what it needs as arguments',
  },
  {
    id: 'copy-dictionary',
    standard: 'i18n',
    files: path => /^(apps|packages|src)\//.test(path) && /-copy\.[cm]?[jt]sx?$/.test(path),
    file: true,
    message: 'a *-copy dictionary beside components; move its text into the catalog',
  },
  {
    id: 'history-back',
    standard: 'web-design',
    files: path => /^(src|apps\/(?!mobile\/)[^/]+\/src)\//.test(path),
    visit: (ts, node, hit) => {
      if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || name(node.expression.name) !== 'back') return;
      const target = node.expression.expression;
      if ((ts.isIdentifier(target) && target.text === 'history') || (ts.isPropertyAccessExpression(target) && name(target.name) === 'history')) hit(node);
    },
    message: "calls history.back(); point Back at the parent's address",
  },
];

export const scansPath = path => CODE.test(path) && !SKIP_FILE.test(path) && !path.split('/').some(part => SKIP_DIRS.has(part));

function scriptKind(ts, path) {
  if (/\.tsx$/.test(path)) return ts.ScriptKind.TSX;
  if (/\.[cm]?ts$/.test(path)) return ts.ScriptKind.TS;
  return /\.jsx$/.test(path) ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
}

// The findings of every rule for one file: { id, standard, line, message }.
export function sourceProblems(ts, path, text) {
  if (!scansPath(path)) return [];
  const rules = SOURCE_RULES.filter(rule => rule.files(path));
  if (!rules.length) return [];
  const problems = [];
  for (const rule of rules.filter(rule => rule.file)) problems.push({ id: rule.id, standard: rule.standard, line: 1, message: rule.message });
  const visitors = rules.filter(rule => rule.visit);
  if (!visitors.length) return problems;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKind(ts, path));
  const walk = node => {
    for (const rule of visitors) rule.visit(ts, node, at => problems.push({ id: rule.id, standard: rule.standard, line: source.getLineAndCharacterOfPosition(at.getStart(source)).line + 1, message: rule.message }));
    ts.forEachChild(node, walk);
  };
  walk(source);
  return problems;
}

// The top folders the rules read, so the scan skips the rest of the repo.
export const SOURCE_ROOTS = ['apps', 'convex', 'packages', 'src'];
