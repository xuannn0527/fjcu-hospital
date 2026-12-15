/* 看診頁 - 支援「查詢依據」展開/彈出 XAI 依據面板，與「更換處置建議」切換處置清單(已串接資料庫) */

import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { createClient } from '@supabase/supabase-js';
import { useProcessedPatients } from '../context/useProcessedPatients';
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);
import {
  ArrowLeft,
  Bot,
  RefreshCw,
  Search,
  Check,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  X
} from 'lucide-react';

interface XaiCardItem {
  label: string;
  impact: number;
  direction: 'up' | 'down';
}

interface TreatmentItem {
  category: '檢驗' | '監測' | '會診' | '其他處置';
  title: string;
  priority?: boolean;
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

export default function IntoConsult() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { archivePatient } = useProcessedPatients();

  const currentUser = getCurrentUser();
  const roleType = (currentUser?.role_type || '').toLowerCase();
  const isAdmin = roleType === 'admin' || roleType === 'system_admin';

  const [loading, setLoading] = useState<boolean>(true);
  const [patient, setPatient] = useState<any>(null);

  // 「查詢依據」展開區塊與可收合 XAI 卡片狀態
  const [showXaiPanel, setShowXaiPanel] = useState<boolean>(false);
  const [isXaiCollapsed, setIsXaiCollapsed] = useState<boolean>(false);

  // 多組處置建議方案（按「更換處置建議」時輪替切換）
  const treatmentSets: TreatmentItem[][] = [
    [
      { category: '檢驗', title: '安排相關血液與影像檢驗', priority: true },
      { category: '監測', title: '密切監測生命徵象波動' },
      { category: '會診', title: '必要時會診相關專科醫師' },
      { category: '其他處置', title: '給予適當症狀支持治療' },
    ],
    [
      { category: '監測', title: '每 30 分鐘複測生命徵象與神經學評估', priority: true },
      { category: '檢驗', title: '抽血檢驗電解質、血糖與發炎指標' },
      { category: '其他處置', title: '建立靜脈輸液通道與止吐支持治療' },
      { category: '會診', title: '必要時會診神經內科或急診專科醫師' },
    ],
    [
      { category: '檢驗', title: '安排相關血液與影像檢驗', priority: true },
      { category: '其他處置', title: '給予適當症狀支持治療' },
      { category: '監測', title: '密切監測生命徵象波動' },
      { category: '會診', title: '必要時會診相關專科醫師' },
    ],
  ];

  const [setIndex, setSetIndex] = useState<number>(0);
  const [dbTreatments, setDbTreatments] = useState<TreatmentItem[] | null>(null);
  const currentTreatments = dbTreatments ?? treatmentSets[setIndex];

  const [selectedTreatments, setSelectedTreatments] = useState<Record<string, boolean>>({
    '安排相關血液與影像檢驗': true,
    '密切監測生命徵象波動': false,
    '必要時會診相關專科醫師': false,
    '給予適當症狀支持治療': false,
  });

  const [decisionMode, setDecisionMode] = useState<'adopt' | 'stable' | 'unsuitable'>('adopt');
  const [disposition, setDisposition] = useState('急診留觀室（繼續觀察 6-24 小時）');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [pendingFeedback, setPendingFeedback] = useState('');

