import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AppShell } from './components/layout/AppShell';
import { RequireAuth, RequireOperator } from './components/layout/Guards';
import { ScrollToTop } from './components/layout/ScrollToTop';
import { LoadingBlock } from './components/ui';
import { Landing } from './pages/Landing';
import { Login, Register } from './pages/Auth';
import { NotFound } from './pages/NotFound';
import { Overview } from './pages/app/Overview';
import { Stations } from './pages/app/Stations';
import { Bookings } from './pages/app/Bookings';
import { Fleet } from './pages/app/Fleet';
import { Recommend } from './pages/app/Recommend';
import { Assistant } from './pages/app/Assistant';

// Code-split heavy geospatial (Leaflet), 3D (Three.js), and analytics (ECharts) routes
const NetworkMap = lazy(() => import('./pages/app/NetworkMap').then((m) => ({ default: m.NetworkMap })));
const Charging = lazy(() => import('./pages/app/Charging').then((m) => ({ default: m.Charging })));
const Telemetry = lazy(() => import('./pages/app/Telemetry').then((m) => ({ default: m.Telemetry })));
const Insights = lazy(() => import('./pages/app/Insights').then((m) => ({ default: m.Insights })));

function RouteFallback() {
  return (
    <div style={{ padding: 24 }}>
      <LoadingBlock rows={6} />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ToastProvider>
        <AuthProvider>
          <ScrollToTop />
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/app"
              element={
                <RequireAuth>
                  <AppShell />
                </RequireAuth>
              }
            >
              <Route index element={<Overview />} />
              <Route path="map" element={<Suspense fallback={<RouteFallback />}><NetworkMap /></Suspense>} />
              <Route path="recommend" element={<Recommend />} />
              <Route path="assistant" element={<Assistant />} />
              <Route path="stations" element={<Stations />} />
              <Route path="bookings" element={<Bookings />} />
              <Route path="charging" element={<Suspense fallback={<RouteFallback />}><Charging /></Suspense>} />
              <Route path="fleet" element={<Fleet />} />
              <Route
                path="telemetry"
                element={
                  <RequireOperator>
                    <Suspense fallback={<RouteFallback />}><Telemetry /></Suspense>
                  </RequireOperator>
                }
              />
              <Route
                path="insights"
                element={
                  <RequireOperator>
                    <Suspense fallback={<RouteFallback />}><Insights /></Suspense>
                  </RequireOperator>
                }
              />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
