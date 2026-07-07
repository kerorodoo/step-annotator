import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import Viewport from './components/Viewport';
import ObjectPanel from './components/ObjectPanel';
import PropertyEditor from './components/PropertyEditor';
import { BACKEND_URL } from './constants';

export default function App() {
  const fileInputRef = useRef(null);
  const viewportRef = useRef(null);
  const [modelUrl, setModelUrl] = useState(null);
  const [modelName, setModelName] = useState(null);
  const [modelId, setModelId] = useState(null);
  const [selectionPast, setSelectionPast] = useState([]);
  const [selectionPresent, setSelectionPresent] = useState(new Set());
  const [selectionFuture, setSelectionFuture] = useState([]);
  const selectionPresentRef = useRef(selectionPresent);
  const [annotations, setAnnotations] = useState([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState(null);
  const [uploadedModels, setUploadedModels] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isModelLoading, setIsModelLoading] = useState(false);
  const [isExporting2D, setIsExporting2D] = useState(false);
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('step-annotator-theme') || 'dark';
  });
  const [focusKey, setFocusKey] = useState(0);
  const [toolMode, setToolMode] = useState('facePick');
  const [lightIntensity, setLightIntensity] = useState(1.0);
  const [classConfig, setClassConfig] = useState([]);
  const [isEditingFaces, setIsEditingFaces] = useState(false);
  const [i18nConfig, setI18nConfig] = useState(null);
  const [lang, setLang] = useState(() => {
    return localStorage.getItem('step-annotator-lang') || 'zh_TW';
  });

  useEffect(() => {
    selectionPresentRef.current = selectionPresent;
  }, [selectionPresent]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('step-annotator-theme', theme);
  }, [theme]);

  // Fetch dynamic class/key configuration on mount with retries
  useEffect(() => {
    const defaultClasses = [
      { key: '1', value: 'clip', label: 'Clip', color: '#3b82f6' },
      { key: '2', value: 'column', label: 'Column', color: '#22c55e' },
      { key: '3', value: 'rib', label: 'Rib', color: '#eab308' },
      { key: '4', value: 'concave', label: 'Concave', color: '#ef4444' },
      { key: '5', value: 'zifu', label: 'Zifu', color: '#a855f7' },
      { key: '6', value: 'other', label: 'Other', color: '#64748b' },
    ];

    let cancelled = false;
    const attempt = (remaining) => {
      fetch(`${BACKEND_URL}/api/config`)
        .then(r => r.json())
        .then(data => {
          if (!cancelled && data && data.classes) {
            setClassConfig(data.classes);
          } else if (!cancelled && remaining > 0) {
            setTimeout(() => attempt(remaining - 1), 1000);
          }
        })
        .catch(() => {
          if (!cancelled && remaining > 0) {
            setTimeout(() => attempt(remaining - 1), 1000);
          } else if (!cancelled) {
            console.warn('Failed to fetch class config from server, using fallback defaults');
            setClassConfig(defaultClasses);
          }
        });
    };
    attempt(2);
    return () => { cancelled = true; };
  }, []);

  // Fetch multi-language dictionary config on mount
  useEffect(() => {
    fetch(`${BACKEND_URL}/api/i18n`)
      .then(r => r.json())
      .then(data => {
        if (data && data.translations) {
          setI18nConfig(data);
        }
      })
      .catch(() => {});
  }, []);

  const t = useMemo(() => {
    if (!i18nConfig || !i18nConfig.translations) return null;
    return i18nConfig.translations[lang] || i18nConfig.translations[i18nConfig.default_lang] || {};
  }, [i18nConfig, lang]);

  const pushSelection = useCallback((next) => {
    setSelectionPast(prev => {
      const nextPast = [...prev, new Set(selectionPresentRef.current)];
      if (nextPast.length > 50) nextPast.shift();
      return nextPast;
    });
    setSelectionPresent(new Set(next));
    setSelectionFuture([]);
  }, []);

  const undoSelection = useCallback(() => {
    setSelectionPast(prev => {
      if (prev.length === 0) return prev;
      const prevSel = prev[prev.length - 1];
      setSelectionFuture(f => [new Set(selectionPresentRef.current), ...f]);
      setSelectionPresent(new Set(prevSel));
      return prev.slice(0, -1);
    });
  }, []);

  const redoSelection = useCallback(() => {
    setSelectionFuture(prev => {
      if (prev.length === 0) return prev;
      const nextSel = prev[0];
      setSelectionPast(p => {
        const nextPast = [...p, new Set(selectionPresentRef.current)];
        if (nextPast.length > 50) nextPast.shift();
        return nextPast;
      });
      setSelectionPresent(new Set(nextSel));
      return prev.slice(1);
    });
  }, []);

  const replaceSelection = useCallback((next) => {
    setSelectionPresent(new Set(next));
    setSelectionPast([]);
    setSelectionFuture([]);
  }, []);

  const labelColors = useMemo(() => {
    const colors = {};
    classConfig.forEach(c => {
      colors[c.value] = c.color;
    });
    return colors;
  }, [classConfig]);

  const annotationColors = useMemo(() => {
    const map = new Map();
    annotations.forEach(ann => {
      const color = labelColors[ann.label] || '#636363';
      ann.faceIds.forEach(fid => map.set(fid, color));
    });
    return map;
  }, [annotations, labelColors]);

  const focusedFaceIds = useMemo(() => {
    if (selectedAnnotationId) {
      const ann = annotations.find(a => a.id === selectedAnnotationId);
      return ann ? ann.faceIds : [];
    }
    return Array.from(selectionPresent);
  }, [selectedAnnotationId, annotations, selectionPresent]);

  useEffect(() => {
    fetch(`${BACKEND_URL}/api/models`)
      .then(r => r.json())
      .then(data => {
        if (data.success && data.models) {
          setUploadedModels(data.models.map(m => ({
            id: m.id,
            name: m.originalName,
            url: m.glbUrl,
          })));
        }
      })
      .catch(() => {});
  }, []);

  const handleFaceSelect = useCallback((faceIds, ctrlKey) => {
    if (ctrlKey) {
      const next = new Set(selectionPresentRef.current);
      faceIds.forEach(fid => next.add(fid));
      pushSelection(next);
    } else {
      pushSelection(new Set(faceIds));
    }
  }, [pushSelection]);

  const handleFaceToggle = useCallback((faceId, ctrlKey) => {
    const next = new Set(selectionPresentRef.current);
    if (ctrlKey) {
      if (next.has(faceId)) next.delete(faceId);
      else next.add(faceId);
    } else {
      next.clear();
      next.add(faceId);
    }
    pushSelection(next);
  }, [pushSelection]);

  const handleSaveAnnotationFaces = useCallback(async () => {
    if (!selectedAnnotationId) return;

    const activeArray = Array.from(selectionPresent);
    const next = annotations.map(a =>
      a.id === selectedAnnotationId ? { ...a, faceIds: activeArray } : a
    );

    setAnnotations(next);
    setIsEditingFaces(false);
    pushSelection(new Set());

    try {
      await fetch(`${BACKEND_URL}/api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: modelId, originalName: modelName, annotations: next }),
      });
    } catch {
      // ignore
    }
  }, [selectedAnnotationId, selectionPresent, annotations, modelId, modelName, pushSelection]);

  const handleEditAnnotationFaces = useCallback(() => {
    const ann = annotations.find(a => a.id === selectedAnnotationId);
    if (ann) {
      pushSelection(new Set(ann.faceIds));
      setIsEditingFaces(true);
    }
  }, [selectedAnnotationId, annotations, pushSelection]);

  const handleCommitLabel = useCallback((label) => {
    if (!label || selectionPresentRef.current.size === 0) return;

    const annotation = {
      id: Date.now().toString(),
      type: 'face',
      label,
      faceIds: Array.from(selectionPresentRef.current),
      fingerprints: [],
    };

    setAnnotations(prev => [...prev, annotation]);
    pushSelection(new Set());
  }, [pushSelection]);

  const handleAnnotationSelect = useCallback((annId) => {
    setSelectedAnnotationId(annId);
    setIsEditingFaces(false);
    pushSelection(new Set());
    setFocusKey(k => k + 1);
  }, [pushSelection]);

  const handleAnnotationLabelChange = useCallback(async (annId, newLabel) => {
    const next = annotations.map(a =>
      a.id === annId ? { ...a, label: newLabel } : a,
    );
    setAnnotations(next);
    setSelectedAnnotationId(null);
    setIsEditingFaces(false);
    pushSelection(new Set());
    try {
      await fetch(`${BACKEND_URL}/api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: modelId, originalName: modelName, annotations: next }),
      });
    } catch {
      // ignore
    }
  }, [modelId, modelName, annotations, pushSelection]);

  const handleAnnotationDelete = useCallback((annId) => {
    setAnnotations(prev => prev.filter(a => a.id !== annId));
    if (selectedAnnotationId === annId) {
      setSelectedAnnotationId(null);
      setIsEditingFaces(false);
      pushSelection(new Set());
    }
  }, [selectedAnnotationId, pushSelection]);

  const handleOpenFile = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleExport2D = useCallback(async () => {
    if (!modelId || !viewportRef.current) return;

    setIsExporting2D(true);
    try {
      // Get current perspective camera world direction, up vector and model transform from Viewport API
      const cameraDirection = viewportRef.current.getCameraDirection();
      const cameraUp = viewportRef.current.getCameraUp();
      const modelTransform = viewportRef.current.getModelTransform();

      // Send to backend for professional high-resolution HLR CAD rendering
      const response = await fetch(`${BACKEND_URL}/api/export-2d`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: modelId,
          originalName: modelName,
          cameraDirection,
          cameraUp,
          modelTransform,
          annotations,
          noSegLabels: true,
        })
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.cadDataUrl && data.annotatedDataUrl && data.segDataUrl) {
          console.log("Export 2D successful from backend HLR projection.");
          
          const zip = new JSZip();
          const getBase64Data = (dataUrl) => dataUrl.split(',')[1];

          zip.file('Annotations.json', JSON.stringify({
            id: modelId,
            originalName: modelName,
            exportedAt: new Date().toISOString(),
            annotations: data.annotations || annotations
          }, null, 2));

          zip.file(t?.export_2d_cad || '2D CAD.png', getBase64Data(data.cadDataUrl), { base64: true });
          zip.file(t?.export_2d_annotated || '2D Annotated.png', getBase64Data(data.annotatedDataUrl), { base64: true });
          zip.file(t?.export_2d_segmentation || '2D Segmentation.png', getBase64Data(data.segDataUrl), { base64: true });

          if (data.stepFileBase64) {
            zip.file(modelName, data.stepFileBase64, { base64: true });
          }

          if (data.gnnLabels) {
            const labelsFilename = `${modelName.replace(/\.[^/.]+$/, '')}_labels.json`;
            zip.file(labelsFilename, JSON.stringify(data.gnnLabels, null, 2));
          }

          const content = await zip.generateAsync({ type: 'blob' });
          saveAs(content, `${modelName.replace(/\.[^/.]+$/, '')}_2D_export.zip`);
          setIsExporting2D(false);
          return;
        }
      }

      // Backend HLR unavailable — show warning, no client-side fallback
      alert(t?.export_2d_failed || '2D export failed: STEP file not found on server. Please re-upload the model.');
      setIsExporting2D(false);
    } catch (err) {
      console.error(err);
      setIsExporting2D(false);
    }
  }, [modelId, modelName, annotations, t]);

  const handleFileUpload = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so user can upload the same file again if needed
    e.target.value = '';

    const ext = file.name.split('.').pop().toLowerCase();

    if (ext === 'json') {
      if (!modelId) {
        alert(t?.error_no_model_for_json || 'Please load a CAD model before importing annotations!');
        return;
      }

      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const data = JSON.parse(event.target.result);
          if (data && data.annotations) {
            setAnnotations(data.annotations);
            replaceSelection(new Set());
            setIsEditingFaces(false);
            setSelectedAnnotationId(null);

            // Sync with server backend database
            try {
              await fetch(`${BACKEND_URL}/api/save`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: modelId, originalName: modelName, annotations: data.annotations }),
              });
            } catch {
              // ignore
            }
          } else {
            alert('Invalid annotations format inside JSON file!');
          }
        } catch {
          alert('Failed to parse JSON file!');
        }
      };
      reader.readAsText(file);
    } else {
      const formData = new FormData();
      formData.append('stepFile', file);

      setIsModelLoading(true);
      setIsUploading(true);
      try {
        const resp = await fetch(`${BACKEND_URL}/api/upload`, { method: 'POST', body: formData });
        const data = await resp.json();
        if (data.success) {
          // Add 50ms painting delay to let the browser show the loading overlay first
          setTimeout(async () => {
            setModelUrl(data.glbUrl);
            setModelName(data.originalName);
            setModelId(data.id);
            replaceSelection(new Set());
            setAnnotations([]);
            setSelectedAnnotationId(null);

            setUploadedModels(prev => {
              const filtered = prev.filter(m => m.id !== data.id);
              return [{ id: data.id, name: data.originalName, url: data.glbUrl }, ...filtered].slice(0, 20);
            });

            try {
              const annResp = await fetch(`${BACKEND_URL}/api/annotations/${data.id}`);
              if (annResp.ok) {
                const annData = await annResp.json();
                if (annData.annotations) setAnnotations(annData.annotations);
              }
            } catch {
              // ignore
            }
          }, 50);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsUploading(false);
      }
    }
  }, [replaceSelection, modelId, modelName, t]);

  const handleModelLoaded = useCallback(() => {
    setIsModelLoading(false);
  }, []);

  const loadModelFromHistory = useCallback(async (model) => {
    setIsModelLoading(true);
    // Add 50ms painting delay to let the browser show the loading overlay first
    setTimeout(async () => {
      setModelUrl(model.url);
      setModelName(model.name);
      setModelId(model.id);
      replaceSelection(new Set());
      setAnnotations([]);
      setSelectedAnnotationId(null);

      try {
        const annResp = await fetch(`${BACKEND_URL}/api/annotations/${model.id}`);
        if (annResp.ok) {
          const annData = await annResp.json();
          if (annData.annotations) setAnnotations(annData.annotations);
        }
      } catch {
        // ignore
      }
    }, 50);
  }, [replaceSelection]);

  const handleSave = useCallback(async () => {
    if (!modelId) return;
    const payload = {
      id: modelId,
      originalName: modelName,
      annotations,
    };
    try {
      await fetch(`${BACKEND_URL}/api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(payload, null, 2));
      const a = document.createElement('a');
      a.setAttribute("href", dataStr);
      a.setAttribute("download", `${modelName}_annotations.json`);
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      console.error(err);
    }
  }, [modelId, modelName, annotations]);

  useEffect(() => {
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

      if (e.key === 'q') { e.preventDefault(); setToolMode('facePick'); return; }
      if (e.key === 'w') { e.preventDefault(); setToolMode('selectRect'); return; }
      
      const configItem = classConfig.find(c => c.key === e.key);
      if (configItem) {
        e.preventDefault();
        handleCommitLabel(configItem.value);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedAnnotationId) handleAnnotationDelete(selectedAnnotationId);
      }
      if (e.key === 'Escape') {
        setSelectedAnnotationId(null);
        pushSelection(new Set());
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoSelection();
        else undoSelection();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleCommitLabel, selectedAnnotationId, handleAnnotationDelete, pushSelection, undoSelection, redoSelection, classConfig]);

  const selectedAnnotation = annotations.find(a => a.id === selectedAnnotationId);

  return (
    <div className="w-screen h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col overflow-hidden font-sans">
      <header className="h-10 bg-[var(--bg-surface)] border-b border-[var(--border)] flex items-center px-4 gap-3 shrink-0 z-30">
        <span className="text-[11px] font-bold text-[var(--text-accent)] tracking-wider uppercase mr-6">StepAnnotator</span>
        <input
          ref={fileInputRef}
          type="file"
          accept=".step,.stp,.json"
          onChange={handleFileUpload}
          className="hidden"
        />
        <button
          onClick={handleOpenFile}
          disabled={isUploading}
          className="px-3 py-1 text-[10px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-md transition disabled:opacity-50"
        >
          {isUploading ? (t?.processing || 'Processing & Converting CAD...') : (t?.open_file || 'Open File')}
        </button>
        {modelName && (
          <span className="text-[10px] text-[var(--text-secondary)] ml-2 truncate">{modelName}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center gap-1.5 mr-2">
            <span className="text-[9px] text-[var(--text-secondary)] font-bold uppercase tracking-wider">{t?.light || 'Light'}</span>
            <input
              type="range"
              min="0.1"
              max="3.0"
              step="0.05"
              value={lightIntensity}
              onChange={(e) => setLightIntensity(parseFloat(e.target.value))}
              className="w-16 h-1 bg-[var(--border)] rounded-lg appearance-none cursor-pointer accent-[var(--accent)]"
              title={`Adjust light intensity (${lightIntensity.toFixed(2)}x)`}
            />
            <span className="text-[9px] text-[var(--text-muted)] font-mono w-7 text-right">
              {lightIntensity.toFixed(1)}x
            </span>
          </div>

          <select
            value={lang}
            onChange={(e) => {
              setLang(e.target.value);
              localStorage.setItem('step-annotator-lang', e.target.value);
            }}
            className="bg-[var(--bg-hover)] text-[10px] text-[var(--text-secondary)] border border-[var(--border)] rounded px-1.5 py-0.5 mr-2 outline-none cursor-pointer hover:text-[var(--text-primary)] transition"
          >
            <option value="en">English</option>
            <option value="zh_TW">繁體中文</option>
            <option value="zh_CN">简体中文</option>
          </select>

          <button
            onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
            className="w-7 h-7 flex items-center justify-center rounded-md text-[13px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition"
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? '\u2600' : '\u263D'}
          </button>
          {modelId && (
            <>
              <button
                onClick={handleExport2D}
                disabled={isExporting2D}
                className="px-3 py-1 text-[10px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-md transition disabled:opacity-50"
              >
                {isExporting2D ? (t?.exporting_2d || 'Exporting 2D...') : (t?.export_2d || 'Export 2D')}
              </button>
              <button
                onClick={handleSave}
                className="px-3 py-1 text-[10px] font-semibold bg-[var(--success)] hover:bg-[var(--success-hover)] text-white rounded-md transition"
              >
                {t?.save || 'Save'}
              </button>
            </>
          )}
          <span className="text-[9px] text-[var(--text-muted2)] font-mono">
            {modelUrl ? `${annotations.length} ${t?.annotations_count || 'annotations'}` : (t?.no_model || 'no model loaded')}
          </span>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <div className="w-14 bg-[var(--bg-panel)] border-r border-[var(--border)] flex flex-col items-center py-4 gap-2 shrink-0">
          <ToolButton icon={<span className="text-lg leading-none">⊙</span>} label={t?.tool_face_pick || 'Face Pick [Q]'} active={toolMode === 'facePick'} onClick={() => setToolMode('facePick')} />
          <ToolButton icon={<span className="text-lg leading-none">▭</span>} label={t?.tool_rect_select || 'Rect Select [W]'} active={toolMode === 'selectRect'} onClick={() => setToolMode('selectRect')} />
          <div className="w-8 h-px bg-[var(--border)]" />
          <ToolButton icon={<span className="text-lg leading-none">↩</span>} label={t?.tool_undo || 'Undo Select'} onClick={undoSelection} disabled={!selectionPast.length} />
          <ToolButton icon={<span className="text-lg leading-none">↪</span>} label={t?.tool_redo || 'Redo Select'} onClick={redoSelection} disabled={!selectionFuture.length} />
        </div>

        <div className="flex-1 p-1.5 min-w-0 relative">
          <Viewport
            ref={viewportRef}
            title={modelName || (t?.no_model || 'No Model Loaded')}
            modelUrl={modelUrl}
            selectedFaceIds={selectionPresent}
            annotationColors={annotationColors}
            onFaceSelect={handleFaceSelect}
            onFaceToggle={handleFaceToggle}
            theme={theme}
            focusKey={focusKey}
            focusedFaceIds={focusedFaceIds}
            toolMode={toolMode}
            lightIntensity={lightIntensity}
            onLoaded={handleModelLoaded}
            t={t}
          />
          {isModelLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--bg-app)]/85 backdrop-blur-sm z-50 gap-4 rounded-xl border border-[var(--border)] transition-all">
              <div className="w-10 h-10 border-[3px] border-[var(--accent)]/30 border-t-[var(--accent)] rounded-full animate-spin" />
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[11px] text-[var(--text-accent)] font-bold uppercase tracking-widest animate-pulse">
                  {isUploading 
                    ? (t?.processing || 'Uploading & Converting STEP Model...') 
                    : `${t?.loading || 'Loading & Rendering'} ${modelName}...`}
                </span>
                <span className="text-[9px] text-[var(--text-muted)] font-mono">
                  {isUploading ? 'Running OpenCascade HLR Server Engine' : 'Compiling WebGL Geometries'}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="w-72 bg-[var(--bg-panel)] border-l border-[var(--border)] flex flex-col shrink-0 overflow-hidden">
          <div className="flex-1 overflow-hidden flex flex-col">
            {selectedAnnotation ? (
              <PropertyEditor
                annotation={selectedAnnotation}
                onLabelChange={(label) => handleAnnotationLabelChange(selectedAnnotation.id, label)}
                onDelete={() => handleAnnotationDelete(selectedAnnotation.id)}
                isEditingFaces={isEditingFaces}
                onEdit={handleEditAnnotationFaces}
                onSave={handleSaveAnnotationFaces}
                labelOptions={classConfig}
                labelColors={labelColors}
                t={t}
              />
            ) : (
              <ObjectPanel
                annotations={annotations}
                selectedAnnotationId={selectedAnnotationId}
                onAnnotationSelect={handleAnnotationSelect}
                onAnnotationDelete={handleAnnotationDelete}
                selectedFaceIds={selectionPresent}
                labelColors={labelColors}
                classConfig={classConfig}
                onCommitLabel={handleCommitLabel}
                t={t}
              />
            )}
          </div>

          {uploadedModels.length > 0 && (
            <div className="border-t border-[var(--border)] px-3 py-2 max-h-32 overflow-y-auto shrink-0">
              <div className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-wider mb-1.5">{t?.panel_recent_files || 'Recent Files'}</div>
              {uploadedModels.map(m => (
                <button
                  key={m.id}
                  onClick={() => loadModelFromHistory(m)}
                  className={`w-full flex items-center gap-2 px-2 py-1 rounded text-[10px] text-left transition truncate ${
                    modelId === m.id
                      ? 'bg-[var(--accent-bg)] text-[var(--text-accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="truncate">{m.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <footer className="h-7 bg-[var(--bg-surface)] border-t border-[var(--border)] flex items-center px-4 gap-4 shrink-0 z-30">
        <span className="text-[9px] text-[var(--text-muted)] font-mono">
          {t?.footer_faces || 'Faces selected'}: {selectionPresent.size}
        </span>
        <span className="text-[9px] text-[var(--text-muted)] font-mono">
          {t?.footer_annotations || 'Annotations'}: {annotations.length}
        </span>
        <span className="ml-auto text-[9px] text-[var(--text-muted2)] font-mono">
          {t?.footer_shortcuts_start || '[Q] Face Pick  [W] Rect Select  |'}  {classConfig.map(c => `[${c.key.toUpperCase()}] ${c.label}`).join('  ')}  {t?.footer_shortcuts_end || '|  [Del] Delete  [Esc] Deselect  [Ctrl+Z] Undo/Redo'}
        </span>
      </footer>
    </div>
  );
}

function ToolButton({ icon, label, active, onClick, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`w-9 h-9 flex items-center justify-center rounded-lg text-sm transition ${
        disabled
          ? 'text-slate-700 cursor-not-allowed'
          : active
            ? 'bg-[var(--accent)] text-white shadow-md'
            : 'text-[var(--text-muted)] hover:text-white hover:bg-[var(--bg-hover)]'
      }`}
      title={label}
    >
      {icon}
    </button>
  );
}
