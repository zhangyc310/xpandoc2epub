// 字号规则与继承数值验证 — root-rem / container-em numerical model.
// Not a browser or reading-system renderer.

export const LABEL = '字号规则与继承数值验证';
export const RATIO_EPS = 0.0001;
export const ROOT_PX = Object.freeze([12, 16, 20, 24]);

export const ROOT_REM_CASES = Object.freeze([
  { rem: 1.5, expectedPx: Object.freeze([18, 24, 30, 36]) },
  { rem: 0.875, expectedPx: Object.freeze([10.5, 14, 17.5, 21]) },
]);

export function applyRootRem(rem, rootPx) {
  return rem * rootPx;
}

export function applyContainerEm(em, parentPx) {
  return em * parentPx;
}

export function ratioFromPx(px, rootPx) {
  return px / rootPx;
}

export function evaluateRootRem(cases = ROOT_REM_CASES, roots = ROOT_PX, eps = RATIO_EPS) {
  const rows = [];
  const failures = [];
  for (const spec of cases) {
    spec.expectedPx.forEach((want, i) => {
      const root = roots[i];
      const got = applyRootRem(spec.rem, root);
      const path = `model.${spec.rem}rem[root=${root}px]`;
      const row = {
        path,
        rem: spec.rem,
        rootPx: root,
        expectedPx: want,
        actualPx: got,
        expectedRatio: spec.rem,
        actualRatio: ratioFromPx(got, root),
      };
      rows.push(row);
      const pxOk = Math.abs(got - want) <= eps * Math.max(1, Math.abs(want));
      const ratioOk = Math.abs(row.actualRatio - spec.rem) <= eps;
      if (!pxOk || !ratioOk) {
        failures.push({
          path,
          expected: want,
          actual: got,
          message: `${path}: expected ${want}px (${spec.rem} × ${root}), got ${got}`,
        });
      }
    });
  }
  return { label: LABEL, rows, failures, ok: failures.length === 0 };
}
