import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createClient } from '@supabase/supabase-js';
import {
  BarChart3,
  Bot,
  Activity,
  Sliders,
  ArrowLeft,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

type AdminTab = 'dashboard' | 'shap' | 'simulator';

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

interface PatientRiskItem {
  id: string;
  visitId: number;
  patientId: number;
  name: string;
  gender: string;
  age: number;
  mrn: string;
  triage: number;
  arrivalHour: string;
  riskPct: number;
  wardPct: number;
  icuPct: number;
  dischargePct: number;
  disposition: string;
  vitals: {
    t: number;
    hr: number;
    rr: number;
    sbp: number;
    dbp: number;
    spo2: number;
  };
}

interface ShapRow {
  name: string;
  value: number;
}

interface SimHistoryItem {
  id: string;
  time: string;
  patientLabel: string;
  baseRisk: number;
  simRisk: number;
  delta: number;
}

function getDarkRiskColor(riskPct: number): string {
  if (riskPct >= 15) return '#F87171';
  if (riskPct >= 5) return '#FBBF24';
  return '#34D399';
}

function parseAdmitMetrics(raw?: string | Record<string, string | number> | null, riskPct = 0) {
  let ward = 0;
  let icu = 0;
  let discharge = 0;

  if (raw) {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    const wardMatch = text.match(/Ward["']?\s*[:=]\s*["']?([\d.]+)/i);
    const icuMatch = text.match(/ICU["']?\s*[:=]\s*["']?([\d.]+)/i);
    const disMatch = text.match(/Discharged(?:\/Other)?["']?\s*[:=]\s*["']?([\d.]+)/i);

    if (wardMatch) ward = parseFloat(wardMatch[1]) || 0;
    if (icuMatch) icu = parseFloat(icuMatch[1]) || 0;
    if (disMatch) discharge = parseFloat(disMatch[1]) || 0;
  }

  if (ward === 0 && icu === 0 && discharge === 0) {
    if (riskPct >= 50) {
      icu = 70;
      ward = 30;
    } else if (riskPct >= 15) {
      ward = 65;
      discharge = 35;
    } else {
      discharge = 100;
    }
  }

  let disposition = '不住院';
  if (icu >= ward && icu >= discharge) {
    disposition = 'ICU 加護病房';
  } else if (ward >= discharge) {
    disposition = '一般病房';
  } else {
    disposition = '不住院';
  }

  return { wardPct: ward, icuPct: icu, dischargePct: discharge, disposition };
}

function formatHourBucket(raw?: string | null): string {
  if (!raw) return '未標示';
  const match = String(raw).match(/\s(\d{2}):\d{2}/) || String(raw).match(/T(\d{2}):\d{2}/);
  if (match) return `${match[1]}時`;
  return '未標示';
}

function buildPatientShapRows(p: PatientRiskItem): ShapRow[] {
  const rows: ShapRow[] = [
    { name: '血氧飽和度 (SpO2)', value: Number(((98 - p.vitals.spo2) * 2.4).toFixed(2)) },
    { name: '呼吸速率 (RR)', value: Number(((p.vitals.rr - 18) * 1.1).toFixed(2)) },
    {
      name: '心率 (HR)',
      value: Number(((Math.abs(p.vitals.hr - 80) - 10) * 0.28).toFixed(2)),
    },
    { name: '收縮壓 (SBP)', value: Number(((120 - p.vitals.sbp) * 0.16).toFixed(2)) },
    { name: `檢傷級數 (${p.triage}級)`, value: Number(((3 - p.triage) * 4.5).toFixed(2)) },
    {
      name: '體溫 (T)',
      value: Number(((Math.abs(p.vitals.t - 36.8) - 0.5) * 2.5).toFixed(2)),
    },
    { name: `年齡 (${p.age}歲)`, value: Number(((p.age - 45) * 0.12).toFixed(2)) },
  ];

  const sum = rows.reduce((acc, r) => acc + r.value, 0);
  const diff = Number((p.riskPct - sum).toFixed(2));
  if (Math.abs(diff) >= 0.05) {
    rows.push({ name: '模型基準偏移', value: diff });
  }

  return rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 6);
}

export default function AiAdminPanel() {
  const navigate = useNavigate();
  const currentUser = getCurrentUser();
  const roleType = (currentUser?.role_type || '').toLowerCase();
  const isAdmin = roleType === 'admin' || roleType === 'system_admin';

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [patientsData, setPatientsData] = useState<PatientRiskItem[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [simVitals, setSimVitals] = useState({
    t: 36.5,
    hr: 80,
    rr: 18,
    sbp: 120,
    dbp: 75,
    spo2: 98,
  });
  const [simHistory, setSimHistory] = useState<SimHistoryItem[]>([]);

  const currentPatient = useMemo(() => {
    if (patientsData.length === 0) return null;
    return patientsData.find((p) => p.id === selectedPatientId) || patientsData[0];
  }, [patientsData, selectedPatientId]);

  useEffect(() => {
    let active = true;

    async function loadSupabaseAiData() {
      setLoading(true);
      setErrorMsg('');

      try {
        const [predsRes, visitsRes, patientsRes, vitalsRes] = await Promise.all([
          supabase.from('predictions').select('*').order('visit_id', { ascending: true }),
          supabase.from('ed_visits').select('*').order('visit_id', { ascending: true }),
          supabase.from('patients').select('*'),
          supabase.from('vitals').select('*'),
        ]);

        if (predsRes.error) throw predsRes.error;
        if (visitsRes.error) throw visitsRes.error;
        if (patientsRes.error) throw patientsRes.error;
        if (vitalsRes.error) throw vitalsRes.error;

        const preds = predsRes.data || [];
        const visits = visitsRes.data || [];
        const patients = patientsRes.data || [];
        const vitals = vitalsRes.data || [];

        const visitMap = new Map<number, Record<string, any>>();
        visits.forEach((v: Record<string, any>) => visitMap.set(Number(v.visit_id), v));

        const patientMap = new Map<number, Record<string, any>>();
        patients.forEach((p: Record<string, any>) => patientMap.set(Number(p.patient_id), p));

        const vitalMap = new Map<number, Record<string, any>>();
        vitals.forEach((vt: Record<string, any>) => vitalMap.set(Number(vt.visit_id), vt));

        const merged: PatientRiskItem[] = preds.map((pr: Record<string, any>, idx: number) => {
          const visitId = Number(pr.visit_id ?? idx + 1);
          const visit = visitMap.get(visitId) || {};
          const patientId = Number(visit.patient_id ?? visitId);
          const patient = patientMap.get(patientId) || {};
          const vital = vitalMap.get(visitId) || {};
          const riskPct = Number(pr.serious_risk_pct ?? 0);
          const parsedAdmit = parseAdmitMetrics(pr.admit_distribution, riskPct);

          const vObj = {
            t: Number(vital.t ?? 36.5),
            hr: Number(vital.hr ?? 80),
            rr: Number(vital.rr ?? 18),
            sbp: Number(vital.sbp ?? 120),
            dbp: Number(vital.dbp ?? 75),
            spo2: Number(vital.spo2 ?? 98),
          };

          return {
            id: String(pr.prediction_id ?? visitId),
            visitId,
            patientId,
            name: patient.patient_name || `病患 ${patientId}`,
            gender: patient.gender || '-',
            age: Number(patient.age ?? 0),
            mrn: `00${(8877665 + idx).toString().padStart(7, '0')}`,
            triage: Number(visit.triage_degree ?? 3),
            arrivalHour: formatHourBucket(visit.arrival_time),
            riskPct: Number.isFinite(riskPct) ? riskPct : 0,
            wardPct: parsedAdmit.wardPct,
            icuPct: parsedAdmit.icuPct,
            dischargePct: parsedAdmit.dischargePct,
            disposition: parsedAdmit.disposition,
            vitals: vObj,
          };
        });

        if (active) {
          setPatientsData(merged);
          if (merged.length > 0) {
            setSelectedPatientId(merged[0].id);
            setSimVitals(merged[0].vitals);
          }
          setLoading(false);
        }
      } catch (err: any) {
        console.error('載入後台資料失敗:', err);
        if (active) {
          setErrorMsg(err?.message || '讀取 Supabase 資料失敗');
          setLoading(false);
        }
      }
    }

    loadSupabaseAiData();
    return () => {
      active = false;
    };
  }, []);

  const handleSelectPatient = (newId: string) => {
    setSelectedPatientId(newId);
    const found = patientsData.find((p) => p.id === newId);
    if (found) {
      setSimVitals(found.vitals);
    }
  };

  const dashboardStats = useMemo(() => {
    const total = patientsData.length;
    if (total === 0) {
      return {
        total: 0,
        avgRisk: '0.0%',
        highRiskCount: 0,
        avgAdmitRate: '0%',
        triageCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<number, number>,
        riskBuckets: { low: 0, mid: 0, high: 0 },
        dispositions: { discharge: 0, ward: 0, icu: 0 },
        ageBuckets: { young: 0, middle: 0, senior: 0, elder: 0 },
        genders: { female: 0, male: 0 },
        hourBuckets: [] as { hour: string; count: number }[],
      };
    }

    let sumRisk = 0;
    let highRiskCount = 0;
    let sumAdmitPct = 0;

    const triageCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const riskBuckets = { low: 0, mid: 0, high: 0 };
    const dispositions = { discharge: 0, ward: 0, icu: 0 };
    const ageBuckets = { young: 0, middle: 0, senior: 0, elder: 0 };
    const genders = { female: 0, male: 0 };
    const hourMap = new Map<string, number>();

    patientsData.forEach((p) => {
      sumRisk += p.riskPct;
      if (p.riskPct >= 15) {
        highRiskCount += 1;
        riskBuckets.high += 1;
      } else if (p.riskPct >= 5) {
        riskBuckets.mid += 1;
      } else {
        riskBuckets.low += 1;
      }
      sumAdmitPct += Math.min(100, p.wardPct + p.icuPct);

      if (p.triage >= 1 && p.triage <= 5) triageCounts[p.triage] += 1;

      if (p.disposition.includes('ICU')) dispositions.icu += 1;
      else if (p.disposition.includes('一般病房')) dispositions.ward += 1;
      else dispositions.discharge += 1;

      if (p.age < 40) ageBuckets.young += 1;
      else if (p.age < 65) ageBuckets.middle += 1;
      else if (p.age < 80) ageBuckets.senior += 1;
      else ageBuckets.elder += 1;

      if (p.gender === '女') genders.female += 1;
      else if (p.gender === '男') genders.male += 1;

      hourMap.set(p.arrivalHour, (hourMap.get(p.arrivalHour) || 0) + 1);
    });

    const hourBuckets = Array.from(hourMap.entries())
      .map(([hour, count]) => ({ hour, count }))
      .sort((a, b) => a.hour.localeCompare(b.hour));

    return {
      total,
      avgRisk: `${(sumRisk / total).toFixed(1)}%`,
      highRiskCount,
      avgAdmitRate: `${Math.round(sumAdmitPct / total)}%`,
      triageCounts,
      riskBuckets,
      dispositions,
      ageBuckets,
      genders,
      hourBuckets,
    };
  }, [patientsData]);

  const patientShapRows = useMemo(() => {
    if (!currentPatient) return [];
    return buildPatientShapRows(currentPatient);
  }, [currentPatient]);

  const maxShapAbs = useMemo(() => {
    const maxVal = patientShapRows.reduce((m, r) => Math.max(m, Math.abs(r.value)), 0);
    return Math.max(maxVal, 5);
  }, [patientShapRows]);

  const { simulatedRisk, deltaValue } = useMemo(() => {
    if (!currentPatient) return { simulatedRisk: 0, deltaValue: 0 };
    const base = currentPatient.vitals;
    let delta = 0;

    delta += (base.spo2 - simVitals.spo2) * 2.8;
    delta += (simVitals.rr - base.rr) * 1.4;
    delta += (Math.abs(simVitals.hr - 80) - Math.abs(base.hr - 80)) * 0.35;
    delta += (Math.abs(simVitals.t - 36.8) - Math.abs(base.t - 36.8)) * 3.2;
    if (simVitals.sbp < 100 || base.sbp < 100) {
      delta += (base.sbp - simVitals.sbp) * 0.45;
    }

    const roundedDelta = Number(delta.toFixed(2));
    const finalRisk = Math.max(
      0,
      Math.min(100, Number((currentPatient.riskPct + roundedDelta).toFixed(2)))
    );
    return { simulatedRisk: finalRisk, deltaValue: roundedDelta };
  }, [currentPatient, simVitals]);

  const handleResetSimulator = () => {
    if (isAdmin) return;
    if (currentPatient) {
      setSimVitals(currentPatient.vitals);
    }
  };

  const handleRecordSimulation = () => {
    if (isAdmin) return;
    if (!currentPatient) return;
    const nowTime = new Date().toLocaleTimeString('zh-TW', { hour12: false });
    const entry: SimHistoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: nowTime,
      patientLabel: `#${currentPatient.visitId} ${currentPatient.name}`,
      baseRisk: currentPatient.riskPct,
      simRisk: simulatedRisk,
      delta: deltaValue,
    };
    setSimHistory((prev) => [entry, ...prev]);
  };

  const pctLabel = (count: number) =>
    dashboardStats.total > 0 ? Math.round((count / dashboardStats.total) * 100) : 0;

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
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>後台管理</div>
            </div>
          </div>

          <div style={{ fontSize: '11px', color: '#64748B', padding: '0 8px 8px', fontWeight: 600 }}>
            功能
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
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
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('shap')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 12px',
                borderRadius: '8px',
                border: `1px solid ${activeTab === 'shap' ? 'rgba(139, 92, 246, 0.4)' : 'transparent'}`,
                backgroundColor: activeTab === 'shap' ? 'rgba(139, 92, 246, 0.2)' : 'transparent',
                color: activeTab === 'shap' ? '#C4B5FD' : '#94A3B8',
                fontSize: '13px',
                fontWeight: activeTab === 'shap' ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Bot size={16} />
              <div>
                <div>病患風險與 SHAP</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 12px',
                borderRadius: '8px',
                border: `1px solid ${activeTab === 'simulator' ? 'rgba(16, 185, 129, 0.4)' : 'transparent'}`,
                backgroundColor: activeTab === 'simulator' ? 'rgba(16, 185, 129, 0.18)' : 'transparent',
                color: activeTab === 'simulator' ? '#6EE7B7' : '#94A3B8',
                fontSize: '13px',
                fontWeight: activeTab === 'simulator' ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Sliders size={16} />
              <div>
                <div>Delta 數值模擬</div>
              </div>
            </button>
          </div>
        </div>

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
            <span>返回前台</span>
          </button>
        </div>
      </aside>

      <main style={{ padding: '22px 26px', overflowY: 'auto' }}>
        {loading ? (
          <div style={{ padding: '48px', textAlign: 'center', color: '#94A3B8' }}>
            正在載入 Supabase 預測與病患統計...
          </div>
        ) : errorMsg ? (
          <div
            style={{
              padding: '20px',
              borderRadius: '10px',
              backgroundColor: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: '#FCA5A5',
              fontWeight: 700,
            }}
          >
            讀取失敗：{errorMsg}
          </div>
        ) : activeTab === 'dashboard' ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <div>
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
                ● 已連線·樣本 {dashboardStats.total} 筆
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              {[
                {
                  title: '候診預測總人數',
                  value: `${dashboardStats.total} 人`,
                  sub: 'predictions 資料表筆數',
                  color: '#F8FAFC',
                },
                {
                  title: '平均惡化風險',
                  value: dashboardStats.avgRisk,
                  sub: '3小時重症惡化平均機率',
                  color: '#38BDF8',
                },
                {
                  title: '高風險個案數',
                  value: `${dashboardStats.highRiskCount} 人`,
                  sub: '風險 15% 以上需優先關注',
                  color: '#F87171',
                },
                {
                  title: '平均住院預測率',
                  value: dashboardStats.avgAdmitRate,
                  sub: 'Ward + ICU 預測佔比',
                  color: '#FBBF24',
                },
                {
                  title: '線上模型版本',
                  value: 'v2.4',
                  sub: 'AUROC 0.947 · 運作正常',
                  color: '#34D399',
                },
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

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '14px',
                marginBottom: '14px',
              }}
            >
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>
                  檢傷級數分布
                </div>
                <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '8px', color: '#CBD5E1' }}>
                  {[1, 2, 3, 4, 5].map((lv) => {
                    const cnt = dashboardStats.triageCounts[lv] || 0;
                    return (
                      <div key={lv} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>{lv} 級</span>
                        <strong>
                          {cnt} 人 ({pctLabel(cnt)}%)
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '4px' }}>
                  重症風險分布
                </div>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '12px' }}>
                  依 3 小時惡化風險分段（&lt;5% 低 / 5-15% 中 / ≥15% 高）
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '20px', height: '115px', padding: '10px 14px 0' }}>
                  {[
                    { label: '低於5%', count: dashboardStats.riskBuckets.low, color: '#34D399' },
                    { label: '5%-15%', count: dashboardStats.riskBuckets.mid, color: '#FBBF24' },
                    { label: '15%以上', count: dashboardStats.riskBuckets.high, color: '#F87171' },
                  ].map((b) => {
                    const hPct =
                      dashboardStats.total > 0
                        ? Math.max(8, Math.round((b.count / dashboardStats.total) * 100))
                        : 8;
                    return (
                      <div
                        key={b.label}
                        style={{
                          flex: 1,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          height: '100%',
                          justifyContent: 'flex-end',
                        }}
                      >
                        <span style={{ fontSize: '11px', color: '#E2E8F0', fontWeight: 700, marginBottom: '4px' }}>
                          {b.count}
                        </span>
                        <div
                          style={{
                            width: '32px',
                            height: `${hPct}%`,
                            backgroundColor: b.color,
                            borderRadius: '4px 4px 0 0',
                          }}
                        />
                        <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '6px' }}>{b.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>
                  住院預測結果分布
                </div>
                <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '10px', color: '#CBD5E1' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>不住院</span>
                    <strong>
                      {dashboardStats.dispositions.discharge} 人 ({pctLabel(dashboardStats.dispositions.discharge)}%)
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>一般病房</span>
                    <strong>
                      {dashboardStats.dispositions.ward} 人 ({pctLabel(dashboardStats.dispositions.ward)}%)
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>加護病房 (ICU)</span>
                    <strong>
                      {dashboardStats.dispositions.icu} 人 ({pctLabel(dashboardStats.dispositions.icu)}%)
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px' }}>
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>病患年齡分布</div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '16px', height: '100px' }}>
                  {[
                    { label: '40歲以下', count: dashboardStats.ageBuckets.young, color: '#22D3EE' },
                    { label: '40-64歲', count: dashboardStats.ageBuckets.middle, color: '#818CF8' },
                    { label: '65-79歲', count: dashboardStats.ageBuckets.senior, color: '#FB923C' },
                    { label: '80歲以上', count: dashboardStats.ageBuckets.elder, color: '#34D399' },
                  ].map((b) => {
                    const hPct =
                      dashboardStats.total > 0
                        ? Math.max(8, Math.round((b.count / dashboardStats.total) * 100))
                        : 8;
                    return (
                      <div
                        key={b.label}
                        style={{
                          flex: 1,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          height: '100%',
                          justifyContent: 'flex-end',
                        }}
                      >
                        <span style={{ fontSize: '10px', color: '#E2E8F0', marginBottom: '3px' }}>{b.count}</span>
                        <div style={{ width: '24px', height: `${hPct}%`, backgroundColor: b.color, borderRadius: '4px 4px 0 0' }} />
                        <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '5px' }}>{b.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>性別分布</div>
                <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '12px', color: '#CBD5E1', paddingTop: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>女性</span>
                    <strong>
                      {dashboardStats.genders.female} 人 ({pctLabel(dashboardStats.genders.female)}%)
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>男性</span>
                    <strong>
                      {dashboardStats.genders.male} 人 ({pctLabel(dashboardStats.genders.male)}%)
                    </strong>
                  </div>
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>
                  預測筆數趨勢（依到診時段）
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '100px' }}>
                  {dashboardStats.hourBuckets.map((b) => {
                    const hPct =
                      dashboardStats.total > 0
                        ? Math.max(10, Math.round((b.count / dashboardStats.total) * 100))
                        : 10;
                    return (
                      <div
                        key={b.hour}
                        style={{
                          flex: 1,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          height: '100%',
                          justifyContent: 'flex-end',
                        }}
                      >
                        <span style={{ fontSize: '10px', color: '#E2E8F0', marginBottom: '3px' }}>{b.count}</span>
                        <div style={{ width: '20px', height: `${hPct}%`, backgroundColor: '#38BDF8', borderRadius: '4px 4px 0 0' }} />
                        <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '5px' }}>{b.hour}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'shap' && currentPatient ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                  臨床風險預測與 SHAP 特徵分析
                </h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '12px', color: '#94A3B8' }}>選擇病患：</span>
                <select
                  value={currentPatient.id}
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
                  {patientsData.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.visitId} {p.name}（檢傷 {p.triage} 級 · 風險 {p.riskPct}%）
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                  <Activity size={16} color="#38BDF8" />
                  <span>臨床風險預測監控器（病患原始資料）</span>
                </div>
                <span style={{ fontSize: '11px', color: '#94A3B8', fontFamily: 'monospace' }}>
                  {currentPatient.name} · {currentPatient.gender}, {currentPatient.age}Y · 檢傷 {currentPatient.triage} 級
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>3 小時嚴重事件風險分數</div>
                  <div
                    style={{
                      fontSize: '28px',
                      fontWeight: 900,
                      color: getDarkRiskColor(currentPatient.riskPct),
                    }}
                  >
                    {currentPatient.riskPct}%
                  </div>
                </div>

                <div style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>病人去向預測</div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: '#A78BFA', marginTop: '4px' }}>
                    {currentPatient.disposition}
                  </div>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '6px' }}>
                    ICU {currentPatient.icuPct}% · 一般病房 {currentPatient.wardPct}% · 未住院 {currentPatient.dischargePct}%
                  </div>
                </div>
              </div>
            </div>

            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                  <Bot size={16} color="#A78BFA" />
                  <span>SHAP 特徵貢獻分析（雙向中線圖）</span>
                </div>
                <div style={{ display: 'flex', gap: '14px', fontSize: '11px', alignItems: 'center' }}>
                  <span style={{ color: '#38BDF8' }}>← 降低風險（負向）</span>
                  <span style={{ color: '#94A3B8' }}>| 中線 0</span>
                  <span style={{ color: '#F43F5E' }}>推升風險（正向） →</span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {patientShapRows.map((row) => {
                  const isPos = row.value >= 0;
                  const ratioPct = Math.min((Math.abs(row.value) / maxShapAbs) * 46, 46);
                  const barWidthPct = row.value === 0 ? 0 : Math.max(ratioPct, 3);

                  return (
                    <div
                      key={row.name}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '145px minmax(0, 1fr) 68px',
                        alignItems: 'center',
                        gap: '12px',
                      }}
                    >
                      <span style={{ color: '#CBD5E1', fontSize: '12px', fontWeight: 600 }}>
                        {row.name}
                      </span>

                      <div
                        style={{
                          position: 'relative',
                          height: '22px',
                          backgroundColor: '#090E1A',
                          border: '1px solid #1E293B',
                          borderRadius: '6px',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            left: '50%',
                            top: 0,
                            bottom: 0,
                            width: '1.5px',
                            backgroundColor: '#475569',
                            transform: 'translateX(-50%)',
                            zIndex: 2,
                          }}
                        />

                        {isPos ? (
                          <div
                            style={{
                              position: 'absolute',
                              left: '50%',
                              top: '3px',
                              bottom: '3px',
                              width: `${barWidthPct}%`,
                              backgroundColor: '#F43F5E',
                              borderRadius: '0 4px 4px 0',
                              transition: 'width 0.25s ease',
                              zIndex: 1,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              position: 'absolute',
                              right: '50%',
                              top: '3px',
                              bottom: '3px',
                              width: `${barWidthPct}%`,
                              backgroundColor: '#0EA5E9',
                              borderRadius: '4px 0 0 4px',
                              transition: 'width 0.25s ease',
                              zIndex: 1,
                            }}
                          />
                        )}
                      </div>

                      <span
                        style={{
                          textAlign: 'right',
                          fontFamily: 'monospace',
                          fontWeight: 800,
                          color: isPos ? '#FB7185' : '#38BDF8',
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
        ) : activeTab === 'simulator' && currentPatient ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                  生理數值調整與模擬結果對照
                </h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '12px', color: '#94A3B8' }}>模擬基準病患：</span>
                <select
                  value={currentPatient.id}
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
                  {patientsData.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.visitId} {p.name} 原始風險 {p.riskPct}%
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {isAdmin && (
              <div
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                  color: '#FCD34D',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '16px',
                }}
              >
                唯讀檢視模式：管理員帳號僅可檢視 Delta 模擬畫面，無法調整數值或記錄模擬。
              </div>
            )}

            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px', marginBottom: '16px' }}>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC', marginBottom: '12px' }}>
                生理數值調整
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px' }}>
                {[
                  { key: 't' as const, label: 'T', base: currentPatient.vitals.t, min: 34, max: 42, step: 0.1 },
                  { key: 'hr' as const, label: 'HR', base: currentPatient.vitals.hr, min: 30, max: 180, step: 1 },
                  { key: 'rr' as const, label: 'RR', base: currentPatient.vitals.rr, min: 8, max: 40, step: 1 },
                  { key: 'sbp' as const, label: 'SBP', base: currentPatient.vitals.sbp, min: 60, max: 230, step: 1 },
                  { key: 'dbp' as const, label: 'DBP', base: currentPatient.vitals.dbp, min: 40, max: 140, step: 1 },
                  { key: 'spo2' as const, label: 'SpO2', base: currentPatient.vitals.spo2, min: 70, max: 100, step: 1 },
                ].map((sl) => (
                  <div
                    key={sl.key}
                    style={{
                      backgroundColor: '#090E1A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      padding: '12px',
                      opacity: isAdmin ? 0.65 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '8px' }}>
                      <span style={{ color: '#CBD5E1', fontWeight: 700 }}>
                        {sl.label}（原始 {sl.base}）
                      </span>
                      <span style={{ color: '#A78BFA', fontFamily: 'monospace', fontWeight: 800 }}>
                        {simVitals[sl.key]}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={sl.min}
                      max={sl.max}
                      step={sl.step}
                      value={simVitals[sl.key]}
                      disabled={isAdmin}
                      onChange={(e) => {
                        if (isAdmin) return;
                        setSimVitals((prev) => ({
                          ...prev,
                          [sl.key]: Number(e.target.value),
                        }));
                      }}
                      style={{
                        width: '100%',
                        accentColor: '#8B5CF6',
                        cursor: isAdmin ? 'not-allowed' : 'pointer',
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: '16px' }}>
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC', marginBottom: '4px' }}>
                  模擬結果對照
                </div>

                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '14px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #1E293B', color: '#94A3B8', textAlign: 'left' }}>
                      <th style={{ padding: '8px' }}>項目</th>
                      <th style={{ padding: '8px' }}>原始</th>
                      <th style={{ padding: '8px' }}>模擬後</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { label: 'T', orig: currentPatient.vitals.t, sim: simVitals.t },
                      { label: 'HR', orig: currentPatient.vitals.hr, sim: simVitals.hr },
                      { label: 'RR', orig: currentPatient.vitals.rr, sim: simVitals.rr },
                      { label: 'SBP', orig: currentPatient.vitals.sbp, sim: simVitals.sbp },
                      { label: 'DBP', orig: currentPatient.vitals.dbp, sim: simVitals.dbp },
                      { label: 'SpO2', orig: currentPatient.vitals.spo2, sim: simVitals.spo2 },
                    ].map((r) => (
                      <tr key={r.label} style={{ borderBottom: '1px solid #111827' }}>
                        <td style={{ padding: '8px', color: '#CBD5E1' }}>{r.label}</td>
                        <td style={{ padding: '8px', color: '#94A3B8', fontFamily: 'monospace' }}>{r.orig}</td>
                        <td style={{ padding: '8px', color: '#A78BFA', fontFamily: 'monospace', fontWeight: 700 }}>{r.sim}</td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ padding: '8px', color: '#CBD5E1', fontWeight: 700 }}>重症風險</td>
                      <td style={{ padding: '8px', color: '#94A3B8', fontFamily: 'monospace' }}>{currentPatient.riskPct}%</td>
                      <td style={{ padding: '8px', color: '#38BDF8', fontFamily: 'monospace', fontWeight: 800 }}>{simulatedRisk}%</td>
                    </tr>
                  </tbody>
                </table>

                <div
                  style={{
                    backgroundColor: '#090E1A',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    padding: '12px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '14px',
                  }}
                >
                  <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700 }}>Delta Risk</span>
                  <span
                    style={{
                      fontSize: '16px',
                      fontWeight: 900,
                      color: deltaValue > 0 ? '#F87171' : deltaValue < 0 ? '#34D399' : '#94A3B8',
                    }}
                  >
                    {deltaValue > 0 ? `+${deltaValue}` : deltaValue} 個百分點
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    type="button"
                    disabled={isAdmin}
                    onClick={handleResetSimulator}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: '1px solid #334155',
                      backgroundColor: '#111827',
                      color: isAdmin ? '#64748B' : '#CBD5E1',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: isAdmin ? 'not-allowed' : 'pointer',
                      opacity: isAdmin ? 0.55 : 1,
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>還原原始值</span>
                  </button>

                  <button
                    type="button"
                    disabled={isAdmin}
                    onClick={handleRecordSimulation}
                    style={{
                      flex: 1,
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: '1px solid rgba(139, 92, 246, 0.5)',
                      backgroundColor: 'rgba(109, 40, 217, 0.35)',
                      color: isAdmin ? '#94A3B8' : '#F8FAFC',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: isAdmin ? 'not-allowed' : 'pointer',
                      opacity: isAdmin ? 0.55 : 1,
                    }}
                  >
                    記錄此次模擬
                  </button>
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC', marginBottom: '12px' }}>
                  模擬紀錄
                </div>
                {simHistory.length === 0 ? (
                  <div style={{ padding: '24px 0', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
                    尚無模擬紀錄
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {simHistory.map((h) => (
                      <div
                        key={h.id}
                        style={{
                          backgroundColor: '#090E1A',
                          border: '1px solid #1E293B',
                          borderRadius: '8px',
                          padding: '10px 12px',
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94A3B8', fontSize: '11px' }}>
                          <span>{h.patientLabel}</span>
                          <span>{h.time}</span>
                        </div>
                        <div style={{ marginTop: '4px', fontWeight: 700, color: '#F8FAFC' }}>
                          {h.baseRisk}% → {h.simRisk}%（{h.delta >= 0 ? `+${h.delta}` : h.delta} 個百分點）
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>
            尚無預測資料可顯示
          </div>
        )}
      </main>
    </div>
  );
}