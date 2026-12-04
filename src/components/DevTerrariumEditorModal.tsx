import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BrickWall,
  Check,
  Copy,
  Dices,
  GitBranch,
  Lamp,
  Layers,
  Moon,
  RotateCcw,
  Save,
  Sun,
  Trees,
  X,
} from 'lucide-react';
import { createWildTypeGenotype, evaluatePhenotype, makeGenotype } from '../game/genetics';
import { createSeededPreviewSpine } from '../game/renderScheduler';
import { renderProceduralSnake } from '../game/snakeRenderer';
import {
  buildTerrariumLightingStyles,
  DEFAULT_TERRARIUM_SETTINGS,
  getTerrariumSettings,
  renderProceduralTerrariumWalls,
  renderProceduralWoodChips,
  resetTerrariumSettings,
  setTerrariumSettings,
  TERRARIUM_SETTINGS_REL_PATH,
  type TerrariumSettings,
} from '../game/terrariumTheme';
import { EditableSlider } from './EditableSlider';

interface DevTerrariumEditorModalProps {
  onClose: () => void;
}

type TerrariumEditorTab = 'substrate' | 'walls' | 'lighting';

interface GitStatusInfo {
  loading: boolean;
  available: boolean;
  clean: boolean;
  dirtyCount: number;
  files: string[];
}

const EDITOR_TABS: Array<{ id: TerrariumEditorTab; label: string; description: string }> = [
  { id: 'substrate', label: 'Substrate', description: 'Procedural wood chips & GPU snake warp' },
  { id: 'walls', label: 'Walls', description: 'Granite cobble frame, movement bounds & occlusion' },
  { id: 'lighting', label: 'Lighting', description: '1-pass basking lamp, shade & night' },
];

const PREVIEW_W = 560;
const PREVIEW_H = 200;

interface ColorSwatchInputProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

