export function LoadingScreen() {
  return (
    <div className="screen" role="status">
      <p>Preparing the scene…</p>
    </div>
  );
}

export function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="screen error" role="alert">
      <h1>Cosmos stopped</h1>
      <p>{message}</p>
      <button type="button" className="action" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}
