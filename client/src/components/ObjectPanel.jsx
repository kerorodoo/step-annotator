export default function ObjectPanel({
  annotations,
  selectedAnnotationId,
  onAnnotationSelect,
  onAnnotationDelete,
  selectedFaceIds,
  labelColors = {},
  classConfig = [],
  onCommitLabel,
  t,
}) {
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="px-3 py-2 text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider border-b border-[var(--border)] shrink-0">
        {t?.panel_annotations_title || 'Annotations'} ({annotations.length})
      </div>

      {annotations.length === 0 && (
        <div className="flex-1 flex items-center justify-center p-4">
          <p className="text-[10px] text-[var(--text-muted2)] text-center leading-relaxed">
            {t?.panel_no_annotations || 'No annotations yet.'}<br />
            {t?.panel_no_annotations_tip || 'Select faces and press hotkeys to label.'}
          </p>
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {annotations.map(ann => (
          <AnnotationItem
            key={ann.id}
            annotation={ann}
            isSelected={ann.id === selectedAnnotationId}
            onClick={() => onAnnotationSelect(ann.id)}
            onDelete={() => onAnnotationDelete(ann.id)}
            labelColors={labelColors}
            t={t}
          />
        ))}
      </div>

      {selectedFaceIds.size > 0 && (
        <div className="border-t border-[var(--border)] shrink-0">
          <div className="px-3 py-1.5 text-[9px] text-[var(--text-muted)] font-medium">
            {selectedFaceIds.size} {t?.panel_press_to_label || 'selected — click or press hotkey to label'}
          </div>
          <div className="px-2 pb-2 flex flex-wrap gap-1">
            {classConfig.map(c => (
              <button
                key={c.key}
                onClick={() => onCommitLabel && onCommitLabel(c.value)}
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-white transition hover:brightness-125 active:scale-95"
                style={{ backgroundColor: c.color }}
                title={`${c.label} [${c.key.toUpperCase()}]`}
              >
                <span className="text-[9px] opacity-70 font-mono">{c.key}</span>
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AnnotationItem({ annotation, isSelected, onClick, onDelete, labelColors = {}, t }) {
  const color = labelColors[annotation.label] || '#636363';

  return (
    <div
      onClick={onClick}
      className={`flex items-center gap-2 px-3 py-2 cursor-pointer border-b border-[var(--border-light)] transition ${
        isSelected ? 'bg-[var(--accent-bg)]' : 'hover:bg-[var(--bg-hover-light)]'
      }`}
    >
      <div
        className="w-3 h-3 rounded-full shrink-0"
        style={{ backgroundColor: color }}
      />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
          {annotation.label}
        </div>
        <div className="text-[9px] text-[var(--text-muted)] font-mono">
          {annotation.faceIds.length} {t?.properties_faces || 'Faces'}
        </div>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        className="text-[10px] text-[var(--text-muted2)] hover:text-[var(--text-danger)] transition shrink-0"
      >
        ✕
      </button>
    </div>
  );
}
