import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useAuthListener } from "./hooks/useAuth";
import { Layout } from "./components/Layout";
import { AuthGuard } from "./components/AuthGuard";
import { Home } from "./pages/Home";
import { Auth } from "./pages/Auth";
import { CreateCasino } from "./pages/CreateCasino";
import { BrowseCasinos } from "./pages/BrowseCasinos";
import { Profile } from "./pages/Profile";
import { CasinoDashboard } from "./pages/CasinoDashboard";
import { CasinoGame } from "./pages/CasinoGame";
import { ConfirmEmail } from "./pages/ConfirmEmail";
import { SetupNickname } from "./pages/SetupNickname";
import { NotFound } from "./pages/NotFound";

function AppRoutes() {
  useAuthListener();
  const { pathname } = useLocation();
  return (
    // One crashed page shouldn't take the app down with it; navigating
    // elsewhere (pathname change) clears the error and renders normally.
    <ErrorBoundary name="route" resetKeys={[pathname]}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/auth" element={<Auth />} />
        <Route path="/confirm-email" element={<ConfirmEmail />} />
        <Route path="/setup-nickname" element={<SetupNickname />} />
        <Route
          path="/create"
          element={
            <AuthGuard>
              <CreateCasino />
            </AuthGuard>
          }
        />
        <Route
          path="/browse"
          element={
            <AuthGuard>
              <BrowseCasinos />
            </AuthGuard>
          }
        />
        <Route path="/casino/:slug" element={<CasinoDashboard />} />
        {/* Every game plays fullscreen on its own route. */}
        <Route path="/casino/:slug/play/:gameId" element={<CasinoGame />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <AppRoutes />
      </Layout>
    </BrowserRouter>
  );
}
