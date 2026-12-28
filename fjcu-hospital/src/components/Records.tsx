/* 病例 - 預設整寬表格，點選病患後切換為左清單 + 右處置紀錄詳情雙欄（已串接 Supabase） */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Search } from 'lucide-react';
import { useProcessedPatients } from '../context/useProcessedPatients';
import { parseAdmitLabel, type AdmitDispositionLabel } from './WaitingList';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

interface RecordDetailItem {
  id: string;
  visitId?: number | string;
  name: string;
  gender: string;
  age: number | string;
  medicalRecordNo: string;
  triageLevel: number | string;
  complaint: string;
  arrivalTime: string;
  completedTime: string;
  completedAt: string;
  decision: string;
  disposition: string;
  doctorName: string;
  aiDispositionLabel: AdmitDispositionLabel;
  treatments: { category: string; title: string }[];
  vitals: {
    t: string | number;
    hr: string | number;
    rr: string | number;
    sbp: string | number;
    dbp: string | number;
    spo2: string | number;
  };
}

function formatDateTimeDisplay(raw?: string | null, fallback = '12-11 20:37'): string {
  if (!raw) return fallback;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    const hh = String(parsed.getHours()).padStart(2, '0');
    const min = String(parsed.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${min}`;
  }
  const match = String(raw).match(/(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}:\d{2})/);
  if (match) {
    return `${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')} ${match[3]}`;
  }
  return String(raw);
}

function formatShortListDate(dateStr: string): string {
  const match = dateStr.match(/(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}:\d{2})/);
  if (match) {
    return `${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')} ${match[3]}`;
  }
  return dateStr || '12-11 20:37';
}

function toDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDate(dateValue: string, offset: number): string {
  const [year, month, day] = dateValue.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offset);
  return toDateInputValue(date);
}

function formatDateLabel(dateValue: string): string {
  return dateValue.replaceAll('-', '/');
}

function normalizeOrdersList(
  rawOrders: any,
  fallbackCategory = '處置'
): { category: string; title: string }[] {
  if (!rawOrders) return [];
  let list: any[] = [];

  if (Array.isArray(rawOrders)) {
    list = rawOrders;
  } else if (typeof rawOrders === 'string') {
    const trimmed = rawOrders.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = trimmed.split(/[,、;；]/);
      }
    } else {
      list = trimmed.split(/[,、;；]/);
    }
  } else if (typeof rawOrders === 'object') {
    list = Object.values(rawOrders);
  }

  return list
    .map((item) => {
      if (typeof item === 'string') {
        const title = item.trim();
        return title ? { category: fallbackCategory, title } : null;
      }
      if (item && typeof item === 'object') {
        const title = String(item.title ?? item.order_name ?? item.name ?? '').trim();
        const category = String(item.category ?? fallbackCategory).trim() || fallbackCategory;
        return title ? { category, title } : null;
      }
      return null;
    })
    .filter((x): x is { category: string; title: string } => Boolean(x));
}

