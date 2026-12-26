import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import "./styles.css";

class CrashScreen extends React.Component {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    if (!this.state.crashed) {
      return this.props.children;
    }
    return (
      <main className="crash" role="alert">
        <h1>osmshrink stopped working</h1>
        <p>Something on this page failed. Reload to start again with the sample. Files on your device were not changed.</p>
        <button className="primary" type="button" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}

createRoot(document.getElementById("root")).render(<CrashScreen><App /></CrashScreen>);
