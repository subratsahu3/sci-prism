# SciPrism

A local-first, encrypted 3D scientific research and equation workbench.

## Features

- **3D Visualization Modes**
  - **Surface `z = f(x, y)`** — Interactive heightfield mesh with colormaps (Viridis, Plasma, Inferno, Ocean), wireframe toggle, and hover raycast coordinates.
  - **Parametric `(x(u,v), y(u,v), z(u,v))`** — 3D manifolds and topologies (e.g., Torus).
  - **Vector Field `V(x, y, z)`** — 3D arrow fields colored by magnitude.
  - **Research Data (`CSV / JSON`)** — Import `(x, y, z)` experimental measurements as a 3D scatter plot with outlier detection.
- **Error Solver & Diagnostics**
  - Safe math parsing via `mathjs` (no `eval`).
  - Syntax error detection with one-click auto-fix suggestions (unbalanced parentheses, `**` → `^`, `ln(` → `log(`).
  - Undefined symbol detection with one-click parameter creation.
  - Domain & stability checks (`NaN`, `∞`, complex values, steep gradients) with red singularity markers plotted directly on the 3D scene.
  - Numerical error propagation ($\sigma_z$) and dominant uncertainty source reporting from parameter uncertainties ($\sigma_p$).
- **Experiment Snapshots & Documentation**
  - Capture reproducible runs (equation, parameters, uncertainties, diagnostics, notes).
  - One-click **Markdown report export** (`.md`).
- **Encrypted Privacy Vault**
  - Zero-cloud local storage using the Web Crypto API: **PBKDF2 (SHA-256, 250,000 iterations)** + **AES-256-GCM** with random salt and IV.
  - Export and import portable encrypted `.sciprism` vault files.

## Quick Start

```bash
npm install
npm run dev
```

Build and typecheck:

```bash
npm run typecheck
npm run build
```
