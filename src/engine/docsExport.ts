import type { DiagnosticsReport, ExperimentConfig, ExperimentSnapshot } from '../types';

export function generateMarkdownReport(
  config: ExperimentConfig,
  report: DiagnosticsReport,
  snapshots: ExperimentSnapshot[],
): string {
  const activeFormula =
    config.mode === 'surface'
      ? `z = ${config.equation}`
      : config.mode === 'parametric'
        ? `x(u,v) = ${config.parametricX}\ny(u,v) = ${config.parametricY}\nz(u,v) = ${config.parametricZ}`
        : config.mode === 'vector'
          ? `V(x,y,z) = (${config.vectorX}, ${config.vectorY}, ${config.vectorZ})`
          : `Imported dataset (${config.datasetPoints.length} points)`;

  const paramRows =
    config.parameters.length > 0
      ? config.parameters
          .map(
            (p) =>
              `| \`${p.name}\` | ${p.value} | ± ${p.uncertainty} | ${p.unit || '—'} |`,
          )
          .join('\n')
      : '| *(none)* | — | — | — |';

  const issueLines =
    report.issues.length > 0
      ? report.issues
          .map((i) => `- **[${i.severity.toUpperCase()}] ${i.title}:** ${i.detail}${i.suggestion ? ` _Fix: ${i.suggestion}_` : ''}`)
          .join('\n')
      : '- No issues detected.';

  const snapSection =
    snapshots.length > 0
      ? `\n## Saved Experiment Runs (${snapshots.length})\n\n| Timestamp | Title | Mode | Range | σ_z |\n| :--- | :--- | :--- | :--- | :--- |\n${snapshots
          .map(
            (s) =>
              `| ${new Date(s.timestamp).toLocaleString()} | ${s.config.title} | ${s.config.mode} | [${s.summary.minVal.toFixed(2)}, ${s.summary.maxVal.toFixed(2)}] | ${s.summary.propagatedUncertainty !== null ? `±${s.summary.propagatedUncertainty.toFixed(4)}` : '—'} |`,
          )
          .join('\n')}\n`
      : '';

  return `# ${config.title}

- **Field:** ${config.field}
- **Mode:** \`${config.mode}\`
- **Generated:** ${new Date().toISOString()}
- **Privacy:** Local-first encrypted workbench (AES-256-GCM / PBKDF2-SHA256)

## Mathematical Model

\`\`\`text
${activeFormula}
\`\`\`

## Parameters & Experimental Uncertainties

| Parameter | Value | Uncertainty (σ) | Unit |
| :--- | ---: | ---: | :--- |
${paramRows}

## Statistical & Diagnostic Summary

- **Status:** ${report.valid ? 'Valid' : 'Error'}
- **Samples evaluated:** ${report.totalSamples}
- **Value range:** [${report.minVal.toFixed(4)}, ${report.maxVal.toFixed(4)}]
- **Mean / Std Dev:** ${report.meanVal.toFixed(4)} / ${report.stdDev.toFixed(4)}
- **Propagated uncertainty (σ_z at midpoint):** ${report.propagatedUncertainty !== null ? `±${report.propagatedUncertainty.toFixed(5)}` : 'N/A'}
- **Dominant error source:** ${report.dominantParameter ? `\`${report.dominantParameter}\`` : 'N/A'}
- **Singularities (∞ / NaN / Complex):** ${report.infCount} / ${report.nanCount} / ${report.complexCount}

### Error Solver Findings

${issueLines}

## Research Notes

${config.notes || '_No notes recorded yet._'}
${snapSection}
---
*Exported by SciPrism — Zero-cloud Encrypted Scientific Research Workbench.*
`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
