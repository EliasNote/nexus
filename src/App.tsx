import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./components/ProtectedRoutes";
import { useCloudStore } from "./hooks/useCloudStore";
import { useGoogleSession } from "./hooks/providers/google/useGoogleDrive";
import Dashboard from "./pages/Dashboard/Dashboard";
import Home from "./pages/Home/Home";
import Manual from "./pages/Manual/Manual";
import { TitleBar } from "./desktop/TitleBar";
import { UpdateModal } from "./desktop/UpdateModal";
import { isTauri } from "@tauri-apps/api/core";
import { logger } from "@/utils/logger";

export const dashboardRoute = "/dashboard";
export const manualRoute = "/manual";

const GoogleTokenWatcher = () => {
  const token = useCloudStore((state) => state.accessToken);
  const expiresIn = useCloudStore((state) => state.expiresIn);
  const setIsTokenValid = useCloudStore((state) => state.setIsTokenValid);
  const { refresh } = useGoogleSession();

  useEffect(() => {
    logger.debug("Estado do token atualizado");
    if (token && expiresIn) {
      if (Date.now() < expiresIn) {
        setIsTokenValid(true);
      } else {
        setIsTokenValid(false);
        refresh();
      }
    }
  }, [token, expiresIn, refresh, setIsTokenValid]);

  return null;
};

function App() {
  return (
    <HashRouter>
      {!isTauri() && <GoogleTokenWatcher />}
      <div className="flex h-screen flex-col overflow-hidden bg-canvas">
            {isTauri() && <TitleBar />}
            {isTauri() && <UpdateModal />}

            <div className="min-h-0 flex-1">
              <Routes>
                <Route path="/" element={<Home />} />

                <Route
                  path={dashboardRoute}
                  element={<ProtectedRoute children={<Dashboard />} />}
                />

                <Route path={manualRoute} element={<Manual />} />
              </Routes>
            </div>
          </div>
        </HashRouter>
  );
}

export default App;