export default function Records({ isDarkMode }: { isDarkMode?: boolean }) {
  const { processedPatients } = useProcessedPatients();

  const [records, setRecords] = useState<RecordDetailItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState(() => toDateInputValue(new Date()));
  const [endDate, setEndDate] = useState(() => toDateInputValue(new Date()));
  const [page, setPage] = useState(1);
  const [listWidth, setListWidth] = useState(42);
  const [isResizing, setIsResizing] = useState(false);
  const layoutRef = useRef<HTMLDivElement>(null);

  const pageSize = 8;

  const loadRecordsFromSupabase = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    try {
      const { data: decisionsRows, error: decError } = await supabase
        .from('decisions')
        .select('*')
        .order('decision_id', { ascending: false });

      if (decError) throw decError;

      const decList = decisionsRows || [];
      if (decList.length === 0) {
        setRecords([]);
        setLoading(false);
        return;
      }

      const [visitsRes, patientsRes, vitalsRes, predsRes, usersRes] = await Promise.all([
        supabase.from('ed_visits').select('*'),
        supabase.from('patients').select('*'),
        supabase.from('vitals').select('*').order('measured_at', { ascending: false }),
        supabase
          .from('predictions')
          .select('visit_id, prediction_id, admit_distribution')
          .order('prediction_id', { ascending: false }),
        supabase.from('users').select('*'),
      ]);

      const visitMap = new Map<string, Record<string, any>>();
      (visitsRes.data || []).forEach((v: Record<string, any>) => {
        if (v.visit_id !== undefined && v.visit_id !== null) {
          visitMap.set(String(v.visit_id), v);
        }
      });

      const patientMap = new Map<string, Record<string, any>>();
      (patientsRes.data || []).forEach((p: Record<string, any>) => {
        if (p.patient_id !== undefined && p.patient_id !== null) {
          patientMap.set(String(p.patient_id), p);
        }
      });

      // 每筆 visit_id 只保留最新一筆生命徵象
      const latestVitalByVisit = new Map<string, Record<string, any>>();
      (vitalsRes.data || []).forEach((vt: Record<string, any>) => {
        const key = String(vt.visit_id ?? '');
        if (key && !latestVitalByVisit.has(key)) {
          latestVitalByVisit.set(key, vt);
        }
      });

      // 每筆 visit_id 保留最新一筆預測
      const latestPredByVisit = new Map<string, Record<string, any>>();
      (predsRes.data || []).forEach((pr: Record<string, any>) => {
        const key = String(pr.visit_id ?? '');
        if (key && !latestPredByVisit.has(key)) {
          latestPredByVisit.set(key, pr);
        }
      });

      const userMap = new Map<string, Record<string, any>>();
      (usersRes.data || []).forEach((u: Record<string, any>) => {
        if (u.user_id !== undefined && u.user_id !== null) {
          userMap.set(String(u.user_id), u);
        }
      });

      const mapped: RecordDetailItem[] = decList.map((d: Record<string, any>, idx: number) => {
        const visitKey = String(d.visit_id ?? '');
        const visit = visitMap.get(visitKey) || {};
        const patientKey = String(visit.patient_id ?? d.patient_id ?? '');
        const patient = patientMap.get(patientKey) || {};
        const vital = latestVitalByVisit.get(visitKey) || {};
        const pred = latestPredByVisit.get(visitKey) || {};
        const user = userMap.get(String(d.user_id ?? '')) || {};

        const selectedOrders = normalizeOrdersList(d.selected_orders, '處置');
        const recommendedOrders = normalizeOrdersList(d.recommended_orders, '建議處置');
        const treatments = selectedOrders.length > 0 ? selectedOrders : recommendedOrders;

        // 優先使用 patients.mrn，確保與候診頁、看診頁一致
        const fallbackCode = visit.patient_id ?? d.visit_id ?? idx + 1;
        const mrn = patient.mrn
          ? String(patient.mrn)
          : `00${String(fallbackCode).padStart(7, '0')}`;

        const completedRaw = d.decided_at || d.created_at || d.updated_at || visit.arrival_time;
        const doctorDisplay =
          user.name || user.doctor_name || user.employee_no || '急診值班醫師';

        return {
          id: String(d.decision_id ?? d.visit_id ?? idx + 1),
          visitId: d.visit_id,
          name: patient.patient_name || `病患 ${patientKey || idx + 1}`,
          gender: patient.gender || '未提供',
          age: patient.age ?? '--',
          medicalRecordNo: mrn,
          triageLevel: visit.triage_degree ?? '--',
          complaint: visit.complaint || '無特殊主訴紀錄',
          arrivalTime: formatDateTimeDisplay(visit.arrival_time, '--'),
          completedTime: formatDateTimeDisplay(completedRaw),
          completedAt: completedRaw ? String(completedRaw) : '',
          decision: d.adoption_status || '同意並採納建議',
          disposition: d.final_disposition || '急診留觀室（繼續觀察 6-24 小時）',
          doctorName: String(doctorDisplay),
          aiDispositionLabel: parseAdmitLabel(pred.admit_distribution),
          treatments,
          vitals: {
            t: vital.t ?? '--',
            hr: vital.hr ?? '--',
            rr: vital.rr ?? '--',
            sbp: vital.sbp ?? '--',
            dbp: vital.dbp ?? '--',
            spo2: vital.spo2 ?? '--',
          },
        };
      });

      setRecords(mapped);
    } catch (err: any) {
      console.error('載入病例紀錄失敗:', err);
      setErrorMsg(err?.message || '讀取 Supabase 病例資料失敗');
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecordsFromSupabase();
  }, [loadRecordsFromSupabase, processedPatients]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((record) => {
      const completedDate = new Date(record.completedAt);
      if (Number.isNaN(completedDate.getTime())) return false;
      const recordDate = toDateInputValue(completedDate);
      if (recordDate < startDate || recordDate > endDate) return false;
      if (!q) return true;
      return (
        record.name.toLowerCase().includes(q) ||
        String(record.medicalRecordNo).toLowerCase().includes(q) ||
        record.complaint.toLowerCase().includes(q) ||
        record.disposition.toLowerCase().includes(q) ||
        record.decision.toLowerCase().includes(q)
      );
    });
  }, [records, searchQuery, startDate, endDate]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const pagedRecords = filteredRecords.slice((page - 1) * pageSize, page * pageSize);

  const selectedRecord = useMemo(
    () => filteredRecords.find((r) => r.id === selectedId) || null,
    [filteredRecords, selectedId]
  );

  const handleSelectRecord = (rec: RecordDetailItem) => {
    setSelectedId(rec.id);
  };

  const handleResize = (clientX: number) => {
    const bounds = layoutRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const availableWidth = bounds.width - 34;
    const nextWidth = ((clientX - bounds.left - 17) / availableWidth) * 100;
    setListWidth(Math.min(75, Math.max(25, nextWidth)));
  };

  return (
    <div
      style={{
        padding: '20px 24px',
        backgroundColor: isDarkMode ? '#0F172A' : '#F8FAFC',
        minHeight: '100%',
        fontFamily: 'sans-serif',
      }}
    >
      {/* 頁面標題與說明 */}
      <div style={{ marginBottom: '16px' }}>
        <h2
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 800,
            color: isDarkMode ? '#F8FAFC' : '#0F172A',
          }}
        >
          病例
        </h2>
        <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748B' }}>
          已完成急診處置的病患紀錄，點選任一列可查看完整處置內容。
        </p>
      </div>

      {/* 未點選病患：整寬表格；已點選病患：左右雙欄 */}
      <div
        ref={layoutRef}
        style={{
          display: 'grid',
          gridTemplateColumns: selectedRecord
            ? `minmax(0, ${listWidth}fr) 10px minmax(0, ${100 - listWidth}fr)`
            : 'minmax(0, 1fr)',
          gap: selectedRecord ? '12px' : '0',
          alignItems: 'start',
        }}
      >
        {/* 左側卡片：未選中時為完整橫向表格；選中後變為左側精簡清單 */}
        <div
          style={{
            minWidth: 0,
            backgroundColor: isDarkMode ? '#1E293B' : 'white',
            borderRadius: '12px',
            border: '1px solid #E2E8F0',
            padding: '14px',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px 12px',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                aria-label="前一天"
                onClick={() => {
                  setStartDate((date) => shiftDate(date, -1));
                  setEndDate((date) => shiftDate(date, -1));
                  setPage(1);
                }}
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '6px',
                  backgroundColor: 'white',
                  color: '#475569',
                  width: '30px',
                  height: '30px',
                  cursor: 'pointer',
                }}
              >
                ‹
              </button>
              <span
                aria-live="polite"
                style={{
                  minWidth: '128px',
                  textAlign: 'center',
                  fontSize: '13px',
                  fontWeight: 700,
                  color: isDarkMode ? '#F8FAFC' : '#1E293B',
                }}
              >
                {startDate === endDate
                  ? `${startDate === toDateInputValue(new Date()) ? '今天 · ' : ''}${formatDateLabel(startDate)}`
                  : `${formatDateLabel(startDate)} – ${formatDateLabel(endDate)}`}
              </span>
              <button
                type="button"
                aria-label="後一天"
                onClick={() => {
                  setStartDate((date) => shiftDate(date, 1));
                  setEndDate((date) => shiftDate(date, 1));
                  setPage(1);
                }}
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '6px',
                  backgroundColor: 'white',
                  color: '#475569',
                  width: '30px',
                  height: '30px',
                  cursor: 'pointer',
                }}
              >
                ›
              </button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: '#64748B' }}>
              起日
              <input
                aria-label="篩選起日"
                type="date"
                value={startDate}
                max={endDate}
                onChange={(event) => {
                  if (!event.target.value) return;
                  setStartDate(event.target.value);
                  setPage(1);
                }}
                style={{ padding: '6px 7px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: '#64748B' }}>
              迄日
              <input
                aria-label="篩選迄日"
                type="date"
                value={endDate}
                min={startDate}
                onChange={(event) => {
                  if (!event.target.value) return;
                  setEndDate(event.target.value);
                  setPage(1);
                }}
                style={{ padding: '6px 7px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
              />
            </label>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setSearchQuery(searchText.trim());
                setPage(1);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                flex: '1 1 220px',
                minWidth: 0,
                marginLeft: 'auto',
              }}
            >
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="搜尋姓名或病歷號"
                aria-label="搜尋姓名或病歷號"
                style={{
                  flex: 1,
                  minWidth: 0,
                  boxSizing: 'border-box',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
              <button
                type="submit"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  border: 'none',
                  borderRadius: '8px',
                  backgroundColor: '#2563EB',
                  color: 'white',
                  fontSize: '13px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                <Search size={14} />
                搜尋
              </button>
            </form>
          </div>

          {!selectedRecord ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr
                    style={{
                      textAlign: 'left',
                      color: '#64748B',
                      borderBottom: '1px solid #E2E8F0',
                      backgroundColor: '#F8FAFC',
                    }}
                  >
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>完成時間</th>
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>病歷號</th>
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>姓名</th>
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>性別 / 年齡</th>
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>檢傷級數</th>
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>急診去向</th>
                    <th style={{ padding: '11px 14px', fontWeight: 600 }}>醫師決策</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRecords.map((rec) => (
                    <tr
                      key={rec.id}
                      onClick={() => handleSelectRecord(rec)}
                      style={{
                        borderBottom: '1px solid #F1F5F9',
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease',
                      }}
                    >
                      <td style={{ padding: '14px', color: '#475569', whiteSpace: 'nowrap' }}>
                        {rec.completedTime}
                      </td>
                      <td
                        style={{
                          padding: '14px',
                          color: '#2563EB',
                          fontFamily: 'monospace',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {rec.medicalRecordNo}
                      </td>
                      <td style={{ padding: '14px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}>
                        {rec.name}
                      </td>
                      <td style={{ padding: '14px', color: '#475569', whiteSpace: 'nowrap' }}>
                        {rec.gender} / {rec.age}
                      </td>
                      <td style={{ padding: '14px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            backgroundColor: '#FACC15',
                            color: '#1E293B',
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 10px',
                            borderRadius: '999px',
                          }}
                        >
                          級數 {rec.triageLevel}
                        </span>
                      </td>
                      <td style={{ padding: '14px', color: '#334155', whiteSpace: 'nowrap' }}>
                        {rec.disposition.split('（')[0]}
                      </td>
                      <td style={{ padding: '14px', color: '#334155', whiteSpace: 'nowrap' }}>
                        {rec.decision}
                      </td>
                    </tr>
                  ))}

                  {!loading && pagedRecords.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ padding: '24px', textAlign: 'center', color: '#94A3B8' }}>
                        {errorMsg ? `載入失敗：${errorMsg}` : '查無符合條件的病歷紀錄'}
                      </td>
                    </tr>
                  )}

                  {loading && (
                    <tr>
                      <td colSpan={7} style={{ padding: '24px', textAlign: 'center', color: '#94A3B8' }}>
                        正在載入病歷紀錄...
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {pagedRecords.map((rec) => {
                const isSelected = selectedRecord.id === rec.id;
                return (
                  <div
                    key={rec.id}
                    onClick={() => handleSelectRecord(rec)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${isSelected ? '#BFDBFE' : 'transparent'}`,
                      backgroundColor: isSelected ? '#EFF6FF' : 'white',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0 }}>
                      <span
                        style={{
                          backgroundColor: '#FACC15',
                          color: '#1E293B',
                          fontSize: '11px',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '5px',
                          flexShrink: 0,
                          marginTop: '2px',
                        }}
                      >
                        {rec.triageLevel}級
                      </span>

                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
                            {rec.name}
                          </span>
                          <span style={{ fontSize: '11px', color: '#64748B' }}>
                            {rec.gender} / {rec.age}
                          </span>
                          <span style={{ fontSize: '11px', color: '#2563EB', fontFamily: 'monospace' }}>
                            {rec.medicalRecordNo}
                          </span>
                        </div>

                        <div
                          style={{
                            fontSize: '11px',
                            color: '#64748B',
                            marginTop: '3px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {rec.decision} · {rec.disposition.split('（')[0]}
                        </div>
                      </div>
                    </div>

                    <span style={{ fontSize: '11px', color: '#94A3B8', whiteSpace: 'nowrap' }}>
                      {formatShortListDate(rec.completedTime)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* 底部筆數與分頁 */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: '14px',
              paddingTop: '10px',
              borderTop: '1px solid #F1F5F9',
              fontSize: '11px',
              color: '#94A3B8',
            }}
          >
            <span>
              共 {filteredRecords.length} 筆，第 {page}/{totalPages} 頁
            </span>

            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{
                  padding: '3px 8px',
                  borderRadius: '5px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: 'white',
                  color: page <= 1 ? '#CBD5E1' : '#475569',
                  cursor: page <= 1 ? 'not-allowed' : 'pointer',
                }}
              >
                上一頁
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{
                  padding: '3px 8px',
                  borderRadius: '5px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: 'white',
                  color: page >= totalPages ? '#CBD5E1' : '#475569',
                  cursor: page >= totalPages ? 'not-allowed' : 'pointer',
                }}
              >
                下一頁
              </button>
            </div>
          </div>
        </div>

        {selectedRecord && (
          <div
            role="separator"
            aria-label="調整病例清單與詳細內容寬度"
            aria-orientation="vertical"
            aria-valuemin={25}
            aria-valuemax={75}
            aria-valuenow={Math.round(listWidth)}
            title="拖曳調整左右欄寬度"
            tabIndex={0}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setIsResizing(true);
            }}
            onPointerMove={(event) => {
              if (isResizing) handleResize(event.clientX);
            }}
            onPointerUp={() => setIsResizing(false)}
            onPointerCancel={() => setIsResizing(false)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                setListWidth((width) => Math.max(25, width - 2));
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                setListWidth((width) => Math.min(75, width + 2));
              }
            }}
            style={{
              alignSelf: 'stretch',
              minHeight: '100%',
              display: 'flex',
              justifyContent: 'center',
              cursor: 'col-resize',
              touchAction: 'none',
              userSelect: 'none',
            }}
          >
            <div
              style={{
                width: '4px',
                alignSelf: 'stretch',
                minHeight: '48px',
                borderRadius: '999px',
                backgroundColor: isResizing ? '#2563EB' : '#CBD5E1',
              }}
            />
          </div>
        )}

        {/* 右欄：點選病患後才出現的處置紀錄詳情 */}
        {selectedRecord && (
          <div
            style={{
              minWidth: 0,
              backgroundColor: isDarkMode ? '#1E293B' : 'white',
              borderRadius: '12px',
              border: '1px solid #E2E8F0',
              padding: '22px 26px',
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
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                處置紀錄詳情
              </h3>

              <button
                type="button"
                onClick={() => setSelectedId(null)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: 'white',
                  color: '#475569',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                ✕ 關閉
              </button>
            </div>

            <div
              style={{
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                borderRadius: '8px',
                padding: '12px 16px',
                marginBottom: '18px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#D97706', fontWeight: 700 }}>檢傷級數</div>
              <div style={{ fontSize: '18px', fontWeight: 900, color: '#D97706', marginTop: '2px' }}>
                第 {selectedRecord.triageLevel} 級
              </div>
              <div style={{ fontSize: '12px', color: '#B45309', fontWeight: 700, marginTop: '4px' }}>
                姓名：{selectedRecord.name}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '14px 24px',
                paddingBottom: '16px',
                borderBottom: '1px solid #F1F5F9',
                marginBottom: '16px',
                fontSize: '13px',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '3px' }}>病歷號</div>
                <div style={{ fontWeight: 700, color: '#0F172A', fontFamily: 'monospace' }}>
                  {selectedRecord.medicalRecordNo}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '3px' }}>性別 / 年齡</div>
                <div style={{ fontWeight: 700, color: '#0F172A' }}>
                  {selectedRecord.gender} / {selectedRecord.age}Y
                </div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '3px' }}>到診時間</div>
                <div style={{ fontWeight: 700, color: '#0F172A' }}>{selectedRecord.arrivalTime}</div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '3px' }}>完成時間</div>
                <div style={{ fontWeight: 700, color: '#0F172A' }}>{selectedRecord.completedTime}</div>
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>病患主訴</div>
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  fontSize: '13px',
                  color: '#1E293B',
                }}
              >
                {selectedRecord.complaint}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>生命徵象</div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '8px',
                }}
              >
                {[
                  { label: 'T', value: selectedRecord.vitals.t, color: '#D97706' },
                  { label: 'HR', value: selectedRecord.vitals.hr, color: '#059669' },
                  { label: 'RR', value: selectedRecord.vitals.rr, color: '#059669' },
                  { label: 'SBP', value: selectedRecord.vitals.sbp, color: '#059669' },
                  { label: 'DBP', value: selectedRecord.vitals.dbp, color: '#059669' },
                  { label: 'SpO2', value: `${selectedRecord.vitals.spo2}%`, color: '#059669' },
                ].map((v) => (
                  <div
                    key={v.label}
                    style={{
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span style={{ color: '#94A3B8', fontWeight: 600 }}>{v.label}:</span>
                    <span style={{ color: v.color, fontWeight: 800 }}>{v.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>
                預後去向預測
              </div>
              <div
                style={{
                  backgroundColor: '#ECFDF5',
                  border: '1px solid #A7F3D0',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#059669',
                }}
              >
                {selectedRecord.aiDispositionLabel}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '6px' }}>
                已執行處置項目 ({selectedRecord.treatments.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {selectedRecord.treatments.length > 0 ? (
                  selectedRecord.treatments.map((t, idx) => (
                    <div
                      key={`${t.title}-${idx}`}
                      style={{
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        padding: '10px 12px',
                        fontSize: '13px',
                        color: '#1E293B',
                      }}
                    >
                      <span style={{ color: '#64748B', fontWeight: 600 }}>{t.category}：</span>
                      <span>{t.title}</span>
                    </div>
                  ))
                ) : (
                  <div
                    style={{
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '10px 12px',
                      fontSize: '12px',
                      color: '#94A3B8',
                    }}
                  >
                    無勾選處置項目
                  </div>
                )}
              </div>
            </div>

            <div
              style={{
                backgroundColor: '#F8FAFC',
                border: '1px solid #E2E8F0',
                borderRadius: '8px',
                padding: '12px 14px',
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '4px' }}>醫師決策</div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#2563EB' }}>
                  {selectedRecord.decision}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '4px' }}>急診去向</div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>
                  {selectedRecord.disposition}
                </div>
              </div>
            </div>

            <div style={{ fontSize: '12px', color: '#64748B' }}>
              處理醫師：{selectedRecord.doctorName}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}