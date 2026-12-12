import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { User, Eye, Shield, KeyRound, CheckCircle2 } from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

interface SettingsProps {
  isDarkMode: boolean;
  onToggleDarkMode: (value: boolean) => void;
}

function getTitleFromRoleType(roleType?: string, name?: string): string {
  if (name && name.includes('主治')) return '急診主治醫師';
  if (roleType === 'admin_physician') return '急診主治醫師';
  return '急診醫師';
}

export default function Settings({ isDarkMode, onToggleDarkMode }: SettingsProps) {
  const [activeTab, setActiveTab] = useState<'profile' | 'display' | 'security'>('profile');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const [userInfo, setUserInfo] = useState({
    userId: undefined as number | undefined,
    name: '楊子孟 醫師',
    empId: 'DR1001',
    department: '急診醫學部',
    title: '急診醫師',
    roleType: 'physician',
    defaultView: 'clinical',
    email: 'ed-staff@hospital.local',
    extension: '3502',
  });

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    async function loadCurrentUser() {
      try {
        const rawUser = localStorage.getItem('ed_cdss_user');
        const parsed = rawUser ? JSON.parse(rawUser) : null;
        const empNo = parsed?.employee_no || 'DR1001';

        const { data, error } = await supabase
          .from('users')
          .select('user_id, employee_no, name, role_type, default_view')
          .eq('employee_no', empNo)
          .maybeSingle();

        if (!error && data) {
          setUserInfo((prev) => ({
            ...prev,
            userId: data.user_id,
            name: data.name || prev.name,
            empId: data.employee_no || empNo,
            title: getTitleFromRoleType(data.role_type, data.name),
            roleType: data.role_type || prev.roleType,
            defaultView: data.default_view || 'clinical',
          }));
        } else if (parsed) {
          setUserInfo((prev) => ({
            ...prev,
            userId: parsed.user_id,
            name: parsed.name || prev.name,
            empId: parsed.employee_no || prev.empId,
            title: getTitleFromRoleType(parsed.role_type, parsed.name),
            roleType: parsed.role_type || prev.roleType,
            defaultView: parsed.default_view || 'clinical',
          }));
        }
      } catch {
        // ignore load error
      }
    }

    loadCurrentUser();
  }, []);

  const showMessage = (type: 'success' | 'error', text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => {
      setStatusMsg(null);
    }, 3000);
  };

  const handleSaveProfile = async () => {
    if (!userInfo.name.trim()) {
      showMessage('error', '姓名不可為空白');
      return;
    }

    setSaving(true);
    try {
      let query = supabase.from('users').update({
        name: userInfo.name.trim(),
        default_view: userInfo.defaultView,
      });

      if (userInfo.userId !== undefined) {
        query = query.eq('user_id', userInfo.userId);
      } else {
        query = query.eq('employee_no', userInfo.empId);
      }

      const { error } = await query;
      if (error) {
        showMessage('error', `儲存失敗：${error.message}`);
        setSaving(false);
        return;
      }

      const rawUser = localStorage.getItem('ed_cdss_user');
      if (rawUser) {
        const parsed = JSON.parse(rawUser);
        localStorage.setItem(
          'ed_cdss_user',
          JSON.stringify({
            ...parsed,
            name: userInfo.name.trim(),
            default_view: userInfo.defaultView,
          })
        );
      }

      setSaving(false);
      showMessage('success', '個人基本資訊已儲存');
    } catch (err: any) {
      setSaving(false);
      showMessage('error', err?.message || '儲存發生例外');
    }
  };

  const handleUpdatePassword = async () => {
    if (!oldPassword || !newPassword) {
      showMessage('error', '請輸入舊密碼與新密碼');
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('user_id, password_hash')
        .eq('employee_no', userInfo.empId)
        .maybeSingle();

      if (error || !data) {
        showMessage('error', '無法驗證帳號資訊');
        setSaving(false);
        return;
      }

      if (data.password_hash !== oldPassword) {
        showMessage('error', '舊密碼不正確');
        setSaving(false);
        return;
      }

      const { error: updateErr } = await supabase
        .from('users')
        .update({ password_hash: newPassword })
        .eq('user_id', data.user_id);

      setSaving(false);
      if (updateErr) {
        showMessage('error', `更新密碼失敗：${updateErr.message}`);
        return;
      }

      setOldPassword('');
      setNewPassword('');
      showMessage('success', '密碼已更新');
    } catch (err: any) {
      setSaving(false);
      showMessage('error', err?.message || '更新密碼發生例外');
    }
  };

  const theme = {
    bg: isDarkMode ? '#0F172A' : '#F8FAFC',
    cardBg: isDarkMode ? '#1E293B' : 'white',
    cardInnerBg: isDarkMode ? '#334155' : '#F8FAFC',
    textPrimary: isDarkMode ? '#F8FAFC' : '#1E293B',
    textSecondary: isDarkMode ? '#94A3B8' : '#64748B',
    border: isDarkMode ? '#334155' : '#CBD5E1',
    inputBg: isDarkMode ? '#0F172A' : 'white',
    inputDisabledBg: isDarkMode ? '#1E293B' : '#F1F5F9',
  };

  const tabs: { id: 'profile' | 'display' | 'security'; label: string; icon: React.ReactNode }[] = [
    { id: 'profile', label: '個人基本資訊', icon: <User size={18} /> },
    { id: 'display', label: '介面與顯示', icon: <Eye size={18} /> },
    { id: 'security', label: '帳號與安全', icon: <Shield size={18} /> },
  ];

  const avatarChar = (userInfo.name || '醫').trim()[0];

  return (
    <div style={{ padding: '32px', backgroundColor: theme.bg, minHeight: '100%', transition: 'all 0.3s' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px' }}>
        <h2 style={{ fontSize: '24px', fontWeight: 'bold', color: theme.textPrimary, margin: 0 }}>
          系統偏好設定
        </h2>

        {statusMsg && (
          <div
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              backgroundColor: statusMsg.type === 'success' ? '#DCFCE7' : '#FEF2F2',
              color: statusMsg.type === 'success' ? '#15803D' : '#DC2626',
              border: `1px solid ${statusMsg.type === 'success' ? '#86EFAC' : '#FECACA'}`,
            }}
          >
            {statusMsg.text}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '24px' }}>
        <div
          style={{
            width: '220px',
            backgroundColor: theme.cardBg,
            borderRadius: '12px',
            padding: '12px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
            height: 'fit-content',
          }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setStatusMsg(null);
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor:
                  activeTab === tab.id ? (isDarkMode ? '#2563EB' : '#EFF6FF') : 'transparent',
                color:
                  activeTab === tab.id ? (isDarkMode ? 'white' : '#3B82F6') : theme.textSecondary,
                fontWeight: activeTab === tab.id ? 'bold' : 'normal',
                cursor: 'pointer',
                textAlign: 'left',
                marginBottom: '4px',
                transition: 'all 0.2s',
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        <div
          style={{
            flex: 1,
            backgroundColor: theme.cardBg,
            borderRadius: '12px',
            padding: '28px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
            color: theme.textPrimary,
          }}
        >
          {activeTab === 'profile' && (
            <div>
              <h3 style={{ margin: '0 0 20px 0', color: theme.textPrimary, fontSize: '18px' }}>
                個人基本資訊
              </h3>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '20px',
                  padding: '20px',
                  backgroundColor: theme.cardInnerBg,
                  borderRadius: '12px',
                  marginBottom: '24px',
                }}
              >
                <div
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '50%',
                    backgroundColor: '#3B82F6',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '24px',
                    fontWeight: 'bold',
                  }}
                >
                  {avatarChar}
                </div>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: theme.textPrimary }}>
                    {userInfo.name}
                    <span
                      style={{
                        fontSize: '14px',
                        color: '#3B82F6',
                        fontWeight: 'normal',
                        backgroundColor: isDarkMode ? '#1E3A8A' : '#EFF6FF',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        marginLeft: '8px',
                      }}
                    >
                      {userInfo.title}
                    </span>
                  </div>
                  <div style={{ fontSize: '14px', color: theme.textSecondary, marginTop: '4px' }}>
                    {userInfo.department} ｜ 員工編號：{userInfo.empId}
                  </div>
                </div>
                <div
                  style={{
                    marginLeft: 'auto',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: '#22C55E',
                    fontSize: '14px',
                    fontWeight: '500',
                  }}
                >
                  <CheckCircle2 size={18} /> 系統帳號已驗證
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      color: theme.textSecondary,
                      marginBottom: '6px',
                    }}
                  >
                    姓名
                  </label>
                  <input
                    type="text"
                    value={userInfo.name}
                    onChange={(e) => setUserInfo({ ...userInfo, name: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${theme.border}`,
                      backgroundColor: theme.inputBg,
                      color: theme.textPrimary,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      color: theme.textSecondary,
                      marginBottom: '6px',
                    }}
                  >
                    員工編號
                  </label>
                  <input
                    type="text"
                    value={userInfo.empId}
                    disabled
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${theme.border}`,
                      backgroundColor: theme.inputDisabledBg,
                      color: theme.textSecondary,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      color: theme.textSecondary,
                      marginBottom: '6px',
                    }}
                  >
                    所屬科別
                  </label>
                  <input
                    type="text"
                    value={userInfo.department}
                    disabled
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${theme.border}`,
                      backgroundColor: theme.inputDisabledBg,
                      color: theme.textSecondary,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      color: theme.textSecondary,
                      marginBottom: '6px',
                    }}
                  >
                    預設工作畫面
                  </label>
                  <select
                    value={userInfo.defaultView}
                    onChange={(e) => setUserInfo({ ...userInfo, defaultView: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${theme.border}`,
                      backgroundColor: theme.inputBg,
                      color: theme.textPrimary,
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="clinical">臨床候診介面 (clinical)</option>
                    <option value="control">後台聯控介面 (control)</option>
                  </select>
                </div>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      color: theme.textSecondary,
                      marginBottom: '6px',
                    }}
                  >
                    院內信箱 Email
                  </label>
                  <input
                    type="email"
                    value={userInfo.email}
                    onChange={(e) => setUserInfo({ ...userInfo, email: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${theme.border}`,
                      backgroundColor: theme.inputBg,
                      color: theme.textPrimary,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      color: theme.textSecondary,
                      marginBottom: '6px',
                    }}
                  >
                    急診公務機 / 分機號碼
                  </label>
                  <input
                    type="text"
                    value={userInfo.extension}
                    onChange={(e) => setUserInfo({ ...userInfo, extension: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${theme.border}`,
                      backgroundColor: theme.inputBg,
                      color: theme.textPrimary,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveProfile}
                  style={{
                    padding: '10px 24px',
                    backgroundColor: '#3B82F6',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    fontWeight: 'bold',
                    cursor: saving ? 'not-allowed' : 'pointer',
                  }}
                >
                  {saving ? '儲存中...' : '儲存修改'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'display' && (
            <div>
              <h3 style={{ margin: '0 0 20px 0', color: theme.textPrimary, fontSize: '18px' }}>
                介面與顯示偏好
              </h3>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  cursor: 'pointer',
                  fontSize: '16px',
                }}
              >
                <input
                  type="checkbox"
                  checked={isDarkMode}
                  onChange={(e) => onToggleDarkMode(e.target.checked)}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
                開啟夜班深色模式 (Dark Mode)
              </label>
              <p
                style={{
                  fontSize: '14px',
                  color: theme.textSecondary,
                  marginTop: '8px',
                  marginLeft: '30px',
                }}
              >
                切換後全系統介面將呈現深色調，降低大夜班診間光線對眼睛的刺激。
              </p>
            </div>
          )}

          {activeTab === 'security' && (
            <div>
              <h3 style={{ margin: '0 0 20px 0', color: theme.textPrimary, fontSize: '18px' }}>
                帳號與安全設定
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '400px' }}>
                <input
                  type="password"
                  placeholder="輸入舊密碼"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: `1px solid ${theme.border}`,
                    backgroundColor: theme.inputBg,
                    color: theme.textPrimary,
                  }}
                />
                <input
                  type="password"
                  placeholder="輸入新密碼"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: `1px solid ${theme.border}`,
                    backgroundColor: theme.inputBg,
                    color: theme.textPrimary,
                  }}
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleUpdatePassword}
                  style={{
                    padding: '10px',
                    backgroundColor: '#3B82F6',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    fontWeight: 'bold',
                    cursor: saving ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  <KeyRound size={16} /> {saving ? '更新中...' : '更新密碼'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}