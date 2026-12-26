import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createClient } from '@supabase/supabase-js';
import {
  BarChart3,
  Bot,
  Activity,
  ArrowLeft,
  ShieldCheck,
  Search,
  RefreshCw,
  CheckCircle2,
  History,
  Layers,
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

type AdminTab = 'dashboard' | 'model' | 'history';
type ModelKey = 'catboost' | 'svm' | 'random_forest' | 'logistic_regression' | 'xgboost';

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
}

interface ModelRegistryItem {
  key: ModelKey;
  name: string;
  trainSamples: number;
  testSamples: number;
  trainAcc: string | null;
  testAcc: string | null;
  macroF1: string | null;
  icuF1: string | null;
  auroc?: string | null;
  logLoss?: number | null;
  driftStatus: string;
  updatedAt?: string;
}

interface ModelSwapLog {
  id: string;
  time: string;
  fromModel: string;
  toModel: string;
  reason: string;
}

interface ModelSnapshot {
  id: string;
  time: string;
  sampleCount: number;
  note: string;
  models: ModelRegistryItem[];
}

interface FiveModelPredItem {
  key: ModelKey;
  name: string;
  found: boolean;
  label?: string;
  dischargePct?: number;
  wardPct?: number;
  icuPct?: number;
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
    disposition = '加護病房';
  } else if (ward >= discharge) {
    disposition = '住院';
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

function formatMetric(val?: string | number | null): string {
  if (val === null || val === undefined || val === '') return '—';
  return String(val);
}

export default function AiAdminPanel() {
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [patientsData, setPatientsData] = useState<PatientRiskItem[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [patientSearch, setPatientSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // 模型管理狀態（由 FastAPI /api/admin/* 驅動）
  const [models, setModels] = useState<ModelRegistryItem[]>([]);
  const [activeModelKey, setActiveModelKey] = useState<ModelKey>('catboost');
  const [modelsLoading, setModelsLoading] = useState<boolean>(true);
  const [modelsError, setModelsError] = useState<string>('');
  const [swappingKey, setSwappingKey] = useState<ModelKey | null>(null);
  const [swapLogs, setSwapLogs] = useState<ModelSwapLog[]>([]);
  const [clearingLogs, setClearingLogs] = useState<boolean>(false);
  const [snapshots, setSnapshots] = useState<ModelSnapshot[]>([]);

  // 單病患五模型預測（由 FastAPI /api/admin/patients/{visitId}/five-models 驅動）
  const [fiveModelPreds, setFiveModelPreds] = useState<FiveModelPredItem[]>([]);
  const [fivePredLoading, setFivePredLoading] = useState<boolean>(false);

  // 增量資料與五模型同步狀態
  const [batchSamples, setBatchSamples] = useState<number>(1000);
  const [hasNewData, setHasNewData] = useState<boolean>(false);
  const [retraining, setRetraining] = useState<boolean>(false);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patientsData;
    return patientsData.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.mrn || '').toLowerCase().includes(q) ||
        String(p.visitId).includes(q)
    );
  }, [patientsData, patientSearch]);

  const currentPatient = useMemo(() => {
    if (patientsData.length === 0) return null;
    return (
      filteredPatients.find((p) => p.id === selectedPatientId) ||
      patientsData.find((p) => p.id === selectedPatientId) ||
      filteredPatients[0] ||
      patientsData[0]
    );
  }, [patientsData, filteredPatients, selectedPatientId]);

  const activeModel = useMemo(
    () => models.find((m) => m.key === activeModelKey) || models[0] || null,
    [models, activeModelKey]
  );

  // 載入 FastAPI 模型總覽與替換歷程
  const fetchAdminModels = async (recordSnapshotNote?: string) => {
    setModelsLoading(true);
    setModelsError('');
    try {
      const res = await fetch(`${API_BASE}/api/admin/models`);
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const list: ModelRegistryItem[] = Array.isArray(data.models) ? data.models : [];
      setModels(list);
      if (data.activeModelKey) {
        setActiveModelKey(data.activeModelKey);
      } else if (list[0]?.key) {
        setActiveModelKey(list[0].key);
      }
      setSwapLogs(Array.isArray(data.swapLogs) ? data.swapLogs : []);

      const totalSamples = list[0]
        ? Number(list[0].trainSamples || 800) + Number(list[0].testSamples || 200)
        : 1000;
      setBatchSamples(totalSamples);

      if (list.length > 0) {
        const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
        setSnapshots((prev) => {
          if (!recordSnapshotNote && prev.length > 0) return prev;
          const snap: ModelSnapshot = {
            id: `snap-${Date.now()}`,
            time: data.updatedAt || nowStr,
            sampleCount: totalSamples,
            note: recordSnapshotNote || '初始績效基準（五模型同步）',
            models: list.map((m) => ({ ...m })),
          };
          return [snap, ...prev].slice(0, 15);
        });
      }
    } catch (err: any) {
      console.error('載入模型總覽失敗:', err);
      setModelsError(err?.message || '無法取得後端模型指標');
    } finally {
      setModelsLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminModels();
  }, []);

  // 載入 Supabase 病患與預後統計
  useEffect(() => {
    let active = true;

    async function loadSupabaseAiData() {
      setLoading(true);
      setErrorMsg('');

      try {
        const [predsRes, visitsRes, patientsRes] = await Promise.all([
          supabase.from('predictions').select('*').order('visit_id', { ascending: true }),
          supabase.from('ed_visits').select('*').order('visit_id', { ascending: true }),
          supabase.from('patients').select('*'),
        ]);

        if (predsRes.error) throw predsRes.error;
        if (visitsRes.error) throw visitsRes.error;
        if (patientsRes.error) throw patientsRes.error;

        const preds = predsRes.data || [];
        const visits = visitsRes.data || [];
        const patients = patientsRes.data || [];

        const visitMap = new Map<number, Record<string, any>>();
        visits.forEach((v: Record<string, any>) => visitMap.set(Number(v.visit_id), v));

        const patientMap = new Map<number, Record<string, any>>();
        patients.forEach((p: Record<string, any>) => patientMap.set(Number(p.patient_id), p));

        const merged: PatientRiskItem[] = preds.map((pr: Record<string, any>, idx: number) => {
          const visitId = Number(pr.visit_id ?? idx + 1);
          const visit = visitMap.get(visitId) || {};
          const patientId = Number(visit.patient_id ?? visitId);
          const patient = patientMap.get(patientId) || {};
          const parsedAdmit = parseAdmitMetrics(pr.admit_distribution, Number(pr.serious_risk_pct ?? 0));

          return {
            id: String(pr.prediction_id ?? visitId),
            visitId,
            patientId,
            name: patient.patient_name || `病患 ${patientId}`,
            gender: patient.gender || '-',
            age: Number(patient.age ?? 0),
            mrn: String(patient.mrn || `00${(8877665 + idx).toString().padStart(7, '0')}`),
            triage: Number(visit.triage_degree ?? 3),
            arrivalHour: formatHourBucket(visit.arrival_time),
            riskPct: parsedAdmit.icuPct,
            wardPct: parsedAdmit.wardPct,
            icuPct: parsedAdmit.icuPct,
            dischargePct: parsedAdmit.dischargePct,
            disposition: parsedAdmit.disposition,
          };
        });

        if (active) {
          setPatientsData(merged);
          if (merged.length > 0) {
            setSelectedPatientId(merged[0].id);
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

  // 切換病患時，向 FastAPI 抓取該病患的五模型真實預測
  useEffect(() => {
    if (!currentPatient?.visitId) {
      setFiveModelPreds([]);
      return;
    }

    let cancelled = false;
    async function loadFiveModels() {
      setFivePredLoading(true);
      try {
        const params = new URLSearchParams();
        if (currentPatient!.name) {
          params.set('name', currentPatient!.name);
        }
        const query = params.toString();
        const url = `${API_BASE}/api/admin/patients/${currentPatient!.visitId}/five-models${query ? `?${query}` : ''}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) {
          setFiveModelPreds(Array.isArray(data.predictions) ? data.predictions : []);
        }
      } catch (err) {
        console.error('載入單病患五模型預測失敗:', err);
        if (!cancelled) setFiveModelPreds([]);
      } finally {
        if (!cancelled) setFivePredLoading(false);
      }
    }

    loadFiveModels();
    return () => {
      cancelled = true;
    };
  }, [currentPatient?.visitId, currentPatient?.name]);

  const handleSelectPatient = (newId: string) => {
    setSelectedPatientId(newId);
  };

  const handleSwapModel = async (targetKey: ModelKey) => {
    if (targetKey === activeModelKey || swappingKey) return;
    setSwappingKey(targetKey);
    setModelsError('');
    try {
      const res = await fetch(`${API_BASE}/api/admin/models/swap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_key: targetKey,
          reason: '版本歷程一鍵替換啟用模型',
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      const data = await res.json();
      if (Array.isArray(data.models)) setModels(data.models);
      if (data.activeModelKey) setActiveModelKey(data.activeModelKey);
      if (Array.isArray(data.swapLogs)) setSwapLogs(data.swapLogs);
    } catch (err: any) {
      console.error('替換模型失敗:', err);
      setModelsError(err?.message || '替換模型失敗');
    } finally {
      setSwappingKey(null);
    }
  };

  const handleSimulateNewBatch = () => {
    setBatchSamples((prev) => prev + 20);
    setHasNewData(true);
  };

  const handleRetrainModels = async () => {
    if (!hasNewData || retraining) return;
    setRetraining(true);
    setTimeout(async () => {
      await fetchAdminModels(`五模型同步更新（保留前版績效快照）`);
      setHasNewData(false);
      setRetraining(false);
    }, 350);
  };

  const handleClearSwapLogs = async () => {
    if (swapLogs.length === 0 || clearingLogs) return;
    setClearingLogs(true);
    setModelsError('');
    try {
      const res = await fetch(`${API_BASE}/api/admin/models/swap-logs`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      setSwapLogs([]);
    } catch (err: any) {
      console.error('清除替換歷程失敗:', err);
      setModelsError(err?.message || '清除替換歷程失敗');
    } finally {
      setClearingLogs(false);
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
        dischargeCount: 0,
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
      if (p.disposition.includes('加護病房')) dispositions.icu += 1;
      else if (p.disposition.includes('住院')) dispositions.ward += 1;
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
      dischargeCount: dispositions.discharge,
      triageCounts,
      icuBuckets,
      dispositions,
      ageBuckets,
      genders,
      hourBuckets,
    };
  }, [patientsData]);

  const pctLabel = (count: number) =>
    dashboardStats.total > 0 ? Math.round((count / dashboardStats.total) * 100) : 0;

  const renderPatientPicker = (label: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          backgroundColor: '#0E1626',
          border: '1px solid #334155',
          borderRadius: '8px',
          padding: '0 10px',
        }}
      >
        <Search size={13} color="#94A3B8" />
        <input
          type="text"
          value={patientSearch}
          onChange={(e) => {
            const val = e.target.value;
            setPatientSearch(val);
            const q = val.trim().toLowerCase();
            if (q) {
              const matched = patientsData.find(
                (p) =>
                  p.name.toLowerCase().includes(q) ||
                  String(p.mrn || '').toLowerCase().includes(q)
              );
              if (matched) {
                setSelectedPatientId(matched.id);
              }
            }
          }}
          placeholder="搜尋姓名或病歷號..."
          style={{
            backgroundColor: 'transparent',
            border: 'none',
            outline: 'none',
            color: '#F8FAFC',
            fontSize: '12px',
            padding: '7px 8px',
            width: '165px',
          }}
        />
      </div>

      <span style={{ fontSize: '12px', color: '#94A3B8' }}>{label}</span>
      <select
        value={currentPatient?.id || ''}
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
          maxWidth: '320px',
        }}
      >
        {filteredPatients.length === 0 ? (
          <option value="">查無符合病患</option>
        ) : (
          filteredPatients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.mrn}（{p.disposition} · {p.icuPct}%）
            </option>
          ))
        )}
      </select>
    </div>
  );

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

          <div style={{ fontSize: '11px', color: '#64748B', padding: '0 8px 8px', fontWeight: 600 }}>功能</div>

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
              <div>模型管理</div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 12px',
                borderRadius: '8px',
                border: `1px solid ${activeTab === 'history' ? 'rgba(16, 185, 129, 0.4)' : 'transparent'}`,
                backgroundColor: activeTab === 'history' ? 'rgba(16, 185, 129, 0.16)' : 'transparent',
                color: activeTab === 'history' ? '#6EE7B7' : '#94A3B8',
                fontSize: '13px',
                fontWeight: activeTab === 'history' ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Layers size={16} />
              <div>版本歷程</div>
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '14px', borderTop: '1px solid #1E293B' }}>
          <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '8px', padding: '10px 12px', fontSize: '11px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94A3B8', marginBottom: '4px' }}>
              <span>目前啟用</span>
              <span style={{ color: '#34D399', fontWeight: 700 }}>● 已連線</span>
            </div>
            <div style={{ color: '#F8FAFC', fontWeight: 700 }}>{activeModel?.name || '載入中...'}</div>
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

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '12px', marginBottom: '16px' }}>
              {[
                { title: '候診預測總人數', value: `${dashboardStats.total} 人`, sub: 'predictions 資料表筆數', color: '#F8FAFC' },
                { title: '加護病房 (ICU)', value: `${dashboardStats.icuCount} 人`, sub: `佔比 ${pctLabel(dashboardStats.icuCount)}%`, color: '#F87171' },
                { title: '住院 (Ward)', value: `${dashboardStats.wardCount} 人`, sub: `佔比 ${pctLabel(dashboardStats.wardCount)}%`, color: '#FBBF24' },
                { title: '平均 ICU 分數', value: dashboardStats.avgIcu, sub: '同類依機率排序', color: '#38BDF8' },
                { title: '目前啟用模型', value: activeModel?.name || '—', sub: '後端狀態檔同步', color: '#34D399' },
              ].map((kpi) => (
                <div key={kpi.title} style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '14px 16px' }}>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '8px' }}>{kpi.title}</div>
                  <div style={{ fontSize: '22px', fontWeight: 900, color: kpi.color, marginBottom: '4px' }}>{kpi.value}</div>
                  <div style={{ fontSize: '10px', color: '#64748B' }}>{kpi.sub}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px', marginBottom: '14px' }}>
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>檢傷級數分布</div>
                <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '8px', color: '#CBD5E1' }}>
                  {[1, 2, 3, 4, 5].map((lv) => {
                    const cnt = dashboardStats.triageCounts[lv] || 0;
                    return (
                      <div key={lv} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>{lv} 級</span>
                        <strong>{cnt} 人 ({pctLabel(cnt)}%)</strong>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '4px' }}>ICU 分數分段</div>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '12px' }}>
                  &lt;20% 低 / 20–50% 中 / ≥50% 高
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '20px', height: '115px', padding: '10px 14px 0' }}>
                  {[
                    { label: '低於20%', count: dashboardStats.icuBuckets.low, color: '#34D399' },
                    { label: '20%-50%', count: dashboardStats.icuBuckets.mid, color: '#FBBF24' },
                    { label: '50%以上', count: dashboardStats.icuBuckets.high, color: '#F87171' },
                  ].map((b) => {
                    const hPct = dashboardStats.total > 0 ? Math.max(8, Math.round((b.count / dashboardStats.total) * 100)) : 8;
                    return (
                      <div key={b.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                        <span style={{ fontSize: '11px', color: '#E2E8F0', fontWeight: 700, marginBottom: '4px' }}>{b.count}</span>
                        <div style={{ width: '32px', height: `${hPct}%`, backgroundColor: b.color, borderRadius: '4px 4px 0 0' }} />
                        <span style={{ fontSize: '10px', color: '#94A3B8', marginTop: '6px' }}>{b.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>三分類預後分布</div>
                <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '10px', color: '#CBD5E1' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>加護病房</span>
                    <strong>{dashboardStats.dispositions.icu} 人 ({pctLabel(dashboardStats.dispositions.icu)}%)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>住院</span>
                    <strong>{dashboardStats.dispositions.ward} 人 ({pctLabel(dashboardStats.dispositions.ward)}%)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>不住院</span>
                    <strong>{dashboardStats.dispositions.discharge} 人 ({pctLabel(dashboardStats.dispositions.discharge)}%)</strong>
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
                    const hPct = dashboardStats.total > 0 ? Math.max(8, Math.round((b.count / dashboardStats.total) * 100)) : 8;
                    return (
                      <div key={b.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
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
                    <strong>{dashboardStats.genders.female} 人 ({pctLabel(dashboardStats.genders.female)}%)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>男性</span>
                    <strong>{dashboardStats.genders.male} 人 ({pctLabel(dashboardStats.genders.male)}%)</strong>
                  </div>
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC', marginBottom: '12px' }}>到診時段分布</div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '100px' }}>
                  {dashboardStats.hourBuckets.map((b) => {
                    const hPct = dashboardStats.total > 0 ? Math.max(10, Math.round((b.count / dashboardStats.total) * 100)) : 10;
                    return (
                      <div key={b.hour} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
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
        ) : activeTab === 'model' && currentPatient ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                模型管理（目前績效）
              </h2>
              {renderPatientPicker('對照病患：')}
            </div>

            {modelsError && (
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#FCA5A5',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '14px',
                }}
              >
                後端模型 API 錯誤：{modelsError}
              </div>
            )}

            {/* 五模型績效總覽表（純檢視，不含操作欄） */}
            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                  五模型目前績效
                </div>
                <span style={{ fontSize: '11px', color: '#94A3B8' }}>
                  啟用中：{activeModel?.name || '—'}（替換與歷程請至「版本歷程」）
                </span>
              </div>
              {modelsLoading ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                  正在讀取後端模型指標...
                </div>
              ) : models.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                  尚無模型指標資料，請先執行 compare.py 產出 metrics.json
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #1E293B', color: '#94A3B8', textAlign: 'left' }}>
                        <th style={{ padding: '8px 6px' }}>模型</th>
                        <th style={{ padding: '8px 6px' }}>Train / Test 筆數</th>
                        <th style={{ padding: '8px 6px' }}>Train Acc</th>
                        <th style={{ padding: '8px 6px' }}>Test Acc</th>
                        <th style={{ padding: '8px 6px' }}>Macro-F1</th>
                        <th style={{ padding: '8px 6px' }}>ICU-F1</th>
                        <th style={{ padding: '8px 6px' }}>漂移狀態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {models.map((m) => {
                        const isActive = m.key === activeModelKey;
                        return (
                          <tr key={m.key} style={{ borderBottom: '1px solid #111827', backgroundColor: isActive ? 'rgba(16, 185, 129, 0.06)' : 'transparent' }}>
                            <td style={{ padding: '10px 6px', color: '#F8FAFC', fontWeight: 700 }}>
                              {m.name}
                              {isActive && (
                                <span style={{ marginLeft: '8px', fontSize: '10px', color: '#34D399' }}>● 啟用中</span>
                              )}
                            </td>
                            <td style={{ padding: '10px 6px', fontFamily: 'monospace' }}>{m.trainSamples} / {m.testSamples}</td>
                            <td style={{ padding: '10px 6px', fontFamily: 'monospace' }}>{formatMetric(m.trainAcc)}</td>
                            <td style={{ padding: '10px 6px', fontFamily: 'monospace' }}>{formatMetric(m.testAcc)}</td>
                            <td style={{ padding: '10px 6px', fontFamily: 'monospace', color: '#CBD5E1' }}>{formatMetric(m.macroF1)}</td>
                            <td style={{ padding: '10px 6px', fontFamily: 'monospace', color: '#CBD5E1' }}>{formatMetric(m.icuF1)}</td>
                            <td style={{ padding: '10px 6px' }}>
                              <span style={{ color: m.driftStatus === '穩定' ? '#34D399' : '#FBBF24', fontWeight: 700 }}>
                                {m.driftStatus || '穩定'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 單病患五模型並列預測 */}
            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                  <Activity size={16} color="#38BDF8" />
                  <span>病患模型預測（{currentPatient.name} · {currentPatient.mrn}）</span>
                </div>
              </div>

              {fivePredLoading ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                  正在讀取五模型預測結果...
                </div>
              ) : fiveModelPreds.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                  尚無此病患的五模型預測 CSV 資料
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '8px' }}>
                  {fiveModelPreds.map((pred) => {
                    const isActive = pred.key === activeModelKey;
                    const label = pred.label || '不住院';
                    return (
                      <div
                        key={pred.key}
                        style={{
                          backgroundColor: '#090E1A',
                          border: `1px solid ${isActive ? '#34D399' : '#1E293B'}`,
                          borderRadius: '10px',
                          padding: '12px 10px',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#F8FAFC', marginBottom: '6px' }}>{pred.name}</div>
                        {!pred.found ? (
                          <div style={{ fontSize: '11px', color: '#64748B' }}>尚無預測</div>
                        ) : (
                          <>
                            <div
                              style={{
                                fontSize: '13px',
                                fontWeight: 900,
                                color: label === '加護病房' ? '#F87171' : label === '住院' ? '#FBBF24' : '#34D399',
                              }}
                            >
                              {label}
                            </div>
                            <div style={{ fontSize: '10px', color: '#94A3B8', marginTop: '6px', fontFamily: 'monospace' }}>
                              ICU {pred.icuPct ?? 0}% · 住 {pred.wardPct ?? 0}%
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === 'history' ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#F8FAFC' }}>
                版本歷程與模型更換
              </h2>
              <span style={{ fontSize: '12px', color: '#94A3B8' }}>
                五模型同步更新時，既有績效快照會保留供對照
              </span>
            </div>

            {modelsError && (
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#FCA5A5',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '14px',
                }}
              >
                後端模型 API 錯誤：{modelsError}
              </div>
            )}

            {/* 五模型同步控制列 */}
            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '16px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#F8FAFC' }}>
                  五模型同步狀態：目前 {batchSamples} 筆（{hasNewData ? '偵測到新資料，可同步五個模型並保留前版績效' : '無新資料，維持現有五模型'}）
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleSimulateNewBatch}
                  style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #334155', backgroundColor: '#111827', color: '#E2E8F0', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  模擬新增 +20 筆
                </button>
                <button
                  type="button"
                  disabled={!hasNewData || retraining}
                  onClick={handleRetrainModels}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    backgroundColor: hasNewData ? 'rgba(2, 132, 199, 0.25)' : '#090E1A',
                    color: hasNewData ? '#7DD3FC' : '#64748B',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: hasNewData && !retraining ? 'pointer' : 'not-allowed',
                  }}
                >
                  <RefreshCw size={13} />
                  <span>{retraining ? '五模型同步中...' : '五模型同步更新'}</span>
                </button>
              </div>
            </div>

            {/* 模型更換區 + 替換歷程 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)', gap: '16px', marginBottom: '16px' }}>
              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC', marginBottom: '12px' }}>
                  啟用模型更換
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {models.map((m) => {
                    const isActive = m.key === activeModelKey;
                    const isSwapping = swappingKey === m.key;
                    return (
                      <div
                        key={m.key}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: `1px solid ${isActive ? 'rgba(52, 211, 153, 0.45)' : '#1E293B'}`,
                          backgroundColor: isActive ? 'rgba(16, 185, 129, 0.08)' : '#090E1A',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: '#F8FAFC' }}>{m.name}</div>
                          <div style={{ fontSize: '11px', color: '#94A3B8', fontFamily: 'monospace' }}>
                            Test Acc {formatMetric(m.testAcc)} · Macro-F1 {formatMetric(m.macroF1)}
                          </div>
                        </div>
                        {isActive ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#34D399', fontSize: '12px', fontWeight: 700 }}>
                            <CheckCircle2 size={14} /> 啟用中
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(swappingKey)}
                            onClick={() => handleSwapModel(m.key)}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '6px',
                              border: '1px solid #475569',
                              backgroundColor: '#1E293B',
                              color: '#F8FAFC',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: swappingKey ? 'not-allowed' : 'pointer',
                            }}
                          >
                            {isSwapping ? '替換中...' : '一鍵替換'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, color: '#F8FAFC' }}>
                    <History size={16} color="#C4B5FD" />
                    <span>模型替換歷程</span>
                  </div>
                  {swapLogs.length > 0 && (
                    <button
                      type="button"
                      disabled={clearingLogs}
                      onClick={handleClearSwapLogs}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '6px',
                        border: '1px solid #334155',
                        backgroundColor: '#111827',
                        color: '#CBD5E1',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: clearingLogs ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {clearingLogs ? '清除中...' : '清除'}
                    </button>
                  )}
                </div>
                {swapLogs.length === 0 ? (
                  <div style={{ padding: '24px 0', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
                    尚無替換歷程
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                    {swapLogs.map((log) => (
                      <div key={log.id} style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '8px', padding: '9px 12px', fontSize: '11px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94A3B8' }}>
                          <span>{log.reason}</span>
                          <span>{log.time}</span>
                        </div>
                        <div style={{ color: '#F8FAFC', fontWeight: 700, marginTop: '3px' }}>
                          {log.fromModel} → {log.toModel}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 保留的績效快照 */}
            <div style={{ backgroundColor: '#0E1626', border: '1px solid #1E293B', borderRadius: '12px', padding: '18px' }}>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#F8FAFC', marginBottom: '12px' }}>
                保留績效快照
              </div>
              {snapshots.length === 0 ? (
                <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
                  尚無快照紀錄
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {snapshots.map((snap) => (
                    <div key={snap.id} style={{ backgroundColor: '#090E1A', border: '1px solid #1E293B', borderRadius: '8px', padding: '12px 14px', fontSize: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94A3B8', marginBottom: '6px' }}>
                        <strong style={{ color: '#E2E8F0' }}>{snap.note}</strong>
                        <span style={{ fontFamily: 'monospace' }}>{snap.time} · {snap.sampleCount} 筆</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '11px', color: '#CBD5E1', fontFamily: 'monospace' }}>
                        {snap.models.map((m) => (
                          <span key={m.key}>
                            {m.name}: Test {formatMetric(m.testAcc)} / F1 {formatMetric(m.macroF1)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>尚無預測資料可顯示</div>
        )}
      </main>
    </div>
  );
}