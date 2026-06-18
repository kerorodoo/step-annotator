export default function PropertyEditor({
  annotation,
  onLabelChange,
  onDelete,
  isEditingFaces,
  onEdit,
  onSave,
  labelOptions = [],
  labelColors = {},
  t,
}) {
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="px-3 py-2 text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider border-b border-[var(--border)] shrink-0 flex items-center justify-between">
        <span>{t?.properties_title || 'Properties'}</span>
        <button
          onClick={onDelete}
          className="text-[10px] text-[var(--text-muted2)] hover:text-[var(--text-danger)] transition"
        >
          {t?.properties_delete || 'Delete'}
        </button>
      </div>

      <div className="px-3 py-2 border-b border-[var(--border)]">
        <div className="text-[9px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-2">
          {t?.properties_label || 'Label'}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {labelOptions.map((opt) => (
            <button
              key={opt.value}
              onClick={() => onLabelChange(opt.value)}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[10px] font-medium transition border ${
                annotation.label === opt.value
                  ? 'border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <div
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: labelColors[opt.value] || '#636363' }}
              />
              <span className="truncate">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="px-3 py-2 space-y-1.5">
        <div className="text-[9px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-1">
          {t?.properties_info || 'Info'}
        </div>
        <div className="flex justify-between text-[10px]">
          <span className="text-[var(--text-muted)]">{t?.properties_faces || 'Faces'}</span>
          <span className="text-[var(--text-primary)] font-mono">{annotation.faceIds.length}</span>
        </div>
        <div className="flex justify-between text-[10px]">
          <span className="text-[var(--text-muted)]">{t?.properties_type || 'Type'}</span>
          <span className="text-[var(--text-primary)] font-mono uppercase">{annotation.type}</span>
        </div>
      </div>

      <div className="mt-auto px-3 py-2 border-t border-[var(--border)] flex flex-col gap-1.5 shrink-0">
        {isEditingFaces ? (
          <button
            onClick={onSave}
            className="w-full py-1.5 text-[10px] font-semibold bg-[var(--success)] hover:bg-[var(--success-hover)] text-white rounded-md transition shadow-sm"
          >
            {t?.btn_save_faces || 'Save Faces'}
          </button>
        ) : (
          <button
            onClick={onEdit}
            className="w-full py-1.5 text-[10px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-md transition shadow-sm"
          >
            {t?.btn_edit_faces || 'Edit Annotation Faces'}
          </button>
        )}
        <button
          onClick={onDelete}
          className="w-full py-1.5 text-[10px] font-medium text-[var(--text-danger)] hover:text-[var(--text-danger-hover)] hover:bg-[var(--danger-bg)] rounded-md transition"
        >
          {t?.btn_delete_ann || 'Delete Annotation'}
        </button>
      </div>
    </div>
  );
}
