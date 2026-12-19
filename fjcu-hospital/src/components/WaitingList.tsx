import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { createClient } from '@supabase/supabase-js';
import { VitalBar } from '../components/VitalBar';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

export type AdmitDispositionLabel = 'ICU病房' | '一般病房' | '不住院';

export type RiskLightLevel = 'green' | 'yellow' | 'red';

export interface RiskLightInfo {
  level: RiskLightLevel;
  label: '低風險' | '中風險' | '高風險';
  color: string;
}

export interface AdmitMetrics {
  label: AdmitDispositionLabel;
  icuPct: number;
  wardPct: number;
  dischargePct: number;
}

interface PredictionPatient {
  prediction_id: number;
  visit_id: number;
  patient_id: number;
  excel_row_id: number;
  patient_name: string;
  triage_degree: number;
  serious_risk_pct: number;
  admit_distribution?: string | Record<string, string | number> | null;
  arrivalTime: string;
  medicalRecordNo: string;
  gender: string;
  age: number;
  complaint: string;
  vitals: {
    t: number;
    hr: number;
    rr: number;
    sbp: number;
    dbp: number;
    spo2: number;
  };
}

const triageColors: Record<number, string> = {
  1: '#EF4444',
  2: '#EA580C',
  3: '#EAB308',
  4: '#22C55E',
  5: '#3B82F6',
};

const admitBadgeStyles: Record<
  AdmitDispositionLabel,
  { color: string; bg: string; border: string; priority: number }
> = {
  'ICU病房': { color: '#DC2626', bg: '#FEF2F2', border: '#FCA5A5', priority: 3 },
  '一般病房': { color: '#D97706', bg: '#FFFBEB', border: '#FCD34D', priority: 2 },
  '不住院': { color: '#059669', bg: '#ECFDF5', border: '#6EE7B7', priority: 1 },
};

/**
 * 保留既有匯出以相容其他頁面（IntoConsult 等）
 */
export function getRiskLightInfo(riskPct: number): RiskLightInfo {
  if (riskPct >= 15) {
    return { level: 'red', label: '高風險', color: '#EF4444' };
  }
  if (riskPct >= 5) {
    return { level: 'yellow', label: '中風險', color: '#EAB308' };
  }
  return { level: 'green', label: '低風險', color: '#10B981' };
}

function getIsAdmin(): boolean {
  try {
    const raw = localStorage.getItem('ed_cdss_user');
    if (!raw) return false;
    const user = JSON.parse(raw);
    const role = String(user?.role_type || '').toLowerCase();
    return role === 'admin' || role === 'system_admin';
  } catch {
    return false;
  }
}

function formatArrivalTime(raw?: string | null): string {
  if (!raw) return '--:--';
  const match = String(raw).match(/(\d{2}:\d{2})/);
  if (match) return match[1];
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    return d.toTimeString().slice(0, 5);
  }
  return '--:--';
}

/**
 * 解析 admit_distribution 的三類機率與最終預測去向
 */
