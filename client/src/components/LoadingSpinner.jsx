export default function LoadingSpinner({ t }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#080a13]/80 backdrop-blur-sm z-50 gap-3">
      <div className="w-8 h-8 border-2 border-[var(--accent)]/40 border-t-[var(--accent)] rounded-full animate-spin" />
      <span className="text-[10px] text-[var(--accent)]/60 font-mono uppercase tracking-widest">{t?.spinner_rendering || 'Rendering CAD Mesh...'}</span>
    </div>
  );
}
