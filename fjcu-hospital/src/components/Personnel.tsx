import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Search, Filter, UserPlus, Phone, Stethoscope, X } from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

interface StaffMember {
  user_id?: number;
  id: string; // 對應 employee_no
  name: string;
  role: string; // 顯示用職稱
  role_type: string; // 對應 public.users.role_type
  default_view: string; // 對應 public.users.default_view
  password_hash?: string;
  status: string;
  department: string;
  phone: string;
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

function mapRoleTypeToTitle(roleType?: string): string {
  if (!roleType) return '急診主治醫師';
  const normalized = roleType.toLowerCase();
  if (normalized.includes('admin')) return '急診主治醫師';
  if (normalized.includes('resident')) return '急診住院醫師';
  if (normalized.includes('chief')) return '急診總醫師';
  return '急診主治醫師';
}

function mapTitleToRoleType(title: string): string {
  if (title === '急診主治醫師') return 'admin_physician';
  return 'physician';
}

export default function Personnel() {
  const currentUser = getCurrentUser();
  const currentRoleType = (currentUser?.role_type || '').toLowerCase();
  const canManageStaff =
    currentRoleType === 'admin' || currentRoleType === 'system_admin';

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // 搜尋與篩選狀態
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('全部');

  // 行內編輯狀態
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRowData, setEditRowData] = useState<StaffMember | null>(null);