export function parseAdmitMetrics(
  raw?: string | Record<string, string | number> | null,
  riskPct = 0
): AdmitMetrics {
  let icuVal = 0;
  let wardVal = 0;
  let dischargeVal = 0;

  if (raw) {
    try {
      let obj: Record<string, string | number> | null = null;

      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed.startsWith('{')) {
          const normalized = trimmed
            .replace(/"\s+"/g, '", "')
            .replace(/\{\s*([A-Za-z0-9_/-]+)"\s*:/g, '{"$1":');
          obj = JSON.parse(normalized);
        } else {
          if (/icu/i.test(trimmed)) {
            return { label: 'ICU病房', icuPct: 100, wardPct: 0, dischargePct: 0 };
          }
          if (/ward|一般病房/i.test(trimmed)) {
            return { label: '一般病房', icuPct: 0, wardPct: 100, dischargePct: 0 };
          }
          if (/discharge|不住院/i.test(trimmed)) {
            return { label: '不住院', icuPct: 0, wardPct: 0, dischargePct: 100 };
          }
        }
      } else if (typeof raw === 'object') {
        obj = raw;
      }

      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          const num = parseFloat(String(v).replace('%', '').trim());
          if (Number.isNaN(num)) continue;
          const keyLower = k.toLowerCase();
          if (keyLower.includes('icu')) icuVal = num;
          else if (keyLower.includes('ward')) wardVal = num;
          else if (keyLower.includes('discharge')) dischargeVal = num;
        }

        if (icuVal > 0 || wardVal > 0 || dischargeVal > 0) {
          let label: AdmitDispositionLabel = '不住院';
          if (icuVal >= wardVal && icuVal >= dischargeVal) label = 'ICU病房';
          else if (wardVal > icuVal && wardVal >= dischargeVal) label = '一般病房';

          return {
            label,
            icuPct: Math.round(icuVal),
            wardPct: Math.round(wardVal),
            dischargePct: Math.round(dischargeVal),
          };
        }
      }
    } catch {
      if (typeof raw === 'string') {
        if (/icu/i.test(raw)) {
          return { label: 'ICU病房', icuPct: 100, wardPct: 0, dischargePct: 0 };
        }
        if (/ward|一般病房/i.test(raw)) {
          return { label: '一般病房', icuPct: 0, wardPct: 100, dischargePct: 0 };
        }
        if (/discharge|不住院/i.test(raw)) {
          return { label: '不住院', icuPct: 0, wardPct: 0, dischargePct: 100 };
        }
      }
    }
  }

  return {
    label: riskPct >= 15 ? 'ICU病房' : '不住院',
    icuPct: riskPct >= 15 ? 100 : 0,
    wardPct: 0,
    dischargePct: riskPct >= 15 ? 0 : 100,
  };
}

/**
 * 統一解析預測去向，僅回傳 'ICU病房' | '一般病房' | '不住院'
 */
export function parseAdmitLabel(
  raw?: string | Record<string, string | number> | null,
  riskPct = 0
): AdmitDispositionLabel {
  return parseAdmitMetrics(raw, riskPct).label;
}

