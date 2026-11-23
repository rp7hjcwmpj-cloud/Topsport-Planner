import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { SchoolYearProvider } from './contexts/SchoolYearContext'
import { FeaturesProvider } from './contexts/FeaturesContext'
import ProtectedRoute from './components/ProtectedRoute'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import WeekView from './pages/WeekView'
import Leerlingen from './pages/Leerlingen'
import Instellingen from './pages/Instellingen'
import Coachgesprek from './pages/Coachgesprek'
import Vergadering from './pages/Vergadering'
import Cijfers from './pages/Cijfers'
import Toetsen from './pages/Toetsen'
import Wijzigingen from './pages/Wijzigingen'
import Aanwezigheid from './pages/Aanwezigheid'
import GeenToegang from './pages/GeenToegang'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SchoolYearProvider>
          <FeaturesProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/geen-toegang" element={<GeenToegang />} />

              <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
              <Route path="/week" element={<ProtectedRoute product="plan_it"><WeekView /></ProtectedRoute>} />
              <Route path="/huiswerk" element={<Navigate to="/week" replace />} />
              <Route path="/coachgesprek" element={<ProtectedRoute recht="coachgesprek"><Coachgesprek /></ProtectedRoute>} />
              <Route path="/vergadering" element={<ProtectedRoute recht="vergadering"><Vergadering /></ProtectedRoute>} />
              <Route path="/leerlingen" element={<ProtectedRoute recht="leerlingen_beheren"><Leerlingen /></ProtectedRoute>} />
              <Route path="/instellingen" element={<ProtectedRoute recht="instellingen"><Instellingen /></ProtectedRoute>} />
              {/* Uit de weekplanning-app */}
              <Route path="/cijfers" element={<ProtectedRoute recht="cijfers"><Cijfers /></ProtectedRoute>} />
              <Route path="/toetsen" element={<ProtectedRoute recht="planner_bewerken"><Toetsen /></ProtectedRoute>} />
              <Route path="/aanwezigheid" element={<ProtectedRoute recht="aanwezigheid"><Aanwezigheid /></ProtectedRoute>} />
              <Route path="/wijzigingen" element={<ProtectedRoute recht="planner_bekijken"><Wijzigingen /></ProtectedRoute>} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </FeaturesProvider>
        </SchoolYearProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
