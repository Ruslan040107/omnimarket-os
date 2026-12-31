import { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext";
import type { NavTab } from "./lib/types";
import AppShell from "./components/AppShell";
import ToastAlerts from "./components/ToastAlerts";
import LoginPage from "./pages/LoginPage";
import OverviewPage from "./pages/OverviewPage";
import SkuUnitEconPage from "./pages/SkuUnitEconPage";
import CompetitorRadarPage from "./pages/CompetitorRadarPage";
import AiCopilotReviewsPage from "./pages/AiCopilotReviewsPage";
import PriceListsPage from "./pages/PriceListsPage";
import StoresTeamPage from "./pages/StoresTeamPage";
import BillingKeysPage from "./pages/BillingKeysPage";

const VALID_TABS: NavTab[] = [
  "overview",
  "sku",
  "competitors",
  "ai",
  "pricelists",
  "stores",
  "billing",
];

function getTabFromHash(): NavTab {
  const raw = window.location.hash.replace(/^#\/?/, "").trim() as NavTab;
  return VALID_TABS.includes(raw) ? raw : "overview";
}

export default function App() {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>(getTabFromHash);

  useEffect(() => {
    const onHashChange = () => {
      setActiveTab(getTabFromHash());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const handleNavigate = (tab: NavTab) => {
    setActiveTab(tab);
    const target = `#${tab}`;
    if (window.location.hash !== target) {
      window.location.hash = target;
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-slate-200 border-t-[#1f6b53] dark:border-slate-800 dark:border-t-emerald-500" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Загрузка рабочего пространства OmniMarket OS...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginPage />
        <ToastAlerts />
      </>
    );
  }

  const renderPage = () => {
    switch (activeTab) {
      case "overview":
        return <OverviewPage onNavigate={handleNavigate} />;
      case "sku":
        return <SkuUnitEconPage />;
      case "competitors":
        return <CompetitorRadarPage />;
      case "ai":
        return <AiCopilotReviewsPage />;
      case "pricelists":
        return <PriceListsPage />;
      case "stores":
        return <StoresTeamPage />;
      case "billing":
        return <BillingKeysPage />;
      default:
        return <OverviewPage onNavigate={handleNavigate} />;
    }
  };

  return (
    <>
      <AppShell activeTab={activeTab} onNavigate={handleNavigate}>
        {renderPage()}
      </AppShell>
      <ToastAlerts />
    </>
  );
}
