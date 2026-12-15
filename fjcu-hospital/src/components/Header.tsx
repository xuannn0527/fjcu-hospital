/* 頂部頁首 */
import { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

export default function Header() {
  const [time, setTime] = useState(new Date());
  const [dutyDoctor, setDutyDoctor] = useState<string>('資深醫師');

  useEffect(() => {
    const timerId = setInterval(() => {
      setTime(new Date());
    }, 1000);

    return () => clearInterval(timerId);
  }, []);

  useEffect(() => {
    let active = true;

    async function loadDutyDoctor() {
      try {
        // 1. 優先讀取目前登入者資訊（Login.tsx 寫入的 ed_cdss_user）
        const rawUser = localStorage.getItem('ed_cdss_user');
        if (rawUser) {
          const parsedUser = JSON.parse(rawUser);
          if (parsedUser?.name && String(parsedUser.name).trim()) {
            if (active) setDutyDoctor(String(parsedUser.name).trim());
            return;
          }
        }

        // 2. 次要從 localStorage 取得指定的值班醫師（若有）
        const savedDoctor =
          localStorage.getItem('duty_doctor_name') ||
          localStorage.getItem('current_doctor_name') ||
          '';

        if (savedDoctor.trim()) {
          if (active) setDutyDoctor(savedDoctor.trim());
          return;
        }

        // 3. 查詢 Supabase public.users 取得醫師名單
        const { data: usersData, error: usersError } = await supabase
          .from('users')
          .select('*')
          .order('user_id', { ascending: true })
          .limit(5);

        if (!usersError && usersData && usersData.length > 0) {
          const firstUser = usersData[0] as Record<string, any>;
          const doctorName =
            firstUser.name ||
            firstUser.doctor_name ||
            firstUser.user_name ||
            firstUser.employee_no ||
            '資深醫師';

          if (active) {
            setDutyDoctor(String(doctorName));
          }
          return;
        }

        // 4. 若 users 查無資料，改查最新一筆 decisions 的 user_id 再回查 users
        const { data: latestDecision } = await supabase
          .from('decisions')
          .select('user_id')
          .order('decided_at', { ascending: false })
          .limit(1);

        if (latestDecision && latestDecision.length > 0 && latestDecision[0].user_id) {
          const uid = latestDecision[0].user_id;
          const { data: matchedUsers } = await supabase
            .from('users')
            .select('*')
            .eq('user_id', uid)
            .limit(1);

          if (matchedUsers && matchedUsers.length > 0) {
            const u = matchedUsers[0] as Record<string, any>;
            const doctorName = u.name || u.employee_no || '資深醫師';
            if (active) {
              setDutyDoctor(String(doctorName));
            }
          }
        }
      } catch (err) {
        console.error('載入值班醫師失敗:', err);
      }
    }

    loadDutyDoctor();

    const handleUserChanged = () => {
      loadDutyDoctor();
    };
    window.addEventListener('ed_cdss_user_changed', handleUserChanged);
    window.addEventListener('storage', handleUserChanged);

    return () => {
      active = false;
      window.removeEventListener('ed_cdss_user_changed', handleUserChanged);
      window.removeEventListener('storage', handleUserChanged);
    };
  }, []);

  const formattedTime = time.toLocaleString('zh-TW', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  return (
    <div
      style={{
        height: '80px',
        backgroundColor: 'white',
        borderBottom: '1px solid #E2E8F0',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0 24px',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* 左側：紅十字圓框 Logo 與系統名稱 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div
          aria-label="急診紅十字標誌"
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            border: '2px solid #EF4444',
            backgroundColor: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            boxSizing: 'border-box',
          }}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="#EF4444"
            xmlns="http://www.w3.org/2000/svg"
          >
            <rect x="9.5" y="3" width="5" height="18" rx="1" />
            <rect x="3" y="9.5" width="18" height="5" rx="1" />
          </svg>
        </div>

        <div>
          <h2 style={{ margin: 0, fontSize: '22px', color: '#1E293B', fontWeight: 'bold' }}>
            急診臨床決策輔助系統
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: '12px',
              color: '#94A3B8',
              letterSpacing: '1px',
            }}
          >
            EMERGENCY CLINICAL DECISION SUPPORT
          </p>
        </div>
      </div>

      {/* 右側：時間、狀態與值班醫師資訊 */}
      <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
        <div
          style={{
            padding: '8px 16px',
            backgroundColor: '#F0F9FF',
            color: '#0369A1',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: '500',
            minWidth: '160px',
            textAlign: 'center',
          }}
        >
          🕒 {formattedTime}
        </div>

        <div
          style={{
            padding: '8px 16px',
            backgroundColor: '#ECFDF5',
            color: '#047857',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: '500',
          }}
        >
          即時監測中
        </div>

        <div style={{ fontSize: '15px', color: '#334155' }}>
          值班：<strong style={{ color: '#0F172A' }}>{dutyDoctor}</strong>
        </div>
      </div>
    </div>
  );
}