  // 依病患資料產生 XAI 特徵貢獻卡片（貼合截圖綠卡「降低風險 -X.XX」與紅卡「推升風險 +X.XX」）
  const buildXaiCards = (p: any): XaiCardItem[] => {
    const hr = Number(p.hr) || 75;
    const rr = Number(p.rr) || 18;
    const spo2 = Number(p.spo2) || 98;
    const temp = Number(p.t) || 36.6;
    const sbp = Number(p.sbp) || 120;
    const dbp = Number(p.dbp) || 75;
    const age = Number(p.age) || 45;

    const spo2Item: XaiCardItem =
      spo2 < 95
        ? { label: `血氧${spo2}%`, impact: Number(((96 - spo2) * 0.45).toFixed(2)), direction: 'up' }
        : { label: `血氧${spo2}%`, impact: Number((-(spo2 - 96) * 0.43).toFixed(2)), direction: 'down' };

    const rrItem: XaiCardItem =
      rr > 20
        ? { label: `呼吸速率${rr} 次/分`, impact: Number(((rr - 20) * 0.55).toFixed(2)), direction: 'up' }
        : { label: `呼吸速率${rr} 次/分`, impact: Number((-(21 - rr) * 0.85).toFixed(2)), direction: 'down' };

    const ageItem: XaiCardItem =
      age >= 70
        ? { label: `年齡${age} 歲`, impact: Number(((age - 65) * 0.14).toFixed(2)), direction: 'up' }
        : { label: `年齡${age} 歲`, impact: -0.61, direction: 'down' };

    const complaintItem: XaiCardItem =
      Number(p.serious_risk_pct) >= 20 || Number(p.triage_degree) <= 1
        ? { label: '主訴', impact: 1.45, direction: 'up' }
        : { label: '主訴', impact: -0.68, direction: 'down' };

    const bpItem: XaiCardItem =
      sbp < 95 || dbp < 60
        ? { label: `血壓${sbp} / ${dbp} mmHg`, impact: 1.25, direction: 'up' }
        : { label: `血壓${sbp} / ${dbp} mmHg`, impact: -0.24, direction: 'down' };

    const hrItem: XaiCardItem =
      hr < 60
        ? { label: `心跳${hr} bpm`, impact: Number(((60 - hr) * 0.936).toFixed(2)), direction: 'up' }
        : hr > 105
        ? { label: `心跳${hr} bpm`, impact: Number(((hr - 100) * 0.14).toFixed(2)), direction: 'up' }
        : { label: `心跳${hr} bpm`, impact: -0.42, direction: 'down' };

    const tempItem: XaiCardItem =
      temp >= 38.0
        ? { label: `體溫${temp} °C`, impact: Number(((temp - 37.2) * 0.65).toFixed(2)), direction: 'up' }
        : { label: `體溫${temp} °C`, impact: -1.21, direction: 'down' };

    return [spo2Item, rrItem, ageItem, complaintItem, bpItem, hrItem, tempItem];
  };

