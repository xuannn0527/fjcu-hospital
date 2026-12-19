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
  Trees,
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

type AdminTab = 'dashboard' | 'model' | 'simulator';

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

interface FeatureImportanceItem {
  key: string;
  label: string;
  weight: number; // 0~100 展示用相對重要度
  note: string;
}

interface SimHistoryItem {
  id: string;
  time: string;
  patientLabel: string;
  baseDisposition: string;
  baseIcu: number;
  simIcu: number;
  delta: number;
}

interface TreeNodeSpec {
  id: string;
  title: string;
  subtitle: string;
  meta?: string;
  x: number; // SVG 座標中心 X
  y: number; // SVG 座標頂部 Y
  tone: 'neutral' | 'alert' | 'warn' | 'ok';
  isLeaf?: boolean;
}

interface TreeEdgeSpec {
  from: string;
  to: string;
  label?: string;
}

const XGB_FEATURE_IMPORTANCE: FeatureImportanceItem[] = [
  { key: 'triage_degree', label: '檢傷級數 (degree)', weight: 95, note: '決策樹重要度 0.527' },
  { key: 'hr', label: '心跳 (HR)', weight: 65, note: '決策樹重要度 0.251' },
  { key: 'age', label: '年齡 (age)', weight: 58, note: '決策樹重要度 0.222' },
  { key: 'spo2', label: '血氧飽和度 (SpO2)', weight: 46, note: '臨床生命徵象對照' },
  { key: 'rr', label: '呼吸速率 (RR)', weight: 40, note: '臨床生命徵象對照' },
  { key: 'sbp', label: '收縮壓 (SBP)', weight: 36, note: '臨床生命徵象對照' },
  { key: 'dbp', label: '舒張壓 (DBP)', weight: 28, note: '臨床生命徵象對照' },
  { key: 't', label: '體溫 (T)', weight: 25, note: '臨床生命徵象對照' },
  { key: 'sex', label: '性別 (sex)', weight: 20, note: '數值編碼輸入特徵' },
];

const MODEL_BENCHMARKS = [
  { model: 'XGBoost（目前採用）', macroF1: '0.719', icuF1: '0.497', logLoss: '0.262', acc: '0.895' },
  { model: 'CatBoost（基準對照）', macroF1: '0.709', icuF1: '0.492', logLoss: '0.274', acc: '-' },
  { model: 'Random Forest（基準對照）', macroF1: '-', icuF1: '0.408', logLoss: '0.238', acc: '0.901' },
];

function getIcuColor(icuPct: number): string {
  if (icuPct >= 50) return '#F87171';
  if (icuPct >= 20) return '#FBBF24';
  return '#34D399';
}