function ColorSwatchInput({ label, value, onChange }: ColorSwatchInputProps) {
  return (
    <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#16120E]/80 border border-[#D8BC87]/15 cursor-pointer hover:border-[#D8BC87]/35 transition-colors">
      <span className="text-[11px] text-[#C8BAA5] truncate">{label}</span>
      <span className="inline-flex items-center gap-1.5 shrink-0">
        <span className="text-[10px] font-mono-code text-[#A89884] uppercase">{value}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-5 h-5 rounded border border-[#D8BC87]/35 bg-transparent cursor-pointer p-0"
        />
      </span>
    </label>
  );
}

export function DevTerrariumEditorModal({ onClose }: DevTerrariumEditorModalProps) {
  const [settings, setSettingsState] = useState<TerrariumSettings>(() => getTerrariumSettings());
  const [savedSnapshot, setSavedSnapshot] = useState<TerrariumSettings>(() => ({
    ...DEFAULT_TERRARIUM_SETTINGS,
  }));
  const [activeTab, setActiveTab] = useState<TerrariumEditorTab>('substrate');
  const [previewLampOn, setPreviewLampOn] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [gitStatus, setGitStatus] = useState<GitStatusInfo>({
    loading: true,
    available: false,
    clean: false,
    dirtyCount: 0,
    files: [],
  });
  const [draggingLamp, setDraggingLamp] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);

  const refreshGitStatus = useCallback(async () => {
    try {
      const res = await fetch('/__noodle_morphs_dev__/git-status');
      if (!res.ok) throw new Error('Git status endpoint unavailable');
      const data = (await res.json()) as Omit<GitStatusInfo, 'loading'>;
      setGitStatus({ loading: false, ...data });
    } catch {
      setGitStatus({ loading: false, available: false, clean: false, dirtyCount: 0, files: [] });
    }
  }, []);

  useEffect(() => {
    void refreshGitStatus();
  }, [refreshGitStatus]);

  // Two contrasting showcase morphs so you can immediately see lighting on both dark & bright snakes
  const previewSnakes = useMemo(() => {
    const classic = evaluatePhenotype(createWildTypeGenotype());
    const bright = evaluatePhenotype(makeGenotype({ pastel: [1, 0], piebald: [1, 1] }));
    const leftSpine = createSeededPreviewSpine(PREVIEW_W * 0.52, PREVIEW_H * 0.92, 0.27, false);
    const rightSpine = createSeededPreviewSpine(PREVIEW_W * 0.52, PREVIEW_H * 0.92, 0.74, false);
    return { classic, bright, leftSpine, rightSpine };
  }, []);

  const updateSettings = useCallback((patch: Partial<TerrariumSettings>) => {
    setSettingsState((prev) => {
      const next: TerrariumSettings = { ...prev, ...patch };
      // Keep min <= max cleanly
      if (next.chipSizeMin > next.chipSizeMax) {
        if ('chipSizeMin' in patch) next.chipSizeMax = next.chipSizeMin;
        else next.chipSizeMin = next.chipSizeMax;
      }
      setTerrariumSettings(next);
      return next;
    });
  }, []);

  const handleReset = () => {
    const fresh = resetTerrariumSettings();
    setSettingsState(fresh);
    setSaveNotice(null);
  };

  const handleSaveToProject = async () => {
    setSaving(true);
    setSaveNotice(null);
    try {
      const res = await fetch('/__noodle_morphs_dev__/terrarium-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = (await res.json()) as { ok?: boolean; file?: string; errors?: string[] };
      if (!res.ok || !data.ok) {
        setSaveNotice({
          ok: false,
          text: data.errors?.join(' ') || `Save failed (HTTP ${res.status}).`,
        });
      } else {
        setSavedSnapshot({ ...settings });
        setSaveNotice({
          ok: true,
          text: `Saved to ${data.file ?? TERRARIUM_SETTINGS_REL_PATH}`,
        });
        void refreshGitStatus();
      }
    } catch (err) {
      setSaveNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to reach dev save endpoint.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyJson = async () => {
    const text = JSON.stringify(settings, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback if clipboard API is restricted
      window.prompt('Copy TerrariumSettings JSON:', text);
    }
  };

  // Escape to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Paint wood chips + posed snakes onto the preview canvas whenever substrate settings change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(PREVIEW_W * dpr);
    canvas.height = Math.round(PREVIEW_H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Procedural wood chips floor
    renderProceduralWoodChips(ctx, PREVIEW_W, PREVIEW_H, settings);

    // 2. Granite cobble enclosure walls + wall-to-floor occlusion (scaled proportionally to preview)
    const previewWallScale = 0.6;
    renderProceduralTerrariumWalls(ctx, PREVIEW_W, PREVIEW_H, {
      ...settings,
      wallThickness: settings.wallThickness * previewWallScale,
      wallCobbleScale: Math.max(10, settings.wallCobbleScale * 0.72),
      wallOcclusionDepth: settings.wallOcclusionDepth * previewWallScale,
    });

    // 3. Classic snake on the left (typically under basking lamp)
    ctx.save();
    ctx.translate(14, 10);
    renderProceduralSnake(ctx, previewSnakes.leftSpine, previewSnakes.classic, {
      showShadow: true,
      selected: false,
    });
    ctx.restore();

    // 4. Bright Pastel Pied snake on the right (typically in cool shade)
    ctx.save();
    ctx.translate(PREVIEW_W * 0.45, 10);
    renderProceduralSnake(ctx, previewSnakes.rightSpine, previewSnakes.bright, {
      showShadow: true,
      selected: false,
    });
    ctx.restore();
  }, [
    settings.soilBaseHex,
    settings.chipLightHex,
    settings.chipMidHex,
    settings.chipDarkHex,
    settings.chipDensity,
    settings.chipSizeMin,
    settings.chipSizeMax,
    settings.chipAspect,
    settings.grainStrength,
    settings.shadowOpacity,
    settings.chipSeed,
    settings.wallEnabled,
    settings.wallThickness,
    settings.wallLightHex,
    settings.wallMidHex,
    settings.wallDarkHex,
    settings.wallMortarHex,
    settings.wallCobbleScale,
    settings.wallMortarWidth,
    settings.wallSpeckleStrength,
    settings.wallBevelStrength,
    settings.wallOcclusionDepth,
    settings.wallOcclusionOpacity,
    settings.wallSeed,
    previewSnakes,
  ]);

  const lightingStyles = useMemo(
    () => buildTerrariumLightingStyles(settings, previewLampOn),
    [settings, previewLampOn]
  );

  const updateLampFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const wrap = previewWrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(0.05, Math.min(0.95, (clientX - rect.left) / rect.width));
      const ny = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height));
      updateSettings({
        lampX: Math.round(nx * 100) / 100,
        lampY: Math.round(ny * 100) / 100,
      });
    },
    [updateSettings]
  );

  const isDirty = useMemo(() => {
    const keys = Object.keys(savedSnapshot) as Array<keyof TerrariumSettings>;
    return keys.some((k) => settings[k] !== savedSnapshot[k]);
  }, [settings, savedSnapshot]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dev Terrarium Editor"
      data-testid="dev-terrarium-editor-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-[#1D1712]/96 border border-[#D8BC87]/35 shadow-2xl overflow-hidden text-[#F5EFE4]">
        {/* Header */}
        <header className="px-5 py-3.5 border-b border-[#D8BC87]/20 flex flex-wrap items-center justify-between gap-2 bg-[#16110D]/90">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trees className="w-5 h-5 text-[#A5D68E] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-[#F7DFAA]">
                  Dev Terrarium Editor
                </h2>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-code bg-[#2A3324] text-[#B7E49E] border border-[#72A85A]/35">
                  PROJECT SAVABLE
                </span>
                {!gitStatus.loading && gitStatus.available && (
                  <span
                    title={
                      gitStatus.clean
                        ? 'Git working tree is clean'
                        : `Uncommitted files:\n${gitStatus.files.join('\n')}`
                    }
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono-code border ${
                      gitStatus.clean
                        ? 'bg-[#1D2D22] text-[#8CE096] border-[#4F9A62]/40'
                        : 'bg-[#352614] text-[#F5CB7A] border-[#D9A754]/45'
                    }`}
                  >
                    {gitStatus.clean ? (
                      <GitBranch className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {gitStatus.clean ? 'git clean' : `git ${gitStatus.dirtyCount} dirty`}
                    </span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#A89884]">
                Saves directly to <code className="text-[#D8BC87]">{TERRARIUM_SETTINGS_REL_PATH}</code> · live-updates Title Screen.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="terrarium-save-project-btn"
              onClick={() => void handleSaveToProject()}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2E4A29] hover:bg-[#3A5E34] disabled:opacity-50 text-[#E5F9DC] border border-[#72A85A]/55 cursor-pointer inline-flex items-center gap-1.5 transition-colors"
              title={`Save current settings to ${TERRARIUM_SETTINGS_REL_PATH}`}
            >
              <Save className="w-3.5 h-3.5 text-[#A8E695]" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save to Project'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyJson}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#272019] hover:bg-[#342A21] text-[#E6D7BE] border border-[#D8BC87]/25 cursor-pointer inline-flex items-center gap-1.5 transition-colors"
              title="Copy TerrariumSettings JSON to clipboard"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#8CE096]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#C8BAA5]" aria-hidden="true" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReset}
              disabled={!isDirty}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#272019] hover:bg-[#342A21] disabled:opacity-45 disabled:cursor-not-allowed text-[#E6D7BE] border border-[#D8BC87]/25 cursor-pointer inline-flex items-center gap-1.5 transition-colors"
              title="Reset all terrarium settings to defaults"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#D9A754]" aria-hidden="true" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Dev Terrarium Editor"
              className="p-1.5 rounded-lg bg-[#272019] hover:bg-[#3A2E24] text-[#C8BAA5] hover:text-[#F5EFE4] border border-[#D8BC87]/20 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Scrollable body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {saveNotice && (
            <div
              role="status"
              className={`px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 border ${
                saveNotice.ok
                  ? 'bg-[#1D2D21] border-[#66A86E]/45 text-[#BCEFC2]'
                  : 'bg-[#3C1E1B] border-[#E06A5E]/50 text-[#F8B6B0]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                {saveNotice.ok ? (
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{saveNotice.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setSaveNotice(null)}
                className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Live Preview Stage */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#C8BAA5] font-medium inline-flex items-center gap-1.5">
                <Lamp className="w-3.5 h-3.5 text-[#F1CD82]" aria-hidden="true" />
                <span>Live Preview</span>
                <span className="text-[10px] text-[#8E7F6E] font-normal">
                  (click or drag to move basking lamp)
                </span>
              </span>

              <div className="inline-flex items-center rounded-lg bg-[#14100C] border border-[#D8BC87]/20 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewLampOn(true)}
                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    previewLampOn
                      ? 'bg-[#3D2E18] text-[#F8DF9D] font-medium'
                      : 'text-[#9F917F] hover:text-[#E5D7C0]'
                  }`}
                >
                  <Sun className="w-3 h-3" aria-hidden="true" />
                  <span>Lamp ON</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLampOn(false)}
                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    !previewLampOn
                      ? 'bg-[#212A3A] text-[#BDD3F8] font-medium'
                      : 'text-[#9F917F] hover:text-[#E5D7C0]'
                  }`}
                >
                  <Moon className="w-3 h-3" aria-hidden="true" />
                  <span>Night (OFF)</span>
                </button>
              </div>
            </div>

            <div
              ref={previewWrapRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setDraggingLamp(true);
                updateLampFromPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (draggingLamp) updateLampFromPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => setDraggingLamp(false)}
              onPointerCancel={() => setDraggingLamp(false)}
              className="relative w-full aspect-[28/10] rounded-xl overflow-hidden border border-[#D8BC87]/30 shadow-inner cursor-crosshair select-none"
            >
              <canvas
                ref={canvasRef}
                className="block w-full h-full"
              />
              {/* 1-pass multiply ambient shade / night dim / vignette */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: lightingStyles.multiplyBackground,
                  mixBlendMode: 'multiply',
                }}
              />
              {/* 1-pass screen warm basking glow */}
              {lightingStyles.screenBackground && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: lightingStyles.screenBackground,
                    mixBlendMode: 'screen',
                  }}
                />
              )}
              {/* Lamp center reticle */}
              {previewLampOn && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full border border-[#FFE5A8]/80 shadow-[0_0_8px_rgba(255,212,128,0.85)]"
                  style={{
                    left: `${settings.lampX * 100}%`,
                    top: `${settings.lampY * 100}%`,
                  }}
                />
              )}
            </div>
          </div>

          {/* Category Tabs (extensible for future Walls, Wall Decor, and Internal Props tabs) */}
          <div
            role="tablist"
            aria-label="Terrarium editor sections"
            className="flex flex-wrap items-center gap-1.5 border-b border-[#D8BC87]/18 pb-2.5"
          >
            {EDITOR_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`terrarium-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isActive
                      ? tab.id === 'substrate'
                        ? 'bg-[#253321] text-[#C6ECA8] border border-[#72A85A]/55'
                        : tab.id === 'walls'
                          ? 'bg-[#2B2A28] text-[#E6E2DA] border border-[#9E998E]/55'
                          : 'bg-[#362816] text-[#F8DF9D] border border-[#D9A754]/55'
                      : 'bg-[#16110D]/80 text-[#A89884] hover:text-[#EAE0CE] border border-[#D8BC87]/15 hover:border-[#D8BC87]/30'
                  }`}
                >
                  {tab.id === 'substrate' ? (
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : tab.id === 'walls' ? (
                    <BrickWall className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Lamp className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tab Panel */}
          {activeTab === 'substrate' && (
            <section
              role="tabpanel"
              aria-label="Substrate settings"
              className="rounded-xl bg-[#16110D]/75 border border-[#D8BC87]/18 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#D8BC87]/12 pb-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#B7E49E]">
                  Wood Chips Substrate
                </h3>
                <button
                  type="button"
                  onClick={() => updateSettings({ chipSeed: Math.floor(Math.random() * 999) + 1 })}
                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#252019] hover:bg-[#332B21] text-[#D8C9B0] border border-[#D8BC87]/20 cursor-pointer inline-flex items-center gap-1"
                  title="Randomize chip scatter seed"
                >
                  <Dices className="w-3 h-3 text-[#A5D68E]" aria-hidden="true" />
                  <span>Re-seed</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <ColorSwatchInput
                  label="Soil Base"
                  value={settings.soilBaseHex}
                  onChange={(v) => updateSettings({ soilBaseHex: v })}
                />
                <ColorSwatchInput
                  label="Light Chip"
                  value={settings.chipLightHex}
                  onChange={(v) => updateSettings({ chipLightHex: v })}
                />
                <ColorSwatchInput
                  label="Mid Chip"
                  value={settings.chipMidHex}
                  onChange={(v) => updateSettings({ chipMidHex: v })}
                />
                <ColorSwatchInput
                  label="Dark Chip"
                  value={settings.chipDarkHex}
                  onChange={(v) => updateSettings({ chipDarkHex: v })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 text-xs">
                <EditableSlider
                  label="Chip Density"
                  value={settings.chipDensity}
                  min={0.3}
                  max={2.2}
                  step={0.05}
                  decimals={2}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ chipDensity: Math.max(0.2, Math.min(2.5, v)) })}
                />
                <EditableSlider
                  label="Chip Aspect (L:W)"
                  value={settings.chipAspect}
                  min={1.0}
                  max={4.0}
                  step={0.05}
                  decimals={2}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ chipAspect: Math.max(1.0, Math.min(5.0, v)) })}
                />
                <EditableSlider
                  label="Min Length (px)"
                  value={settings.chipSizeMin}
                  min={5}
                  max={30}
                  step={1}
                  decimals={0}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ chipSizeMin: Math.max(4, Math.min(40, v)) })}
                />
                <EditableSlider
                  label="Max Length (px)"
                  value={settings.chipSizeMax}
                  min={10}
                  max={60}
                  step={1}
                  decimals={0}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ chipSizeMax: Math.max(6, Math.min(72, v)) })}
                />
                <EditableSlider
                  label="Wood Grain Strength"
                  value={settings.grainStrength}
                  min={0}
                  max={1}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ grainStrength: Math.max(0, Math.min(1, v)) })}
                />
                <EditableSlider
                  label="Contact Shadow Opacity"
                  value={settings.shadowOpacity}
                  min={0}
                  max={0.85}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ shadowOpacity: Math.max(0, Math.min(0.95, v)) })}
                />
                <EditableSlider
                  label="Scatter Seed"
                  value={settings.chipSeed}
                  min={1}
                  max={999}
                  step={1}
                  decimals={0}
                  accentClass="accent-[#8CC972]"
                  onChange={(v) => updateSettings({ chipSeed: Math.max(1, Math.round(v)) })}
                />
              </div>

              <div className="pt-2 border-t border-[#D8BC87]/12 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#A5D68E]">
                    Snake Silhouette Inverse Warp (GPU)
                  </h4>
                  <span className="text-[10px] text-[#8E7F6E]">
                    Parts wood chips outward around snakes · 0 = Off
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-xs">
                  <EditableSlider
                    label="Warp Strength (px)"
                    value={settings.warpStrength}
                    min={0}
                    max={36}
                    step={1}
                    decimals={0}
                    accentClass="accent-[#8CC972]"
                    onChange={(v) => updateSettings({ warpStrength: Math.max(0, Math.min(48, v)) })}
                  />
                  <EditableSlider
                    label="Halo Radius (× body)"
                    value={settings.warpRadius}
                    min={1.2}
                    max={4.5}
                    step={0.1}
                    decimals={1}
                    accentClass="accent-[#8CC972]"
                    onChange={(v) => updateSettings({ warpRadius: Math.max(1.1, Math.min(6.0, v)) })}
                  />
                  <EditableSlider
                    label="Berm Rim Shading"
                    value={settings.warpRimShading}
                    min={0}
                    max={1}
                    step={0.05}
                    decimals={2}
                    accentClass="accent-[#8CC972]"
                    onChange={(v) => updateSettings({ warpRimShading: Math.max(0, Math.min(1, v)) })}
                  />
                </div>
              </div>
            </section>
          )}

          {activeTab === 'walls' && (
            <section
              role="tabpanel"
              aria-label="Walls settings"
              className="rounded-xl bg-[#16110D]/75 border border-[#D8BC87]/18 p-4 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8BC87]/12 pb-2">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#DCD7CE]">
                    Granite Cobble Enclosure Walls
                  </h3>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#C8BAA5] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.wallEnabled}
                      onChange={(e) => updateSettings({ wallEnabled: e.target.checked })}
                      className="accent-[#9E998E] cursor-pointer"
                    />
                    <span>Enabled</span>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => updateSettings({ wallSeed: Math.floor(Math.random() * 999) + 1 })}
                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#252019] hover:bg-[#332B21] text-[#D8C9B0] border border-[#D8BC87]/20 cursor-pointer inline-flex items-center gap-1"
                  title="Randomize granite cobble wall layout"
                >
                  <Dices className="w-3 h-3 text-[#DCD7CE]" aria-hidden="true" />
                  <span>Re-seed</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <ColorSwatchInput
                  label="Light Stone"
                  value={settings.wallLightHex}
                  onChange={(v) => updateSettings({ wallLightHex: v })}
                />
                <ColorSwatchInput
                  label="Mid Stone"
                  value={settings.wallMidHex}
                  onChange={(v) => updateSettings({ wallMidHex: v })}
                />
                <ColorSwatchInput
                  label="Dark Stone"
                  value={settings.wallDarkHex}
                  onChange={(v) => updateSettings({ wallDarkHex: v })}
                />
                <ColorSwatchInput
                  label="Mortar"
                  value={settings.wallMortarHex}
                  onChange={(v) => updateSettings({ wallMortarHex: v })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 text-xs">
                <EditableSlider
                  label="Wall Thickness / Snake Inset (px)"
                  value={settings.wallThickness}
                  min={0}
                  max={96}
                  step={1}
                  decimals={0}
                  accentClass="accent-[#B8B2A6]"
                  onChange={(v) => updateSettings({ wallThickness: Math.max(0, Math.min(140, v)) })}
                />
                <EditableSlider
                  label="Cobble Stone Size (px)"
                  value={settings.wallCobbleScale}
                  min={10}
                  max={44}
                  step={1}
                  decimals={0}
                  accentClass="accent-[#B8B2A6]"
                  onChange={(v) => updateSettings({ wallCobbleScale: Math.max(10, Math.min(56, v)) })}
                />
                <EditableSlider
                  label="Mortar Seam Width (px)"
                  value={settings.wallMortarWidth}
                  min={0.5}
                  max={4.5}
                  step={0.1}
                  decimals={1}
                  accentClass="accent-[#B8B2A6]"
                  onChange={(v) => updateSettings({ wallMortarWidth: Math.max(0.4, Math.min(5.0, v)) })}
                />
                <EditableSlider
                  label="Granite Mineral Speckles"
                  value={settings.wallSpeckleStrength}
                  min={0}
                  max={1}
                  step={0.05}
                  decimals={2}
                  accentClass="accent-[#B8B2A6]"
                  onChange={(v) => updateSettings({ wallSpeckleStrength: Math.max(0, Math.min(1, v)) })}
                />
                <EditableSlider
                  label="Stone & Inner Lip Bevel"
                  value={settings.wallBevelStrength}
                  min={0}
                  max={1}
                  step={0.05}
                  decimals={2}
                  accentClass="accent-[#B8B2A6]"
                  onChange={(v) => updateSettings({ wallBevelStrength: Math.max(0, Math.min(1, v)) })}
                />
                <EditableSlider
                  label="Wall Seed"
                  value={settings.wallSeed}
                  min={1}
                  max={999}
                  step={1}
                  decimals={0}
                  accentClass="accent-[#B8B2A6]"
                  onChange={(v) => updateSettings({ wallSeed: Math.max(1, Math.round(v)) })}
                />
              </div>

              <div className="pt-2 border-t border-[#D8BC87]/12 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#DCD7CE]">
                    Wall-to-Floor Fake Occlusion Shading
                  </h4>
                  <span className="text-[10px] text-[#8E7F6E]">
                    Baked contact shadow where substrate meets wall base (0 ms/frame)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 text-xs">
                  <EditableSlider
                    label="Occlusion Shadow Depth (px)"
                    value={settings.wallOcclusionDepth}
                    min={0}
                    max={72}
                    step={1}
                    decimals={0}
                    accentClass="accent-[#B8B2A6]"
                    onChange={(v) => updateSettings({ wallOcclusionDepth: Math.max(0, Math.min(96, v)) })}
                  />
                  <EditableSlider
                    label="Occlusion Shadow Opacity"
                    value={settings.wallOcclusionOpacity}
                    min={0}
                    max={0.9}
                    step={0.02}
                    decimals={2}
                    accentClass="accent-[#B8B2A6]"
                    onChange={(v) => updateSettings({ wallOcclusionOpacity: Math.max(0, Math.min(0.92, v)) })}
                  />
                </div>
              </div>
            </section>
          )}

          {activeTab === 'lighting' && (
            <section
              role="tabpanel"
              aria-label="Lighting settings"
              className="rounded-xl bg-[#16110D]/75 border border-[#D8BC87]/18 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#D8BC87]/12 pb-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F5D692]">
                  1-Pass Basking &amp; Ambient Lighting
                </h3>
                <span className="text-[10px] font-mono-code text-[#9F917F]">GPU BLEND</span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <ColorSwatchInput
                  label="Lamp"
                  value={settings.lampWarmColor}
                  onChange={(v) => updateSettings({ lampWarmColor: v })}
                />
                <ColorSwatchInput
                  label="Shade"
                  value={settings.shadeTintColor}
                  onChange={(v) => updateSettings({ shadeTintColor: v })}
                />
                <ColorSwatchInput
                  label="Night"
                  value={settings.nightTintColor}
                  onChange={(v) => updateSettings({ nightTintColor: v })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 text-xs">
                <EditableSlider
                  label="Lamp X"
                  value={settings.lampX}
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  decimals={2}
                  accentClass="accent-[#E8B85C]"
                  onChange={(v) => updateSettings({ lampX: Math.max(0, Math.min(1, v)) })}
                />
                <EditableSlider
                  label="Lamp Y"
                  value={settings.lampY}
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  decimals={2}
                  accentClass="accent-[#E8B85C]"
                  onChange={(v) => updateSettings({ lampY: Math.max(0, Math.min(1, v)) })}
                />
                <EditableSlider
                  label="Lamp Cone Radius"
                  value={settings.lampRadius}
                  min={0.15}
                  max={0.95}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#E8B85C]"
                  onChange={(v) => updateSettings({ lampRadius: Math.max(0.1, Math.min(1.2, v)) })}
                />
                <EditableSlider
                  label="Warm Lamp Glow (Screen)"
                  value={settings.lampGlowIntensity}
                  min={0}
                  max={0.65}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#E8B85C]"
                  onChange={(v) => updateSettings({ lampGlowIntensity: Math.max(0, Math.min(0.85, v)) })}
                />
                <EditableSlider
                  label="Cool Shade Dimness (Lamp ON)"
                  value={settings.shadeDarkness}
                  min={0}
                  max={0.75}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#8FA8D6]"
                  onChange={(v) => updateSettings({ shadeDarkness: Math.max(0, Math.min(0.9, v)) })}
                />
                <EditableSlider
                  label="Night Dimness (Lamp OFF)"
                  value={settings.nightDarkness}
                  min={0}
                  max={0.8}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#8FA8D6]"
                  onChange={(v) => updateSettings({ nightDarkness: Math.max(0, Math.min(0.92, v)) })}
                />
                <EditableSlider
                  label="Edge Vignette"
                  value={settings.vignetteStrength}
                  min={0}
                  max={0.8}
                  step={0.02}
                  decimals={2}
                  accentClass="accent-[#C89B62]"
                  onChange={(v) => updateSettings({ vignetteStrength: Math.max(0, Math.min(0.9, v)) })}
                />
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
