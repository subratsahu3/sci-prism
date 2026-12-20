export type VisualizationMode = 'surface' | 'parametric' | 'vector' | 'dataset';

export type ColormapName = 'viridis' | 'plasma' | 'inferno' | 'ocean';

export interface ParameterConfig {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  uncertainty: number;
  unit?: string;
}

export interface DiagnosticIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category: 'syntax' | 'domain' | 'stability' | 'uncertainty' | 'dataset';
  title: string;
  detail: string;
  suggestion?: string;
  autoFix?: {
    label: string;
    patch: Partial<ExperimentConfig>;
  };
  location?: { x: number; y: number };
}

export interface DiagnosticsReport {
  valid: boolean;
  nanCount: number;
  infCount: number;
  complexCount: number;
  highGradientCount: number;
  totalSamples: number;
  minVal: number;
  maxVal: number;
  meanVal: number;
  stdDev: number;
  propagatedUncertainty: number | null;
  dominantParameter: string | null;
  sensitivityBreakdown: { name: string; contribution: number; partial: number }[];
  issues: DiagnosticIssue[];
  singularityPoints: [number, number, number][];
}

export interface DataPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface ExperimentConfig {
  id: string;
  title: string;
  field: string;
  mode: VisualizationMode;
  equation: string;
  parametricX: string;
  parametricY: string;
  parametricZ: string;
  vectorX: string;
  vectorY: string;
  vectorZ: string;
  xRange: [number, number];
  yRange: [number, number];
  uRange: [number, number];
  vRange: [number, number];
  resolution: number;
  colormap: ColormapName;
  wireframe: boolean;
  showSingularities: boolean;
  parameters: ParameterConfig[];
  notes: string;
  datasetPoints: DataPoint3D[];
}

export interface ExperimentSnapshot {
  id: string;
  timestamp: string;
  config: ExperimentConfig;
  summary: {
    valid: boolean;
    issueCount: number;
    minVal: number;
    maxVal: number;
    propagatedUncertainty: number | null;
  };
}

export interface VaultEnvelope {
  version: 1;
  algorithm: 'AES-GCM';
  kdf: 'PBKDF2';
  hash: 'SHA-256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  savedAt: string;
}

export interface VaultPayload {
  workspaceName: string;
  current: ExperimentConfig;
  snapshots: ExperimentSnapshot[];
  updatedAt: string;
}
