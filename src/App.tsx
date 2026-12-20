import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  ColormapName,
  ExperimentConfig,
  ExperimentSnapshot,
  VaultEnvelope,
  VisualizationMode,
} from './types';
import { PRESET_EXPERIMENTS, SAMPLE_DATASET_CSV } from './presets';
import { evaluateSurfaceAndDiagnose, parseDatasetText } from './engine/mathEngine';
import {
  VAULT_STORAGE_KEY,
  decryptVault,
  encryptVault,
  isValidVaultEnvelope,
} from './engine/crypto';
import { downloadTextFile, generateMarkdownReport } from './engine/docsExport';
import { Viewport3D } from './components/Viewport3D';

type RightTab = 'solver' | 'docs' | 'vault';

function cloneExperiment(exp: ExperimentConfig): ExperimentConfig {
  return JSON.parse(JSON.stringify(exp)) as ExperimentConfig;
}

export function App() {
  const [config, setConfig] = useState<ExperimentConfig>(() =>
    cloneExperiment(PRESET_EXPERIMENTS[0]),
  );
  const [snapshots, setSnapshots] = useState<ExperimentSnapshot[]>([]);
  const [activeTab, setActiveTab] = useState<RightTab>('solver');

  // Dataset import state
  const [datasetText, setDatasetText] = useState('');
  const [datasetError, setDatasetError] = useState<string | null>(null);

  // Privacy Vault state
  const [passphrase, setPassphrase] = useState('');
  const [hasStoredVault, setHasStoredVault] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(VAULT_STORAGE_KEY));
    } catch {
      return false;
    }
  });
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultMessage, setVaultMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Live evaluation + Error Solver diagnostics
  const { gridZ, validMask, report } = useMemo(
    () => evaluateSurfaceAndDiagnose(config),
    [config],
  );

  const updateConfig = (patch: Partial<ExperimentConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const updateParameter = (name: string, patch: Partial<ExperimentConfig['parameters'][number]>) => {
    setConfig((prev) => ({
      ...prev,
      parameters: prev.parameters.map((p) => (p.name === name ? { ...p, ...patch } : p)),
    }));
  };

  const handleSelectPreset = (preset: ExperimentConfig) => {
    setConfig(cloneExperiment(preset));
    setDatasetError(null);
  };

  const handleLoadSampleData = () => {
    setDatasetText(SAMPLE_DATASET_CSV);
    const { points, error } = parseDatasetText(SAMPLE_DATASET_CSV);
    setDatasetError(error);
    if (!error) {
      updateConfig({
        mode: 'dataset',
        title: 'Experimental 3D Scatter Data',
        field: 'Lab Measurement',
        datasetPoints: points,
      });
    }
  };

  const handleApplyDataset = () => {
    const { points, error } = parseDatasetText(datasetText);
    setDatasetError(error);
    if (!error) {
      updateConfig({ mode: 'dataset', datasetPoints: points });
    }
  };

  const handleSaveSnapshot = () => {
    const snap: ExperimentSnapshot = {
      id: `snap-${Date.now()}`,
      timestamp: new Date().toISOString(),
      config: cloneExperiment(config),
      summary: {
        valid: report.valid,
        issueCount: report.issues.filter((i) => i.severity !== 'info').length,
        minVal: report.minVal,
        maxVal: report.maxVal,
        propagatedUncertainty: report.propagatedUncertainty,
      },
    };
    setSnapshots((prev) => [snap, ...prev]);
    setActiveTab('docs');
  };

  const handleExportMarkdown = () => {
    const md = generateMarkdownReport(config, report, snapshots);
    const slug = config.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    downloadTextFile(`${slug || 'experiment'}-report.md`, md, 'text/markdown;charset=utf-8');
  };

  // Vault handlers
  const handleEncryptAndSave = async () => {
    setVaultMessage(null);
    try {
      const envelope = await encryptVault(
        {
          workspaceName: config.title,
          current: config,
          snapshots,
          updatedAt: new Date().toISOString(),
        },
        passphrase,
      );
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(envelope));
      setHasStoredVault(true);
      setVaultUnlocked(true);
      setVaultMessage({
        kind: 'ok',
        text: 'Workspace encrypted (AES-256-GCM) and saved locally.',
      });
    } catch (err) {
      setVaultMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Encryption failed.',
      });
    }
  };

  const handleUnlockVault = async () => {
    setVaultMessage(null);
    try {
      const raw = localStorage.getItem(VAULT_STORAGE_KEY);
      if (!raw) {
        setVaultMessage({ kind: 'err', text: 'No encrypted vault found in local storage.' });
        return;
      }
      const parsed = JSON.parse(raw) as unknown;
      if (!isValidVaultEnvelope(parsed)) {
        throw new Error('Stored vault file is malformed.');
      }
      const payload = await decryptVault(parsed, passphrase);
      setConfig(payload.current);
      setSnapshots(payload.snapshots ?? []);
      setVaultUnlocked(true);
      setVaultMessage({
        kind: 'ok',
        text: `Unlocked "${payload.workspaceName}" (${payload.snapshots?.length ?? 0} saved runs).`,
      });
    } catch (err) {
      setVaultMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Decryption failed.',
      });
    }
  };

  const handleExportEncryptedFile = async () => {
    setVaultMessage(null);
    try {
      const envelope = await encryptVault(
        {
          workspaceName: config.title,
          current: config,
          snapshots,
          updatedAt: new Date().toISOString(),
        },
        passphrase,
      );
      downloadTextFile(
        `sciprism-vault-${new Date().toISOString().slice(0, 10)}.sciprism`,
        JSON.stringify(envelope, null, 2),
        'application/json',
      );
      setVaultMessage({
        kind: 'ok',
        text: 'Encrypted .sciprism vault file downloaded.',
      });
    } catch (err) {
      setVaultMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    }
  };

  const handleImportEncryptedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVaultMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!isValidVaultEnvelope(parsed)) {
        throw new Error('Selected file is not a valid .sciprism encrypted vault.');
      }
      const payload = await decryptVault(parsed as VaultEnvelope, passphrase);
      setConfig(payload.current);
      setSnapshots(payload.snapshots ?? []);
      setVaultUnlocked(true);
      setVaultMessage({ kind: 'ok', text: `Imported & decrypted "${payload.workspaceName}".` });
    } catch (err) {
      setVaultMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not decrypt imported file.',
      });
    }
  };

  const issueWarningCount = report.issues.filter((i) => i.severity !== 'info').length;

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Sparkles size={16} />
          </div>
          <div>
            <div className="brand-title">SciPrism</div>
            <div className="brand-sub">3D Scientific Research &amp; Equation Workbench</div>
          </div>
        </div>

        <div className="topbar-actions">
          <span className={`vault-chip ${vaultUnlocked ? 'unlocked' : 'locked'}`}>
            {vaultUnlocked ? <ShieldCheck size={12} /> : <Lock size={12} />}
            {vaultUnlocked ? 'AES-256-GCM Unlocked' : hasStoredVault ? 'Encrypted Vault Stored' : 'Local-Only Session'}
          </span>
          <button className="btn btn-sm" onClick={handleSaveSnapshot} title="Save experiment snapshot">
            <Camera size={13} /> Snapshot
          </button>
          <button className="btn btn-sm btn-primary" onClick={handleExportMarkdown}>
            <Download size={13} /> Export Docs
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="workspace-grid">
        {/* Left Sidebar: Presets, Equation, Parameters */}
        <aside className="sidebar">
          <div className="section">
            <div className="section-label">Visualization Mode</div>
            <div className="mode-pills">
              {(['surface', 'parametric', 'vector', 'dataset'] as VisualizationMode[]).map((m) => (
                <button
                  key={m}
                  className={`mode-pill ${config.mode === m ? 'active' : ''}`}
                  onClick={() => updateConfig({ mode: m })}
                >
                  {m === 'surface' ? 'f(x,y)' : m === 'parametric' ? 'Param' : m === 'vector' ? 'Vector' : 'Data'}
                </button>
              ))}
            </div>
          </div>

          <div className="section">
            <div className="section-label">Research Presets</div>
            <div className="preset-grid">
              {PRESET_EXPERIMENTS.map((p) => (
                <button
                  key={p.id}
                  className={`preset-card ${config.id === p.id && config.mode === p.mode ? 'active' : ''}`}
                  onClick={() => handleSelectPreset(p)}
                >
                  <span className="preset-title">{p.title}</span>
                  <span className="preset-field">{p.field}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="section">
            <div className="section-label">Experiment Title</div>
            <input
              type="text"
              value={config.title}
              onChange={(e) => updateConfig({ title: e.target.value })}
            />
          </div>

          {config.mode === 'surface' && (
            <div className="section">
              <div className="section-label">
                <span>Surface Equation z = f(x, y)</span>
              </div>
              <textarea
                className="equation-input"
                value={config.equation}
                onChange={(e) => updateConfig({ equation: e.target.value })}
                spellCheck={false}
              />
            </div>
          )}

          {config.mode === 'parametric' && (
            <div className="section">
              <div className="section-label">Parametric Equations (u, v)</div>
              <input
                className="mono"
                value={config.parametricX}
                onChange={(e) => updateConfig({ parametricX: e.target.value })}
                placeholder="x(u, v)"
              />
              <input
                className="mono"
                value={config.parametricY}
                onChange={(e) => updateConfig({ parametricY: e.target.value })}
                placeholder="y(u, v)"
              />
              <input
                className="mono"
                value={config.parametricZ}
                onChange={(e) => updateConfig({ parametricZ: e.target.value })}
                placeholder="z(u, v)"
              />
            </div>
          )}

          {config.mode === 'vector' && (
            <div className="section">
              <div className="section-label">Vector Field V(x, y, z)</div>
              <input
                className="mono"
                value={config.vectorX}
                onChange={(e) => updateConfig({ vectorX: e.target.value })}
                placeholder="Vx(x, y, z)"
              />
              <input
                className="mono"
                value={config.vectorY}
                onChange={(e) => updateConfig({ vectorY: e.target.value })}
                placeholder="Vy(x, y, z)"
              />
              <input
                className="mono"
                value={config.vectorZ}
                onChange={(e) => updateConfig({ vectorZ: e.target.value })}
                placeholder="Vz(x, y, z)"
              />
            </div>
          )}

          {config.mode === 'dataset' && (
            <div className="section">
              <div className="section-label">
                <span>Import CSV / JSON (x, y, z)</span>
                <button className="btn btn-sm" onClick={handleLoadSampleData}>
                  Sample
                </button>
              </div>
              <textarea
                className="equation-input"
                rows={4}
                placeholder="x,y,z&#10;0,0,1.2&#10;1,1,2.4"
                value={datasetText}
                onChange={(e) => setDatasetText(e.target.value)}
              />
              {datasetError && <div className="feedback-banner err">{datasetError}</div>}
              <button className="btn btn-primary btn-sm" onClick={handleApplyDataset}>
                <Upload size={12} /> Plot Dataset in 3D
              </button>
            </div>
          )}

          {config.mode !== 'dataset' && config.parameters.length > 0 && (
            <div className="section">
              <div className="section-label">Parameters &amp; Uncertainty (σ)</div>
              {config.parameters.map((p) => (
                <div className="param-card" key={p.name}>
                  <div className="param-header">
                    <span className="param-name">{p.name}</span>
                    <span className="param-val">
                      {p.value.toFixed(2)} {p.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={p.value}
                    onChange={(e) => updateParameter(p.name, { value: Number(e.target.value) })}
                  />
                  <div className="param-uncertainty-row">
                    <span>± σ ({p.name}):</span>
                    <input
                      type="number"
                      step={0.01}
                      min={0}
                      value={p.uncertainty}
                      onChange={(e) =>
                        updateParameter(p.name, { uncertainty: Math.max(0, Number(e.target.value)) })
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="section">
            <div className="section-label">Display &amp; Rendering</div>
            <div className="row-2">
              <select
                value={config.colormap}
                onChange={(e) => updateConfig({ colormap: e.target.value as ColormapName })}
              >
                <option value="viridis">Viridis</option>
                <option value="plasma">Plasma</option>
                <option value="inferno">Inferno</option>
                <option value="ocean">Ocean</option>
              </select>
              <input
                type="number"
                min={config.mode === 'vector' ? 4 : 12}
                max={config.mode === 'vector' ? 8 : 76}
                value={config.resolution}
                onChange={(e) => updateConfig({ resolution: Number(e.target.value) })}
                title="Mesh / Grid resolution"
              />
            </div>
            <div className="row-2">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={config.wireframe}
                  onChange={(e) => updateConfig({ wireframe: e.target.checked })}
                />
                Wireframe
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={config.showSingularities}
                  onChange={(e) => updateConfig({ showSingularities: e.target.checked })}
                />
                Error markers
              </label>
            </div>
          </div>
        </aside>

        {/* Center: 3D Interactive Viewport */}
        <main style={{ minHeight: 0, minWidth: 0 }}>
          <Viewport3D config={config} gridZ={gridZ} validMask={validMask} report={report} />
        </main>

        {/* Right Inspector: Error Solver / Docs / Privacy Vault */}
        <aside className="inspector">
          <div className="inspector-tabs">
            <button
              className={`tab-btn ${activeTab === 'solver' ? 'active' : ''}`}
              onClick={() => setActiveTab('solver')}
            >
              <Activity size={13} /> Solver {issueWarningCount > 0 ? `(${issueWarningCount})` : ''}
            </button>
            <button
              className={`tab-btn ${activeTab === 'docs' ? 'active' : ''}`}
              onClick={() => setActiveTab('docs')}
            >
              <BookOpen size={13} /> Docs ({snapshots.length})
            </button>
            <button
              className={`tab-btn ${activeTab === 'vault' ? 'active' : ''}`}
              onClick={() => setActiveTab('vault')}
            >
              <Lock size={13} /> Vault
            </button>
          </div>

          <div className="inspector-body">
            {activeTab === 'solver' && (
              <>
                <div className="metrics-grid">
                  <div className="metric-card">
                    <div className="metric-label">Status</div>
                    <div className="metric-value" style={{ color: report.valid ? 'var(--ok)' : 'var(--err)' }}>
                      {report.valid ? 'SOLVABLE' : 'ERROR'}
                    </div>
                  </div>
                  <div className="metric-card">
                    <div className="metric-label">Samples</div>
                    <div className="metric-value">{report.totalSamples}</div>
                  </div>
                  <div className="metric-card">
                    <div className="metric-label">Range (min / max)</div>
                    <div className="metric-value" style={{ fontSize: 11.5 }}>
                      {report.minVal.toFixed(2)} / {report.maxVal.toFixed(2)}
                    </div>
                  </div>
                  <div className="metric-card">
                    <div className="metric-label">Error Prop (σ_z)</div>
                    <div className="metric-value" style={{ color: 'var(--accent)' }}>
                      {report.propagatedUncertainty !== null
                        ? `±${report.propagatedUncertainty.toFixed(4)}`
                        : '—'}
                    </div>
                  </div>
                </div>

                {report.dominantParameter && (
                  <div className="vault-status-box">
                    <strong>Dominant uncertainty source:</strong>{' '}
                    <span className="mono" style={{ color: 'var(--accent)' }}>
                      {report.dominantParameter}
                    </span>{' '}
                    contributes the largest variance to z at the domain midpoint.
                  </div>
                )}

                <div className="section">
                  <div className="section-label">Diagnostic Findings &amp; Auto-Fixes</div>
                  {report.issues.map((issue) => (
                    <div key={issue.id} className={`issue-card ${issue.severity}`}>
                      <div className="issue-title">
                        {issue.severity === 'info' ? (
                          <CheckCircle2 size={13} color="#38bdf8" />
                        ) : (
                          <AlertTriangle
                            size={13}
                            color={issue.severity === 'error' ? '#f87171' : '#fbbf24'}
                          />
                        )}
                        {issue.title}
                      </div>
                      <div className="issue-detail">{issue.detail}</div>
                      {issue.suggestion && (
                        <div className="issue-suggestion">Tip: {issue.suggestion}</div>
                      )}
                      {issue.autoFix && (
                        <div style={{ marginTop: 4 }}>
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() => updateConfig(issue.autoFix!.patch)}
                          >
                            Apply fix: {issue.autoFix.label}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {activeTab === 'docs' && (
              <>
                <div className="section">
                  <div className="section-label">Research Notes</div>
                  <textarea
                    rows={5}
                    placeholder="Record hypotheses, observations, lab conditions, and conclusions..."
                    value={config.notes}
                    onChange={(e) => updateConfig({ notes: e.target.value })}
                  />
                  <div className="btn-row">
                    <button className="btn btn-sm btn-primary" onClick={handleExportMarkdown}>
                      <FileText size={12} /> Download Markdown Report
                    </button>
                    <button className="btn btn-sm" onClick={handleSaveSnapshot}>
                      <Plus size={12} /> Save Run
                    </button>
                  </div>
                </div>

                <div className="section">
                  <div className="section-label">Saved Experiment Runs</div>
                  {snapshots.length === 0 ? (
                    <div className="vault-status-box">
                      No snapshots yet. Click <strong>Snapshot</strong> to capture the current
                      equation, parameters, uncertainties, and diagnostics.
                    </div>
                  ) : (
                    snapshots.map((snap) => (
                      <div className="snapshot-card" key={snap.id}>
                        <div className="snapshot-top">
                          <strong style={{ fontSize: 12 }}>{snap.config.title}</strong>
                          <button
                            className="btn btn-sm"
                            onClick={() =>
                              setSnapshots((prev) => prev.filter((s) => s.id !== snap.id))
                            }
                            title="Delete snapshot"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                        <div className="muted" style={{ fontSize: 10.5 }}>
                          {new Date(snap.timestamp).toLocaleString()} · {snap.config.mode}
                        </div>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--accent)' }}>
                          {snap.config.mode === 'surface' ? snap.config.equation : snap.config.mode}
                        </div>
                        <button
                          className="btn btn-sm"
                          onClick={() => setConfig(cloneExperiment(snap.config))}
                        >
                          Restore Run
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {activeTab === 'vault' && (
              <>
                <div className="vault-status-box">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ok)', fontWeight: 600 }}>
                    <ShieldCheck size={14} /> Zero-Knowledge Local Encryption
                  </div>
                  <div>
                    All experiments, equations, datasets, and documentation stay in your browser.
                    Nothing is uploaded to any server. Vaults are encrypted with{' '}
                    <strong>AES-256-GCM</strong> using a key derived via{' '}
                    <strong>PBKDF2-SHA256 (250,000 iterations)</strong> with random salt and IV.
                  </div>
                </div>

                <div className="section">
                  <div className="section-label">Vault Passphrase (min 6 chars)</div>
                  <input
                    type="password"
                    placeholder="Enter secret passphrase..."
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                  />
                  <div className="btn-row">
                    <button
                      className="btn btn-primary"
                      onClick={handleEncryptAndSave}
                      disabled={passphrase.length < 6}
                    >
                      <Lock size={13} /> Encrypt &amp; Save
                    </button>
                    <button
                      className="btn"
                      onClick={handleUnlockVault}
                      disabled={!hasStoredVault || passphrase.length < 6}
                    >
                      <Unlock size={13} /> Unlock
                    </button>
                  </div>
                </div>

                <div className="section">
                  <div className="section-label">Portable Encrypted File (.sciprism)</div>
                  <div className="btn-row">
                    <button
                      className="btn btn-sm"
                      onClick={handleExportEncryptedFile}
                      disabled={passphrase.length < 6}
                    >
                      <Download size={12} /> Export Encrypted
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={passphrase.length < 6}
                    >
                      <Upload size={12} /> Import &amp; Decrypt
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".sciprism,.json"
                      style={{ display: 'none' }}
                      onChange={handleImportEncryptedFile}
                    />
                  </div>
                  <div className="muted" style={{ fontSize: 10.5 }}>
                    Tip: Enter your passphrase first, then export or import a `.sciprism` file.
                  </div>
                </div>

                {vaultMessage && (
                  <div className={`feedback-banner ${vaultMessage.kind}`}>{vaultMessage.text}</div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
export default App;
