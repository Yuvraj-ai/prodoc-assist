import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import { AppShell } from "./components/layout/AppShell";
import { FullScreenLoader } from "./components/ui/MotionAndLoaders";
import { AskAiPill } from "./components/assistant/AskAiPill";
import { AssistantWorkspace } from "./components/assistant/AssistantWorkspace";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { PatientsPage } from "./pages/PatientsPage";
import { PatientDetailPage } from "./pages/PatientDetailPage";
import { AppointmentsPage } from "./pages/AppointmentsPage";
import { AssistantPage } from "./pages/AssistantPage";
import { AuditPage } from "./pages/AuditPage";

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useAuth();
  if (isLoading) {
    return <FullScreenLoader />;
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  return (
    <AppShell
      floatingAssistant={
        <>
          <AskAiPill />
          <AssistantWorkspace embeddedPage={false} />
        </>
      }
    >
      {children}
    </AppShell>
  );
}

export function App() {
  const { session } = useAuth();
  return (
    <Routes>
      <Route
        path="/login"
        element={session ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/"
        element={
          <ProtectedLayout>
            <DashboardPage />
          </ProtectedLayout>
        }
      />
      <Route
        path="/patients"
        element={
          <ProtectedLayout>
            <PatientsPage />
          </ProtectedLayout>
        }
      />
      <Route
        path="/patients/:patientCode"
        element={
          <ProtectedLayout>
            <PatientDetailPage />
          </ProtectedLayout>
        }
      />
      <Route
        path="/appointments"
        element={
          <ProtectedLayout>
            <AppointmentsPage />
          </ProtectedLayout>
        }
      />
      <Route
        path="/assistant"
        element={
          <ProtectedLayout>
            <AssistantPage />
          </ProtectedLayout>
        }
      />
      <Route
        path="/audit"
        element={
          <ProtectedLayout>
            <AuditPage />
          </ProtectedLayout>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