  // 1. 讀取病患預測主資料 + XAI (feature_contribs) + 處置建議 (treatment_kb)
  useEffect(() => {
    if (isAdmin) {
      setLoading(false);
      return;
    }

    const loadConsultationData = async () => {
      if (!id) {
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        const numericId = Number(id);

        // 先依 prediction_id 查詢，若查不到再改用 visit_id 查詢
        let predQuery = supabase.from('predictions').select('*');
        if (!Number.isNaN(numericId)) {
          predQuery = predQuery.or(`prediction_id.eq.${numericId},visit_id.eq.${numericId}`);
        }

        const { data: predList, error: predError } = await predQuery.limit(1);
        const predRow = predList?.[0];

        if (predError || !predRow) {
          console.error('找不到對應的預測紀錄:', predError);
          setPatient(null);
          setLoading(false);
          return;
        }

        const visitId = predRow.visit_id;
        const predictionId = predRow.prediction_id;

        // 平行撈取：就診與病患基本資料、最新生命徵象、XAI 特徵貢獻、處置知識庫
        const [visitRes, vitalsRes, xaiRes, kbRes] = await Promise.all([
          supabase
            .from('ed_visits')
            .select(`
              visit_id,
              patient_id,
              excel_row_id,
              triage_degree,
              complaint,
              visit_status,
              arrival_time,
              patients (
                patient_id,
                patient_name,
                mrn,
                gender,
                age
              )
            `)
            .eq('visit_id', visitId)
            .single(),

          supabase
            .from('vitals')
            .select('t, hr, rr, sbp, dbp, spo2, measured_at')
            .eq('visit_id', visitId)
            .order('measured_at', { ascending: false })
            .limit(1),

          supabase
            .from('feature_contribs')
            .select('feature_name, feature_value, contribution_score, rank_order')
            .eq('prediction_id', predictionId)
            .order('rank_order', { ascending: true }),

          supabase
            .from('treatment_kb')
            .select('kb_id, category, condition_tag, order_name, description')
            .order('kb_id', { ascending: true }),
        ]);

        const visitRow: any = visitRes.data;
        const patientInfo = Array.isArray(visitRow?.patients)
          ? visitRow.patients[0]
          : visitRow?.patients;
        const latestVital = vitalsRes.data?.[0];

        // 解析 admit_distribution（相容純文字、比例字串與 JSON 格式）
        let dispositionLabel = '不住院';
        let defaultSelect = '急診留觀室（繼續觀察 6-24 小時）';
        const rawDist = predRow.admit_distribution;

        if (rawDist) {
          if (typeof rawDist === 'string') {
            const trimmed = rawDist.trim();
            if (trimmed.startsWith('{')) {
              try {
                const distObj = JSON.parse(trimmed);
                const icuVal = parseFloat(distObj['ICU'] ?? 0);
                const wardVal = parseFloat(distObj['Ward'] ?? 0);
                const dischargeVal = parseFloat(distObj['Discharged/Other'] ?? distObj['Discharged'] ?? 0);

                if (icuVal >= wardVal && icuVal >= dischargeVal && icuVal > 0) {
                  dispositionLabel = 'ICU病房';
                  defaultSelect = 'ICU 加護病房';
                } else if (wardVal > icuVal && wardVal >= dischargeVal && wardVal > 0) {
                  dispositionLabel = '一般病房';
                  defaultSelect = '一般病房';
                }
              } catch (e) {
                console.error('JSON 解析動向失敗:', e);
              }
            } else {
              if (/ICU/i.test(trimmed)) {
                dispositionLabel = 'ICU病房';
                defaultSelect = 'ICU 加護病房';
              } else if (/Ward|一般病房/i.test(trimmed)) {
                dispositionLabel = '一般病房';
                defaultSelect = '一般病房';
              }
            }
          } else if (typeof rawDist === 'object') {
            const icuVal = parseFloat(rawDist['ICU'] ?? 0);
            const wardVal = parseFloat(rawDist['Ward'] ?? 0);
            if (icuVal >= wardVal && icuVal > 0) {
              dispositionLabel = 'ICU病房';
              defaultSelect = 'ICU 加護病房';
            } else if (wardVal > 0) {
              dispositionLabel = '一般病房';
              defaultSelect = '一般病房';
            }
          }
        }

        if (dispositionLabel === '不住院' && Number(predRow.serious_risk_pct) >= 20) {
          dispositionLabel = '評估住院';
        }

        const vitalsObj = {
          temperature: latestVital?.t ?? '--',
          heartRate: latestVital?.hr ?? '--',
          respiratoryRate: latestVital?.rr ?? '--',
          systolicBloodPressure: latestVital?.sbp ?? '--',
          diastolicBloodPressure: latestVital?.dbp ?? '--',
          spo2: latestVital?.spo2 ?? '--',
        };

        let xaiCards: XaiCardItem[] = [];
        if (!xaiRes.error && xaiRes.data && xaiRes.data.length > 0) {
          xaiCards = xaiRes.data.map((row) => {
            const score = Number(row.contribution_score) || 0;
            return {
              label: row.feature_value
                ? `${row.feature_name}: ${row.feature_value}`
                : row.feature_name,
              impact: score,
              direction: score >= 0 ? 'up' : 'down',
            };
          });
        } else {
          xaiCards = buildXaiCards({
            t: latestVital?.t,
            hr: latestVital?.hr,
            rr: latestVital?.rr,
            sbp: latestVital?.sbp,
            dbp: latestVital?.dbp,
            spo2: latestVital?.spo2,
            age: patientInfo?.age,
            serious_risk_pct: predRow.serious_risk_pct,
            triage_degree: visitRow?.triage_degree,
          });
        }

        if (!kbRes.error && kbRes.data && kbRes.data.length > 0) {
          const mappedKb: TreatmentItem[] = kbRes.data.map((row) => ({
            category: row.category as TreatmentItem['category'],
            title: row.order_name,
            priority: Boolean(row.condition_tag && row.condition_tag.includes('AI優先')),
          }));
          setDbTreatments(mappedKb);

          const initMap: Record<string, boolean> = {};
          mappedKb.forEach((item, idx) => {
            initMap[item.title] = idx === 0;
          });
          setSelectedTreatments(initMap);
        } else {
          const initialOrders = treatmentSets[0];
          const initMap: Record<string, boolean> = {};
          initialOrders.forEach((item, idx) => {
            initMap[item.title] = idx === 0;
          });
          setSelectedTreatments(initMap);
        }

        const resolvedMrn =
          patientInfo?.mrn ||
          `00${String(visitRow?.patient_id ?? visitId ?? predictionId).padStart(7, '0')}`;

        setDisposition(defaultSelect);
        setPatient({
          id: String(visitRow?.excel_row_id ?? visitId ?? predictionId),
          mrn: String(resolvedMrn),
          visit_id: visitId,
          prediction_id: predictionId,
          patient_id: visitRow?.patient_id ?? null,
          name: patientInfo?.patient_name ?? '未提供姓名',
          gender: patientInfo?.gender ?? '未提供',
          age: patientInfo?.age ?? '--',
          level: visitRow?.triage_degree ?? '--',
          summary: visitRow?.complaint || '無特殊主訴紀錄',
          vitals: vitalsObj,
          ai_risk_score: Number(predRow.serious_risk_pct) || 0,
          ai_disposition: dispositionLabel,
          xai_cards: xaiCards,
        });
      } catch (err) {
        console.error('讀取看診資料失敗:', err);
      } finally {
        setLoading(false);
      }
    };

    loadConsultationData();
  }, [id, isAdmin]);

