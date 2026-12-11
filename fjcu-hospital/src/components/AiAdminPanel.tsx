/*後台*/
import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bot,
  Activity,
  Sparkles,
  ArrowLeft,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

type AdminTab = 'dashboard' | 'simulator';

interface DemoPatientRisk {
  id: string;
  name: string;
  mrn: string;
  triage: number;
  riskPct: number;
  disposition: string;
  vitals: { t: number; hr: number; rr: number; sbp: number; dbp: number; spo2: number };
  shap: { name: string; value: number }[];
}

// 示範個案（後續可直接替換為 Supabase ed_visits + predictions + feature_contribs 資料）
const DEMO_PATIENTS: DemoPatientRisk[] = [
  {
    id: '321',
    name: '張枝盈',
    mrn: '0888776823',
    triage: 1,
    riskPct: 70.33,
    disposition: 'ICU 加護病房',
    vitals: { t: 37.8, hr: 134, rr: 28, sbp: 92, dbp: 58, spo2: 89 },
    shap: [
      { name: '血氧飽和度 (SpO2)', value: 24.5 },
      { name: '呼吸速率 (RR)', value: 18.2 },
      { name: '心率 (HR)', value: 14.8 },
      { name: '收縮壓 (SBP)', value: 8.4 },
      { name: '檢傷級數 (1級)', value: 6.2 },
      { name: '體溫 (T)', value: -1.8 },
    ],
  },
  {
    id: '949',
    name: '呂傑',
    mrn: '0888776949',
    triage: 2,
    riskPct: 36.93,
    disposition: '一般病房',
    vitals: { t: 38.9, hr: 118, rr: 24, sbp: 110, dbp: 68, spo2: 93 },
    shap: [
      { name: '體溫 (T)', value: 14.2 },
      { name: '血氧飽和度 (SpO2)', value: 11.6 },
      { name: '心率 (HR)', value: 7.5 },
      { name: '呼吸速率 (RR)', value: 5.1 },
      { name: '收縮壓 (SBP)', value: -1.5 },
    ],
  },
  {
    id: '680',
    name: '陳品瑜',
    mrn: '0888776913',
    triage: 3,
    riskPct: 5.22,
    disposition: '不住院',
    vitals: { t: 36.2, hr: 55, rr: 20, sbp: 190, dbp: 68, spo2: 99 },
    shap: [
      { name: '心率 (HR)', value: 4.68 },
      { name: '血壓 (BP)', value: -0.24 },
      { name: '年齡 (62歲)', value: -0.61 },
      { name: '體溫 (T)', value: -1.21 },
      { name: '血氧飽和度 (SpO2)', value: -1.30 },
      { name: '呼吸速率 (RR)', value: -1.70 },
    ],
  },
];

