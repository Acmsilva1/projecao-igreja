import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import "./ui/styles.css";

type BoundaryState = { error: string | null };

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown) {
    console.error("Falha ao renderizar a interface:", error);
  }

  render() {
    if (this.state.error !== null) {
      return (
        <div role="alert" style={{ padding: 32, color: "#f5f7fb", background: "#10131b", minHeight: "100vh", fontFamily: "Segoe UI, sans-serif" }}>
          <h1 style={{ fontSize: 22, marginTop: 0 }}>Não foi possível abrir a interface</h1>
          <p>Feche e abra o aplicativo novamente. Se continuar, reinstale a versão mais recente.</p>
          <pre style={{ whiteSpace: "pre-wrap", opacity: 0.8 }}>{this.state.error}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