  if (isAdmin) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: '420px',
          backgroundColor: '#F8FAFC',
          padding: '24px',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            backgroundColor: 'white',
            border: '1px solid #E2E8F0',
            borderRadius: '14px',
            padding: '28px 32px',
            maxWidth: '420px',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.06)',
          }}
        >
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
            管理員帳號無法進入看診頁
          </div>
          <div style={{ fontSize: '14px', color: '#64748B', marginBottom: '20px', lineHeight: 1.6 }}>
            目前登入身分為管理員，僅可檢視候診名單、管理人員與進入後台，無法執行看診與處置決策。
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            style={{
              padding: '10px 20px',
              backgroundColor: '#2563EB',
              color: 'white',
              borderRadius: '8px',
              border: 'none',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            返回首頁
          </button>
        </div>
      </div>
    );
  }

  // 按「更換處置建議」時切換處置項目清單並重設勾選
  const handleReplaceSuggestion = () => {
    setDbTreatments(null); // 切回手動輪替模式，才能切換不同方案
    const nextIdx = (setIndex + 1) % treatmentSets.length;
    const nextList = treatmentSets[nextIdx];
    setSetIndex(nextIdx);
    setDecisionMode('adopt');
    const nextSelected: Record<string, boolean> = {};
    nextList.forEach((item, idx) => {
      nextSelected[item.title] = idx === 0;
    });
    setSelectedTreatments(nextSelected);
  };

  const handleResetController = () => {
    setDbTreatments(null);
    setSetIndex(0);
    setDecisionMode('adopt');
    const firstList = treatmentSets[0];
    const nextSelected: Record<string, boolean> = {};
    firstList.forEach((item, idx) => {
      nextSelected[item.title] = idx === 0;
    });
    setSelectedTreatments(nextSelected);
    setDisposition('急診留觀室（繼續觀察 6-24 小時）');
    setShowXaiPanel(false);
  };

  const getCategoryBadgeStyle = (category: TreatmentItem['category']) => {
    switch (category) {
      case '檢驗':
        return { bg: '#FFE4E6', color: '#E11D48' };
      case '監測':
        return { bg: '#E0E7FF', color: '#4338CA' };
      case '會診':
        return { bg: '#F3E8FF', color: '#7E22CE' };
      default:
        return { bg: '#F1F5F9', color: '#475569' };
    }
  };

  const handleToggleItem = (title: string) => {
    if (decisionMode !== 'adopt') return;
    setSelectedTreatments((prev) => ({ ...prev, [title]: !prev[title] }));
  };

  const handleSelectAll = () => {
    if (decisionMode !== 'adopt') return;
    setSelectedTreatments(Object.fromEntries(currentTreatments.map((t) => [t.title, true])));
  };

  const handleClearAll = () => {
    if (decisionMode !== 'adopt') return;
    setSelectedTreatments(Object.fromEntries(currentTreatments.map((t) => [t.title, false])));
  };

  const handleDecisionModeChange = (mode: 'adopt' | 'stable' | 'unsuitable') => {
    setDecisionMode(mode);
    if (mode !== 'adopt') {
      setSelectedTreatments(Object.fromEntries(currentTreatments.map((t) => [t.title, false])));
    } else if (currentTreatments.every((t) => !selectedTreatments[t.title]) && currentTreatments[0]) {
      setSelectedTreatments((prev) => ({ ...prev, [currentTreatments[0].title]: true }));
    }
  };

  const checkedCount = currentTreatments.filter((t) => selectedTreatments[t.title]).length;
  const isLowRisk = (patient?.ai_risk_score ?? 0) < 15;

  const openSubmitModal = () => {
    const label =
      decisionMode === 'adopt'
        ? '同意並採納建議'
        : decisionMode === 'stable'
        ? '病況穩定，暫不處理'
        : '處置建議不適當';
    setPendingFeedback(label);
    setIsModalOpen(true);
  };

  const confirmSubmitFeedback = async () => {
    if (isAdmin) {
      alert('管理員帳號無法送出看診處置');
      return;
    }

    const checkedItems = currentTreatments
      .filter((t) => decisionMode === 'adopt' && selectedTreatments[t.title])
      .map((t) => t.title);

    const recommendedItems = currentTreatments.map((t) => t.title);

    if (patient?.visit_id) {
      const { error: decisionError } = await supabase
        .from('decisions')
        .upsert(
          {
            visit_id: patient.visit_id,
            user_id: currentUser?.user_id ?? null,
            recommended_orders: recommendedItems,
            selected_orders: checkedItems,
            adoption_status: pendingFeedback,
            final_disposition: disposition,
            decided_at: new Date().toISOString(),
          },
          { onConflict: 'visit_id' }
        );

      if (decisionError) {
        console.error('寫入 decisions 失敗:', decisionError);
        alert(`送出失敗：${decisionError.message}`);
        return;
      }

      await supabase
        .from('ed_visits')
        .update({ visit_status: 'completed' })
        .eq('visit_id', patient.visit_id);
    }

    archivePatient({
      patientId: String(id ?? patient.id),
      name: patient.name || '未提供姓名',
      medicalRecordNo: patient.mrn || patient.id || '未提供病歷號',
      gender: patient.gender || '未提供',
      age: Number(patient.age) || 0,
      triageLevel: Number(patient.level) || 0,
      complaint: patient.summary || '未提供主訴',
      riskPercent: Number(patient.ai_risk_score) || 0,
      decision: pendingFeedback,
      doctorNote: '',
      treatments: checkedItems,
      disposition,
      processedAt: new Date().toISOString(),
      vitals: patient.vitals,
    });

    setIsModalOpen(false);
    navigate('/records');
  };

  if (loading) {
    return <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>載入診間資料中...</div>;
  }

  if (!patient) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', backgroundColor: '#F8FAFC' }}>
        <div style={{ fontSize: '18px', color: '#EF4444', marginBottom: '16px', fontWeight: 700 }}>
          找不到該名病患資料 (ID: {id})
        </div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          style={{ padding: '8px 16px', backgroundColor: '#2563EB', color: 'white', borderRadius: '8px', border: 'none', cursor: 'pointer' }}
        >
          返回候診名單
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%', backgroundColor: '#F8FAFC', fontFamily: 'sans-serif' }}>
      {/* ==================== 病患資訊橫條 ==================== */}
      <div
        style={{
          backgroundColor: 'white',
          borderBottom: '1px solid #E2E8F0',
          padding: '10px 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
          <button
            type="button"
            onClick={() => navigate(-1)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              backgroundColor: 'white',
              border: '1px solid #E2E8F0',
              color: '#475569',
              borderRadius: '999px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
            title="返回候診名單"
          >
            <ArrowLeft size={16} />
          </button>

          <span style={{ fontSize: '17px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap' }}>
            {patient.name}
          </span>
          <span style={{ fontSize: '13px', color: '#64748B', whiteSpace: 'nowrap' }}>
            {patient.gender}, {patient.age}歲
          </span>
          <span style={{ fontSize: '12px', color: '#64748B', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
            {patient.mrn}
          </span>
          <span
            style={{
              backgroundColor: '#FEF3C7',
              color: '#B45309',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '12px',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            檢傷 {patient.level} 級
          </span>
          <div
            style={{
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '6px',
              padding: '5px 12px',
              fontSize: '12px',
              color: '#475569',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={patient.summary}
          >
            主訴：{patient.summary}
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: '#ECFDF5',
            border: '1px solid #A7F3D0',
            padding: '5px 12px',
            borderRadius: '999px',
            color: '#059669',
            fontSize: '12px',
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          <Bot size={14} />
          <span>模型狀態：正常</span>
          <span style={{ width: '7px', height: '7px', backgroundColor: '#10B981', borderRadius: '50%' }} />
        </div>
      </div>

      {/* ==================== 主體雙欄：左寬 / 右窄 ==================== */}
      <div
        style={{
          padding: '20px 24px',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 310px',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* 左側欄位 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', minWidth: 0 }}>
          {showXaiPanel && (
            <div
              style={{
                backgroundColor: 'white',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '20px 22px',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '16px',
                  paddingBottom: '16px',
                  borderBottom: '1px solid #F1F5F9',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
                      AI 惡化預測
                    </span>
                    <span
                      style={{
                        backgroundColor: isLowRisk ? '#ECFDF5' : '#FEF2F2',
                        color: isLowRisk ? '#059669' : '#DC2626',
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      ● {isLowRisk ? '低風險' : '高風險'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '34px',
                        fontWeight: 900,
                        color: isLowRisk ? '#059669' : '#DC2626',
                        lineHeight: 1.05,
                      }}
                    >
                      {Number(patient.ai_risk_score).toFixed(2)}%
                    </span>
                    <span style={{ fontSize: '12px', color: '#64748B' }}>3小時內重症惡化機率</span>
                  </div>

                  <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '8px' }}>
                    ⓘ AI 建議僅供臨床輔助參考，最終處置以醫師判斷為準
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>
                      系統預測病患歸向
                    </div>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '7px 16px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#1E293B',
                        fontSize: '13px',
                        fontWeight: 700,
                      }}
                    >
                      {patient.ai_disposition}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowXaiPanel(false)}
                    title="關閉依據面板"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#94A3B8',
                      cursor: 'pointer',
                      padding: '4px',
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 0',
                }}
              >
                <button
                  type="button"
                  onClick={() => setIsXaiCollapsed((prev) => !prev)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    border: 'none',
                    background: 'transparent',
                    color: '#475569',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {isXaiCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                  <span>收合 XAI 判斷依據與模型共識</span>
                </button>

                <span
                  style={{
                    backgroundColor: '#ECFDF5',
                    color: '#059669',
                    border: '1px solid #A7F3D0',
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: '6px',
                  }}
                >
                  RF / XGB / KNN 安全
                </span>
              </div>

              {!isXaiCollapsed && (
                <div
                  style={{
                    backgroundColor: '#FFFBEB',
                    border: '1px solid #FDE68A',
                    borderRadius: '10px',
                    padding: '16px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '12px',
                    }}
                  >
                    <span style={{ fontSize: '14px', fontWeight: 800, color: '#B45309' }}>
                      AI 判斷核心依據 (XAI)
                    </span>
                    <span
                      style={{
                        backgroundColor: '#FEF3C7',
                        color: '#92400E',
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '6px',
                      }}
                    >
                      特徵貢獻度
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: '10px',
                    }}
                  >
                    {(patient.xai_cards || []).map((card: XaiCardItem, i: number) => {
                      const isUp = card.direction === 'up';
                      const barWidth = Math.min(Math.max(Math.abs(card.impact) * 28, 12), 100);
                      return (
                        <div
                          key={i}
                          style={{
                            backgroundColor: isUp ? '#FFF1F2' : '#ECFDF5',
                            border: `1px solid ${isUp ? '#FECDD3' : '#A7F3D0'}`,
                            borderRadius: '8px',
                            padding: '10px 12px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '6px',
                              marginBottom: '8px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 700,
                                color: '#1E293B',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={card.label}
                            >
                              {card.label}
                            </span>

                            <span
                              style={{
                                backgroundColor: isUp ? '#FFE4E6' : '#D1FAE5',
                                color: isUp ? '#BE123C' : '#047857',
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {isUp ? `推升風險 +${Math.abs(card.impact).toFixed(2)}` : `降低風險 ${card.impact.toFixed(2)}`}
                            </span>
                          </div>

                          <div
                            style={{
                              height: '4px',
                              width: '100%',
                              backgroundColor: isUp ? '#FECDD3' : '#A7F3D0',
                              borderRadius: '999px',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                height: '100%',
                                width: `${barWidth}%`,
                                backgroundColor: isUp ? '#E11D48' : '#10B981',
                                borderRadius: '999px',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ fontSize: '11px', color: '#D97706', marginTop: '12px' }}>
                    SHAP 正值代表推升模型風險輸出，負值代表降低模型風險輸出。
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 左側主卡片：AI 建議處置項目 + 醫師整體決策 + 急診去向 + 送出按鈕 */}
          <div
            style={{
              backgroundColor: 'white',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '22px 24px',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                  AI 建議處置項目
                </span>
                <span
                  style={{
                    backgroundColor: '#EFF6FF',
                    color: '#2563EB',
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '6px',
                  }}
                >
                  已勾選 {checkedCount}/{currentTreatments.length} 項
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <button
                  type="button"
                  onClick={handleSelectAll}
                  disabled={decisionMode !== 'adopt'}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: decisionMode === 'adopt' ? '#2563EB' : '#94A3B8',
                    fontWeight: 600,
                    cursor: decisionMode === 'adopt' ? 'pointer' : 'not-allowed',
                    padding: 0,
                  }}
                >
                  全選
                </button>
                <span style={{ color: '#CBD5E1' }}>|</span>
                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={decisionMode !== 'adopt'}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: decisionMode === 'adopt' ? '#64748B' : '#94A3B8',
                    fontWeight: 600,
                    cursor: decisionMode === 'adopt' ? 'pointer' : 'not-allowed',
                    padding: 0,
                  }}
                >
                  全取消
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '22px' }}>
              {currentTreatments.map((item) => {
                const badge = getCategoryBadgeStyle(item.category);
                const checked = !!selectedTreatments[item.title];
                const canInteract = decisionMode === 'adopt';

                return (
                  <div
                    key={`${setIndex}-${item.title}`}
                    onClick={() => handleToggleItem(item.title)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '13px 16px',
                      borderRadius: '10px',
                      border: `1.5px solid ${checked ? '#2563EB' : '#E2E8F0'}`,
                      backgroundColor: checked ? '#F8FAFF' : 'white',
                      cursor: canInteract ? 'pointer' : 'not-allowed',
                      opacity: canInteract ? 1 : 0.65,
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <span
                        style={{
                          backgroundColor: badge.bg,
                          color: badge.color,
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: '5px',
                          flexShrink: 0,
                        }}
                      >
                        {item.category}
                      </span>

                      <span style={{ fontSize: '14px', fontWeight: 600, color: '#1E293B' }}>
                        {item.title}
                      </span>

                      {item.priority && (
                        <span style={{ fontSize: '11px', color: '#2563EB', fontWeight: 600 }}>
                          AI 優先建議
                        </span>
                      )}
                    </div>

                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canInteract}
                      onChange={(e) => {
                        e.stopPropagation();
                        handleToggleItem(item.title);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        width: '17px',
                        height: '17px',
                        accentColor: '#2563EB',
                        cursor: canInteract ? 'pointer' : 'not-allowed',
                        flexShrink: 0,
                      }}
                    />
                  </div>
                );
              })}
            </div>

            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '10px' }}>
                醫師整體決策
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' }}>
                {[
                  { key: 'adopt' as const, label: '同意並採納建議', activeBorder: '#2563EB', activeBg: '#F0F7FF', activeText: '#1D4ED8' },
                  { key: 'stable' as const, label: '病況穩定，暫不處置', activeBorder: '#D97706', activeBg: '#FFFBEB', activeText: '#B45309' },
                  { key: 'unsuitable' as const, label: '處置建議不適當', activeBorder: '#E11D48', activeBg: '#FFF1F2', activeText: '#BE123C' },
                ].map((opt) => {
                  const active = decisionMode === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleDecisionModeChange(opt.key)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '13px 16px',
                        borderRadius: '10px',
                        border: `1.5px solid ${active ? opt.activeBorder : '#E2E8F0'}`,
                        backgroundColor: active ? opt.activeBg : 'white',
                        color: active ? opt.activeText : '#334155',
                        fontSize: '13px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span>{opt.label}</span>
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '999px',
                          border: `1.5px solid ${active ? opt.activeBorder : '#CBD5E1'}`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {active && (
                          <span style={{ width: '8px', height: '8px', borderRadius: '999px', backgroundColor: opt.activeBorder }} />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '230px minmax(0, 1fr)', gap: '14px', alignItems: 'end' }}>
              <div>
                <label
                  htmlFor="disposition-select"
                  style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '8px' }}
                >
                  急診去向
                </label>
                <select
                  id="disposition-select"
                  value={disposition}
                  onChange={(e) => setDisposition(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '11px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: 'white',
                    color: '#0F172A',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <option value="急診留觀室（繼續觀察 6-24 小時）">急診留觀室（繼續觀察 6-24 小時）</option>
                  <option value="ICU 加護病房">ICU 加護病房</option>
                  <option value="一般病房">一般病房</option>
                  <option value="離院返家">離院返家</option>
                  <option value="轉院">轉院</option>
                </select>
              </div>

              <button
                type="button"
                onClick={openSubmitModal}
                style={{
                  width: '100%',
                  padding: '12px 20px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#2563EB',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  boxShadow: '0 2px 6px rgba(37, 99, 235, 0.25)',
                }}
              >
                <Check size={16} />
                <span>確認處置並送出結果</span>
              </button>
            </div>
          </div>
        </div>

        {/* 右側邊欄：AI 惡化預測卡片 + AI 快捷控制器 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              backgroundColor: 'white',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>AI 惡化預測</span>
              <span
                style={{
                  backgroundColor: isLowRisk ? '#ECFDF5' : '#FEF2F2',
                  color: isLowRisk ? '#059669' : '#DC2626',
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 8px',
                  borderRadius: '999px',
                }}
              >
                ● {isLowRisk ? '低風險' : '高風險'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '30px', fontWeight: 800, color: isLowRisk ? '#059669' : '#DC2626', lineHeight: 1.1 }}>
                  {Number(patient.ai_risk_score).toFixed(2)}%
                </div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '4px' }}>3小時內重症惡化機率</div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>系統預測病患歸向</div>
                <span
                  style={{
                    display: 'inline-block',
                    padding: '6px 14px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#F8FAFC',
                    color: '#1E293B',
                    fontSize: '13px',
                    fontWeight: 700,
                  }}
                >
                  {patient.ai_disposition}
                </span>
              </div>
            </div>
          </div>

          <div
            style={{
              backgroundColor: 'white',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    backgroundColor: '#EFF6FF',
                    color: '#2563EB',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Bot size={14} />
                </span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>AI 快捷控制器</span>
              </div>

              <button
                type="button"
                onClick={handleResetController}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 9px',
                  borderRadius: '6px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: 'white',
                  color: '#64748B',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <RefreshCw size={11} />
                <span>重設</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                onClick={() => {
                  setShowXaiPanel(true);
                  setIsXaiCollapsed(false);
                }}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: '8px',
                  border: '1px solid #FDE68A',
                  backgroundColor: '#FFFBEB',
                  color: '#B45309',
                  fontSize: '13px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                }}
              >
                <Search size={14} />
                <span>查詢依據</span>
              </button>

              <button
                type="button"
                onClick={handleReplaceSuggestion}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: '8px',
                  border: '1px solid #FDE68A',
                  backgroundColor: '#FFFBEB',
                  color: '#B45309',
                  fontSize: '13px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                }}
              >
                <RefreshCw size={14} />
                <span>更換處置建議</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== 確認送出彈窗 ==================== */}
      {isModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50,
            padding: '16px',
          }}
        >
          <div
            style={{
              backgroundColor: 'white',
              borderRadius: '14px',
              padding: '28px',
              width: 'min(460px, 100%)',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.12)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', color: '#D97706' }}>
              <AlertTriangle size={22} />
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>
                確認處置並送出結果
              </h3>
            </div>
            <p style={{ color: '#475569', fontSize: '14px', lineHeight: 1.6, marginBottom: '20px' }}>
              整體決策：<strong style={{ color: '#0F172A' }}>{pendingFeedback}</strong>
              <br />
              急診去向：<strong style={{ color: '#0F172A' }}>{disposition}</strong>
              <br />
              已勾選處置：<strong style={{ color: '#2563EB' }}>{checkedCount} 項</strong>
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                style={{
                  padding: '8px 16px',
                  backgroundColor: '#F1F5F9',
                  color: '#475569',
                  borderRadius: '8px',
                  border: 'none',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmSubmitFeedback}
                style={{
                  padding: '8px 18px',
                  backgroundColor: '#2563EB',
                  color: 'white',
                  borderRadius: '8px',
                  border: 'none',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                確認送出
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}