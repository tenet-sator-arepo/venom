export function Backdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-base" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(600px_380px_at_8%_92%,rgba(34,229,95,0.16),transparent_70%),radial-gradient(500px_300px_at_98%_12%,rgba(34,229,95,0.1),transparent_70%),radial-gradient(900px_500px_at_55%_110%,rgba(34,229,95,0.08),transparent_70%)] light:bg-[radial-gradient(600px_380px_at_8%_92%,rgba(34,229,95,0.16),transparent_70%),radial-gradient(700px_400px_at_100%_0%,rgba(190,245,210,0.5),transparent_70%)]" />
      <div className="absolute -bottom-[25%] -left-[15%] h-[60vmax] w-[60vmax] animate-drift rounded-full bg-[radial-gradient(circle,rgba(34,229,95,0.08),transparent_60%)] blur-3xl will-change-transform" />
    </div>
  );
}
