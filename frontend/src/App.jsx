import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useContext } from 'react';
import { AuthProvider, AuthContext } from './context/AuthContext';
import VistaMapa from './pages/VistaMapa';
import FormularioRegistro from './pages/RegistroForm';
import PaginaLogin from './pages/PaginaLogin';
import PanelAdmin from './pages/PanelAdmin';
import PanelSecretaria from './pages/PanelSecretaria';

// Componente para proteger la ruta del mapa si no hay sesión activa
const RutaProtegida = ({ children }) => {
  const { isAuthenticated, user } = useContext(AuthContext);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  const rol = String(user?.rol || '').toUpperCase();
  if (rol === 'ADMIN') return <Navigate to="/admin" replace />;
  if (rol === 'SECRETARIA') return <Navigate to="/secretaria" replace />;
  return children;
};

// Ruta exclusiva para Administrador
const RutaAdmin = ({ children }) => {
  const { isAuthenticated, user } = useContext(AuthContext);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (String(user?.rol || '').toUpperCase() !== 'ADMIN') return <Navigate to="/mapa" replace />;
  return children;
};

// Ruta para Secretaría de Despacho (y Administrador)
const RutaSecretaria = ({ children }) => {
  const { isAuthenticated, user } = useContext(AuthContext);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  const rol = String(user?.rol || '').toUpperCase();
  if (!['SECRETARIA', 'ADMIN'].includes(rol)) return <Navigate to="/mapa" replace />;
  return children;
};

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Ruta de Registro para usuarios nuevos */}
          <Route path="/registro" element={<FormularioRegistro />} />
          
          {/* Ruta de Login para iniciar sesión */}
          <Route path="/login" element={<PaginaLogin />} />

          {/* Ruta exclusiva de Administrador */}
          <Route
            path="/admin"
            element={
              <RutaAdmin>
                <PanelAdmin />
              </RutaAdmin>
            }
          />

          {/* Ruta de Despacho para Secretaría */}
          <Route
            path="/secretaria"
            element={
              <RutaSecretaria>
                <PanelSecretaria />
              </RutaSecretaria>
            }
          />

          {/* Ruta Principal / Mapa Protegida */}
          <Route 
            path="/mapa" 
            element={
              <RutaProtegida>
                <VistaMapa />
              </RutaProtegida>
            } 
          />

          {/* Ruta por defecto (si la URL no coincide, redirige al Login) */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;