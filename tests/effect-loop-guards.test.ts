import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { CourierFraudReport } from '../src/types/index.ts';
import {
  mergeFraudReportMapIfChanged,
  pruneOrderSelectionIfChanged,
} from '../src/components/admin/orders/orderHelpers.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
      out.push(...walkTsFiles(full));
    } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

// 1. Idempotent fraud report merge prevents AdminOrders effect loop
{
  const reportA: CourierFraudReport = {
    phone: '01711111111',
    riskLevel: 'safe',
    totalOrders: 12,
    deliveredOrders: 11,
    cancelledOrders: 1,
    successRate: 92,
    checkedAt: '2026-11-26T08:00:00.000Z',
    courierSource: 'steadfast',
  };

  const prev: Record<string, CourierFraudReport> = {
    'KB-1001': reportA,
  };

  // Same reference -> exact same map identity returned
  const sameRefResult = mergeFraudReportMapIfChanged(prev, { 'KB-1001': reportA });
  assert.equal(sameRefResult, prev, 'Same cached report reference must return prev unchanged');

  // Cloned object with identical fields -> exact same map identity returned
  const clonedResult = mergeFraudReportMapIfChanged(prev, {
    'KB-1001': { ...reportA },
  });
  assert.equal(clonedResult, prev, 'Equal cloned report must return prev unchanged');

  // Empty patch -> exact same map identity returned
  assert.equal(mergeFraudReportMapIfChanged(prev, {}), prev);

  // Changed report -> returns new map with updated value
  const updatedResult = mergeFraudReportMapIfChanged(prev, {
    'KB-1001': { ...reportA, successRate: 85, cancelledOrders: 2 },
  });
  assert.notEqual(updatedResult, prev);
  assert.equal(updatedResult['KB-1001'].successRate, 85);

  // New key added -> returns new map preserving previous keys
  const addedResult = mergeFraudReportMapIfChanged(prev, {
    'KB-1002': { ...reportA, phone: '01822222222' },
  });
  assert.notEqual(addedResult, prev);
  assert.equal(addedResult['KB-1001'], reportA);
  assert.equal(addedResult['KB-1002'].phone, '01822222222');
}

// 2. Idempotent selection pruning prevents array reference churn
{
  const emptyPrev: string[] = [];
  assert.equal(
    pruneOrderSelectionIfChanged(emptyPrev, new Set(['KB-1001'])),
    emptyPrev,
    'Empty selection must preserve array reference'
  );

  const populatedPrev = ['KB-1001', 'KB-1002'];
  assert.equal(
    pruneOrderSelectionIfChanged(populatedPrev, new Set(['KB-1001', 'KB-1002', 'KB-1003'])),
    populatedPrev,
    'Selection with all valid IDs must preserve array reference'
  );

  const pruned = pruneOrderSelectionIfChanged(populatedPrev, new Set(['KB-1001']));
  assert.deepEqual(pruned, ['KB-1001']);
}

// 3. AST invariant: zero Rules-of-Hooks violations (hooks after early return) & zero missing useEffect deps
{
  const hookNames = new Set([
    'useState',
    'useEffect',
    'useLayoutEffect',
    'useMemo',
    'useCallback',
    'useRef',
    'useReducer',
    'useContext',
    'useHistoryModal',
  ]);

  const hookOrderViolations: string[] = [];
  const missingDepsEffects: string[] = [];

  for (const file of walkTsFiles(path.join(ROOT, 'src'))) {
    const code = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(
      file,
      code,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );

    const visit = (node: ts.Node) => {
      if (
        ts.isBlock(node) &&
        (ts.isFunctionDeclaration(node.parent) ||
          ts.isArrowFunction(node.parent) ||
          ts.isFunctionExpression(node.parent))
      ) {
        let earlyReturnLine: number | null = null;
        for (const stmt of node.statements) {
          if (ts.isIfStatement(stmt)) {
            const txt = stmt.thenStatement.getText(sf);
            if (/\breturn\b/.test(txt) && !earlyReturnLine) {
              earlyReturnLine = sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;
            }
          }
          if (earlyReturnLine) {
            const findTopHook = (n: ts.Node) => {
              if (
                ts.isArrowFunction(n) ||
                ts.isFunctionExpression(n) ||
                ts.isFunctionDeclaration(n)
              ) {
                return;
              }
              if (ts.isCallExpression(n)) {
                const expr = n.expression.getText(sf);
                const short = expr.replace(/^React\./, '');
                if (hookNames.has(short) || /^use[A-Z]/.test(short)) {
                  const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
                  hookOrderViolations.push(
                    `${path.relative(ROOT, file)}:${line} (${short} after early return at line ${earlyReturnLine})`
                  );
                }
              }
              ts.forEachChild(n, findTopHook);
            };
            findTopHook(stmt);
          }
        }
      }

      if (ts.isCallExpression(node)) {
        const exprText = node.expression.getText(sf).replace(/^React\./, '');
        if ((exprText === 'useEffect' || exprText === 'useLayoutEffect') && node.arguments.length < 2) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          missingDepsEffects.push(`${path.relative(ROOT, file)}:${line}`);
        }
      }

      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  assert.deepEqual(
    hookOrderViolations,
    [],
    `Found Rules-of-Hooks violations: ${hookOrderViolations.join(', ')}`
  );
  assert.deepEqual(
    missingDepsEffects,
    [],
    `Found useEffect/useLayoutEffect missing dependency arrays: ${missingDepsEffects.join(', ')}`
  );
}

// 4. Source regression checks
{
  const adminOrdersSrc = read('src/components/admin/AdminOrders.tsx');
  assert.ok(adminOrdersSrc.includes('mergeFraudReportMapIfChanged(prev, hydratedByOrder)'));
  assert.ok(adminOrdersSrc.includes('mergeFraudReportMapIfChanged(prev, hydratedByPhone)'));
  assert.ok(adminOrdersSrc.includes('pruneOrderSelectionIfChanged(prev, validIds)'));

  const appSrc = read('src/App.tsx');
  assert.ok(appSrc.includes('const handleRecordHeroSlideMetric = useCallback('));
  assert.ok(appSrc.includes('onRecordSlideMetric={handleRecordHeroSlideMetric}'));
}

console.log('effect-loop-guards.test.ts: ALL PASSED');