  // 新增專用的 Modal 狀態
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addFormData, setAddFormData] = useState({
    employee_no: '',
    name: '',
    password_hash: 'pw123',
    role: '急診主治醫師',
    status: '值班中',
    department: '急診醫學部',
    phone: 'ext. 8101',
  });

  // 從 Supabase public.users 讀取人員資料
  const fetchStaffFromSupabase = async () => {
    setLoading(true);
    setErrorMsg('');

    try {
      const { data, error } = await supabase
        .from('users')
        .select('user_id, employee_no, name, password_hash, role_type, default_view')
        .order('user_id', { ascending: true });

      if (error) throw error;

      const mapped: StaffMember[] = (data || []).map((row: any, idx: number) => ({
        user_id: row.user_id,
        id: row.employee_no || `DR${1001 + idx}`,
        name: row.name || '未命名醫師',
        role:
          String(row.name || '').includes('主治')
            ? '急診主治醫師'
            : mapRoleTypeToTitle(row.role_type),
        role_type: row.role_type || 'physician',
        default_view: row.default_view || 'clinical',
        password_hash: row.password_hash,
        status: '值班中',
        department: '急診醫學部',
        phone: `ext. ${8101 + idx}`,
      }));

      setStaffList(mapped);
      setLoading(false);
    } catch (err: any) {
      console.error('讀取醫師名單失敗:', err);
      setErrorMsg(err?.message || '讀取 Supabase users 資料失敗');
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaffFromSupabase();
  }, []);

  // --- 邏輯處理區 ---

  const handleOpenAdd = () => {
    if (!canManageStaff) {
      alert('僅管理員可新增醫師帳號');
      return;
    }
    setAddFormData({
      employee_no: `DR${Math.floor(1000 + Math.random() * 9000)}`,
      name: '',
      password_hash: 'pw123',
      role: '急診主治醫師',
      status: '值班中',
      department: '急診醫學部',
      phone: 'ext. 8109',
    });
    setIsAddModalOpen(true);
  };

  const handleSaveAdd = async () => {
    if (!canManageStaff) {
      alert('僅管理員可新增醫師帳號');
      return;
    }
    if (!addFormData.name.trim()) {
      alert('請填寫醫師姓名！');
      return;
    }

    const cleanEmployeeNo = addFormData.employee_no.trim().toUpperCase();
    const roleType = mapTitleToRoleType(addFormData.role);
    const defaultView = roleType === 'admin_physician' ? 'control' : 'clinical';

    try {
      const { data, error } = await supabase
        .from('users')
        .insert({
          employee_no: cleanEmployeeNo,
          name: addFormData.name.trim(),
          password_hash: addFormData.password_hash.trim() || 'pw123',
          role_type: roleType,
          default_view: defaultView,
        })
        .select('user_id, employee_no, name, password_hash, role_type, default_view')
        .single();

      if (error) {
        alert(`新增失敗：${error.message}`);
        return;
      }

      const newMember: StaffMember = {
        user_id: data.user_id,
        id: data.employee_no,
        name: data.name,
        role: addFormData.role,
        role_type: data.role_type,
        default_view: data.default_view,
        password_hash: data.password_hash,
        status: addFormData.status,
        department: addFormData.department,
        phone: addFormData.phone,
      };

      setStaffList((prev) => [...prev, newMember]);
      setIsAddModalOpen(false);
    } catch (err: any) {
      alert(`新增發生例外：${err?.message || '未知錯誤'}`);
    }
  };

  const handleStartEdit = (staff: StaffMember) => {
    if (!canManageStaff) {
      alert('僅管理員可編輯醫師資料');
      return;
    }
    setEditingId(staff.id);
    setEditRowData({ ...staff });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditRowData(null);
  };

  const handleSaveEdit = async () => {
    if (!canManageStaff) {
      alert('僅管理員可編輯醫師資料');
      return;
    }
    if (!editRowData || !editRowData.name.trim()) {
      alert('請填寫醫師姓名！');
      return;
    }

    const updatedRoleType = mapTitleToRoleType(editRowData.role);
    const updatedDefaultView =
      updatedRoleType === 'admin_physician' ? 'control' : 'clinical';

    try {
      let query = supabase.from('users').update({
        name: editRowData.name.trim(),
        role_type: updatedRoleType,
        default_view: updatedDefaultView,
      });

      if (editRowData.user_id !== undefined) {
        query = query.eq('user_id', editRowData.user_id);
      } else {
        query = query.eq('employee_no', editRowData.id);
      }

      const { error } = await query;
      if (error) {
        alert(`更新失敗：${error.message}`);
        return;
      }

      setStaffList((prev) =>
        prev.map((staff) =>
          staff.id === editingId
            ? {
                ...editRowData,
                role_type: updatedRoleType,
                default_view: updatedDefaultView,
              }
            : staff
        )
      );
      setEditingId(null);
      setEditRowData(null);
    } catch (err: any) {
      alert(`更新發生例外：${err?.message || '未知錯誤'}`);
    }
  };

  const handleDelete = async (staff: StaffMember) => {
    if (!canManageStaff) {
      alert('僅管理員可刪除醫師帳號');
      return;
    }
    if (!window.confirm(`確定要刪除「${staff.name}」嗎？這個動作會同步從資料庫移除。`)) {
      return;
    }

    try {
      let query = supabase.from('users').delete();
      if (staff.user_id !== undefined) {
        query = query.eq('user_id', staff.user_id);
      } else {
        query = query.eq('employee_no', staff.id);
      }

      const { error } = await query;
      if (error) {
        alert(`刪除失敗：${error.message}`);
        return;
      }

      setStaffList((prev) => prev.filter((item) => item.id !== staff.id));
    } catch (err: any) {
      alert(`刪除發生例外：${err?.message || '未知錯誤'}`);
    }
  };

  const displayedStaff = staffList.filter((staff) => {
    const matchSearch =
      staff.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      staff.id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchFilter = filterStatus === '全部' || staff.status === filterStatus;
    return matchSearch && matchFilter;
  });

  const getStatusStyle = (status: string) => {
    switch (status) {
      case '值班中':
        return { bg: '#DCFCE7', text: '#16A34A', border: '#BBF7D0' };
      case '會議中':
        return { bg: '#FEF9C3', text: '#CA8A04', border: '#FEF08A' };
      case '下班':
      default:
        return { bg: '#F1F5F9', text: '#64748B', border: '#E2E8F0' };
    }
  };

  return (
    <div style={{ padding: '24px', height: '100%', boxSizing: 'border-box', position: 'relative' }}>
      {/* 頂部標題與操作區 */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '24px',
        }}
      >
        <div>
          <h2 style={{ margin: '0 0 8px 0', color: '#1E293B', fontSize: '24px' }}>醫師管理系統</h2>
        </div>

        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'white',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
            }}
          >
            <Search size={18} color="#94A3B8" style={{ marginRight: '8px' }} />
            <input
              type="text"
              placeholder="搜尋姓名或編號..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ border: 'none', outline: 'none', fontSize: '14px', width: '180px' }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'white',
              padding: '0 12px',
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
            }}
          >
            <Filter size={18} color="#475569" style={{ marginRight: '8px' }} />
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              style={{
                border: 'none',
                outline: 'none',
                backgroundColor: 'transparent',
                padding: '8px 0',
                color: '#475569',
                fontWeight: '500',
                cursor: 'pointer',
                fontSize: '14px',
              }}
            >
              <option value="全部">全部狀態</option>
              <option value="值班中">值班中</option>
              <option value="會議中">會議中</option>
              <option value="下班">下班</option>
            </select>
          </div>

          {canManageStaff ? (
            <button
              type="button"
              onClick={handleOpenAdd}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                backgroundColor: '#2563EB',
                border: 'none',
                padding: '10px 20px',
                borderRadius: '8px',
                cursor: 'pointer',
                color: 'white',
                fontWeight: 'bold',
                fontSize: '15px',
              }}
            >
              <UserPlus size={20} strokeWidth={2.5} /> 新增醫師帳號
            </button>
          ) : (
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '10px 14px',
                borderRadius: '8px',
                backgroundColor: '#F1F5F9',
                color: '#64748B',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              僅供檢視
            </span>
          )}
        </div>
      </div>

      {/* 內容區塊：人員資料表 */}
      <div
        style={{
          backgroundColor: 'white',
          borderRadius: '12px',
          boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
          overflow: 'hidden',
        }}
      >
        {loading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: '#64748B' }}>
            正在從 Supabase 讀取人員資料...
          </div>
        ) : errorMsg ? (
          <div style={{ padding: '32px', textAlign: 'center', color: '#DC2626', fontWeight: 600 }}>
            讀取失敗：{errorMsg}
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '10%' }}>
                  醫師編號
                </th>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '15%' }}>
                  姓名
                </th>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '15%' }}>
                  職稱
                </th>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '15%' }}>
                  部門
                </th>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '15%' }}>
                  聯絡分機
                </th>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '10%' }}>
                  當前狀態
                </th>
                <th style={{ padding: '16px 24px', color: '#64748B', fontSize: '14px', fontWeight: '600', width: '15%' }}>
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {displayedStaff.length > 0 ? (
                displayedStaff.map((staff) => {
                  const isEditing =
                    canManageStaff && editingId === staff.id && editRowData !== null;
                  const currentStatus = isEditing ? editRowData.status : staff.status;
                  const statusStyle = getStatusStyle(currentStatus);

                  return (
                    <tr
                      key={staff.id}
                      style={{
                        borderBottom: '1px solid #F1F5F9',
                        backgroundColor: isEditing ? '#F8FAFC' : 'white',
                      }}
                    >
                      <td style={{ padding: '16px 24px', color: '#475569', fontSize: '14px', fontWeight: '500' }}>
                        {staff.id}
                      </td>

                      <td style={{ padding: '16px 24px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div
                            style={{
                              width: '32px',
                              height: '32px',
                              backgroundColor: '#EFF6FF',
                              color: '#3B82F6',
                              borderRadius: '50%',
                              display: 'flex',
                              justifyContent: 'center',
                              alignItems: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Stethoscope size={16} />
                          </div>
                          {isEditing ? (
                            <input
                              type="text"
                              value={editRowData.name}
                              onChange={(e) => setEditRowData({ ...editRowData, name: e.target.value })}
                              style={{
                                padding: '6px 8px',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                width: '100%',
                                fontSize: '14px',
                              }}
                            />
                          ) : (
                            <span style={{ fontWeight: '600', color: '#1E293B' }}>{staff.name}</span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: '16px 24px' }}>
                        {isEditing ? (
                          <select
                            value={editRowData.role}
                            onChange={(e) => setEditRowData({ ...editRowData, role: e.target.value })}
                            style={{
                              padding: '6px',
                              borderRadius: '6px',
                              border: '1px solid #CBD5E1',
                              fontSize: '13px',
                              width: '100%',
                            }}
                          >
                            <option value="急診主治醫師">急診主治醫師</option>
                            <option value="急診住院醫師">急診住院醫師</option>
                            <option value="急診總醫師">急診總醫師</option>
                          </select>
                        ) : (
                          <span style={{ color: '#1E293B', fontSize: '14px', fontWeight: '500' }}>
                            {staff.role}
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '16px 24px' }}>
                        {isEditing ? (
                          <input
                            type="text"
                            value={editRowData.department}
                            onChange={(e) =>
                              setEditRowData({ ...editRowData, department: e.target.value })
                            }
                            style={{
                              padding: '6px 8px',
                              borderRadius: '6px',
                              border: '1px solid #CBD5E1',
                              width: '100%',
                              fontSize: '13px',
                            }}
                          />
                        ) : (
                          <span style={{ color: '#64748B', fontSize: '14px' }}>{staff.department}</span>
                        )}
                      </td>

                      <td style={{ padding: '16px 24px' }}>
                        {isEditing ? (
                          <input
                            type="text"
                            value={editRowData.phone}
                            onChange={(e) => setEditRowData({ ...editRowData, phone: e.target.value })}
                            style={{
                              padding: '6px 8px',
                              borderRadius: '6px',
                              border: '1px solid #CBD5E1',
                              width: '100%',
                              fontSize: '14px',
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              color: '#64748B',
                              fontSize: '14px',
                            }}
                          >
                            <Phone size={14} />
                            {staff.phone}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '16px 24px' }}>
                        {isEditing ? (
                          <select
                            value={editRowData.status}
                            onChange={(e) => setEditRowData({ ...editRowData, status: e.target.value })}
                            style={{
                              padding: '6px',
                              borderRadius: '6px',
                              border: '1px solid #CBD5E1',
                              fontSize: '13px',
                            }}
                          >
                            <option value="值班中">值班中</option>
                            <option value="會議中">會議中</option>
                            <option value="下班">下班</option>
                          </select>
                        ) : (
                          <span
                            style={{
                              padding: '4px 12px',
                              borderRadius: '6px',
                              backgroundColor: statusStyle.bg,
                              color: statusStyle.text,
                              border: `1px solid ${statusStyle.border}`,
                              fontSize: '13px',
                              fontWeight: '600',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {staff.status}
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '16px 24px' }}>
                        {!canManageStaff ? (
                          <span style={{ color: '#94A3B8', fontSize: '13px' }}>僅供檢視</span>
                        ) : (
                          <div style={{ display: 'flex', gap: '16px' }}>
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={handleSaveEdit}
                                  style={{
                                    backgroundColor: 'transparent',
                                    border: 'none',
                                    color: '#16A34A',
                                    fontWeight: '600',
                                    cursor: 'pointer',
                                    fontSize: '14px',
                                    padding: 0,
                                  }}
                                >
                                  儲存
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelEdit}
                                  style={{
                                    backgroundColor: 'transparent',
                                    border: 'none',
                                    color: '#64748B',
                                    fontWeight: '600',
                                    cursor: 'pointer',
                                    fontSize: '14px',
                                    padding: 0,
                                  }}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(staff)}
                                  style={{
                                    backgroundColor: 'transparent',
                                    border: 'none',
                                    color: '#3B82F6',
                                    fontWeight: '600',
                                    cursor: 'pointer',
                                    fontSize: '14px',
                                    padding: 0,
                                  }}
                                >
                                  編輯
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(staff)}
                                  style={{
                                    backgroundColor: 'transparent',
                                    border: 'none',
                                    color: '#EF4444',
                                    fontWeight: '600',
                                    cursor: 'pointer',
                                    fontSize: '14px',
                                    padding: 0,
                                  }}
                                >
                                  刪除
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>
                    沒有找到符合條件的醫師資料
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* 新增專用的彈出式表單 */}
      {canManageStaff && isAddModalOpen && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              backgroundColor: 'white',
              borderRadius: '12px',
              width: '400px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '20px',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '18px', color: '#1E293B' }}>新增醫師</h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  醫師編號（登入帳號）
                </label>
                <input
                  type="text"
                  value={addFormData.employee_no}
                  onChange={(e) => setAddFormData({ ...addFormData, employee_no: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  醫師姓名
                </label>
                <input
                  type="text"
                  value={addFormData.name}
                  onChange={(e) => setAddFormData({ ...addFormData, name: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  初始密碼
                </label>
                <input
                  type="text"
                  value={addFormData.password_hash}
                  onChange={(e) =>
                    setAddFormData({ ...addFormData, password_hash: e.target.value })
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  職稱
                </label>
                <select
                  value={addFormData.role}
                  onChange={(e) => setAddFormData({ ...addFormData, role: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="急診主治醫師">急診主治醫師</option>
                  <option value="急診住院醫師">急診住院醫師</option>
                  <option value="急診總醫師">急診總醫師</option>
                </select>
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  部門
                </label>
                <input
                  type="text"
                  value={addFormData.department}
                  onChange={(e) => setAddFormData({ ...addFormData, department: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  聯絡分機
                </label>
                <input
                  type="text"
                  value={addFormData.phone}
                  onChange={(e) => setAddFormData({ ...addFormData, phone: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    marginBottom: '8px',
                    fontSize: '14px',
                    color: '#475569',
                    fontWeight: '500',
                  }}
                >
                  當前狀態
                </label>
                <select
                  value={addFormData.status}
                  onChange={(e) => setAddFormData({ ...addFormData, status: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="值班中">值班中</option>
                  <option value="會議中">會議中</option>
                  <option value="下班">下班</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                style={{
                  padding: '10px 16px',
                  borderRadius: '6px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: 'white',
                  color: '#475569',
                  cursor: 'pointer',
                  fontWeight: '500',
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveAdd}
                style={{
                  padding: '10px 16px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#3B82F6',
                  color: 'white',
                  cursor: 'pointer',
                  fontWeight: '500',
                }}
              >
                確認新增
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}