export default function WaitingList() {
  const [patients, setPatients] = useState<PredictionPatient[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const navigate = useNavigate();
  const isAdmin = getIsAdmin();

  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [sortConfig, setSortConfig] = useState<{
    key: 'time' | 'admit';
    direction: 'asc' | 'desc';
  }>({
    key: 'time',
    direction: 'asc',
  });

  useEffect(() => {
    let active = true;

    async function fetchWaitingList() {
      setLoading(true);
      setErrorMsg('');

      try {
        const [visitsRes, patientsRes, vitalsRes, predsRes, decisionsRes] = await Promise.all([
          supabase.from('ed_visits').select('*').order('visit_id', { ascending: true }),
          supabase.from('patients').select('*'),
          supabase.from('vitals').select('*'),
          supabase.from('predictions').select('*'),
          supabase.from('decisions').select('visit_id'),
        ]);

        if (visitsRes.error) throw visitsRes.error;
        if (patientsRes.error) throw patientsRes.error;
        if (vitalsRes.error) throw vitalsRes.error;
        if (predsRes.error) throw predsRes.error;

        const visits = visitsRes.data || [];
        const patientRows = patientsRes.data || [];
        const vitalRows = vitalsRes.data || [];
        const predRows = predsRes.data || [];
        const decidedVisitIds = new Set<number>(
          (decisionsRes.data || [])
            .map((d: Record<string, any>) => Number(d.visit_id))
            .filter((n) => !Number.isNaN(n))
        );

        const patientMap = new Map<number, Record<string, any>>();
        patientRows.forEach((p: Record<string, any>) => {
          patientMap.set(Number(p.patient_id), p);
        });

        const vitalMap = new Map<number, Record<string, any>>();
        vitalRows.forEach((v: Record<string, any>) => {
          vitalMap.set(Number(v.visit_id), v);
        });

        const predMap = new Map<number, Record<string, any>>();
        predRows.forEach((pr: Record<string, any>) => {
          predMap.set(Number(pr.visit_id), pr);
        });

        const waitingVisits = visits.filter((visit: Record<string, any>) => {
          const vId = Number(visit.visit_id);
          const status = String(visit.visit_status || '').toLowerCase();
          return status !== 'completed' && !decidedVisitIds.has(vId);
        });

        const merged: PredictionPatient[] = waitingVisits.map((visit: Record<string, any>) => {
          const visitId = Number(visit.visit_id);
          const patientId = Number(visit.patient_id);
          const pInfo = patientMap.get(patientId) || {};
          const vInfo = vitalMap.get(visitId) || {};
          const prInfo = predMap.get(visitId) || {};

          const predictionId = Number(prInfo.prediction_id ?? visitId);
          const excelRowId = Number(visit.excel_row_id ?? visitId);
          const riskPct = Number(prInfo.serious_risk_pct ?? 0);

          const resolvedMrn =
            pInfo.mrn ||
            `00${String(visit.patient_id ?? visitId ?? predictionId).padStart(7, '0')}`;

          return {
            prediction_id: predictionId,
            visit_id: visitId,
            patient_id: patientId,
            excel_row_id: excelRowId,
            patient_name: pInfo.patient_name || `病患 ${patientId}`,
            triage_degree: Number(visit.triage_degree ?? 3),
            serious_risk_pct: Number.isFinite(riskPct) ? riskPct : 0,
            admit_distribution: prInfo.admit_distribution ?? null,
            arrivalTime: formatArrivalTime(visit.arrival_time),
            medicalRecordNo: String(resolvedMrn),
            gender: pInfo.gender || '-',
            age: Number(pInfo.age ?? 0),
            complaint: visit.complaint || '無特殊主訴紀錄',
            vitals: {
              t: Number(vInfo.t ?? 36.5),
              hr: Number(vInfo.hr ?? 75),
              rr: Number(vInfo.rr ?? 18),
              sbp: Number(vInfo.sbp ?? 120),
              dbp: Number(vInfo.dbp ?? 80),
              spo2: Number(vInfo.spo2 ?? 98),
            },
          };
        });

        if (active) {
          setPatients(merged);
          setLoading(false);
        }
      } catch (err: any) {
        console.error('讀取候診名單失敗:', err);
        if (active) {
          setErrorMsg(err?.message || '讀取 Supabase 資料失敗');
          setLoading(false);
        }
      }
    }

    fetchWaitingList();
    return () => {
      active = false;
    };
  }, []);

  const activePatients = patients;

  const counts = { total: activePatients.length, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  activePatients.forEach((p) => {
    if (p.triage_degree >= 1 && p.triage_degree <= 5) {
      counts[p.triage_degree as keyof typeof counts]++;
    }
  });

  const handleSort = (key: 'time' | 'admit') => {
    setSortConfig((prev) => {
      if (prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: key === 'admit' ? 'desc' : 'asc' };
    });
  };

  const displayedPatients = useMemo(() => {
    let result = [...activePatients];

    if (selectedLevel !== null) {
      result = result.filter((p) => p.triage_degree === selectedLevel);
    }

    result.sort((a, b) => {
      if (sortConfig.key === 'time') {
        return sortConfig.direction === 'asc'
          ? a.arrivalTime.localeCompare(b.arrivalTime)
          : b.arrivalTime.localeCompare(a.arrivalTime);
      }

      if (sortConfig.key === 'admit') {
        const mA = parseAdmitMetrics(a.admit_distribution, a.serious_risk_pct);
        const mB = parseAdmitMetrics(b.admit_distribution, b.serious_risk_pct);
        const pDiff = admitBadgeStyles[mA.label].priority - admitBadgeStyles[mB.label].priority;
        if (pDiff !== 0) return sortConfig.direction === 'desc' ? -pDiff : pDiff;

        const icuDiff = mA.icuPct - mB.icuPct;
        if (icuDiff !== 0) return sortConfig.direction === 'desc' ? -icuDiff : icuDiff;

        return a.arrivalTime.localeCompare(b.arrivalTime);
      }

      return 0;
    });

    return result;
  }, [activePatients, selectedLevel, sortConfig]);

  const gridLayout = '80px 110px 140px 90px minmax(220px, 1fr) 340px 200px';

  const renderTopBar = () => {
    const filterBtnStyle = (level: number | null, color?: string) => {
      const isSelected = selectedLevel === level;
      return {
        backgroundColor: isSelected && level === null ? '#3B82F6' : '#fff',
        color: isSelected && level === null ? '#fff' : '#1F2937',
        border: isSelected && level !== null ? `2px solid ${color}` : '1px solid #E5E7EB',
        padding: '6px 14px',
        borderRadius: '999px',
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        cursor: 'pointer',
        transition: 'all 0.2s',
        outline: 'none',
        fontWeight: isSelected ? 'bold' : 'normal',
      };
    };

    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
          padding: '16px 24px',
          backgroundColor: '#fff',
          borderBottom: '1px solid #E5E7EB',
        }}
      >
        <h2
          style={{
            margin: 0,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '20px',
            color: '#1F2937',
            fontWeight: 'bold',
          }}
        >
          <span style={{ color: '#3B82F6' }}>👥</span> 當前候診名單
        </h2>
        <div style={{ display: 'flex', gap: '12px', fontSize: '14px' }}>
          <button
            type="button"
            onClick={() => setSelectedLevel(null)}
            style={filterBtnStyle(null)}
          >
            全部 {counts.total} 人
          </button>
          {[1, 2, 3, 4, 5].map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setSelectedLevel(level === selectedLevel ? null : level)}
              style={filterBtnStyle(level, triageColors[level])}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: triageColors[level],
                }}
              />
              {['一', '二', '三', '四', '五'][level - 1]}級{' '}
              {counts[level as keyof typeof counts]} 人
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      style={{
        backgroundColor: '#F9FAFB',
        minHeight: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {renderTopBar()}

      <div style={{ padding: '0 24px', flex: 1, overflow: 'auto' }}>
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center' }}>資料載入中...</div>
        ) : errorMsg ? (
          <div style={{ padding: '32px', textAlign: 'center', color: '#DC2626', fontWeight: 600 }}>
            讀取失敗：{errorMsg}
          </div>
        ) : (
          <div
            style={{
              backgroundColor: '#fff',
              marginTop: '16px',
              borderRadius: '8px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
              minWidth: '1100px',
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: gridLayout,
                gap: '16px',
                padding: '16px 24px',
                borderBottom: '2px solid #E5E7EB',
                color: '#6B7280',
                fontSize: '14px',
                fontWeight: 'bold',
                alignItems: 'center',
                position: 'sticky',
                top: 0,
                zIndex: 10,
                backgroundColor: '#fff',
              }}
            >
              <div
                style={{
                  cursor: 'pointer',
                  userSelect: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                onClick={() => handleSort('time')}
                title="點擊依到診時間排序"
              >
                <span>到診</span>
                <span>🕒</span>
                <span
                  style={{
                    color: sortConfig.key === 'time' ? '#2563EB' : '#94A3B8',
                    fontWeight: 'bold',
                    fontSize: '15px',
                  }}
                >
                  {sortConfig.key === 'time'
                    ? sortConfig.direction === 'asc'
                      ? '↑'
                      : '↓'
                    : '↑'}
                </span>
              </div>

              <div>病歷號</div>
              <div>姓名</div>
              <div>檢傷</div>
              <div>護理主訴</div>

              <div style={{ textAlign: 'center' }}>
                生命徵象即時分析
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(6, 36px)',
                    justifyContent: 'center',
                    gap: '16px',
                    fontSize: '11px',
                    color: '#9CA3AF',
                    fontWeight: 'normal',
                    marginTop: '2px',
                  }}
                >
                  {['T', 'HR', 'RR', 'SBP', 'DBP', 'SPO2'].map((label) => (
                    <span key={label}>{label}</span>
                  ))}
                </div>
              </div>

              <div
                style={{
                  cursor: 'pointer',
                  userSelect: 'none',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: '4px',
                }}
                onClick={() => handleSort('admit')}
                title="點擊依 AI 預後評估排序（ICU 優先）"
              >
                <span>預後與看診</span>
                <span
                  style={{
                    color: sortConfig.key === 'admit' ? '#2563EB' : '#94A3B8',
                    fontWeight: 'bold',
                    fontSize: '15px',
                  }}
                >
                  {sortConfig.key === 'admit'
                    ? sortConfig.direction === 'desc'
                      ? '↓'
                      : '↑'
                    : '↓'}
                </span>
              </div>
            </div>

            {displayedPatients.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', color: '#6B7280' }}>
                無符合此條件的病患資料
              </div>
            ) : (
              displayedPatients.map((patient) => {
                const admitMetrics = parseAdmitMetrics(
                  patient.admit_distribution,
                  patient.serious_risk_pct
                );
                const badgeStyle = admitBadgeStyles[admitMetrics.label];

                return (
                  <div
                    key={patient.prediction_id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: gridLayout,
                      gap: '16px',
                      padding: '20px 24px',
                      borderBottom: '1px solid #F3F4F6',
                      alignItems: 'center',
                    }}
                  >
                    <div style={{ color: '#4B5563', fontWeight: '500' }}>
                      {patient.arrivalTime}
                    </div>
                    <div style={{ color: '#3B82F6', fontFamily: 'monospace' }}>
                      {patient.medicalRecordNo}
                    </div>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '16px', color: '#111827' }}>
                        {patient.patient_name}
                      </div>
                      <div style={{ fontSize: '13px', color: '#6B7280', marginTop: '2px' }}>
                        {patient.gender}, {patient.age}Y
                      </div>
                    </div>
                    <div>
                      <span
                        style={{
                          backgroundColor:
                            triageColors[patient.triage_degree] || '#9CA3AF',
                          color: '#fff',
                          padding: '4px 12px',
                          borderRadius: '999px',
                          fontSize: '13px',
                          fontWeight: 'bold',
                        }}
                      >
                        級數 {patient.triage_degree}
                      </span>
                    </div>
                    <div
                      style={{
                        color: '#4B5563',
                        fontSize: '14px',
                        paddingRight: '12px',
                        lineHeight: '1.5',
                      }}
                    >
                      {patient.complaint}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'center', gap: '16px' }}>
                      <VitalBar
                        label="T"
                        displayValue={patient.vitals.t.toFixed(1)}
                        numericValue={patient.vitals.t}
                        age={patient.age}
                      />
                      <VitalBar
                        label="HR"
                        displayValue={patient.vitals.hr}
                        numericValue={patient.vitals.hr}
                        age={patient.age}
                      />
                      <VitalBar
                        label="RR"
                        displayValue={patient.vitals.rr}
                        numericValue={patient.vitals.rr}
                        age={patient.age}
                      />
                      <VitalBar
                        label="SBP"
                        displayValue={patient.vitals.sbp}
                        numericValue={patient.vitals.sbp}
                        age={patient.age}
                      />
                      <VitalBar
                        label="DBP"
                        displayValue={patient.vitals.dbp}
                        numericValue={patient.vitals.dbp}
                        age={patient.age}
                      />
                      <VitalBar
                        label="SPO2"
                        displayValue={patient.vitals.spo2}
                        numericValue={patient.vitals.spo2}
                        age={patient.age}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div
                        style={{
                          border: `1px solid ${badgeStyle.border}`,
                          backgroundColor: badgeStyle.bg,
                          borderRadius: '6px',
                          padding: '6px 8px',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: '#6B7280' }}>
                          預後評估
                        </div>
                        <div
                          style={{
                            fontSize: '14px',
                            fontWeight: 'bold',
                            color: badgeStyle.color,
                            marginTop: '1px',
                          }}
                        >
                          {admitMetrics.label}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isAdmin}
                        onClick={() => {
                          if (isAdmin) return;
                          navigate(`/into-consult/${patient.prediction_id}`, {
                            state: { patient },
                          });
                        }}
                        style={{
                          width: '100%',
                          padding: '6px',
                          border: `1px solid ${isAdmin ? '#CBD5E1' : '#3B82F6'}`,
                          backgroundColor: isAdmin ? '#F1F5F9' : '#fff',
                          color: isAdmin ? '#94A3B8' : '#3B82F6',
                          borderRadius: '4px',
                          fontSize: '13px',
                          cursor: isAdmin ? 'not-allowed' : 'pointer',
                          fontWeight: 'bold',
                          transition: '0.2s',
                        }}
                        onMouseOver={(e) => {
                          if (!isAdmin) e.currentTarget.style.backgroundColor = '#EFF6FF';
                        }}
                        onMouseOut={(e) => {
                          if (!isAdmin) e.currentTarget.style.backgroundColor = '#fff';
                        }}
                      >
                        {isAdmin ? '僅供檢視' : '進入看診'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}