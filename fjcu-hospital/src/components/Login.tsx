/* 登入頁 - 串接 Supabase public.users 驗證 */
import React, { useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Users } from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface LoggedInUser {
  user_id: number;
  employee_no: string;
  name: string;
  role_type: string;
  default_view?: string;
}

interface LoginProps {
  onLogin: (user: LoggedInUser) => void;
}

export default function Login({ onLogin }: LoginProps) {
  const [employeeNo, setEmployeeNo] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedNo = employeeNo.trim().toUpperCase();
    if (!trimmedNo || !password) return;

    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('user_id, employee_no, name, password_hash, role_type, default_view')
        .eq('employee_no', trimmedNo)
        .maybeSingle();

      if (error) {
        setErrorMsg(`連線錯誤：${error.message}`);
        setLoading(false);
        return;
      }

      if (!data || data.password_hash !== password) {
        setErrorMsg('帳號或密碼錯誤');
        setLoading(false);
        return;
      }

      const userInfo: LoggedInUser = {
        user_id: data.user_id,
        employee_no: data.employee_no,
        name: data.name,
        role_type: data.role_type,
        default_view: data.default_view,
      };

      localStorage.setItem('ed_cdss_user', JSON.stringify(userInfo));
      window.dispatchEvent(new Event('ed_cdss_user_changed'));
      await supabase.from('audit_logs').insert({
        user_id: data.user_id,
        action: 'LOGIN',
        target_table: 'users',
        target_id: String(data.user_id),
        details: `${data.name} (${data.employee_no}) 登入系統`,
      });

      setLoading(false);
      onLogin(userInfo);
    } catch {
      setErrorMsg('系統連線異常');
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        width: '100vw',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#F8FAFC',
        fontFamily: 'sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          backgroundColor: 'white',
          padding: '40px',
          borderRadius: '16px',
          boxShadow: '0 10px 25px rgba(0, 0, 0, 0.06)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            width: '64px',
            height: '64px',
            backgroundColor: '#3B82F6',
            borderRadius: '16px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            marginBottom: '20px',
          }}
        >
          <Users size={36} color="white" />
        </div>

        <h2 style={{ margin: '0 0 6px 0', color: '#1E293B', fontSize: '22px', fontWeight: 800 }}>
          急診臨床決策輔助系統
        </h2>
        <p style={{ margin: '0 0 28px 0', fontSize: '13px', color: '#64748B', letterSpacing: '0.04em' }}>
          EMERGENCY CLINICAL DECISION SUPPORT
        </p>

        <form
          onSubmit={handleSubmit}
          style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
          <div>
            <label
              style={{
                display: 'block',
                marginBottom: '8px',
                fontSize: '14px',
                fontWeight: 600,
                color: '#475569',
              }}
            >
              帳號
            </label>
            <input
              type="text"
              value={employeeNo}
              onChange={(e) => setEmployeeNo(e.target.value)}
              required
              disabled={loading}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                boxSizing: 'border-box',
                outline: 'none',
                fontSize: '15px',
              }}
              placeholder="請輸入帳號"
            />
          </div>

          <div>
            <label
              style={{
                display: 'block',
                marginBottom: '8px',
                fontSize: '14px',
                fontWeight: 600,
                color: '#475569',
              }}
            >
              密碼
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={loading}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                boxSizing: 'border-box',
                outline: 'none',
                fontSize: '15px',
              }}
              placeholder="請輸入密碼"
            />
          </div>

          {errorMsg && (
            <div
              style={{
                backgroundColor: '#FEF2F2',
                border: '1px solid #FECACA',
                color: '#DC2626',
                padding: '10px 12px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: '8px',
              width: '100%',
              padding: '14px',
              backgroundColor: loading ? '#93C5FD' : '#3B82F6',
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: loading ? 'not-allowed' : 'pointer',
              transition: 'background-color 0.2s',
            }}
          >
            登入
          </button>

          <div style={{ textAlign: 'center', marginTop: '6px' }}>
            <span style={{ fontSize: '13px', color: '#64748B' }}>
              忘記密碼？請聯絡系統管理員
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}