function parseAdmitMetrics(raw?: string | Record<string, string | number> | null, fallbackIcu = 0) {
  let ward = 0;
  let icu = 0;
  let discharge = 0;

  if (raw) {
    try {
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          const num = parseFloat(String(v).replace('%', '').trim());
          if (Number.isNaN(num)) continue;
          const kl = k.toLowerCase();
          if (kl.includes('icu')) icu = num;
          else if (kl.includes('ward')) ward = num;
          else if (kl.includes('discharge')) discharge = num;
        }
      }
    } catch {
      const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
      const wardMatch = text.match(/Ward["']?\s*[:=]\s*["']?([\d.]+)/i);
      const icuMatch = text.match(/ICU["']?\s*[:=]\s*["']?([\d.]+)/i);
      const disMatch = text.match(/Discharged(?:\/Other)?["']?\s*[:=]\s*["']?([\d.]+)/i);
      if (wardMatch) ward = parseFloat(wardMatch[1]) || 0;
      if (icuMatch) icu = parseFloat(icuMatch[1]) || 0;
      if (disMatch) discharge = parseFloat(disMatch[1]) || 0;
    }
  }

  if (ward === 0 && icu === 0 && discharge === 0) {
    if (fallbackIcu >= 50) {
      icu = fallbackIcu;
      ward = 100 - fallbackIcu;
    } else {
      ward = 100;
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

  return {
    wardPct: Math.round(ward),
    icuPct: Math.round(icu),
    dischargePct: Math.round(discharge),
    disposition,
  };
}

function formatHourBucket(raw?: string | null): string {
  if (!raw) return '未標示';
  const match = String(raw).match(/\s(\d{2}):\d{2}/) || String(raw).match(/T(\d{2}):\d{2}/);
  if (match) return `${match[1]}時`;
  return '未標示';
}

function getPatientFeatureValue(p: PatientRiskItem, key: string): string {
  switch (key) {
    case 'spo2':
      return `${p.vitals.spo2}%`;
    case 'triage_degree':
    case 'degree':
      return `${p.triage} 級`;
    case 'age':
      return `${p.age} 歲`;
    case 'rr':
      return `${p.vitals.rr} 次/分`;
    case 'sbp':
      return `${p.vitals.sbp} mmHg`;
    case 'hr':
      return `${p.vitals.hr} bpm`;
    case 'dbp':
      return `${p.vitals.dbp} mmHg`;
    case 't':
      return `${p.vitals.t} °C`;
    case 'sex':
      return p.gender;
    default:
      return '-';
  }
}

function buildPatientDecisionTree(p: PatientRiskItem): {
  nodes: TreeNodeSpec[];
  edges: TreeEdgeSpec[];
  activeNodeIds: Set<string>;
  activeEdgeKeys: Set<string>;
  summaryText: string;
  isRuleDischarge: boolean;
} {
  const degree = p.triage;
  const age = p.age;
  const hr = p.vitals.hr;

  const isRuleDischarge =
    p.disposition === '不住院' ||
    (degree >= 4 &&
      p.vitals.spo2 >= 95 &&
      p.vitals.t >= 36.0 &&
      p.vitals.t <= 37.9 &&
      hr >= 50 &&
      hr <= 110 &&
      p.vitals.rr >= 12 &&
      p.vitals.rr <= 22 &&
      p.vitals.sbp >= 100 &&
      p.vitals.sbp <= 160 &&
      p.icuPct < 2);

  const nodes: TreeNodeSpec[] = [
    {
      id: 'root',
      title: 'degree ≤ 2.5',
      subtitle: '檢傷級數分流（規則層優先）',
      meta: `目前 ${degree} 級`,
      x: 470,
      y: 14,
      tone: isRuleDischarge ? 'ok' : degree <= 2.5 ? 'alert' : 'neutral',
    },
    {
      id: 'leaf_discharge',
      title: '不住院',
      subtitle: '規則層攔截・不進決策樹',
      meta: `低風險 ${p.dischargePct}%`,
      x: 110,
      y: 112,
      tone: 'ok',
      isLeaf: true,
    },
    {
      id: 'n_age_low',
      title: 'age ≤ 55.5',
      subtitle: '高優先檢傷年齡切分',
      meta: `目前 ${age} 歲`,
      x: 315,
      y: 112,
      tone: 'neutral',
    },
    {
      id: 'n_age_high',
      title: 'age ≤ 74.5',
      subtitle: '一般檢傷年齡切分',
      meta: `目前 ${age} 歲`,
      x: 725,
      y: 112,
      tone: 'neutral',
    },
    {
      id: 'leaf_ward_1',
      title: 'Ward',
      subtitle: 'degree ≤ 2.5 & age ≤ 55.5',
      x: 155,
      y: 224,
      tone: 'ok',
      isLeaf: true,
    },
    {
      id: 'n_hr_low',
      title: 'hr ≤ 84.5',
      subtitle: '心跳切分',
      meta: `目前 ${hr} bpm`,
      x: 395,
      y: 214,
      tone: 'alert',
    },
    {
      id: 'n_hr_high',
      title: 'hr ≤ 68.5',
      subtitle: '心跳切分',
      meta: `目前 ${hr} bpm`,
      x: 725,
      y: 214,
      tone: 'neutral',
    },
    {
      id: 'leaf_icu',
      title: 'ICU',
      subtitle: '決策樹唯一 ICU 葉子',
      x: 300,
      y: 312,
      tone: 'alert',
      isLeaf: true,
    },
    {
      id: 'leaf_ward_2',
      title: 'Ward',
      subtitle: 'hr > 84.5',
      x: 505,
      y: 312,
      tone: 'ok',
      isLeaf: true,
    },
    {
      id: 'leaf_ward_3',
      title: 'Ward',
      subtitle: 'degree > 2.5 葉子',
      x: 725,
      y: 312,
      tone: 'ok',
      isLeaf: true,
    },
  ];

  const edges: TreeEdgeSpec[] = [
    { from: 'root', to: 'leaf_discharge', label: '規則攔截' },
    { from: 'root', to: 'n_age_low', label: '≤ 2.5' },
    { from: 'root', to: 'n_age_high', label: '> 2.5' },
    { from: 'n_age_low', to: 'leaf_ward_1', label: '≤ 55.5' },
    { from: 'n_age_low', to: 'n_hr_low', label: '> 55.5' },
    { from: 'n_age_high', to: 'n_hr_high', label: '≤ / > 74.5' },
    { from: 'n_hr_low', to: 'leaf_icu', label: '≤ 84.5' },
    { from: 'n_hr_low', to: 'leaf_ward_2', label: '> 84.5' },
    { from: 'n_hr_high', to: 'leaf_ward_3', label: '葉子' },
  ];

  const activeNodeIds = new Set<string>(['root']);
  const activeEdgeKeys = new Set<string>();

  if (isRuleDischarge) {
    activeNodeIds.add('leaf_discharge');
    activeEdgeKeys.add('root->leaf_discharge');
    return {
      nodes,
      edges,
      activeNodeIds,
      activeEdgeKeys,
      summaryText: `【符合不住院規則層】已由規則層攔截為不住院，不進入模型層決策樹（degree=${degree} · age=${age} · hr=${hr} · XGBoost 預後：${p.disposition}，ICU ${p.icuPct}%）`,
      isRuleDischarge,
    };
  }

  let treePred: 'ICU' | 'Ward' = 'Ward';
  if (degree <= 2.5) {
    activeNodeIds.add('n_age_low');
    activeEdgeKeys.add('root->n_age_low');
    if (age <= 55.5) {
      activeNodeIds.add('leaf_ward_1');
      activeEdgeKeys.add('n_age_low->leaf_ward_1');
      treePred = 'Ward';
    } else {
      activeNodeIds.add('n_hr_low');
      activeEdgeKeys.add('n_age_low->n_hr_low');
      if (hr <= 84.5) {
        activeNodeIds.add('leaf_icu');
        activeEdgeKeys.add('n_hr_low->leaf_icu');
        treePred = 'ICU';
      } else {
        activeNodeIds.add('leaf_ward_2');
        activeEdgeKeys.add('n_hr_low->leaf_ward_2');
        treePred = 'Ward';
      }
    }
  } else {
    activeNodeIds.add('n_age_high');
    activeEdgeKeys.add('root->n_age_high');
    activeNodeIds.add('n_hr_high');
    activeEdgeKeys.add('n_age_high->n_hr_high');
    activeNodeIds.add('leaf_ward_3');
    activeEdgeKeys.add('n_hr_high->leaf_ward_3');
    treePred = 'Ward';
  }

  const summaryText = `【模型層決策樹】degree=${degree} · age=${age} · hr=${hr} → 決策樹輸出：${treePred}（XGBoost 預後：${p.disposition}，ICU ${p.icuPct}%）`;

  return {
    nodes,
    edges,
    activeNodeIds,
    activeEdgeKeys,
    summaryText,
    isRuleDischarge,
  };
}

function getToneColors(tone: TreeNodeSpec['tone'], isActive: boolean) {
  if (!isActive) {
    return {
      border: '#1E293B',
      bg: '#090E1A',
      accent: '#475569',
      text: '#64748B',
      glow: 'none',
    };
  }
  if (tone === 'alert') {
    return {
      border: '#F87171',
      bg: 'rgba(248, 113, 113, 0.12)',
      accent: '#F87171',
      text: '#FCA5A5',
      glow: '0 0 0 1px rgba(248, 113, 113, 0.35)',
    };
  }
  if (tone === 'warn') {
    return {
      border: '#FBBF24',
      bg: 'rgba(251, 191, 36, 0.12)',
      accent: '#FBBF24',
      text: '#FDE68A',
      glow: '0 0 0 1px rgba(251, 191, 36, 0.35)',
    };
  }
  if (tone === 'ok') {
    return {
      border: '#34D399',
      bg: 'rgba(52, 211, 153, 0.12)',
      accent: '#34D399',
      text: '#6EE7B7',
      glow: '0 0 0 1px rgba(52, 211, 153, 0.35)',
    };
  }
  return {
    border: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.12)',
    accent: '#38BDF8',
    text: '#E0F2FE',
    glow: '0 0 0 1px rgba(56, 189, 248, 0.35)',
  };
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

  const patientTree = useMemo(() => {
    if (!currentPatient) return null;
    return buildPatientDecisionTree(currentPatient);
  }, [currentPatient]);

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
          const parsedAdmit = parseAdmitMetrics(pr.admit_distribution, Number(pr.serious_risk_pct ?? 0));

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
            mrn: patient.mrn || `00${(8877665 + idx).toString().padStart(7, '0')}`,
            triage: Number(visit.triage_degree ?? 3),
            arrivalHour: formatHourBucket(visit.arrival_time),
            riskPct: parsedAdmit.icuPct,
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
        avgIcu: '0.0%',
        icuCount: 0,
        wardCount: 0,
        triageCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<number, number>,
        icuBuckets: { low: 0, mid: 0, high: 0 },
        dispositions: { discharge: 0, ward: 0, icu: 0 },
        ageBuckets: { young: 0, middle: 0, senior: 0, elder: 0 },
        genders: { female: 0, male: 0 },
        hourBuckets: [] as { hour: string; count: number }[],
      };
    }

    let sumIcu = 0;
    const triageCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const icuBuckets = { low: 0, mid: 0, high: 0 };
    const dispositions = { discharge: 0, ward: 0, icu: 0 };
    const ageBuckets = { young: 0, middle: 0, senior: 0, elder: 0 };
    const genders = { female: 0, male: 0 };
    const hourMap = new Map<string, number>();

    patientsData.forEach((p) => {
      sumIcu += p.icuPct;

      if (p.icuPct >= 50) icuBuckets.high += 1;
      else if (p.icuPct >= 20) icuBuckets.mid += 1;
      else icuBuckets.low += 1;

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
      avgIcu: `${(sumIcu / total).toFixed(1)}%`,
      icuCount: dispositions.icu,
      wardCount: dispositions.ward,
      triageCounts,
      icuBuckets,
      dispositions,
      ageBuckets,
      genders,
      hourBuckets,
    };
  }, [patientsData]);

  const { simulatedIcu, deltaValue } = useMemo(() => {
    if (!currentPatient) return { simulatedIcu: 0, deltaValue: 0 };
    const base = currentPatient.vitals;
    let delta = 0;

    delta += (base.spo2 - simVitals.spo2) * 2.8;
    delta += (simVitals.rr - base.rr) * 1.4;
    delta += (Math.abs(simVitals.hr - 80) - Math.abs(base.hr - 80)) * 0.35;
    delta += (Math.abs(simVitals.t - 36.8) - Math.abs(base.t - 36.8)) * 3.2;
    if (simVitals.sbp < 100 || base.sbp < 100) {
      delta += (base.sbp - simVitals.sbp) * 0.45;
    }

    const roundedDelta = Number(delta.toFixed(1));
    const finalIcu = Math.max(
      0,
      Math.min(100, Number((currentPatient.icuPct + roundedDelta).toFixed(1)))
    );
    return { simulatedIcu: finalIcu, deltaValue: roundedDelta };
  }, [currentPatient, simVitals]);

  const simulatedDisposition = useMemo(() => {
    if (simulatedIcu >= 50) return 'ICU 加護病房';
    if (simulatedIcu >= 20) return '一般病房（需密切觀察 ICU 轉入）';
    return currentPatient?.disposition || '一般病房';
  }, [simulatedIcu, currentPatient]);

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
      baseDisposition: currentPatient.disposition,
      baseIcu: currentPatient.icuPct,
      simIcu: simulatedIcu,
      delta: deltaValue,
    };
    setSimHistory((prev) => [entry, ...prev]);
  };

  const pctLabel = (count: number) =>
    dashboardStats.total > 0 ? Math.round((count / dashboardStats.total) * 100) : 0;

  const nodeMap = useMemo(() => {
    const map = new Map<string, TreeNodeSpec>();
    patientTree?.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [patientTree]);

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
              <div>監控總覽</div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('model')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 12px',
                borderRadius: '8px',
                border: `1px solid ${activeTab === 'model' ? 'rgba(139, 92, 246, 0.4)' : 'transparent'}`,
                backgroundColor: activeTab === 'model' ? 'rgba(139, 92, 246, 0.2)' : 'transparent',
                color: activeTab === 'model' ? '#C4B5FD' : '#94A3B8',
                fontSize: '13px',
                fontWeight: activeTab === 'model' ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Bot size={16} />
              <div>模型摘要</div>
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
              <div>Delta 數值模擬</div>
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
            <div style={{ color: '#F8FAFC', fontWeight: 700 }}>XGBoost (F1 0.719)</div>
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
            正在載入 Supabase 預後與病患統計...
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
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                候診預後總覽儀表板
              </h2>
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
                  title: '預測 ICU 人數',
                  value: `${dashboardStats.icuCount} 人`,
                  sub: `佔比 ${pctLabel(dashboardStats.icuCount)}% 需優先關注`,
                  color: '#F87171',
                },
                {
                  title: '預測一般病房',
                  value: `${dashboardStats.wardCount} 人`,
                  sub: `佔比 ${pctLabel(dashboardStats.wardCount)}% 住院評估`,
                  color: '#FBBF24',
                },
                {
                  title: '平均 ICU 機率',
                  value: dashboardStats.avgIcu,
                  sub: 'admit_distribution 均值',
                  color: '#38BDF8',
                },
                {
                  title: '線上模型版本',
                  value: 'XGBoost',
                  sub: '5-Fold Macro-F1 0.719',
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
                  ICU 機率分布
                </div>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '12px' }}>
                  依 XGBoost 輸出 ICU 機率分段（&lt;20% 低 / 20-50% 中 / ≥50% 高）
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '20px', height: '115px', padding: '10px 14px 0' }}>
                  {[
                    { label: '低於20%', count: dashboardStats.icuBuckets.low, color: '#34D399' },
                    { label: '20%-50%', count: dashboardStats.icuBuckets.mid, color: '#FBBF24' },
                    { label: '50%以上', count: dashboardStats.icuBuckets.high, color: '#F87171' },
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
                  預後評估分布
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
        ) : activeTab === 'model' && currentPatient && patientTree ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                預後模型與特徵重要度
              </h2>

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
                      #{p.visitId} {p.name}（{p.disposition} · ICU {p.icuPct}%）
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                  <Activity size={16} color="#38BDF8" />
                  <span>預後預測監控器（病患原始資料）</span>
                </div>
                <span style={{ fontSize: '11px', color: '#94A3B8', fontFamily: 'monospace' }}>
                  {currentPatient.name} · {currentPatient.gender}, {currentPatient.age}Y · 檢傷 {currentPatient.triage} 級
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>預測住院去向</div>
                  <div
                    style={{
                      fontSize: '26px',
                      fontWeight: 900,
                      color: getIcuColor(currentPatient.icuPct),
                    }}
                  >
                    {currentPatient.disposition}
                  </div>
                </div>

                <div style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>去向機率分布</div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: '#A78BFA', marginTop: '4px' }}>
                    ICU {currentPatient.icuPct}% · 病房 {currentPatient.wardPct}%
                  </div>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '6px' }}>
                    未住院 {currentPatient.dischargePct}%
                  </div>
                </div>
              </div>
            </div>

            {/* 模型層可解釋決策樹（Colab Surrogate Tree, depth=3） */}
            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                  <Trees size={16} color="#34D399" />
                  <span>模型層可解釋決策樹（{currentPatient.name}）</span>
                </div>
                <span style={{ fontSize: '11px', color: '#94A3B8' }}>
                  （depth=3, w=3 · 一致率 97.4%）
                </span>
              </div>

              <div style={{ fontSize: '12px', color: '#CBD5E1', marginBottom: '12px' }}>
                {patientTree.summaryText}
              </div>

              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  minHeight: '405px',
                  backgroundColor: '#070C17',
                  border: '1px solid #1E293B',
                  borderRadius: '10px',
                  overflowX: 'auto',
                }}
              >
                <div style={{ position: 'relative', width: '940px', height: '405px', margin: '0 auto' }}>
                  <svg
                    width="940"
                    height="405"
                    viewBox="0 0 940 405"
                    style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                  >
                    {patientTree.edges.map((edge) => {
                      const fromNode = nodeMap.get(edge.from);
                      const toNode = nodeMap.get(edge.to);
                      if (!fromNode || !toNode) return null;
                      const x1 = fromNode.x;
                      const y1 = fromNode.y + 68;
                      const x2 = toNode.x;
                      const y2 = toNode.y;
                      const midY = (y1 + y2) / 2;
                      const isActive = patientTree.activeEdgeKeys.has(`${edge.from}->${edge.to}`);
                      const strokeColor = isActive ? '#34D399' : '#243044';
                      return (
                        <g key={`${edge.from}->${edge.to}`}>
                          <path
                            d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={isActive ? 2.8 : 1.5}
                          />
                          {edge.label && (
                            <text
                              x={(x1 + x2) / 2}
                              y={midY - 4}
                              textAnchor="middle"
                              fill={isActive ? '#6EE7B7' : '#64748B'}
                              fontSize="11"
                              fontWeight="700"
                            >
                              {edge.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>

                  {patientTree.nodes.map((node) => {
                    const isActive = patientTree.activeNodeIds.has(node.id);
                    const tone = getToneColors(node.tone, isActive);
                    return (
                      <div
                        key={node.id}
                        style={{
                          position: 'absolute',
                          left: `${node.x - 95}px`,
                          top: `${node.y}px`,
                          width: '190px',
                          height: '68px',
                          borderRadius: '10px',
                          border: `1.5px solid ${tone.border}`,
                          backgroundColor: tone.bg,
                          boxShadow: tone.glow,
                          padding: '8px 12px',
                          boxSizing: 'border-box',
                          opacity: isActive ? 1 : 0.65,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 800, color: '#F8FAFC' }}>
                            {node.title}
                          </span>
                          {node.isLeaf && isActive && (
                            <span style={{ fontSize: '10px', color: tone.accent, fontWeight: 800 }}>
                              命中
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '2px' }}>
                          {node.subtitle}
                        </div>
                        {node.meta && (
                          <div style={{ fontSize: '11px', color: tone.text, fontWeight: 700, fontFamily: 'monospace' }}>
                            {node.meta}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ marginTop: '10px', fontSize: '11px', lineHeight: 1.6, color: '#94A3B8' }}>
                說明：先以不住院規則篩除低風險（Colab 基準 1,000 人中 84 人符合），其餘 916 人（Ward 880 / ICU 36）由決策樹逼近模型層輸出；
                ICU 精確率 73.1%、召回率 52.8%、模型層一致率 97.4%、整體一致率 97.6%。
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)', gap: '16px' }}>
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                    <Bot size={16} color="#A78BFA" />
                    <span>決策樹特徵重要度與病患數值</span>
                  </div>
                  <span style={{ fontSize: '11px', color: '#94A3B8' }}>
                    degree 0.527 · hr 0.251 · age 0.222
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {XGB_FEATURE_IMPORTANCE.map((item, idx) => (
                    <div
                      key={item.key}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '26px 150px minmax(0, 1fr) 88px',
                        alignItems: 'center',
                        gap: '10px',
                        fontSize: '12px',
                      }}
                    >
                      <span style={{ color: '#64748B', fontFamily: 'monospace', fontWeight: 700 }}>
                        #{idx + 1}
                      </span>
                      <div>
                        <div style={{ color: '#E2E8F0', fontWeight: 700 }}>{item.label}</div>
                        <div style={{ fontSize: '10px', color: '#64748B' }}>{item.note}</div>
                      </div>
                      <div
                        style={{
                          height: '12px',
                          backgroundColor: '#090E1A',
                          border: '1px solid #1E293B',
                          borderRadius: '999px',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${item.weight}%`,
                            height: '100%',
                            backgroundColor: idx < 3 ? '#8B5CF6' : '#38BDF8',
                            borderRadius: '999px',
                          }}
                        />
                      </div>
                      <span style={{ textAlign: 'right', color: '#C4B5FD', fontFamily: 'monospace', fontWeight: 700 }}>
                        {getPatientFeatureValue(currentPatient, item.key)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC', marginBottom: '12px' }}>
                    <Trees size={16} color="#34D399" />
                    <span>模型摘要與決策樹指標</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px', color: '#CBD5E1' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#94A3B8' }}>決策樹設定</span>
                      <strong>depth=3, ICU 權重=3</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#94A3B8' }}>模型層一致率</span>
                      <strong style={{ color: '#34D399' }}>97.4%（整體 97.6%）</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#94A3B8' }}>ICU 精確率 / 召回率</span>
                      <strong>73.1% / 52.8%</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#94A3B8' }}>XGBoost 5-Fold Macro-F1</span>
                      <strong>0.719</strong>
                    </div>
                  </div>
                </div>

                <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 800, color: '#F8FAFC', marginBottom: '10px' }}>
                    5-Fold 模型比較簡表
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #1E293B', color: '#94A3B8', textAlign: 'left' }}>
                        <th style={{ padding: '6px 4px' }}>模型</th>
                        <th style={{ padding: '6px 4px' }}>Macro-F1</th>
                        <th style={{ padding: '6px 4px' }}>ICU F1</th>
                        <th style={{ padding: '6px 4px' }}>LogLoss</th>
                      </tr>
                    </thead>
                    <tbody>
                      {MODEL_BENCHMARKS.map((row) => (
                        <tr key={row.model} style={{ borderBottom: '1px solid #111827' }}>
                          <td style={{ padding: '7px 4px', color: '#E2E8F0', fontWeight: 600 }}>{row.model}</td>
                          <td style={{ padding: '7px 4px', fontFamily: 'monospace', color: '#CBD5E1' }}>{row.macroF1}</td>
                          <td style={{ padding: '7px 4px', fontFamily: 'monospace', color: '#CBD5E1' }}>{row.icuF1}</td>
                          <td style={{ padding: '7px 4px', fontFamily: 'monospace', color: '#CBD5E1' }}>{row.logLoss}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'simulator' && currentPatient ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                  生理數值調整與預後模擬對照
                </h2>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '4px' }}>
                  前端敏感度估算（非即時重跑 XGBoost 模型）
                </div>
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
                      #{p.visitId} {p.name} · {p.disposition}（ICU {p.icuPct}%）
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
                    <tr style={{ borderBottom: '1px solid #111827' }}>
                      <td style={{ padding: '8px', color: '#CBD5E1', fontWeight: 700 }}>ICU 機率</td>
                      <td style={{ padding: '8px', color: '#94A3B8', fontFamily: 'monospace' }}>{currentPatient.icuPct}%</td>
                      <td style={{ padding: '8px', color: '#38BDF8', fontFamily: 'monospace', fontWeight: 800 }}>{simulatedIcu}%</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '8px', color: '#CBD5E1', fontWeight: 700 }}>預後評估</td>
                      <td style={{ padding: '8px', color: '#94A3B8' }}>{currentPatient.disposition}</td>
                      <td style={{ padding: '8px', color: getIcuColor(simulatedIcu), fontWeight: 700 }}>{simulatedDisposition}</td>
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
                  <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700 }}>Delta ICU 機率</span>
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
                          ICU {h.baseIcu}% → {h.simIcu}%（{h.delta >= 0 ? `+${h.delta}` : h.delta} 個百分點）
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