import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Personnel from './components/Personnel';
import Login from './components/Login';
import Settings from './components/Settings';
import Records from './components/Records';
import WaitingList from './components/WaitingList';
import IntoConsult from './components/IntoConsult';
import AiAdminPanel from './components/AiAdminPanel';
import { ProcessedPatientsProvider } from './context/ProcessedPatientsProvider';
import './App.css';

function clearStoredUser(): void {
  try {
    localStorage.removeItem('ed_cdss_user');
  } catch {
    // ignore storage errors
  }
}

function App() {
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem('darkMode');
    return savedTheme ? JSON.parse(savedTheme) : false;
  });

  useEffect(() => {
    clearStoredUser();
    window.dispatchEvent(new Event('ed_cdss_user_changed'));
  }, []);

  useEffect(() => {
    localStorage.setItem('darkMode', JSON.stringify(isDarkMode));
  }, [isDarkMode]);

  const handleLoginSuccess = () => {
    window.history.replaceState({}, '', '/');
    window.dispatchEvent(new Event('ed_cdss_user_changed'));
    setIsLoggedIn(true);
  };

  const handleLogout = () => {
    clearStoredUser();
    window.history.replaceState({}, '', '/');
    window.dispatchEvent(new Event('ed_cdss_user_changed'));
    setIsLoggedIn(false);
  };

  if (!isLoggedIn) {
    return <Login onLogin={handleLoginSuccess} />;
  }

  const bgColor = isDarkMode ? '#0F172A' : '#F8FAFC';

  return (
    <BrowserRouter>
      <ProcessedPatientsProvider>
        <Routes>
          {/* AI 後台獨立全螢幕管理介面 */}
          <Route path="/ai-admin" element={<AiAdminPanel />} />

          {/* 前台臨床主版面 */}
          <Route
            path="*"
            element={
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  height: '100vh',
                  width: '100vw',
                  margin: 0,
                  padding: 0,
                  backgroundColor: bgColor,
                  transition: 'background-color 0.3s',
                }}
              >
                <Header />

                <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
                  <Sidebar onLogout={handleLogout} />

                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'auto',
                      backgroundColor: bgColor,
                      transition: 'background-color 0.3s',
                    }}
                  >
                    <Routes>
                      <Route path="/" element={<WaitingList />} />
                      <Route path="/into-consult/:id" element={<IntoConsult />} />
                      <Route path="/records" element={<Records isDarkMode={isDarkMode} />} />
                      <Route
                        path="/settings"
                        element={
                          <Settings
                            isDarkMode={isDarkMode}
                            onToggleDarkMode={setIsDarkMode}
                          />
                        }
                      />
                      <Route path="/personnel" element={<Personnel />} />
                      <Route path="*" element={<WaitingList />} />
                    </Routes>
                  </div>
                </div>
              </div>
            }
          />
        </Routes>
      </ProcessedPatientsProvider>
    </BrowserRouter>
  );
}

export default App;