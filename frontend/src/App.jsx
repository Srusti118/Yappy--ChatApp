import { BrowserRouter, Routes, Route, Link } from 'react-router-dom'
import { useContext, lazy, Suspense } from 'react'
import { ThemeProvider } from './context/ThemeContext'
import ThemeContext from './context/ThemeContext'
import { AuthProvider, useAuth } from './context/AuthContext'
import { InstallProvider, useInstall } from './context/InstallContext'

import ProtectedRoute from './components/ProtectedRoute'
import ErrorBoundary from './components/ErrorBoundary'
import { YappyLogo } from './components/YappyLogo'

const HomePage = lazy(() => import('./pages/Homepage'))
const ChatPage = lazy(() => import('./pages/ChatPage'))
const SettingsPage = lazy(() => import('./pages/Settingpage'))
const LoginPage = lazy(() => import('./pages/Loginpage'))

function PageLoader() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-3">
      <div className="w-10 h-10 border-4 border-purple-200 dark:border-purple-900 border-t-purple-600 dark:border-t-purple-400 rounded-full animate-spin" />
      <p className="text-gray-500 dark:text-gray-400 text-xs font-semibold">Loading yappy...</p>
    </div>
  )
}

function PublicHeader() {
  const { theme, setTheme } = useContext(ThemeContext)
  const { isInstallable, isInstalled, install } = useInstall()

  return (
    <nav className="bg-white dark:bg-gray-900 border-b border-[#f3f0f7] dark:border-gray-800 sticky top-0 z-40">
      <div className="max-w-6xl mx-auto px-4 md:px-6 flex items-center h-16 justify-between">
        <Link to="/">
          <YappyLogo size="sm" />
        </Link>
        <div className="flex items-center gap-3">
          {isInstallable && !isInstalled && (
            <button
              type="button"
              onClick={install}
              className="hidden sm:inline-flex bg-purple-600 hover:bg-purple-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              Install App
            </button>
          )}
          <button
            type="button"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            className="px-3 py-2 rounded-xl border border-[#f1eef7] dark:border-gray-700 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
          >
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>
          <Link
            to="/auth?mode=signin"
            className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-xl text-xs font-bold"
          >
            Sign In
          </Link>
        </div>
      </div>
    </nav>
  )
}

function AppRoutes() {
  const { theme } = useContext(ThemeContext)
  const { currentUser } = useAuth()

  return (
    <div className={theme === 'dark' ? 'dark' : ''}>
      <div className="min-h-screen bg-[#fdfcff] dark:bg-gray-950 text-gray-900 dark:text-gray-100">
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route
                path="/"
                element={
                  currentUser ? (
                    <ChatPage />
                  ) : (
                    <>
                      <PublicHeader />
                      <LoginPage defaultSignup />
                    </>
                  )
                }
              />
              <Route
                path="/about"
                element={
                  <>
                    <PublicHeader />
                    <main className="max-w-6xl mx-auto px-4 md:px-6 py-6">
                      <HomePage />
                    </main>
                  </>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/auth"
                element={
                  <>
                    <PublicHeader />
                    <LoginPage />
                  </>
                }
              />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </div>
    </div>
  )
}

function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <InstallProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </InstallProvider>
      </ThemeProvider>
    </AuthProvider>
  )
}

export default App
