import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import AppShell from './components/layout/AppShell';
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
import AiMira from './pages/AiMira';
import AiLeo from './pages/AiLeo';
import Settings from './pages/Settings';
import Help from './pages/Help';

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/continuum" element={<Continuum />} />
              <Route path="/continuum/search" element={<ContinuumSearch />} />
              <Route path="/continuum/:id" element={<DecisionDetail />} />
              <Route path="/insight" element={<Insight />} />
              <Route path="/forecast" element={<Forecast />} />
              <Route path="/studio" element={<DecisionStudio />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/projects/:id" element={<ProjectDetail />} />
              <Route path="/clients" element={<Clients />} />
              <Route path="/clients/:id" element={<ClientDetail />} />
              <Route path="/teams" element={<Teams />} />
              <Route path="/teams/:id" element={<TeamDetail />} />
              <Route path="/milestones" element={<Milestones />} />
              <Route path="/tasks" element={<Tasks />} />
              <Route path="/employees" element={<Employees />} />
              <Route path="/ai/mira" element={<AiMira />} />
              <Route path="/ai/leo" element={<AiLeo />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/help" element={<Help />} />
              <Route path="*" element={<Dashboard />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </AuthProvider>
  );
}
