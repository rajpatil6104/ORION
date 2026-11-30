import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Continuum from './pages/Continuum';
import ContinuumSearch from './pages/ContinuumSearch';
import DecisionDetail from './pages/DecisionDetail';
import Insight from './pages/Insight';
import Forecast from './pages/Forecast';
import DecisionStudio from './pages/DecisionStudio';
import Projects from './pages/Projects';
import ProjectDetail from './pages/ProjectDetail';
import Tasks from './pages/Tasks';
import Employees from './pages/Employees';
import Clients from './pages/Clients';
import ClientDetail from './pages/ClientDetail';
import Teams from './pages/Teams';
import TeamDetail from './pages/TeamDetail';
import Milestones from './pages/Milestones';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="app-shell">
          <Navbar />
          <main className="container app-main">
            <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/continuum" element={<ProtectedRoute><Continuum /></ProtectedRoute>} />
            <Route path="/continuum/search" element={<ProtectedRoute><ContinuumSearch /></ProtectedRoute>} />
            <Route path="/continuum/:id" element={<ProtectedRoute><DecisionDetail /></ProtectedRoute>} />
            <Route path="/insight" element={<ProtectedRoute><Insight /></ProtectedRoute>} />
            <Route path="/forecast" element={<ProtectedRoute><Forecast /></ProtectedRoute>} />
            <Route path="/studio" element={<ProtectedRoute><DecisionStudio /></ProtectedRoute>} />
            <Route path="/projects" element={<ProtectedRoute><Projects /></ProtectedRoute>} />
            <Route path="/projects/:id" element={<ProtectedRoute><ProjectDetail /></ProtectedRoute>} />
            <Route path="/clients" element={<ProtectedRoute><Clients /></ProtectedRoute>} />
            <Route path="/clients/:id" element={<ProtectedRoute><ClientDetail /></ProtectedRoute>} />
            <Route path="/teams" element={<ProtectedRoute><Teams /></ProtectedRoute>} />
            <Route path="/teams/:id" element={<ProtectedRoute><TeamDetail /></ProtectedRoute>} />
            <Route path="/milestones" element={<ProtectedRoute><Milestones /></ProtectedRoute>} />
            <Route path="/tasks" element={<ProtectedRoute><Tasks /></ProtectedRoute>} />
            <Route path="/employees" element={<ProtectedRoute><Employees /></ProtectedRoute>} />
            <Route path="*" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          </Routes>
          </main>
          <footer className="app-footer">
            <div className="container d-flex justify-content-between flex-wrap gap-2">
              <span>
                <strong>ORION</strong> — Organizational Intelligence Platform
              </span>
              <span>Remember. Analyze. Predict. Decide.</span>
            </div>
          </footer>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
