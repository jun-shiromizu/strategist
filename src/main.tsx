import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

// 敵編成パターンの選択にだけ使う。ゲームの乱数シードは従来どおり固定。
const formationSeed = crypto.getRandomValues(new Uint32Array(1))[0];

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App formationSeed={formationSeed} />
  </React.StrictMode>,
);