export default function AiAdminPanel() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [selectedPatientId, setSelectedPatientId] = useState<string>(DEMO_PATIENTS[0].id);

  const currentPatient = useMemo(
    () => DEMO_PATIENTS.find((p) => p.id === selectedPatientId) || DEMO_PATIENTS[0],
    [selectedPatientId]
  );

  // 5.2.2 Delta 風險模擬器狀態（隨選中病患初始化）
  const [simVitals, setSimVitals] = useState(currentPatient.vitals);

  const handleSelectPatient = (newId: string) => {
    setSelectedPatientId(newId);
    const found = DEMO_PATIENTS.find((p) => p.id === newId);
    if (found) {
      setSimVitals(found.vitals);
    }
  };

  // 即時計算模擬風險變化量 (Delta)
  const { simulatedRisk, deltaValue } = useMemo(() => {
    const base = currentPatient.vitals;
    let delta = 0;

    // 血氧變化權重（每低 1% 風險明顯上升）
    delta += (base.spo2 - simVitals.spo2) * 2.8;
    // 呼吸速率變化
    delta += (simVitals.rr - base.rr) * 1.4;
    // 心率偏離變化
    delta += (Math.abs(simVitals.hr - 80) - Math.abs(base.hr - 80)) * 0.35;
    // 體溫偏離變化
    delta += (Math.abs(simVitals.t - 36.8) - Math.abs(base.t - 36.8)) * 3.2;
    // 收縮壓過低風險
    if (simVitals.sbp < 100 || base.sbp < 100) {
      delta += (base.sbp - simVitals.sbp) * 0.45;
    }

    const roundedDelta = Number(delta.toFixed(1));
    const finalRisk = Math.max(0.5, Math.min(99.5, Number((currentPatient.riskPct + roundedDelta).toFixed(2))));
    return { simulatedRisk: finalRisk, deltaValue: roundedDelta };
  }, [currentPatient, simVitals]);

  const resetSimulator = () => {
    setSimVitals(currentPatient.vitals);
  };

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '230px minmax(0, 1fr)',
        minHeight: '100vh',
        backgroundColor: '#070B14',
        color: '#E2E8F0',
        fontFamily: 'sans-serif',
      }}
    >
      {/* ==================== 左側邊欄 ==================== */}
      <aside
        style={{
          backgroundColor: '#0B1120',
          borderRight: '1px solid #1E293B',
          padding: '20px 14px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div>
          {/* 系統標題 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '22px', padding: '0 6px' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                backgroundColor: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#38BDF8',
              }}
            >
              <ShieldCheck size={18} />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>AI 後台管理</div>
              <div style={{ fontSize: '10px', color: '#64748B', letterSpacing: '0.05em' }}>
                ED-CDSS MONITOR
              </div>
            </div>
          </div>

          <div style={{ fontSize: '11px', color: '#64748B', padding: '0 8px 8px', fontWeight: 600 }}>
            後台管理與監控
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {/*  監控總覽 */}
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 12px',
                borderRadius: '8px',
                border: `1px solid ${activeTab === 'dashboard' ? 'rgba(59, 130, 246, 0.4)' : 'transparent'}`,
                backgroundColor: activeTab === 'dashboard' ? 'rgba(37, 99, 235, 0.2)' : 'transparent',
                color: activeTab === 'dashboard' ? '#60A5FA' : '#94A3B8',
                fontSize: '13px',
                fontWeight: activeTab === 'dashboard' ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <BarChart3 size={16} />
              <div>
                <div>監控總覽</div>
                <div style={{ fontSize: '10px', opacity: 0.75, marginTop: '2px' }}>候診預測總覽儀表板</div>
              </div>
            </button>

            {/*風險解釋與模擬 */}
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 12px',
                borderRadius: '8px',
                border: `1px solid ${activeTab === 'simulator' ? 'rgba(139, 92, 246, 0.4)' : 'transparent'}`,
                backgroundColor: activeTab === 'simulator' ? 'rgba(139, 92, 246, 0.2)' : 'transparent',
                color: activeTab === 'simulator' ? '#C4B5FD' : '#94A3B8',
                fontSize: '13px',
                fontWeight: activeTab === 'simulator' ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Sparkles size={16} />
              <div>
                <div>風險解釋與模擬</div>
                <div style={{ fontSize: '10px', opacity: 0.75, marginTop: '2px' }}>SHAP 貢獻與 Delta 模擬</div>
              </div>
            </button>
          </div>
        </div>

        {/* 左下角模型運行狀態與返回前台 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '14px', borderTop: '1px solid #1E293B' }}>
          <div
            style={{
              backgroundColor: '#0E1626',
              border: '1px solid #1E293B',
              borderRadius: '8px',
              padding: '10px 12px',
              fontSize: '11px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94A3B8', marginBottom: '4px' }}>
              <span>推論引擎</span>
              <span style={{ color: '#34D399', fontWeight: 700 }}>● 正常</span>
            </div>
            <div style={{ color: '#F8FAFC', fontWeight: 700 }}>ED-XAI v2.4 (AUROC 0.947)</div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '10px 12px',
              borderRadius: '8px',
              border: '1px solid #334155',
              backgroundColor: '#1E293B',
              color: '#F8FAFC',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={14} />
            <span>返回前台臨床</span>
          </button>
        </div>
      </aside>

      {/* ==================== 右側主內容區 ==================== */}
      <main style={{ padding: '22px 26px', overflowY: 'auto' }}>
        {activeTab === 'dashboard' ? (
          /* ==================== 分頁一：監控總覽（模型狀態 + 候診預測儀表板） ==================== */
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <div>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '4px' }}>
                  監控總覽 / 模型狀態與候診預測儀表板
                </div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                  候診預測總覽儀表板
                </h2>
              </div>
              <span
                style={{
                  backgroundColor: 'rgba(16, 185, 129, 0.14)',
                  color: '#34D399',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '5px 12px',
                  borderRadius: '999px',
                }}
              >
                ● 模型狀態正常 · 候診樣本 30 筆
              </span>
            </div>

            {/* 頂部 5 格核心 KPI */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              {[
                { title: '候診預測總人數', value: '30 人', sub: '目前候診名單總筆數', color: '#F8FAFC' },
                { title: '平均惡化風險', value: '6.4%', sub: '3小時重症惡化平均機率', color: '#38BDF8' },
                { title: '高風險個案數', value: '3 人', sub: '風險 ≥ 15%（需優先關注）', color: '#F87171' },
                { title: '平均住院預測率', value: '15%', sub: 'Ward + ICU 預測佔比', color: '#FBBF24' },
                { title: '線上模型版本', value: 'v2.4', sub: 'AUROC 0.947 · 運作正常', color: '#34D399' },
              ].map((kpi) => (
                <div
                  key={kpi.title}
                  style={{
                    backgroundColor: '#0E1626',
                    border: '1px solid #1E293B',
                    borderRadius: '10px',
                    padding: '14px 16px',
                  }}
                >
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '8px' }}>{kpi.title}</div>
                  <div style={{ fontSize: '24px', fontWeight: 900, color: kpi.color, marginBottom: '4px' }}>
                    {kpi.value}
                  </div>
                  <div style={{ fontSize: '10px', color: '#64748B' }}>{kpi.sub}</div>
                </div>
              ))}
            </div>

            {/* 第一列 3 張圖表：檢傷級數 / 重症風險分段 / 住院預測結果 */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '14px',
                marginBottom: '14px',
              }}
            >
              {/* 檢傷級數分布 */}
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>
                  檢傷級數分布
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', padding: '10px 0' }}>
                  <div
                    style={{
                      width: '102px',
                      height: '102px',
                      borderRadius: '50%',
                      background: 'conic-gradient(#F87171 0% 3%, #FB923C 3% 6%, #FACC15 6% 86%, #38BDF8 86% 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: '66px',
                        height: '66px',
                        borderRadius: '50%',
                        backgroundColor: '#0E1626',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <span style={{ fontSize: '16px', fontWeight: 800, color: '#F8FAFC' }}>30</span>
                      <span style={{ fontSize: '10px', color: '#94A3B8' }}>人</span>
                    </div>
                  </div>
                  <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '6px', color: '#CBD5E1' }}>
                    <div><span style={{ color: '#F87171' }}>●</span> 1級：1 人 (3%)</div>
                    <div><span style={{ color: '#FB923C' }}>●</span> 2級：1 人 (3%)</div>
                    <div><span style={{ color: '#FACC15' }}>●</span> 3級：24 人 (80%)</div>
                    <div><span style={{ color: '#38BDF8' }}>●</span> 4級：4 人 (13%)</div>
                  </div>
                </div>
              </div>

              {/* 重症風險分布 */}
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '4px' }}>
                  重症風險分布
                </div>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '12px' }}>依 3 小時惡化風險分段</div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '18px', height: '115px', paddingTop: '10px' }}>
                  {[
                    { label: '<5%', count: 22, h: '95%', color: '#34D399' },
                    { label: '5-15%', count: 5, h: '30%', color: '#38BDF8' },
                    { label: '15-50%', count: 2, h: '16%', color: '#FB923C' },
                    { label: '≥50%', count: 1, h: '10%', color: '#F87171' },
                  ].map((b) => (
                    <div key={b.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                      <span style={{ fontSize: '11px', color: '#E2E8F0', fontWeight: 700, marginBottom: '4px' }}>{b.count}</span>
                      <div style={{ width: '28px', height: b.h, backgroundColor: b.color, borderRadius: '4px 4px 0 0' }} />
                      <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '6px' }}>{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 住院預測結果分布 */}
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>
                  住院預測結果分布
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', padding: '10px 0' }}>
                  <div
                    style={{
                      width: '102px',
                      height: '102px',
                      borderRadius: '50%',
                      background: 'conic-gradient(#34D399 0% 93%, #38BDF8 93% 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: '66px',
                        height: '66px',
                        borderRadius: '50%',
                        backgroundColor: '#0E1626',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <span style={{ fontSize: '16px', fontWeight: 800, color: '#F8FAFC' }}>30</span>
                      <span style={{ fontSize: '10px', color: '#94A3B8' }}>人</span>
                    </div>
                  </div>
                  <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '6px', color: '#CBD5E1' }}>
                    <div><span style={{ color: '#34D399' }}>●</span> 不住院：28 人 (93%)</div>
                    <div><span style={{ color: '#38BDF8' }}>●</span> 一般病房：2 人 (7%)</div>
                    <div><span style={{ color: '#F87171' }}>●</span> 加護病房：0 人 (0%)</div>
                  </div>
                </div>
              </div>
            </div>

            {/* 第二列 3 張圖表：年齡 / 性別 / 到診時段趨勢 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px' }}>
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>病患年齡分布</div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '18px', height: '100px' }}>
                  {[
                    { label: '<40歲', count: 11, h: '90%', color: '#22D3EE' },
                    { label: '40-64歲', count: 11, h: '90%', color: '#818CF8' },
                    { label: '65-79歲', count: 6, h: '50%', color: '#FB923C' },
                    { label: '≥80歲', count: 2, h: '20%', color: '#34D399' },
                  ].map((b) => (
                    <div key={b.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                      <span style={{ fontSize: '10px', color: '#E2E8F0', marginBottom: '3px' }}>{b.count}</span>
                      <div style={{ width: '24px', height: b.h, backgroundColor: b.color, borderRadius: '4px 4px 0 0' }} />
                      <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '5px' }}>{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>性別分布</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around' }}>
                  <div
                    style={{
                      width: '86px',
                      height: '86px',
                      borderRadius: '50%',
                      background: 'conic-gradient(#A855F7 0% 70%, #38BDF8 70% 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: '#0E1626', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '14px' }}>
                      30
                    </div>
                  </div>
                  <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '6px', color: '#CBD5E1' }}>
                    <div><span style={{ color: '#A855F7' }}>●</span> 女性：21 人 (70%)</div>
                    <div><span style={{ color: '#38BDF8' }}>●</span> 男性：9 人 (30%)</div>
                  </div>
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>預測筆數趨勢（依到診時段）</div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '100px' }}>
                  {[
                    { label: '08時', count: 3, h: '25%', color: '#38BDF8' },
                    { label: '09時', count: 4, h: '35%', color: '#818CF8' },
                    { label: '10時', count: 8, h: '65%', color: '#FB923C' },
                    { label: '11時', count: 13, h: '95%', color: '#34D399' },
                    { label: '12時', count: 2, h: '20%', color: '#F87171' },
                  ].map((b) => (
                    <div key={b.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                      <span style={{ fontSize: '10px', color: '#E2E8F0', marginBottom: '3px' }}>{b.count}</span>
                      <div style={{ width: '20px', height: b.h, backgroundColor: b.color, borderRadius: '4px 4px 0 0' }} />
                      <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '5px' }}>{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ==================== 分頁二：風險解釋與模擬（SHAP + Delta 模擬器） ==================== */
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '4px' }}>
                  風險解釋與模擬 / SHAP 特徵貢獻與 Delta 風險模擬器
                </div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                  臨床風險解釋與 What-If 模擬面板
                </h2>
              </div>

              {/* 切換檢視病患選單 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '12px', color: '#94A3B8' }}>檢視個案：</span>
                <select
                  value={selectedPatientId}
                  onChange={(e) => handleSelectPatient(e.target.value)}
                  style={{
                    backgroundColor: '#0E1626',
                    color: '#F8FAFC',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    padding: '7px 12px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {DEMO_PATIENTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}（檢傷 {p.triage} 級 · 風險 {p.riskPct}%）
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) 360px', gap: '16px', alignItems: 'start' }}>
              {/* 左側：單一病患風險監控 + SHAP 特徵貢獻分析 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                      <Activity size={16} color="#38BDF8" />
                      <span>臨床風險預測監控器</span>
                    </div>
                    <span style={{ fontSize: '11px', color: '#94A3B8', fontFamily: 'monospace' }}>
                      {currentPatient.name} · {currentPatient.mrn}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px', textAlign: 'center' }}>
                      <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>3 小時重症惡化機率</div>
                      <div
                        style={{
                          fontSize: '28px',
                          fontWeight: 900,
                          color: currentPatient.riskPct >= 15 ? '#F87171' : '#34D399',
                        }}
                      >
                        {currentPatient.riskPct}%
                      </div>
                    </div>

                    <div style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px', textAlign: 'center' }}>
                      <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>AI 預測病人去向</div>
                      <div style={{ fontSize: '20px', fontWeight: 800, color: '#A78BFA', marginTop: '4px' }}>
                        {currentPatient.disposition}
                      </div>
                    </div>
                  </div>
                </div>

                {/*SHAP 特徵貢獻分析 */}
                <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                      <Bot size={16} color="#A78BFA" />
                      <span>SHAP 特徵貢獻分析</span>
                    </div>
                    <div style={{ display: 'flex', gap: '12px', fontSize: '11px' }}>
                      <span style={{ color: '#22D3EE' }}>● 降低風險</span>
                      <span style={{ color: '#C084FC' }}>● 推升風險</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {currentPatient.shap.map((row) => {
                      const isPos = row.value >= 0;
                      const widthPct = Math.min(Math.max(Math.abs(row.value) * 3.5, 8), 100);
                      return (
                        <div key={row.name} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <span style={{ width: '125px', color: '#CBD5E1', fontSize: '12px', flexShrink: 0 }}>
                            {row.name}
                          </span>
                          <div style={{ flex: 1, height: '10px', backgroundColor: '#1E293B', borderRadius: '999px', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${widthPct}%`,
                                height: '100%',
                                backgroundColor: isPos ? '#A855F7' : '#22D3EE',
                                borderRadius: '999px',
                                transition: 'width 0.3s ease',
                              }}
                            />
                          </div>
                          <span
                            style={{
                              width: '54px',
                              textAlign: 'right',
                              fontFamily: 'monospace',
                              fontWeight: 700,
                              color: isPos ? '#C084FC' : '#67E8F9',
                              fontSize: '12px',
                            }}
                          >
                            {isPos ? `+${row.value.toFixed(2)}` : row.value.toFixed(2)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 右側：Delta 風險模擬器 */}
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <span style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                    Delta 風險模擬器
                  </span>
                  <button
                    type="button"
                    onClick={resetSimulator}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid #334155',
                      backgroundColor: '#111827',
                      color: '#CBD5E1',
                      fontSize: '11px',
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCcw size={11} />
                    <span>重設數值</span>
                  </button>
                </div>

                {/* 模擬結果卡片 */}
                <div
                  style={{
                    backgroundColor: '#090E1A',
                    border: '1px solid #1E293B',
                    borderRadius: '10px',
                    padding: '14px',
                    marginBottom: '16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '2px' }}>模擬重症惡化風險</div>
                    <div style={{ fontSize: '26px', fontWeight: 900, color: '#F8FAFC' }}>{simulatedRisk}%</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '2px' }}>較原始風險變化</div>
                    <span
                      style={{
                        fontSize: '15px',
                        fontWeight: 800,
                        color: deltaValue > 0 ? '#F87171' : deltaValue < 0 ? '#34D399' : '#94A3B8',
                      }}
                    >
                      {deltaValue > 0 ? `+${deltaValue}%` : `${deltaValue}%`}
                    </span>
                  </div>
                </div>

                {/* 6 項生命徵象滑桿 */}
                {[
                  { key: 't' as const, label: '體溫 (°C)', min: 34, max: 42, step: 0.1 },
                  { key: 'hr' as const, label: '心率 (bpm)', min: 40, max: 180, step: 1 },
                  { key: 'rr' as const, label: '呼吸速率 (次/分)', min: 8, max: 40, step: 1 },
                  { key: 'sbp' as const, label: '收縮壓 (mmHg)', min: 70, max: 220, step: 1 },
                  { key: 'dbp' as const, label: '舒張壓 (mmHg)', min: 40, max: 140, step: 1 },
                  { key: 'spo2' as const, label: '血氧飽和度 (%)', min: 75, max: 100, step: 1 },
                ].map((sl) => (
                  <div key={sl.key} style={{ marginBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#CBD5E1', marginBottom: '4px' }}>
                      <span>{sl.label}</span>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#A78BFA' }}>
                        {simVitals[sl.key]}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={sl.min}
                      max={sl.max}
                      step={sl.step}
                      value={simVitals[sl.key]}
                      onChange={(e) =>
                        setSimVitals((prev) => ({
                          ...prev,
                          [sl.key]: Number(e.target.value),
                        }))
                      }
                      style={{ width: '100%', accentColor: '#8B5CF6', cursor: 'pointer' }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}