/* 側邊欄 */
import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Home,
  History,
  User,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ShieldPlus,
} from 'lucide-react';

interface SidebarProps {
  onLogout: () => void;
}

interface CurrentUser {
  user_id?: number;
  employee_no?: string;
  name?: string;
  role_type?: string;
  default_view?: string;
}

function getCurrentUser(): CurrentUser | null {
  try {
    const raw = localStorage.getItem('ed_cdss_user');
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function Sidebar({ onLogout }: SidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const currentUser = getCurrentUser();
  const roleType = (currentUser?.role_type || '').toLowerCase();
  const isAdmin = roleType === 'admin' || roleType === 'system_admin';

  // 管理員僅保留「首頁」與「人員」；醫師維持原有主選單
  const allMenuItems = [
    { path: '/', icon: <Home size={26} />, label: '首頁', adminAllowed: true },
    { path: '/records', icon: <History size={26} />, label: '病歷', adminAllowed: false },
    { path: '/personnel', icon: <User size={26} />, label: '人員', adminAllowed: true },
    { path: '/settings', icon: <Settings size={26} />, label: '設定', adminAllowed: false },
  ];

  const menuItems = isAdmin
    ? allMenuItems.filter((item) => item.adminAllowed)
    : allMenuItems;

  const isAiAdminActive = location.pathname.startsWith('/ai-admin');

  return (
    <div
      style={{
        position: 'relative',
        width: isCollapsed ? '0px' : '92px',
        height: '100%',
        transition: 'width 0.3s ease',
        zIndex: 50,
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: '#1E293B',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: '92px',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            padding: '22px 0',
            boxSizing: 'border-box',
          }}
        >
          {/* 上半部主選單 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
            {menuItems.map((item) => {
              const isActive = !isAiAdminActive && location.pathname === item.path;

              return (
                <div
                  key={item.label}
                  onClick={() => navigate(item.path)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    opacity: isActive ? 1 : 0.65,
                    transition: 'all 0.2s',
                  }}
                >
                  <div
                    style={{
                      width: '52px',
                      height: '52px',
                      backgroundColor: isActive ? '#3B82F6' : 'transparent',
                      borderRadius: '14px',
                      display: 'flex',
                      justifyContent: 'center',
                      alignItems: 'center',
                      color: 'white',
                    }}
                  >
                    {item.icon}
                  </div>
                  <span
                    style={{
                      fontSize: '14px',
                      color: 'white',
                      fontWeight: isActive ? 'bold' : 'normal',
                    }}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 下半部：後台 + 登出按鈕 */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '16px',
              width: '100%',
              marginTop: 'auto',
              paddingBottom: '12px',
            }}
          >
            <button
              type="button"
              onClick={() => navigate('/ai-admin')}
              style={{
                width: '66px',
                padding: '10px 4px',
                borderRadius: '12px',
                border: `1.5px solid ${isAiAdminActive ? '#38BDF8' : '#0284C7'}`,
                backgroundColor: isAiAdminActive
                  ? 'rgba(14, 165, 233, 0.24)'
                  : 'rgba(14, 165, 233, 0.1)',
                color: '#7DD3FC',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 700,
              }}
              title="進入後台管理"
            >
              <ShieldPlus size={20} color="#38BDF8" />
              <span>後台</span>
            </button>

            <div
              onClick={onLogout}
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                cursor: 'pointer',
                opacity: 0.65,
                transition: 'opacity 0.2s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.opacity = '1';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.opacity = '0.65';
              }}
              title="登出系統"
            >
              <LogOut size={24} color="white" />
            </div>
          </div>
        </div>
      </div>

      {/* 展開/收合開關按鈕 */}
      <button
        type="button"
        onClick={() => setIsCollapsed(!isCollapsed)}
        style={{
          position: 'absolute',
          top: '260px',
          right: '-16px',
          width: '32px',
          height: '32px',
          backgroundColor: '#3B82F6',
          border: 'none',
          borderRadius: '50%',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          cursor: 'pointer',
          color: 'white',
          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
          outline: 'none',
          zIndex: 51,
        }}
        title={isCollapsed ? '展開選單' : '收合選單'}
      >
        {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
      </button>
    </div>
  );
}