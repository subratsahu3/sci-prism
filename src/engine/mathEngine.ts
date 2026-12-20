import { compile, parse, type EvalFunction } from 'mathjs';
import type {
  DataPoint3D,
  DiagnosticIssue,
  DiagnosticsReport,
  ExperimentConfig,
  ParameterConfig,
} from '../types';

export interface CompiledSurface {
  fn: EvalFunction | null;
  error: string | null;
}

export function buildScope(
  parameters: ParameterConfig[],
  extras: Record<string, number> = {},
): Record<string, number> {
  const scope: Record<string, number> = {
    pi: Math.PI,
    e: Math.E,
    ...extras,
  };
  for (const p of parameters) {
    scope[p.name] = p.value;
  }
  return scope;
}

export function tryCompileExpression(expr: string): CompiledSurface {
  const trimmed = expr.trim();
  if (!trimmed) {
    return { fn: null, error: 'Expression is empty.' };
  }
  try {
    parse(trimmed);
    const fn = compile(trimmed);
    return { fn, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { fn: null, error: message };
  }
}

export function extractUnknownSymbols(
  expr: string,
  allowedVars: Set<string>,
): string[] {
  try {
    const node = parse(expr);
    const found = new Set<string>();
    const builtins = new Set([
      'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2',
      'sinh', 'cosh', 'tanh', 'exp', 'log', 'log10', 'log2',
      'sqrt', 'abs', 'cbrt', 'pow', 'floor', 'ceil', 'round',
      'min', 'max', 'sign', 'pi', 'e', 'tau',
    ]);
    node.traverse((n: unknown) => {
      const nodeObj = n as { type?: string; name?: string; isSymbolNode?: boolean };
      if (nodeObj.isSymbolNode && nodeObj.name) {
        if (!builtins.has(nodeObj.name) && !allowedVars.has(nodeObj.name)) {
          found.add(nodeObj.name);
        }
      }
    });
    return Array.from(found);
  } catch {
    return [];
  }
}

function buildSyntaxAutoFix(
  config: ExperimentConfig,
  errorMsg: string,
): DiagnosticIssue {
  const expr = config.equation.trim();
  let fixed = expr;
  let suggestion = 'Check parentheses, operators (*, +, -, /, ^), and function names.';
  let autoFix: DiagnosticIssue['autoFix'];

  // Balance missing closing parentheses
  const openCount = (expr.match(/\(/g) ?? []).length;
  const closeCount = (expr.match(/\)/g) ?? []).length;
  if (openCount > closeCount) {
    fixed = expr + ')'.repeat(openCount - closeCount);
    suggestion = `Added ${openCount - closeCount} missing closing parenthesis(es).`;
    autoFix = { label: 'Balance parentheses', patch: { equation: fixed } };
  } else if (expr.includes('**')) {
    fixed = expr.replace(/\*\*/g, '^');
    suggestion = 'Replaced Python-style `**` exponent operator with `^`.';
    autoFix = { label: 'Replace ** with ^', patch: { equation: fixed } };
  } else if (/ln\s*\(/i.test(expr)) {
    fixed = expr.replace(/ln\s*\(/gi, 'log(');
    suggestion = 'Replaced `ln(` with natural logarithm `log(`. ';
    autoFix = { label: 'Replace ln( with log(', patch: { equation: fixed } };
  }

  return {
    id: 'syntax-error',
    severity: 'error',
    category: 'syntax',
    title: 'Equation syntax error',
    detail: errorMsg,
    suggestion,
    autoFix,
  };
}

function isComplexLike(val: unknown): boolean {
  return typeof val === 'object' && val !== null && 're' in val && 'im' in val;
}

export function evaluateSurfaceAndDiagnose(config: ExperimentConfig): {
  gridZ: number[];
  validMask: boolean[];
  report: DiagnosticsReport;
} {
  const issues: DiagnosticIssue[] = [];
  const singularityPoints: [number, number, number][] = [];
  const N = Math.max(8, Math.min(80, Math.round(config.resolution)));
  const totalSamples = N * N;
  const gridZ: number[] = new Array(totalSamples).fill(0);
  const validMask: boolean[] = new Array(totalSamples).fill(false);

  const emptyReport = (): DiagnosticsReport => ({
    valid: false,
    nanCount: 0,
    infCount: 0,
    complexCount: 0,
    highGradientCount: 0,
    totalSamples,
    minVal: 0,
    maxVal: 0,
    meanVal: 0,
    stdDev: 0,
    propagatedUncertainty: null,
    dominantParameter: null,
    sensitivityBreakdown: [],
    issues,
    singularityPoints,
  });

  if (config.mode === 'dataset') {
    const pts = config.datasetPoints;
    if (pts.length === 0) {
      issues.push({
        id: 'dataset-empty',
        severity: 'warning',
        category: 'dataset',
        title: 'No research data loaded',
        detail: 'Import a CSV/JSON dataset (x, y, z) or click "Load Sample Data".',
      });
      return { gridZ, validMask, report: emptyReport() };
    }
    const zs = pts.map((p) => p.z);
    const minVal = Math.min(...zs);
    const maxVal = Math.max(...zs);
    const meanVal = zs.reduce((a, b) => a + b, 0) / zs.length;
    const variance = zs.reduce((a, b) => a + (b - meanVal) ** 2, 0) / zs.length;
    const stdDev = Math.sqrt(variance);
    const outliers = pts.filter((p) => stdDev > 0 && Math.abs(p.z - meanVal) > 2 * stdDev);
    if (outliers.length > 0) {
      issues.push({
        id: 'dataset-outliers',
        severity: 'info',
        category: 'dataset',
        title: `${outliers.length} statistical outlier(s) detected`,
        detail: `Points deviate > 2σ from mean z = ${meanVal.toFixed(3)} (σ = ${stdDev.toFixed(3)}).`,
        suggestion: 'Inspect measurement noise or instrument drift at highlighted points.',
      });
    }
    return {
      gridZ: zs,
      validMask: zs.map(() => true),
      report: {
        valid: true,
        nanCount: 0,
        infCount: 0,
        complexCount: 0,
        highGradientCount: 0,
        totalSamples: pts.length,
        minVal,
        maxVal,
        meanVal,
        stdDev,
        propagatedUncertainty: stdDev,
        dominantParameter: null,
        sensitivityBreakdown: [],
        issues,
        singularityPoints: outliers.map((p) => [p.x, p.y, p.z]),
      },
    };
  }

  if (config.mode === 'parametric') {
    const cx = tryCompileExpression(config.parametricX);
    const cy = tryCompileExpression(config.parametricY);
    const cz = tryCompileExpression(config.parametricZ);
    if (cx.error || cy.error || cz.error) {
      issues.push({
        id: 'param-syntax',
        severity: 'error',
        category: 'syntax',
        title: 'Parametric equation error',
        detail: [cx.error, cy.error, cz.error].filter(Boolean).join(' | '),
      });
      return { gridZ, validMask, report: emptyReport() };
    }
    return {
      gridZ,
      validMask,
      report: {
        valid: true,
        nanCount: 0,
        infCount: 0,
        complexCount: 0,
        highGradientCount: 0,
        totalSamples,
        minVal: -1,
        maxVal: 1,
        meanVal: 0,
        stdDev: 0,
        propagatedUncertainty: null,
        dominantParameter: null,
        sensitivityBreakdown: [],
        issues: [
          {
            id: 'param-ok',
            severity: 'info',
            category: 'domain',
            title: 'Parametric manifold valid',
            detail: 'All three coordinate expressions (x(u,v), y(u,v), z(u,v)) compiled cleanly.',
          },
        ],
        singularityPoints: [],
      },
    };
  }

  if (config.mode === 'vector') {
    const vx = tryCompileExpression(config.vectorX);
    const vy = tryCompileExpression(config.vectorY);
    const vz = tryCompileExpression(config.vectorZ);
    if (vx.error || vy.error || vz.error) {
      issues.push({
        id: 'vec-syntax',
        severity: 'error',
        category: 'syntax',
        title: 'Vector field expression error',
        detail: [vx.error, vy.error, vz.error].filter(Boolean).join(' | '),
      });
      return { gridZ, validMask, report: emptyReport() };
    }
    return {
      gridZ,
      validMask,
      report: {
        valid: true,
        nanCount: 0,
        infCount: 0,
        complexCount: 0,
        highGradientCount: 0,
        totalSamples: Math.pow(Math.min(10, Math.max(4, Math.round(config.resolution))), 3),
        minVal: 0,
        maxVal: 1,
        meanVal: 0,
        stdDev: 0,
        propagatedUncertainty: null,
        dominantParameter: null,
        sensitivityBreakdown: [],
        issues: [
          {
            id: 'vec-ok',
            severity: 'info',
            category: 'domain',
            title: 'Vector field valid',
            detail: '3D field components (Vx, Vy, Vz) compiled cleanly.',
          },
        ],
        singularityPoints: [],
      },
    };
  }

  // Surface mode: full diagnostics + error propagation
  const compiled = tryCompileExpression(config.equation);
  if (compiled.error || !compiled.fn) {
    issues.push(buildSyntaxAutoFix(config, compiled.error ?? 'Unknown error'));
    return { gridZ, validMask, report: emptyReport() };
  }

  const allowedVars = new Set(['x', 'y', ...config.parameters.map((p) => p.name)]);
  const unknown = extractUnknownSymbols(config.equation, allowedVars);
  if (unknown.length > 0) {
    issues.push({
      id: 'unknown-symbols',
      severity: 'error',
      category: 'syntax',
      title: `Undefined symbol(s): ${unknown.join(', ')}`,
      detail: 'Add these as experiment parameters so the solver can evaluate and propagate uncertainty.',
      autoFix: {
        label: `Add parameter(s): ${unknown.join(', ')}`,
        patch: {
          parameters: [
            ...config.parameters,
            ...unknown.map((name) => ({
              name,
              value: 1,
              min: -5,
              max: 5,
              step: 0.1,
              uncertainty: 0.05,
              unit: '',
            })),
          ],
        },
      },
    });
    return { gridZ, validMask, report: emptyReport() };
  }

  const [xMin, xMax] = config.xRange;
  const [yMin, yMax] = config.yRange;
  const dx = (xMax - xMin) / (N - 1);
  const dy = (yMax - yMin) / (N - 1);

  let nanCount = 0;
  let infCount = 0;
  let complexCount = 0;
  let validCount = 0;
  let sum = 0;
  let sumSq = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  const firstBadLoc: { x: number; y: number }[] = [];

  for (let iy = 0; iy < N; iy++) {
    const y = yMin + iy * dy;
    for (let ix = 0; ix < N; ix++) {
      const x = xMin + ix * dx;
      const idx = iy * N + ix;
      const scope = buildScope(config.parameters, { x, y });
      try {
        const raw = compiled.fn.evaluate(scope);
        if (isComplexLike(raw)) {
          complexCount++;
          if (singularityPoints.length < 40) singularityPoints.push([x, y, 0]);
          if (firstBadLoc.length === 0) firstBadLoc.push({ x, y });
          continue;
        }
        const z = Number(raw);
        if (Number.isNaN(z)) {
          nanCount++;
          if (singularityPoints.length < 40) singularityPoints.push([x, y, 0]);
          if (firstBadLoc.length === 0) firstBadLoc.push({ x, y });
        } else if (!Number.isFinite(z)) {
          infCount++;
          if (singularityPoints.length < 40) singularityPoints.push([x, y, 0]);
          if (firstBadLoc.length === 0) firstBadLoc.push({ x, y });
        } else {
          gridZ[idx] = z;
          validMask[idx] = true;
          validCount++;
          sum += z;
          sumSq += z * z;
          if (z < minVal) minVal = z;
          if (z > maxVal) maxVal = z;
        }
      } catch {
        nanCount++;
        if (singularityPoints.length < 40) singularityPoints.push([x, y, 0]);
      }
    }
  }

  if (validCount === 0) {
    minVal = 0;
    maxVal = 0;
  }
  const meanVal = validCount > 0 ? sum / validCount : 0;
  const variance = validCount > 0 ? Math.max(0, sumSq / validCount - meanVal * meanVal) : 0;
  const stdDev = Math.sqrt(variance);

  // Detect extreme gradients (possible numerical blow-up / cliff)
  let highGradientCount = 0;
  const gradThreshold = Math.max(8, stdDev * 10);
  for (let iy = 1; iy < N - 1; iy++) {
    for (let ix = 1; ix < N - 1; ix++) {
      const idx = iy * N + ix;
      if (!validMask[idx]) continue;
      if (validMask[idx - 1] && validMask[idx + 1]) {
        const dzdx = Math.abs(gridZ[idx + 1] - gridZ[idx - 1]) / (2 * dx);
        if (dzdx > gradThreshold) {
          highGradientCount++;
          if (singularityPoints.length < 40) {
            singularityPoints.push([xMin + ix * dx, yMin + iy * dy, Math.max(-5, Math.min(5, gridZ[idx]))]);
          }
        }
      }
    }
  }

  if (nanCount > 0 || infCount > 0) {
    const loc = firstBadLoc[0];
    const hasDiv = config.equation.includes('/');
    issues.push({
      id: 'domain-singularity',
      severity: 'warning',
      category: 'domain',
      title: `Numerical singularity detected (${infCount} ∞, ${nanCount} NaN)`,
      detail: loc
        ? `First unstable sample near (x=${loc.x.toFixed(2)}, y=${loc.y.toFixed(2)}). Red markers show affected points in 3D.`
        : 'Equation produces undefined values inside the current domain.',
      suggestion: hasDiv
        ? 'Add a small softening term (+ 0.05) to denominators or restrict the x/y range.'
        : 'Check square roots, logarithms, and tangent asymptotes over the active domain.',
      location: loc,
    });
  }

  if (complexCount > 0) {
    issues.push({
      id: 'complex-values',
      severity: 'warning',
      category: 'domain',
      title: `${complexCount} complex-valued sample(s) skipped`,
      detail: 'Roots or logarithms of negative numbers produced imaginary components outside real 3D space.',
      suggestion: 'Wrap arguments in `abs(...)` if you want the real-valued magnitude envelope.',
      autoFix: config.equation.includes('sqrt(')
        ? {
            label: 'Wrap sqrt() arg with abs()',
            patch: { equation: config.equation.replace(/sqrt\(([^)]+)\)/g, 'sqrt(abs($1))') },
          }
        : undefined,
    });
  }

  if (highGradientCount > 0) {
    issues.push({
      id: 'high-gradient',
      severity: 'info',
      category: 'stability',
      title: `Steep gradient in ${highGradientCount} region(s)`,
      detail: 'Rapidly changing slopes can cause aliasing at low mesh resolution.',
      suggestion: 'Increase mesh resolution or soften sharp peaks for smoother integration.',
    });
  }

  // Numerical uncertainty propagation at the midpoint (x0, y0)
  const midX = (xMin + xMax) / 2;
  const midY = (yMin + yMax) / 2;
  const sensitivityBreakdown: { name: string; contribution: number; partial: number }[] = [];
  let sumVar = 0;

  if (config.parameters.length > 0 && validCount > 0) {
    for (const p of config.parameters) {
      const h = Math.max(1e-5, Math.abs(p.value) * 1e-4);
      const scopePlus = buildScope(config.parameters, { x: midX, y: midY, [p.name]: p.value + h });
      const scopeMinus = buildScope(config.parameters, { x: midX, y: midY, [p.name]: p.value - h });
      try {
        const zp = Number(compiled.fn.evaluate(scopePlus));
        const zm = Number(compiled.fn.evaluate(scopeMinus));
        if (Number.isFinite(zp) && Number.isFinite(zm)) {
          const partial = (zp - zm) / (2 * h);
          const contrib = (partial * p.uncertainty) ** 2;
          sumVar += contrib;
          sensitivityBreakdown.push({ name: p.name, contribution: contrib, partial });
        }
      } catch {
        // Ignore derivative failure for singular midpoint
      }
    }
  }

  const propagatedUncertainty = sensitivityBreakdown.length > 0 ? Math.sqrt(sumVar) : null;
  let dominantParameter: string | null = null;
  if (sensitivityBreakdown.length > 0 && sumVar > 0) {
    sensitivityBreakdown.sort((a, b) => b.contribution - a.contribution);
    dominantParameter = sensitivityBreakdown[0].name;
  }

  if (issues.length === 0) {
    issues.push({
      id: 'all-clear',
      severity: 'info',
      category: 'domain',
      title: 'Domain numerically stable',
      detail: `Evaluated ${validCount}/${totalSamples} real finite samples with zero singularities.`,
    });
  }

  return {
    gridZ,
    validMask,
    report: {
      valid: true,
      nanCount,
      infCount,
      complexCount,
      highGradientCount,
      totalSamples,
      minVal,
      maxVal,
      meanVal,
      stdDev,
      propagatedUncertainty,
      dominantParameter,
      sensitivityBreakdown,
      issues,
      singularityPoints,
    },
  };
}

export function parseDatasetText(text: string): { points: DataPoint3D[]; error: string | null } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { points: [], error: 'Dataset text is empty.' };
  }

  // Try JSON first
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const arr = Array.isArray(parsed) ? parsed : (parsed as { data?: unknown[] }).data;
      if (!Array.isArray(arr)) {
        return { points: [], error: 'JSON must be an array of {x, y, z} objects.' };
      }
      const points: DataPoint3D[] = [];
      for (const item of arr) {
        const obj = item as Record<string, unknown>;
        const x = Number(obj.x);
        const y = Number(obj.y);
        const z = Number(obj.z);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          points.push({ x, y, z });
        }
      }
      if (points.length === 0) {
        return { points: [], error: 'No valid numeric {x, y, z} rows found in JSON.' };
      }
      return { points, error: null };
    } catch {
      return { points: [], error: 'Invalid JSON syntax.' };
    }
  }

  // Otherwise parse CSV
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const points: DataPoint3D[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(/[,\s;]+/).filter(Boolean);
    if (parts.length < 3) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const z = Number(parts[2]);
    if (i === 0 && (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z))) {
      continue; // Header row
    }
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      points.push({ x, y, z });
    }
  }

  if (points.length === 0) {
    return { points: [], error: 'No valid x,y,z numeric rows found in CSV.' };
  }
  return { points, error: null };
}
