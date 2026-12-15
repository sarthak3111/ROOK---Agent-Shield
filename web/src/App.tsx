import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ActivityPage } from './pages/ActivityPage';
import { AttackLabPage } from './pages/AttackLabPage';
import { MyAgentPage } from './pages/MyAgentPage';
import { OverviewPage } from './pages/OverviewPage';
import { SecurityReportPage } from './pages/SecurityReportPage';
import { RookDemoProvider } from './state/RookDemoContext';
import { WalletProvider } from './state/WalletContext';

export function AppRoutes() {
  return (
    <WalletProvider>
      <RookDemoProvider>
        <AppShell>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/agent" element={<MyAgentPage />} />
            <Route path="/attack-lab" element={<AttackLabPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/security-report" element={<SecurityReportPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </RookDemoProvider>
    </WalletProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
