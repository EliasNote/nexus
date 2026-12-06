import "./config/themeStore";
import "./i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { logger } from "@/utils/logger";
import i18n from "./i18n";
import { isTauri } from "@tauri-apps/api/core";

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Elemento root nao encontrado");
}

if (isTauri()) {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
} else if (!GOOGLE_CLIENT_ID) {
  logger.error("VITE_GOOGLE_CLIENT_ID nao configurado");
  rootElement.innerHTML =
    `<main style='padding:2rem;font-family:sans-serif'><h1>${i18n.t("startup.configMissing")}</h1>` +
    `<p>${i18n.t("startup.configureGoogleClient")}</p></main>`;
} else {
  createRoot(rootElement).render(
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <StrictMode>
        <App />
      </StrictMode>
    </GoogleOAuthProvider>,
  );
}
