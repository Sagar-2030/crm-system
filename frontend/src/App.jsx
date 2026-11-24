import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Leads from './pages/Leads.jsx';
import LeadDetail from './pages/LeadDetail.jsx';
import Contacts from './pages/Contacts.jsx';
import Pipeline from './pages/Pipeline.jsx';
import Tasks from './pages/Tasks.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import ContactDetail from './pages/ContactDetail.jsx';
import Deals from './pages/Deals.jsx';
import DealPipeline from './pages/DealPipeline.jsx';
import DealDetail from './pages/DealDetail.jsx';
import Automation from './pages/Automation.jsx';

const Reports = lazy(() => import('./pages/Reports.jsx'));

function Protected({ children, managerOnly = false }) {
  const { user, loading, isManager } = useAuth();
  if (loading) return <div className="center-screen">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  // UI guard only; the API enforces the same rules on the server.
  if (managerOnly && !isManager) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="leads" element={<Leads />} />
        <Route path="leads/:id" element={<LeadDetail />} />
        <Route path="contacts" element={<Contacts />} />
        <Route path="contacts/:id" element={<ContactDetail />} />
        <Route path="pipeline" element={<DealPipeline />} />
        <Route path="lead-pipeline" element={<Pipeline />} />
        <Route path="deals" element={<Deals />} />
        <Route path="deals/:id" element={<DealDetail />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="settings" element={<Settings />} />
        <Route path="automation" element={<Protected managerOnly><Automation /></Protected>} />
        <Route
          path="reports"
          element={
            <Protected managerOnly>
              <Suspense fallback={<div className="center-screen">Loading reports…</div>}><Reports /></Suspense>
            </Protected>
          }
        />
        <Route
          path="users"
          element={
            <Protected managerOnly>
              <Users />
            </Protected>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

