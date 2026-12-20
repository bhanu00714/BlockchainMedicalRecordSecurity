import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  Brain,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  Filter,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  Link2,
  Link2Off,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Upload,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  RECORD_TYPES,
  appendRecordBlock,
  computeRiskPrediction,
  createSeedState,
  formatDate,
  getInitials,
  getSavedSession,
  loadOrSeedState,
  runClinicalMLAnalysis,
  saveState,
  setSavedSession,
  sha256BufferHex,
  sha256Hex,
  shortHash,
  verifyBlockchain,
} from './engine.js';

const CHART_COLORS = ['#0d6eaa', '#0d9468', '#0284c7', '#14b8a6', '#f59e0b', '#6366f1'];

const EMPTY_RECORD_FORM = {
  patientId: '',
  type: 'Lab Report',
  title: '',
  date: new Date().toISOString().slice(0, 10),
  doctorName: '',
  diagnosis: '',
  severity: 'Low',
  summary: '',
  medications: '',
  systolicBP: 120,
  diastolicBP: 80,
  heartRate: 72,
  glucose: 95,
  spo2: 98,
  bmi: 23.0,
  attachment: null,
};

function severityBadge(sev) {
  if (sev === 'High' || sev === 'Elevated') return 'red';
  if (sev === 'Moderate') return 'amber';
  return 'green';
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [state, setState] = useState(null);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Filters & search
  const [recordSearch, setRecordSearch] = useState('');
  const [recordTypeFilter, setRecordTypeFilter] = useState('All');
  const [recordStatusFilter, setRecordStatusFilter] = useState('All');
  const [patientFilterId, setPatientFilterId] = useState('All');

  // Modals
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [recordModal, setRecordModal] = useState({ open: false, mode: 'create', targetId: null });
  const [recordForm, setRecordForm] = useState(EMPTY_RECORD_FORM);
  const [formError, setFormError] = useState('');

  // ML interactive states
  const [selectedMlPatientId, setSelectedMlPatientId] = useState('');
  const [predictor, setPredictor] = useState({
    age: 46,
    systolicBP: 136,
    heartRate: 78,
    glucose: 124,
    spo2: 97,
    bmi: 26.5,
  });

  // Blockchain verifier tool state
  const [hashInput, setHashInput] = useState('');
  const [hashResult, setHashResult] = useState(null);

  const pushToast = (message, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3400);
  };

  // Initial load from localStorage
  useEffect(() => {
    (async () => {
      const loaded = await loadOrSeedState();
      setState(loaded);
      const saved = getSavedSession();
      if (saved?.userId && loaded.users.some((u) => u.id === saved.userId)) {
        setCurrentUserId(saved.userId);
      }
      const res = await verifyBlockchain(loaded.blockchain, loaded.records);
      setVerification(res);
    })();
  }, []);

  // Persist changes to localStorage & auto-verify blockchain
  const commitState = async (nextState, runVerify = true) => {
    setState(nextState);
    saveState(nextState);
    if (runVerify) {
      const res = await verifyBlockchain(nextState.blockchain, nextState.records);
      setVerification(res);
    }
  };

  const currentUser = useMemo(() => {
    if (!state || !currentUserId) return null;
    return state.users.find((u) => u.id === currentUserId) || null;
  }, [state, currentUserId]);

  const hospitals = useMemo(() => state?.users.filter((u) => u.role === 'hospital') || [], [state]);
  const patients = useMemo(() => state?.users.filter((u) => u.role === 'patient') || [], [state]);
  const hospitalMap = useMemo(() => Object.fromEntries(hospitals.map((h) => [h.id, h])), [hospitals]);
  const patientMap = useMemo(() => Object.fromEntries(patients.map((p) => [p.id, p])), [patients]);

  // Permissions lookup helper
  const getPermission = (patientId, hospitalId) => {
    if (!state) return null;
    return state.permissions.find((p) => p.patientId === patientId && p.hospitalId === hospitalId && p.status === 'authorized') || null;
  };

  // Role-scoped accessible records & patients
  const accessiblePatientIds = useMemo(() => {
    if (!currentUser || !state) return new Set();
    if (currentUser.role === 'patient') return new Set([currentUser.id]);
    return new Set(
      state.permissions
        .filter((p) => p.hospitalId === currentUser.id && p.status === 'authorized')
        .map((p) => p.patientId)
    );
  }, [currentUser, state]);

  const accessiblePatients = useMemo(
    () => patients.filter((p) => accessiblePatientIds.has(p.id)),
    [patients, accessiblePatientIds]
  );

  const accessibleRecords = useMemo(() => {
    if (!state || !currentUser) return [];
    return state.records
      .filter((r) => accessiblePatientIds.has(r.patientId))
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [state, currentUser, accessiblePatientIds]);

  const mlPatients = useMemo(() => {
    if (!currentUser) return [];
    return currentUser.role === 'patient' ? [currentUser] : accessiblePatients.length ? accessiblePatients : [];
  }, [currentUser, accessiblePatients]);

  const mlAnalysis = useMemo(() => {
    if (!state) return null;
    return runClinicalMLAnalysis(mlPatients, accessibleRecords);
  }, [state, mlPatients, accessibleRecords]);

  useEffect(() => {
    if (mlPatients.length > 0 && !mlPatients.some((p) => p.id === selectedMlPatientId)) {
      setSelectedMlPatientId(mlPatients[0].id);
    }
  }, [mlPatients, selectedMlPatientId]);

  const livePrediction = useMemo(() => computeRiskPrediction(predictor), [predictor]);

  const handleLogin = (email, password) => {
    const normalized = email.trim().toLowerCase();
    const user = state.users.find((u) => u.email.toLowerCase() === normalized && u.password === password);
    if (!user) return { ok: false, error: 'Invalid email or password. Try a quick demo account below.' };
    setCurrentUserId(user.id);
    setSavedSession(user.id);
    setActiveTab('dashboard');
    setPatientFilterId('All');
    pushToast(`Welcome back, ${user.name}!`, 'info');
    return { ok: true };
  };

  const handleRegister = (payload) => {
    const email = payload.email.trim().toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email)) {
      return { ok: false, error: 'An account with this email already exists.' };
    }
    const prefix = payload.role === 'hospital' ? 'HSP' : 'PAT';
    const existingCount = state.users.filter((u) => u.role === payload.role).length;
    const id = `${prefix}-${payload.role === 'hospital' ? 101 + existingCount : 1001 + existingCount}`;

    const newUser =
      payload.role === 'hospital'
        ? {
            id,
            role: 'hospital',
            name: payload.name.trim(),
            email,
            password: payload.password,
            specialty: payload.specialty.trim() || 'General Medicine',
            licenseNo: payload.licenseNo.trim() || `MED-REG-${Math.floor(10000 + Math.random() * 89999)}`,
            city: payload.city.trim() || 'India',
            phone: payload.phone.trim() || '—',
            createdAt: new Date().toISOString().slice(0, 10),
          }
        : {
            id,
            role: 'patient',
            name: payload.name.trim(),
            email,
            password: payload.password,
            age: Number(payload.age) || 30,
            gender: payload.gender || 'Other',
            bloodGroup: payload.bloodGroup || 'O+',
            phone: payload.phone.trim() || '—',
            allergies: payload.allergies.trim() || 'None known',
            createdAt: new Date().toISOString().slice(0, 10),
          };

    const next = { ...state, users: [...state.users, newUser] };
    commitState(next, false);
    setCurrentUserId(newUser.id);
    setSavedSession(newUser.id);
    setActiveTab('dashboard');
    pushToast(`Account created! Your ID is ${newUser.id}.`, 'success');
    return { ok: true };
  };

  const handleLogout = () => {
    setCurrentUserId(null);
    setSavedSession(null);
    setSidebarOpen(false);
    setSelectedRecord(null);
    setRecordModal({ open: false, mode: 'create', targetId: null });
    pushToast('Signed out safely.', 'info');
  };

  const openCreateRecord = (preselectPatientId = '') => {
    const writablePatients = accessiblePatients.filter((p) => getPermission(p.id, currentUser.id)?.scope === 'read_write');
    if (writablePatients.length === 0) {
      pushToast('No patients have granted you Read & Update access yet.', 'error');
      return;
    }
    const targetPid = preselectPatientId && writablePatients.some((p) => p.id === preselectPatientId)
      ? preselectPatientId
      : writablePatients[0].id;
    setFormError('');
    setRecordForm({
      ...EMPTY_RECORD_FORM,
      patientId: targetPid,
      date: new Date().toISOString().slice(0, 10),
      doctorName: 'Dr. ' + currentUser.name.split(' ')[0] + ' Specialist',
    });
    setRecordModal({ open: true, mode: 'create', targetId: null });
  };

  const openEditRecord = (rec) => {
    const perm = getPermission(rec.patientId, currentUser.id);
    if (currentUser.role !== 'hospital' || perm?.scope !== 'read_write') {
      pushToast('Read & Update authorization from this patient is required to amend records.', 'error');
      return;
    }
    setFormError('');
    setRecordForm({
      patientId: rec.patientId,
      type: rec.type,
      title: rec.title,
      date: rec.date,
      doctorName: rec.doctorName,
      diagnosis: rec.diagnosis,
      severity: rec.severity,
      summary: rec.summary,
      medications: rec.medications || '',
      systolicBP: rec.vitals?.systolicBP ?? 120,
      diastolicBP: rec.vitals?.diastolicBP ?? 80,
      heartRate: rec.vitals?.heartRate ?? 72,
      glucose: rec.vitals?.glucose ?? 95,
      spo2: rec.vitals?.spo2 ?? 98,
      bmi: rec.vitals?.bmi ?? 23.0,
      attachment: rec.attachment || null,
    });
    setRecordModal({ open: true, mode: 'edit', targetId: rec.id });
    setSelectedRecord(null);
  };

  const handleAttachmentSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const sha256 = await sha256BufferHex(buf);
    setRecordForm((prev) => ({
      ...prev,
      attachment: {
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        sha256,
      },
    }));
    pushToast(`File hashed with SHA-256: ${file.name}`, 'info');
  };

  const handleSaveRecord = async (e) => {
    e.preventDefault();
    if (!recordForm.title.trim() || !recordForm.diagnosis.trim() || !recordForm.summary.trim()) {
      setFormError('Please fill in Title, Diagnosis, and Clinical Summary.');
      return;
    }
    const vitals = {
      systolicBP: Number(recordForm.systolicBP) || 0,
      diastolicBP: Number(recordForm.diastolicBP) || 0,
      heartRate: Number(recordForm.heartRate) || 0,
      glucose: Number(recordForm.glucose) || 0,
      spo2: Number(recordForm.spo2) || 0,
      bmi: Number(recordForm.bmi) || 0,
    };

    if (recordModal.mode === 'create') {
      const nextNum = 2001 + state.records.length + Math.floor(Math.random() * 5);
      const id = `REC-${Math.max(nextNum, ...state.records.map((r) => Number(r.id.split('-')[1]) + 1))}`;
      const newRecord = {
        id,
        patientId: recordForm.patientId,
        hospitalId: currentUser.id,
        doctorName: recordForm.doctorName.trim() || 'Attending Physician',
        type: recordForm.type,
        title: recordForm.title.trim(),
        date: recordForm.date,
        diagnosis: recordForm.diagnosis.trim(),
        severity: recordForm.severity,
        summary: recordForm.summary.trim(),
        medications: recordForm.medications.trim(),
        vitals,
        attachment: recordForm.attachment,
        version: 1,
        updatedAt: new Date().toISOString(),
        history: [],
      };
      const block = await appendRecordBlock({
        blockchain: state.blockchain,
        record: newRecord,
        action: 'CREATE',
        actorId: currentUser.id,
        actorName: currentUser.name,
      });
      newRecord.blockIndex = block.index;
      newRecord.blockHash = block.hash;
      const nextState = {
        ...state,
        records: [...state.records, newRecord],
        blockchain: [...state.blockchain, block],
      };
      await commitState(nextState);
      setRecordModal({ open: false, mode: 'create', targetId: null });
      pushToast(`Record ${newRecord.id} anchored to Block #${block.index}.`, 'success');
    } else {
      const existing = state.records.find((r) => r.id === recordModal.targetId);
      if (!existing) return;
      const historyEntry = {
        version: existing.version,
        title: existing.title,
        diagnosis: existing.diagnosis,
        severity: existing.severity,
        updatedAt: existing.updatedAt,
        blockIndex: existing.blockIndex,
        blockHash: existing.blockHash,
      };
      const updatedRecord = {
        ...existing,
        type: recordForm.type,
        title: recordForm.title.trim(),
        date: recordForm.date,
        doctorName: recordForm.doctorName.trim() || existing.doctorName,
        diagnosis: recordForm.diagnosis.trim(),
        severity: recordForm.severity,
        summary: recordForm.summary.trim(),
        medications: recordForm.medications.trim(),
        vitals,
        attachment: recordForm.attachment,
        version: (existing.version || 1) + 1,
        updatedAt: new Date().toISOString(),
        history: [historyEntry, ...(existing.history || [])],
      };
      const block = await appendRecordBlock({
        blockchain: state.blockchain,
        record: updatedRecord,
        action: 'UPDATE',
        actorId: currentUser.id,
        actorName: currentUser.name,
      });
      updatedRecord.blockIndex = block.index;
      updatedRecord.blockHash = block.hash;
      const nextTamperedBackups = { ...(state.tamperedBackups || {}) };
      delete nextTamperedBackups[updatedRecord.id];
      const nextState = {
        ...state,
        records: state.records.map((r) => (r.id === updatedRecord.id ? updatedRecord : r)),
        blockchain: [...state.blockchain, block],
        tamperedBackups: nextTamperedBackups,
      };
      await commitState(nextState);
      setRecordModal({ open: false, mode: 'create', targetId: null });
      pushToast(`Record ${updatedRecord.id} updated (v${updatedRecord.version}) on Block #${block.index}.`, 'success');
    }
  };

  // Authorize / Revoke hospital access (patient controlled)
  const handleToggleAccess = async (hospitalId, scope = 'read_write', grant = true) => {
    const existingIdx = state.permissions.findIndex(
      (p) => p.patientId === currentUser.id && p.hospitalId === hospitalId
    );
    const nextPermissions = [...state.permissions];
    const today = new Date().toISOString().slice(0, 10);

    if (grant) {
      if (existingIdx >= 0) {
        nextPermissions[existingIdx] = { ...nextPermissions[existingIdx], scope, status: 'authorized', grantedAt: today };
      } else {
        nextPermissions.push({
          id: `PRM-${Date.now()}`,
          patientId: currentUser.id,
          hospitalId,
          scope,
          status: 'authorized',
          grantedAt: today,
        });
      }
    } else if (existingIdx >= 0) {
      nextPermissions[existingIdx] = { ...nextPermissions[existingIdx], status: 'revoked', revokedAt: today };
    }

    const action = grant ? 'GRANTED' : 'REVOKED';
    const consentHash = (
      await sha256Hex(`${currentUser.id}|${hospitalId}|${action}|${scope}|${new Date().toISOString()}`)
    ).slice(0, 24);
    const log = {
      id: `LOG-${Date.now()}`,
      patientId: currentUser.id,
      hospitalId,
      action,
      scope,
      timestamp: new Date().toISOString(),
      consentHash,
    };

    const nextState = {
      ...state,
      permissions: nextPermissions,
      accessLogs: [log, ...(state.accessLogs || [])],
    };
    await commitState(nextState, false);
    const hName = hospitalMap[hospitalId]?.name || hospitalId;
    pushToast(
      grant
        ? `Authorized ${hName} (${scope === 'read_write' ? 'Read & Update' : 'Read Only'}).`
        : `Revoked access for ${hName}.`,
      grant ? 'success' : 'info'
    );
  };

  // Blockchain actions
  const handleVerifyChain = async () => {
    setVerifying(true);
    await new Promise((r) => setTimeout(r, 420));
    const res = await verifyBlockchain(state.blockchain, state.records);
    setVerification(res);
    setVerifying(false);
    pushToast(
      res.isChainValid
        ? `All ${res.totalBlocks} blocks passed SHA-256 verification!`
        : `Integrity alert! ${res.tamperedBlocks} block(s) failed SHA-256 verification.`,
      res.isChainValid ? 'success' : 'error'
    );
  };

  const handleSimulateTamper = async (recordId) => {
    const rec = state.records.find((r) => r.id === recordId);
    if (!rec) return;
    const backup = state.tamperedBackups?.[recordId] || JSON.parse(JSON.stringify(rec));
    const nextRecords = state.records.map((r) =>
      r.id === recordId
        ? {
            ...r,
            diagnosis: `${r.diagnosis} [ALTERED]`,
            vitals: { ...r.vitals, glucose: Number(r.vitals?.glucose || 100) + 75 },
          }
        : r
    );
    const nextState = {
      ...state,
      records: nextRecords,
      tamperedBackups: { ...(state.tamperedBackups || {}), [recordId]: backup },
    };
    await commitState(nextState, true);
    pushToast(`Simulated unauthorized edit on ${recordId}. Run inspection to see SHA-256 mismatch!`, 'error');
  };

  const handleRestoreRecord = async (recordId) => {
    const backup = state.tamperedBackups?.[recordId];
    if (!backup) return;
    const nextBackups = { ...(state.tamperedBackups || {}) };
    delete nextBackups[recordId];
    const nextState = {
      ...state,
      records: state.records.map((r) => (r.id === recordId ? backup : r)),
      tamperedBackups: nextBackups,
    };
    await commitState(nextState, true);
    pushToast(`Restored ${recordId} from verified ledger backup. Integrity recovered!`, 'success');
  };

  const handleManualHashCheck = async (textOverride = null) => {
    const text = textOverride ?? hashInput;
    if (!text.trim()) return;
    const digest = await sha256Hex(text.trim());
    const matchedBlock = state.blockchain.find(
      (b) => b.hash === text.trim() || b.dataHash === text.trim() || b.hash === digest || b.dataHash === digest
    );
    const matchedRecord = state.records.find((r) => r.attachment?.sha256 === digest || r.attachment?.sha256 === text.trim());
    setHashResult({ digest, matchedBlock, matchedRecord });
  };

  const handleFileVerify = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const digest = await sha256BufferHex(buf);
    const matchedRecord = state.records.find((r) => r.attachment?.sha256 === digest);
    setHashInput(`[File] ${file.name} (${file.size} bytes)`);
    setHashResult({ digest, matchedBlock: null, matchedRecord });
  };

  const handleResetDemo = async () => {
    if (!window.confirm('Reset all demo data, users, permissions, and blockchain ledger back to initial defaults?')) return;
    const seeded = await createSeedState();
    saveState(seeded);
    setState(seeded);
    setVerification(await verifyBlockchain(seeded.blockchain, seeded.records));
    setCurrentUserId(null);
    setSavedSession(null);
    pushToast('Demo database reset to clean verified state.', 'info');
  };

  const handleExportProof = (rec) => {
    const v = verification?.recordStatus?.[rec.id];
    downloadJson(`${rec.id}-blockchain-proof.json`, {
      certificate: 'MedChain AI Cryptographic Verification Proof',
      exportedAt: new Date().toISOString(),
      recordId: rec.id,
      version: rec.version,
      patient: patientMap[rec.patientId]?.name || rec.patientId,
      hospital: hospitalMap[rec.hospitalId]?.name || rec.hospitalId,
      recordType: rec.type,
      title: rec.title,
      date: rec.date,
      verificationStatus: v?.verified ? 'VERIFIED' : 'TAMPER_DETECTED',
      blockIndex: rec.blockIndex,
      anchoredBlockHash: v?.storedHash || rec.blockHash,
      recomputedBlockHash: v?.computedHash || rec.blockHash,
      anchoredDataHash: v?.storedDataHash || '',
      recomputedDataHash: v?.computedDataHash || '',
    });
    pushToast(`Exported verification proof for ${rec.id}.`, 'success');
  };

  // Filtered records for Records table
  const filteredRecords = useMemo(() => {
    return accessibleRecords.filter((r) => {
      if (recordTypeFilter !== 'All' && r.type !== recordTypeFilter) return false;
      if (patientFilterId !== 'All' && r.patientId !== patientFilterId) return false;
      const isValid = verification?.recordStatus?.[r.id]?.verified ?? true;
      if (recordStatusFilter === 'Verified' && !isValid) return false;
      if (recordStatusFilter === 'Tampered' && isValid) return false;
      if (recordSearch.trim()) {
        const q = recordSearch.toLowerCase();
        const pName = (patientMap[r.patientId]?.name || '').toLowerCase();
        const hName = (hospitalMap[r.hospitalId]?.name || '').toLowerCase();
        return (
          r.id.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.diagnosis.toLowerCase().includes(q) ||
          r.doctorName.toLowerCase().includes(q) ||
          pName.includes(q) ||
          hName.includes(q)
        );
      }
      return true;
    });
  }, [accessibleRecords, recordTypeFilter, patientFilterId, recordStatusFilter, recordSearch, verification, patientMap, hospitalMap]);

  // Dashboard chart series
  const activityChartData = useMemo(() => {
    const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const map = Object.fromEntries(months.map((m) => [m, { month: m, records: 0, verified: 0 }]));
    for (const r of accessibleRecords) {
      const mIdx = Number((r.date || '').split('-')[1]) - 1;
      const mName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mIdx];
      if (!mName) continue;
      if (!map[mName]) map[mName] = { month: mName, records: 0, verified: 0 };
      map[mName].records += 1;
      if (verification?.recordStatus?.[r.id]?.verified ?? true) map[mName].verified += 1;
    }
    return months.map((m) => map[m]);
  }, [accessibleRecords, verification]);

  const typePieData = useMemo(() => {
    const counts = {};
    for (const r of accessibleRecords) counts[r.type] = (counts[r.type] || 0) + 1;
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [accessibleRecords]);

  if (!state || !verification) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          <div className="brand-mark" style={{ margin: '0 auto 14px' }}>
            <ShieldCheck size={22} />
          </div>
          <p style={{ fontWeight: 600 }}>Initializing SHA-256 Medical Ledger...</p>
        </div>
      </div>
    );
  }

  // ==================== UNAUTHENTICATED VIEW ====================
  if (!currentUser) {
    return (
      <>
        <AuthPortal
          onLogin={handleLogin}
          onRegister={handleRegister}
          stats={{
            hospitals: hospitals.length,
            patients: patients.length,
            records: state.records.length,
            blocks: state.blockchain.length,
          }}
        />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const verifiedAccessibleCount = accessibleRecords.filter((r) => verification.recordStatus[r.id]?.verified ?? true).length;
  const tamperedAccessibleCount = accessibleRecords.length - verifiedAccessibleCount;
  const verifiedPct = accessibleRecords.length ? Math.round((verifiedAccessibleCount / accessibleRecords.length) * 100) : 100;
  const myAuthorizedHospitals = currentUser.role === 'patient'
    ? state.permissions.filter((p) => p.patientId === currentUser.id && p.status === 'authorized')
    : [];
  const roleAccessLogs = state.accessLogs.filter((l) =>
    currentUser.role === 'patient' ? l.patientId === currentUser.id : l.hospitalId === currentUser.id
  );

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'records', label: 'Medical Records', icon: FileText, badge: accessibleRecords.length },
    ...(currentUser.role === 'hospital'
      ? [{ id: 'patients', label: 'Patients', icon: Users, badge: accessiblePatients.length }]
      : []),
    {
      id: 'access',
      label: currentUser.role === 'patient' ? 'Access Control' : 'Authorizations',
      icon: KeyRound,
      badge: currentUser.role === 'patient' ? myAuthorizedHospitals.length : accessiblePatients.length,
      badgeClass: 'green',
    },
    {
      id: 'blockchain',
      label: 'Blockchain Ledger',
      icon: ShieldCheck,
      badge: verification.isChainValid ? 'Valid' : 'Alert',
      badgeClass: verification.isChainValid ? 'green' : 'red',
    },
    {
      id: 'ai',
      label: 'AI / ML Analytics',
      icon: Brain,
      badge: mlAnalysis?.anomalies?.length || 0,
      badgeClass: mlAnalysis?.anomalies?.length ? 'red' : '',
    },
  ];

  const pageMeta = {
    dashboard: {
      title: 'Clinical Overview',
      sub: currentUser.role === 'hospital' ? `${currentUser.name} • ${currentUser.specialty}` : `Patient Portal • ID ${currentUser.id}`,
    },
    records: {
      title: 'Medical Records',
      sub: 'Prescriptions, diagnoses, lab reports & SHA-256 verification status',
    },
    patients: {
      title: 'Patient Directory',
      sub: 'Authorized patients and real-time clinical risk profiles',
    },
    access: {
      title: currentUser.role === 'patient' ? 'Hospital Access Control' : 'Authorized Patients',
      sub: currentUser.role === 'patient' ? 'Grant or revoke hospital permissions to your records' : 'Consent records cryptographically logged by patients',
    },
    blockchain: {
      title: 'Blockchain Verification Ledger',
      sub: 'Real-time SHA-256 hash chain inspection and tamper detection',
    },
    ai: {
      title: 'AI / ML Clinical Analytics',
      sub: 'Risk scoring, Z-score anomaly detection & OLS vital trend projection',
    },
  }[activeTab];

  const selectedMlPatient = mlAnalysis?.patientInsights?.find((p) => p.patientId === selectedMlPatientId) || mlAnalysis?.patientInsights?.[0];
  const writableCount = currentUser.role === 'hospital'
    ? accessiblePatients.filter((p) => getPermission(p.id, currentUser.id)?.scope === 'read_write').length
    : 0;

  return (
    <div className="app-shell">
      <div className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />

      {/* ==================== SIDEBAR ==================== */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <div className="brand-mark">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="sidebar-brand-title">MedChain AI</div>
              <div className="sidebar-brand-sub">Health Ledger &amp; ML</div>
            </div>
          </div>
          <button className="icon-btn mobile-menu-btn" onClick={() => setSidebarOpen(false)} aria-label="Close navigation">
            <X size={16} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <div className="nav-section-label">Workspace</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                id={`nav-${item.id}`}
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                  window.scrollTo({ top: 0, behavior: 'instant' });
                }}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge !== null && (
                  <span className={`nav-badge ${item.badgeClass || ''}`}>{item.badge}</span>
                )}
              </button>
            );
          })}

          <div className="nav-section-label" style={{ marginTop: 14 }}>System</div>
          <button className="nav-item" onClick={handleVerifyChain}>
            <RefreshCw size={17} className={verifying ? 'spin' : ''} />
            <span>{verifying ? 'Verifying Chain...' : 'Verify Integrity'}</span>
          </button>
          <button className="nav-item" onClick={handleResetDemo}>
            <RotateCcw size={17} />
            <span>Reset Demo Data</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <div className={`avatar ${currentUser.role === 'patient' ? 'green' : ''}`}>
              {getInitials(currentUser.name)}
            </div>
            <div className="user-chip-info">
              <strong>{currentUser.name}</strong>
              <span>
                {currentUser.role === 'hospital' ? 'Hospital' : 'Patient'} • {currentUser.id}
              </span>
            </div>
          </div>
          <button id="btn-logout" className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={handleLogout}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </aside>

      {/* ==================== MAIN AREA ==================== */}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn mobile-menu-btn" onClick={() => setSidebarOpen(true)} aria-label="Open navigation">
              <Menu size={18} />
            </button>
            <div>
              <h1 className="topbar-title">{pageMeta.title}</h1>
              <div className="topbar-sub">{pageMeta.sub}</div>
            </div>
          </div>
          <div className="topbar-right">
            <button
              className={`chain-status-pill ${verification.isChainValid ? 'valid' : 'invalid'}`}
              onClick={() => setActiveTab('blockchain')}
              title="Open Blockchain Verification Ledger"
            >
              {verification.isChainValid ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
              <span>{verification.isChainValid ? 'SHA-256 Valid' : 'Tamper Alert'}</span>
              <span className="hide-sm">• {verification.totalBlocks} Blocks</span>
            </button>
            {currentUser.role === 'hospital' && (
              <button id="topbar-upload-btn" className="btn btn-primary btn-sm" onClick={() => openCreateRecord()}>
                <FilePlus2 size={15} /> <span className="hide-sm">Upload Record</span>
              </button>
            )}
          </div>
        </header>

        <main className="page-content">
          {!verification.isChainValid && activeTab !== 'blockchain' && (
            <div className="alert danger" style={{ marginBottom: 18, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <ShieldAlert size={18} />
                <span>
                  <strong>Blockchain integrity warning:</strong> {verification.tamperedBlocks} block(s) failed SHA-256 hash verification starting at Block #{verification.chainBrokenFrom}.
                </span>
              </div>
              <button className="btn btn-danger btn-sm" onClick={() => setActiveTab('blockchain')}>
                Inspect Ledger
              </button>
            </div>
          )}

          {/* ==================== 1. DASHBOARD ==================== */}
          {activeTab === 'dashboard' && (
            <div>
              <div className="hero-banner">
                <div>
                  <h2>Welcome, {currentUser.name}</h2>
                  <p>
                    {currentUser.role === 'hospital'
                      ? `Managing ${accessiblePatients.length} authorized patient profile(s) with SHA-256 blockchain anchoring and automated AI/ML vital analytics.`
                      : `Your medical records are cryptographically anchored across ${myAuthorizedHospitals.length} authorized hospital(s). You stay in full control of who can view or update them.`}
                  </p>
                </div>
                <div className="hero-banner-actions">
                  {currentUser.role === 'hospital' ? (
                    <button className="btn btn-white" onClick={() => openCreateRecord()}>
                      <Upload size={16} /> Upload Medical Record
                    </button>
                  ) : (
                    <button className="btn btn-white" onClick={() => setActiveTab('access')}>
                      <KeyRound size={16} /> Manage Hospital Access
                    </button>
                  )}
                  <button className="btn btn-glass" onClick={() => setActiveTab('ai')}>
                    <Sparkles size={16} /> Open AI Insights
                  </button>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">
                      {currentUser.role === 'hospital' ? 'Authorized Patients' : 'Authorized Hospitals'}
                    </span>
                    <div className="kpi-icon blue">
                      {currentUser.role === 'hospital' ? <Users size={19} /> : <Building2 size={19} />}
                    </div>
                  </div>
                  <div className="kpi-value">
                    {currentUser.role === 'hospital' ? accessiblePatients.length : myAuthorizedHospitals.length}
                  </div>
                  <div className="kpi-foot">
                    <CheckCircle2 size={13} color="var(--accent)" />
                    <span>
                      {currentUser.role === 'hospital'
                        ? `${writableCount} with Read & Update access`
                        : `${hospitals.length} registered hospitals in network`}
                    </span>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Medical Records</span>
                    <div className="kpi-icon green">
                      <FileText size={19} />
                    </div>
                  </div>
                  <div className="kpi-value">{accessibleRecords.length}</div>
                  <div className="kpi-foot">
                    <Clock size={13} />
                    <span>Latest: {accessibleRecords[0] ? formatDate(accessibleRecords[0].date) : 'None yet'}</span>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Blockchain Verified</span>
                    <div className={`kpi-icon ${tamperedAccessibleCount ? 'red' : 'green'}`}>
                      {tamperedAccessibleCount ? <ShieldAlert size={19} /> : <ShieldCheck size={19} />}
                    </div>
                  </div>
                  <div className="kpi-value">{verifiedPct}%</div>
                  <div className="kpi-foot">
                    <span className={`badge ${tamperedAccessibleCount ? 'red' : 'green'}`}>
                      {verifiedAccessibleCount}/{accessibleRecords.length} intact
                    </span>
                    <span>SHA-256 verified</span>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">AI Avg Risk Score</span>
                    <div className={`kpi-icon ${mlAnalysis.avgRisk >= 65 ? 'red' : mlAnalysis.avgRisk >= 35 ? 'amber' : 'blue'}`}>
                      <HeartPulse size={19} />
                    </div>
                  </div>
                  <div className="kpi-value">{mlAnalysis.avgRisk}/100</div>
                  <div className="kpi-foot">
                    <AlertTriangle size={13} color={mlAnalysis.anomalies.length ? 'var(--warning)' : 'var(--accent)'} />
                    <span>{mlAnalysis.anomalies.length} Z-score anomaly alert(s)</span>
                  </div>
                </div>
              </div>

              <div className="grid-main-side" style={{ marginBottom: 20 }}>
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Medical Records &amp; Verification Activity</h3>
                      <p>Monthly uploaded records compared against SHA-256 verified integrity</p>
                    </div>
                    <span className="badge blue">Live Analytics</span>
                  </div>
                  <div className="card-pad" style={{ height: 270 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={activityChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                        <defs>
                          <linearGradient id="gradBlue" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#0d6eaa" stopOpacity={0.22} />
                            <stop offset="95%" stopColor="#0d6eaa" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="gradGreen" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#0d9468" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#0d9468" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5eef5" />
                        <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#6b8196' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6b8196' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#d7e4ee', fontSize: 12.5 }} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Area type="monotone" dataKey="records" name="Total Records" stroke="#0d6eaa" strokeWidth={2.5} fill="url(#gradBlue)" />
                        <Area type="monotone" dataKey="verified" name="SHA-256 Verified" stroke="#0d9468" strokeWidth={2.5} fill="url(#gradGreen)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Record Type Distribution</h3>
                      <p>Breakdown across clinical categories</p>
                    </div>
                  </div>
                  <div className="card-pad" style={{ height: 270 }}>
                    {typePieData.length === 0 ? (
                      <div className="empty-state">No records available yet.</div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={typePieData}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={56}
                            outerRadius={86}
                            paddingAngle={3}
                          >
                            {typePieData.map((_, idx) => (
                              <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#d7e4ee', fontSize: 12.5 }} />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid-main-side">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Recent Medical Records</h3>
                      <p>Click any record to inspect clinical details &amp; cryptographic proof</p>
                    </div>
                    <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab('records')}>
                      View All <ChevronRight size={14} />
                    </button>
                  </div>
                  <div className="table-wrap">
                    <table className="compact-table">
                      <thead>
                        <tr>
                          <th>Record</th>
                          <th>{currentUser.role === 'hospital' ? 'Patient' : 'Hospital'}</th>
                          <th>Type</th>
                          <th>Date</th>
                          <th>Status</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {accessibleRecords.slice(0, 5).map((rec) => {
                          const v = verification.recordStatus[rec.id];
                          const isValid = v?.verified ?? true;
                          return (
                            <tr key={rec.id}>
                              <td style={{ maxWidth: 190 }}>
                                <strong style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {rec.title}
                                </strong>
                                <div className="mono" style={{ color: 'var(--text-muted)' }}>
                                  {rec.id} • v{rec.version}
                                </div>
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                {currentUser.role === 'hospital'
                                  ? patientMap[rec.patientId]?.name || rec.patientId
                                  : hospitalMap[rec.hospitalId]?.name || rec.hospitalId}
                              </td>
                              <td><span className="badge blue">{rec.type}</span></td>
                              <td style={{ whiteSpace: 'nowrap' }}>{formatDate(rec.date)}</td>
                              <td>
                                <span className={`badge ${isValid ? 'green' : 'red'}`}>
                                  {isValid ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
                                  {isValid ? 'Verified' : 'Tampered'}
                                </span>
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <button className="btn btn-ghost btn-xs" onClick={() => setSelectedRecord(rec)}>
                                  <Eye size={14} /> Inspect
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                        {accessibleRecords.length === 0 && (
                          <tr>
                            <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
                              No accessible medical records yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>AI Pattern Highlights</h3>
                      <p>Auto-detected from active vitals</p>
                    </div>
                    <Brain size={18} color="var(--primary)" />
                  </div>
                  <div className="card-pad stack-14">
                    {mlAnalysis.insights.slice(0, 3).map((ins, i) => (
                      <div key={i} className={`alert ${ins.level}`}>
                        {ins.level === 'danger' || ins.level === 'warning' ? (
                          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        ) : (
                          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        )}
                        <div>
                          <strong style={{ display: 'block', marginBottom: 2 }}>{ins.title}</strong>
                          <span style={{ fontSize: 12.5 }}>{ins.detail}</span>
                        </div>
                      </div>
                    ))}
                    <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab('ai')}>
                      Explore Full AI/ML Dashboard <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 2. MEDICAL RECORDS ==================== */}
          {activeTab === 'records' && (
            <div className="stack-20">
              <div className="card card-pad stack-14">
                <div className="filter-bar">
                  <div className="search-wrap">
                    <Search size={16} />
                    <input
                      className="input"
                      placeholder="Search by title, diagnosis, doctor, patient, or ID..."
                      value={recordSearch}
                      onChange={(e) => setRecordSearch(e.target.value)}
                    />
                  </div>
                  {currentUser.role === 'hospital' && (
                    <select className="select" style={{ width: 190 }} value={patientFilterId} onChange={(e) => setPatientFilterId(e.target.value)}>
                      <option value="All">All Authorized Patients</option>
                      {accessiblePatients.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                      ))}
                    </select>
                  )}
                  <select className="select" style={{ width: 155 }} value={recordStatusFilter} onChange={(e) => setRecordStatusFilter(e.target.value)}>
                    <option value="All">All Statuses</option>
                    <option value="Verified">Verified Only</option>
                    <option value="Tampered">Tampered Only</option>
                  </select>
                  {currentUser.role === 'hospital' && (
                    <button className="btn btn-primary" onClick={() => openCreateRecord()}>
                      <FilePlus2 size={16} /> Upload Record
                    </button>
                  )}
                </div>

                <div className="chip-row">
                  <Filter size={14} color="var(--text-muted)" />
                  {['All', ...RECORD_TYPES].map((t) => (
                    <button
                      key={t}
                      className={`chip ${recordTypeFilter === t ? 'active' : ''}`}
                      onClick={() => setRecordTypeFilter(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <div>
                    <h3>{filteredRecords.length} Medical Record{filteredRecords.length === 1 ? '' : 's'}</h3>
                    <p>Every upload and amendment creates an immutable SHA-256 block on the ledger</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ID / Title</th>
                        <th>Patient</th>
                        <th>Hospital &amp; Doctor</th>
                        <th>Diagnosis</th>
                        <th>Date</th>
                        <th>Verification</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecords.map((rec) => {
                        const v = verification.recordStatus[rec.id];
                        const isValid = v?.verified ?? true;
                        const canEdit = currentUser.role === 'hospital' && getPermission(rec.patientId, currentUser.id)?.scope === 'read_write';
                        return (
                          <tr key={rec.id}>
                            <td>
                              <strong>{rec.title}</strong>
                              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 3 }}>
                                <span className="mono" style={{ color: 'var(--text-muted)' }}>{rec.id}</span>
                                <span className="badge blue">{rec.type}</span>
                                <span className="badge gray">v{rec.version}</span>
                              </div>
                            </td>
                            <td>
                              <strong>{patientMap[rec.patientId]?.name || rec.patientId}</strong>
                              <div className="mono" style={{ color: 'var(--text-muted)' }}>{rec.patientId}</div>
                            </td>
                            <td>
                              <div>{hospitalMap[rec.hospitalId]?.name || rec.hospitalId}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{rec.doctorName}</div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 500 }}>{rec.diagnosis}</div>
                              <span className={`badge ${severityBadge(rec.severity)}`} style={{ marginTop: 3 }}>
                                {rec.severity}
                              </span>
                            </td>
                            <td>{formatDate(rec.date)}</td>
                            <td>
                              <span className={`badge ${isValid ? 'green' : 'red'}`}>
                                {isValid ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
                                {isValid ? `Block #${rec.blockIndex}` : 'Hash Mismatch'}
                              </span>
                              <div className="mono" style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                                {shortHash(rec.blockHash, 8)}
                              </div>
                            </td>
                            <td>
                              <div className="row-actions">
                                <button className="btn btn-secondary btn-xs" onClick={() => setSelectedRecord(rec)}>
                                  <Eye size={13} /> View
                                </button>
                                {canEdit && (
                                  <button className="btn btn-secondary btn-xs" onClick={() => openEditRecord(rec)}>
                                    <Edit3 size={13} /> Update
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredRecords.length === 0 && (
                        <tr>
                          <td colSpan={7}>
                            <div className="empty-state">
                              <FileText size={28} color="var(--text-muted)" />
                              <strong>No medical records match your current filters.</strong>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 3. PATIENTS (Hospital) ==================== */}
          {activeTab === 'patients' && currentUser.role === 'hospital' && (
            <div className="stack-20">
              <div className="alert info">
                <Lock size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Patients strictly control hospital access. You can view and update records only for patients who have granted <strong>Read &amp; Update</strong> or <strong>Read Only</strong> authorization to <strong>{currentUser.name}</strong>.
                </span>
              </div>

              <div className="grid-3">
                {patients.map((pat) => {
                  const perm = getPermission(pat.id, currentUser.id);
                  const patRecs = state.records.filter((r) => r.patientId === pat.id);
                  const insight = mlAnalysis.patientInsights.find((p) => p.patientId === pat.id);
                  return (
                    <div key={pat.id} className="hospital-card">
                      <div className="hospital-card-head">
                        <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
                          <div className="avatar green">{getInitials(pat.name)}</div>
                          <div>
                            <strong style={{ fontSize: 15 }}>{pat.name}</strong>
                            <div className="mono" style={{ color: 'var(--text-muted)' }}>
                              {pat.id} • {pat.age}y / {pat.gender}
                            </div>
                          </div>
                        </div>
                        <span className={`badge ${perm ? (perm.scope === 'read_write' ? 'green' : 'blue') : 'gray'}`}>
                          {perm ? (perm.scope === 'read_write' ? 'Read & Update' : 'Read Only') : 'Restricted'}
                        </span>
                      </div>

                      <div className="divider" />

                      <div className="tag-list">
                        <span className="badge blue">Blood: {pat.bloodGroup}</span>
                        <span className="badge gray">Allergies: {pat.allergies}</span>
                      </div>

                      {perm ? (
                        <>
                          <div className="vitals-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                            <div className="vital-tile">
                              <span>Medical Records</span>
                              <strong>{patRecs.length}</strong>
                            </div>
                            <div className="vital-tile">
                              <span>AI Risk Score</span>
                              <strong style={{ color: insight?.color || 'var(--text)' }}>
                                {insight ? `${insight.score}/100` : '—'}
                              </strong>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ flex: 1 }}
                              onClick={() => {
                                setPatientFilterId(pat.id);
                                setActiveTab('records');
                              }}
                            >
                              <Eye size={14} /> Records
                            </button>
                            {perm.scope === 'read_write' && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ flex: 1 }}
                                onClick={() => openCreateRecord(pat.id)}
                              >
                                <FilePlus2 size={14} /> Upload
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <div style={{ padding: '12px 0 4px', color: 'var(--text-muted)', fontSize: 12.5 }}>
                          Awaiting patient authorization. Patient can sign in and grant access from their <strong>Access Control</strong> panel.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ==================== 4. ACCESS CONTROL ==================== */}
          {activeTab === 'access' && (
            <div className="stack-20">
              {currentUser.role === 'patient' ? (
                <>
                  <div className="alert success">
                    <UserCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      You own your medical data. Authorizing a hospital instantly shares your records with that provider and writes a timestamped SHA-256 consent hash to the audit log. Revoking blocks access immediately.
                    </span>
                  </div>

                  <div className="grid-3">
                    {hospitals.map((h) => (
                      <HospitalAccessCard
                        key={h.id}
                        hospital={h}
                        permission={getPermission(currentUser.id, h.id)}
                        onAuthorize={(scope) => handleToggleAccess(h.id, scope, true)}
                        onRevoke={() => handleToggleAccess(h.id, 'read', false)}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Patients Authorizing {currentUser.name}</h3>
                      <p>Active patient-signed consent grants</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Patient</th>
                          <th>Access Scope</th>
                          <th>Status</th>
                          <th>Granted Date</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {state.permissions
                          .filter((p) => p.hospitalId === currentUser.id)
                          .map((perm) => {
                            const p = patientMap[perm.patientId];
                            return (
                              <tr key={perm.id}>
                                <td>
                                  <strong>{p?.name || perm.patientId}</strong>
                                  <div className="mono" style={{ color: 'var(--text-muted)' }}>{perm.patientId}</div>
                                </td>
                                <td>
                                  <span className="badge blue">
                                    {perm.scope === 'read_write' ? 'Read & Update' : 'Read Only'}
                                  </span>
                                </td>
                                <td>
                                  <span className={`badge ${perm.status === 'authorized' ? 'green' : 'red'}`}>
                                    {perm.status === 'authorized' ? 'Authorized' : 'Revoked'}
                                  </span>
                                </td>
                                <td>{formatDate(perm.grantedAt)}</td>
                                <td>
                                  {perm.status === 'authorized' && (
                                    <button
                                      className="btn btn-secondary btn-xs"
                                      onClick={() => {
                                        setPatientFilterId(perm.patientId);
                                        setActiveTab('records');
                                      }}
                                    >
                                      View Records
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-header">
                  <div>
                    <h3>Consent &amp; Authorization Audit Trail</h3>
                    <p>Cryptographically hashed SHA-256 log of every permission grant and revocation</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Patient</th>
                        <th>Hospital</th>
                        <th>Event</th>
                        <th>Scope</th>
                        <th>Consent SHA-256</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roleAccessLogs.map((log) => (
                        <tr key={log.id}>
                          <td>{new Date(log.timestamp).toLocaleString('en-IN')}</td>
                          <td>{patientMap[log.patientId]?.name || log.patientId}</td>
                          <td>{hospitalMap[log.hospitalId]?.name || log.hospitalId}</td>
                          <td>
                            <span className={`badge ${log.action === 'GRANTED' ? 'green' : 'red'}`}>
                              {log.action}
                            </span>
                          </td>
                          <td>{log.scope === 'read_write' ? 'Read & Update' : 'Read Only'}</td>
                          <td className="mono">{log.consentHash}</td>
                        </tr>
                      ))}
                      {roleAccessLogs.length === 0 && (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                            No consent events recorded yet. Grant or revoke access above to generate a SHA-256 log.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 5. BLOCKCHAIN LEDGER ==================== */}
          {activeTab === 'blockchain' && (
            <div className="stack-20">
              <div className={`chain-banner ${verification.isChainValid ? 'valid' : 'invalid'}`}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div className={`kpi-icon ${verification.isChainValid ? 'green' : 'red'}`} style={{ width: 50, height: 50 }}>
                    {verification.isChainValid ? <ShieldCheck size={26} /> : <ShieldAlert size={26} />}
                  </div>
                  <div>
                    <h2 style={{ fontSize: 19 }}>
                      {verification.isChainValid
                        ? 'Blockchain Integrity Verified (100%)'
                        : `Tampering Detected at Block #${verification.chainBrokenFrom}`}
                    </h2>
                    <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                      {verification.validBlocks} of {verification.totalBlocks} blocks passed SHA-256 hash &amp; link continuity verification.
                      Last checked: {new Date(verification.verifiedAt).toLocaleTimeString('en-IN')}.
                    </p>
                  </div>
                </div>
                <button className="btn btn-primary" onClick={handleVerifyChain} disabled={verifying}>
                  <RefreshCw size={15} /> {verifying ? 'Scanning...' : 'Verify Entire Chain'}
                </button>
              </div>

              <div className="card card-pad stack-14">
                <div>
                  <h3 style={{ fontSize: 15.5 }}>SHA-256 Hash &amp; File Verifier</h3>
                  <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    Paste any SHA-256 digest or text, or upload a medical file attachment to verify if it matches an anchored block on the ledger.
                  </p>
                </div>
                <div className="filter-bar">
                  <input
                    className="input mono"
                    style={{ flex: 1, minWidth: 220 }}
                    placeholder="Paste SHA-256 hash or text to compute digest..."
                    value={hashInput}
                    onChange={(e) => setHashInput(e.target.value)}
                  />
                  <button className="btn btn-primary btn-sm" onClick={() => handleManualHashCheck()}>
                    Verify Hash
                  </button>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                    <FileCheck2 size={15} /> Verify File
                    <input type="file" hidden onChange={handleFileVerify} />
                  </label>
                </div>
                {hashResult && (
                  <div className={`alert ${hashResult.matchedBlock || hashResult.matchedRecord ? 'success' : 'info'}`}>
                    <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ width: '100%' }}>
                      <div className="mono" style={{ wordBreak: 'break-all', fontWeight: 600 }}>
                        Computed SHA-256: {hashResult.digest}
                      </div>
                      <div style={{ marginTop: 4, fontSize: 12.5 }}>
                        {hashResult.matchedBlock
                          ? `MATCH FOUND: Anchored in Block #${hashResult.matchedBlock.index} (${hashResult.matchedBlock.recordTitle}).`
                          : hashResult.matchedRecord
                          ? `ATTACHMENT MATCH: Matches file attached to ${hashResult.matchedRecord.id} (${hashResult.matchedRecord.title}).`
                          : 'No matching block or attachment digest found on the current chain.'}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="ledger-list">
                {state.blockchain.map((blk, i) => {
                  const res = verification.blockResults[i];
                  const isTamperedRec = blk.recordId && state.tamperedBackups?.[blk.recordId];
                  const isLatestForRecord =
                    blk.recordId &&
                    state.blockchain.filter((b) => b.recordId === blk.recordId).slice(-1)[0]?.index === blk.index;
                  return (
                    <div key={blk.index}>
                      <div className={`block-card ${res?.valid ? 'valid' : 'invalid'}`}>
                        <div className="block-head">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <span className={`badge ${blk.action === 'GENESIS' ? 'blue' : res?.valid ? 'green' : 'red'}`}>
                              Block #{blk.index}
                            </span>
                            <strong>{blk.recordTitle || blk.action}</strong>
                            <span className="badge gray">{blk.action}</span>
                            {res?.downstreamAffected && <span className="badge amber">Downstream Chain Risk</span>}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {new Date(blk.timestamp).toLocaleString('en-IN')} • Nonce {blk.nonce}
                            </span>
                            {isLatestForRecord && !isTamperedRec && (
                              <button
                                className="btn btn-danger-outline btn-xs"
                                onClick={() => handleSimulateTamper(blk.recordId)}
                                title="Alters the record without updating its anchored hash to demonstrate tamper detection"
                              >
                                <ShieldOff size={12} /> Simulate Tamper
                              </button>
                            )}
                            {isLatestForRecord && isTamperedRec && (
                              <button
                                className="btn btn-accent btn-xs"
                                onClick={() => handleRestoreRecord(blk.recordId)}
                              >
                                <RotateCcw size={12} /> Restore Original
                              </button>
                            )}
                          </div>
                        </div>

                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 12, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                          <span><strong>Actor:</strong> {blk.actorName}</span>
                          {blk.recordId && <span><strong>Record:</strong> <span className="mono">{blk.recordId}</span></span>}
                          {blk.patientId && <span><strong>Patient:</strong> {patientMap[blk.patientId]?.name || blk.patientId}</span>}
                        </div>

                        <div className="block-hashes">
                          <div className={`hash-box ${res?.prevLinkValid ? '' : 'mismatch'}`}>
                            <div className="hash-box-label">Previous Block Hash</div>
                            <div className="hash-box-val">{blk.previousHash}</div>
                          </div>
                          <div className={`hash-box ${res?.payloadValid ? '' : 'mismatch'}`}>
                            <div className="hash-box-label">
                              {res?.payloadValid ? 'Anchored Block SHA-256 (Verified)' : 'Anchored Hash vs Live Hash (MISMATCH)'}
                            </div>
                            <div className="hash-box-val">{blk.hash}</div>
                            {!res?.payloadValid && (
                              <div className="hash-box-val" style={{ color: 'var(--danger)', marginTop: 4 }}>
                                Live: {res?.recalculatedHash}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      {i < state.blockchain.length - 1 && (
                        <div className={`chain-connector ${verification.blockResults[i + 1]?.prevLinkValid ? '' : 'broken'}`}>
                          {verification.blockResults[i + 1]?.prevLinkValid ? <Link2 size={16} /> : <Link2Off size={16} />}
                          <ArrowDown size={14} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ==================== 6. AI / ML ANALYTICS ==================== */}
          {activeTab === 'ai' && (
            <div className="stack-20">
              <div className="alert info">
                <Brain size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  <strong>Transparent Client-Side ML Engine:</strong> Runs multi-factor logistic risk scoring, Z-score statistical anomaly detection (|z| ≥ 1.45), and Ordinary Least Squares (OLS) linear trend regression directly on stored vitals. Sample analysis only — not a substitute for clinical diagnosis.
                </span>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Mean Cohort Risk</span>
                    <div className="kpi-icon blue"><Activity size={18} /></div>
                  </div>
                  <div className="kpi-value">{mlAnalysis.avgRisk}/100</div>
                  <div className="kpi-foot">Weighted logistic model</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Elevated Risk Patients</span>
                    <div className="kpi-icon red"><AlertTriangle size={18} /></div>
                  </div>
                  <div className="kpi-value">
                    {mlAnalysis.patientInsights.filter((p) => p.tier === 'Elevated').length}
                  </div>
                  <div className="kpi-foot">Score ≥ 65 threshold</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Z-Score Anomalies</span>
                    <div className="kpi-icon amber"><Sparkles size={18} /></div>
                  </div>
                  <div className="kpi-value">{mlAnalysis.anomalies.length}</div>
                  <div className="kpi-foot">Outliers beyond |z| ≥ 1.45</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-top">
                    <span className="kpi-label">Avg Glucose / Sys BP</span>
                    <div className="kpi-icon green"><HeartPulse size={18} /></div>
                  </div>
                  <div className="kpi-value" style={{ fontSize: 22 }}>
                    {mlAnalysis.stats.glucose.mean} / {mlAnalysis.stats.systolicBP.mean}
                  </div>
                  <div className="kpi-foot">mg/dL • mmHg cohort means</div>
                </div>
              </div>

              {/* Pattern Insights */}
              <div className="grid-2">
                {mlAnalysis.insights.map((ins, idx) => (
                  <div key={idx} className="insight-card">
                    <div className={`kpi-icon ${ins.level === 'danger' ? 'red' : ins.level === 'warning' ? 'amber' : ins.level === 'info' ? 'blue' : 'green'}`}>
                      {ins.level === 'danger' || ins.level === 'warning' ? <AlertTriangle size={18} /> : <Sparkles size={18} />}
                    </div>
                    <div>
                      <strong style={{ fontSize: 14, display: 'block', marginBottom: 3 }}>{ins.title}</strong>
                      <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{ins.detail}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Charts Row 1 */}
              <div className="grid-2">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Patient Risk Score Classification</h3>
                      <p>Multi-factor score derived from latest vitals &amp; age</p>
                    </div>
                  </div>
                  <div className="card-pad" style={{ height: 270 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={mlAnalysis.patientInsights} margin={{ top: 10, right: 14, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5eef5" />
                        <XAxis dataKey="patientName" tick={{ fontSize: 12, fill: '#6b8196' }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#6b8196' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#d7e4ee', fontSize: 12.5 }} />
                        <Bar dataKey="score" name="Risk Score" radius={[8, 8, 0, 0]} maxBarSize={56}>
                          {mlAnalysis.patientInsights.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>BP vs Glucose Risk Clustering</h3>
                      <p>Each reading plotted by metabolic &amp; cardiovascular stress</p>
                    </div>
                  </div>
                  <div className="card-pad" style={{ height: 270 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart margin={{ top: 10, right: 20, left: 6, bottom: 18 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5eef5" />
                        <XAxis
                          type="number"
                          dataKey="systolicBP"
                          name="Systolic BP"
                          unit=" mmHg"
                          domain={[95, 175]}
                          tick={{ fontSize: 11.5, fill: '#6b8196' }}
                          label={{ value: 'Systolic BP (mmHg)', position: 'insideBottom', offset: -10, fontSize: 11.5, fill: '#6b8196' }}
                        />
                        <YAxis
                          type="number"
                          dataKey="glucose"
                          name="Glucose"
                          width={52}
                          domain={[70, 235]}
                          tick={{ fontSize: 11.5, fill: '#6b8196' }}
                          label={{ value: 'Glucose (mg/dL)', angle: -90, position: 'insideLeft', offset: 4, style: { textAnchor: 'middle', fontSize: 11.5, fill: '#6b8196' } }}
                        />
                        <ZAxis type="number" dataKey="riskScore" range={[70, 320]} name="Risk" />
                        <Tooltip
                          cursor={{ strokeDasharray: '3 3' }}
                          contentStyle={{ borderRadius: 10, borderColor: '#d7e4ee', fontSize: 12 }}
                          formatter={(val, name) => [val, name]}
                        />
                        <Scatter name="Clinical Readings" data={mlAnalysis.scatterPoints}>
                          {mlAnalysis.scatterPoints.map((pt, idx) => (
                            <Cell
                              key={idx}
                              fill={pt.tier === 'Elevated' ? '#d13438' : pt.tier === 'Moderate' ? '#c87a08' : '#0d9468'}
                            />
                          ))}
                        </Scatter>
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Charts Row 2: OLS Trend + Diagnosis Patterns */}
              <div className="grid-main-side">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Vital Trend &amp; OLS Regression Forecast</h3>
                      <p>
                        {selectedMlPatient
                          ? `Glucose slope: ${selectedMlPatient.glucoseTrend.slope >= 0 ? '+' : ''}${selectedMlPatient.glucoseTrend.slope} mg/dL/visit (R² = ${selectedMlPatient.glucoseTrend.r2}) • Next projected: ${selectedMlPatient.glucoseTrend.projected} mg/dL`
                          : 'Select a patient to view trajectory'}
                      </p>
                    </div>
                    <select
                      className="select"
                      style={{ width: 175 }}
                      value={selectedMlPatientId}
                      onChange={(e) => setSelectedMlPatientId(e.target.value)}
                    >
                      {mlPatients.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="card-pad" style={{ height: 265 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={selectedMlPatient?.timeline || []} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5eef5" />
                        <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#6b8196' }} />
                        <YAxis tick={{ fontSize: 12, fill: '#6b8196' }} />
                        <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#d7e4ee', fontSize: 12.5 }} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Line type="monotone" dataKey="glucose" name="Fasting Glucose (mg/dL)" stroke="#0d6eaa" strokeWidth={2.5} dot={{ r: 5 }} />
                        <Line type="monotone" dataKey="systolicBP" name="Systolic BP (mmHg)" stroke="#0d9468" strokeWidth={2.5} dot={{ r: 5 }} />
                        <Line type="monotone" dataKey="heartRate" name="Heart Rate (bpm)" stroke="#f59e0b" strokeWidth={2} dot={{ r: 4 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3>Diagnosis Pattern Frequency</h3>
                      <p>Recurring conditions across records</p>
                    </div>
                  </div>
                  <div className="card-pad" style={{ height: 265 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={mlAnalysis.diagnosisPatterns.slice(0, 6)} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5eef5" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11.5, fill: '#6b8196' }} />
                        <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 11, fill: '#41586e' }} />
                        <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#d7e4ee', fontSize: 12 }} />
                        <Bar dataKey="count" name="Cases" fill="#0d6eaa" radius={[0, 6, 6, 0]} maxBarSize={24} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Interactive What-If AI Risk Predictor */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3>Interactive AI Risk Predictor (What-If Simulator)</h3>
                    <p>Adjust biometric sliders to compute live risk score, cluster assignment &amp; factor impact</p>
                  </div>
                  <span className={`badge ${severityBadge(livePrediction.tier)}`}>
                    {livePrediction.tier} Risk • {livePrediction.score}/100
                  </span>
                </div>
                <div className="card-pad grid-2">
                  <div className="stack-14">
                    {[
                      { key: 'age', label: 'Patient Age', min: 18, max: 90, step: 1, unit: 'yrs' },
                      { key: 'systolicBP', label: 'Systolic Blood Pressure', min: 90, max: 190, step: 1, unit: 'mmHg' },
                      { key: 'glucose', label: 'Fasting Glucose', min: 65, max: 260, step: 1, unit: 'mg/dL' },
                      { key: 'heartRate', label: 'Resting Heart Rate', min: 45, max: 130, step: 1, unit: 'bpm' },
                      { key: 'spo2', label: 'Blood Oxygen (SpO2)', min: 88, max: 100, step: 1, unit: '%' },
                      { key: 'bmi', label: 'Body Mass Index (BMI)', min: 16, max: 42, step: 0.5, unit: '' },
                    ].map((s) => (
                      <div key={s.key} className="slider-row">
                        <div className="slider-head">
                          <span>{s.label}</span>
                          <strong>
                            {predictor[s.key]} {s.unit}
                          </strong>
                        </div>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          step={s.step}
                          value={predictor[s.key]}
                          onChange={(e) => setPredictor((prev) => ({ ...prev, [s.key]: Number(e.target.value) }))}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="stack-14" style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)', borderRadius: 14, padding: 18 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Predicted Risk Score</span>
                        <div style={{ fontSize: 36, fontWeight: 800, fontFamily: 'var(--font-display)', color: livePrediction.color, lineHeight: 1.1 }}>
                          {livePrediction.score}<span style={{ fontSize: 16, color: 'var(--text-muted)' }}>/100</span>
                        </div>
                      </div>
                      <span className="badge blue">{livePrediction.cluster}</span>
                    </div>

                    <div className="risk-meter">
                      <div className="risk-meter-fill" style={{ width: `${livePrediction.score}%`, background: livePrediction.color }} />
                    </div>

                    <div className="stack-14" style={{ gap: 8 }}>
                      <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Top Contributing Factors</strong>
                      {livePrediction.factors.slice(0, 4).map((f) => (
                        <div key={f.name} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 68px', gap: 10, alignItems: 'center', fontSize: 12 }}>
                          <span>{f.name}</span>
                          <div className="risk-meter" style={{ height: 7 }}>
                            <div
                              className="risk-meter-fill"
                              style={{
                                width: `${Math.max(4, f.impact)}%`,
                                background: f.impact >= 55 ? '#d13438' : f.impact >= 28 ? '#c87a08' : '#0d9468',
                              }}
                            />
                          </div>
                          <span className="mono" style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{f.value}</span>
                        </div>
                      ))}
                    </div>

                    <div className="divider" />
                    <div>
                      <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>
                        Model Recommendations
                      </strong>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                        {livePrediction.recommendations.map((r, idx) => <li key={idx}>{r}</li>)}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>

              {/* Z-Score Anomaly Table */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3>Detected Statistical Anomalies (Z-Score Scan)</h3>
                    <p>Vital sign readings deviating significantly from cohort mean (|z| ≥ 1.45)</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Patient</th>
                        <th>Date</th>
                        <th>Metric</th>
                        <th>Recorded Value</th>
                        <th>Cohort Mean</th>
                        <th>Z-Score</th>
                        <th>Severity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mlAnalysis.anomalies.map((a) => (
                        <tr key={a.id}>
                          <td><strong>{a.patientName}</strong></td>
                          <td>{formatDate(a.date)}</td>
                          <td>{a.metric}</td>
                          <td className="mono" style={{ fontWeight: 600 }}>{a.value}</td>
                          <td className="mono" style={{ color: 'var(--text-muted)' }}>{a.mean}</td>
                          <td className="mono" style={{ fontWeight: 700, color: Math.abs(a.zScore) >= 2 ? 'var(--danger)' : 'var(--warning)' }}>
                            {a.zScore > 0 ? `+${a.zScore}` : a.zScore} ({a.direction})
                          </td>
                          <td><span className={`badge ${severityBadge(a.severity)}`}>{a.severity}</span></td>
                        </tr>
                      ))}
                      {mlAnalysis.anomalies.length === 0 && (
                        <tr>
                          <td colSpan={7} style={{ textAlign: 'center', padding: 26, color: 'var(--text-muted)' }}>
                            No abnormal vital sign outliers detected in the active records.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ==================== RECORD DETAIL MODAL ==================== */}
      {selectedRecord && (
        <div className="modal-overlay" onClick={() => setSelectedRecord(null)}>
          <div className="modal lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{selectedRecord.title}</h3>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  <span className="mono badge gray">{selectedRecord.id}</span>
                  <span className="badge blue">{selectedRecord.type}</span>
                  <span className={`badge ${severityBadge(selectedRecord.severity)}`}>{selectedRecord.severity} Severity</span>
                  <span className="badge gray">Version {selectedRecord.version}</span>
                </div>
              </div>
              <button className="icon-btn" onClick={() => setSelectedRecord(null)} aria-label="Close modal">
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {(() => {
                const v = verification.recordStatus[selectedRecord.id];
                const valid = v?.verified ?? true;
                return (
                  <div className={`alert ${valid ? 'success' : 'danger'}`}>
                    {valid ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
                    <div style={{ width: '100%' }}>
                      <strong>
                        {valid
                          ? `Blockchain Verified — Anchored in Block #${selectedRecord.blockIndex}`
                          : `Integrity Mismatch — Block #${selectedRecord.blockIndex} content altered!`}
                      </strong>
                      <div className="mono" style={{ marginTop: 3, wordBreak: 'break-all' }}>
                        Stored Hash: {v?.storedHash || selectedRecord.blockHash}
                      </div>
                      {!valid && (
                        <div className="mono" style={{ marginTop: 2, wordBreak: 'break-all' }}>
                          Live Hash: {v?.computedHash}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="form-grid-3">
                <div className="vital-tile">
                  <span>Patient</span>
                  <strong style={{ fontSize: 14.5 }}>{patientMap[selectedRecord.patientId]?.name || selectedRecord.patientId}</strong>
                </div>
                <div className="vital-tile">
                  <span>Hospital / Provider</span>
                  <strong style={{ fontSize: 14.5 }}>{hospitalMap[selectedRecord.hospitalId]?.name || selectedRecord.hospitalId}</strong>
                </div>
                <div className="vital-tile">
                  <span>Doctor &amp; Date</span>
                  <strong style={{ fontSize: 14.5 }}>{selectedRecord.doctorName}</strong>
                  <span>{formatDate(selectedRecord.date)}</span>
                </div>
              </div>

              <div>
                <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                  Primary Diagnosis
                </strong>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{selectedRecord.diagnosis}</div>
              </div>

              <div>
                <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                  Clinical Summary &amp; Notes
                </strong>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>{selectedRecord.summary}</p>
              </div>

              {selectedRecord.medications && (
                <div>
                  <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                    Prescribed Medications / Plan
                  </strong>
                  <div className="alert info">{selectedRecord.medications}</div>
                </div>
              )}

              <div>
                <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 8 }}>
                  Recorded Vitals Snapshot
                </strong>
                <div className="vitals-grid">
                  <div className="vital-tile"><span>Blood Pressure</span><strong>{selectedRecord.vitals?.systolicBP}/{selectedRecord.vitals?.diastolicBP} mmHg</strong></div>
                  <div className="vital-tile"><span>Fasting Glucose</span><strong>{selectedRecord.vitals?.glucose} mg/dL</strong></div>
                  <div className="vital-tile"><span>Heart Rate</span><strong>{selectedRecord.vitals?.heartRate} bpm</strong></div>
                  <div className="vital-tile"><span>SpO2</span><strong>{selectedRecord.vitals?.spo2}%</strong></div>
                  <div className="vital-tile"><span>BMI</span><strong>{selectedRecord.vitals?.bmi}</strong></div>
                  <div className="vital-tile">
                    <span>Attachment</span>
                    <strong style={{ fontSize: 12.5, wordBreak: 'break-word' }}>
                      {selectedRecord.attachment ? selectedRecord.attachment.name : 'None'}
                    </strong>
                  </div>
                </div>
              </div>

              {selectedRecord.history?.length > 0 && (
                <div>
                  <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>
                    Previous Version Audit Trail
                  </strong>
                  <div className="stack-14" style={{ gap: 6 }}>
                    {selectedRecord.history.map((h, i) => (
                      <div key={i} className="hash-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                        <div>
                          <strong>v{h.version}: {h.title}</strong> — {h.diagnosis}
                        </div>
                        <span className="mono" style={{ color: 'var(--text-muted)' }}>Block #{h.blockIndex}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary btn-sm" onClick={() => handleExportProof(selectedRecord)}>
                <Download size={14} /> Export SHA-256 Proof
              </button>
              {currentUser.role === 'hospital' &&
                getPermission(selectedRecord.patientId, currentUser.id)?.scope === 'read_write' && (
                  <button className="btn btn-primary btn-sm" onClick={() => openEditRecord(selectedRecord)}>
                    <Edit3 size={14} /> Update Record
                  </button>
                )}
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedRecord(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== UPLOAD / EDIT RECORD MODAL ==================== */}
      {recordModal.open && (
        <div className="modal-overlay" onClick={() => setRecordModal({ open: false, mode: 'create', targetId: null })}>
          <form className="modal lg" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveRecord}>
            <div className="modal-header">
              <div>
                <h3>{recordModal.mode === 'create' ? 'Upload New Medical Record' : `Update Record (${recordModal.targetId})`}</h3>
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Automatically computes SHA-256 digest and appends a new linked block to the blockchain ledger
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setRecordModal({ open: false, mode: 'create', targetId: null })}>
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              {formError && <div className="alert danger">{formError}</div>}

              <div className="form-grid-2">
                <div className="field">
                  <label>Patient</label>
                  <select
                    className="select"
                    value={recordForm.patientId}
                    disabled={recordModal.mode === 'edit'}
                    onChange={(e) => setRecordForm((p) => ({ ...p, patientId: e.target.value }))}
                  >
                    {accessiblePatients
                      .filter((pt) => getPermission(pt.id, currentUser.id)?.scope === 'read_write')
                      .map((pt) => (
                        <option key={pt.id} value={pt.id}>{pt.name} ({pt.id})</option>
                      ))}
                  </select>
                </div>
                <div className="field">
                  <label>Record Category</label>
                  <select className="select" value={recordForm.type} onChange={(e) => setRecordForm((p) => ({ ...p, type: e.target.value }))}>
                    {RECORD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label>Record Title *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g., Cardiology Follow-up Report"
                    value={recordForm.title}
                    onChange={(e) => setRecordForm((p) => ({ ...p, title: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Date</label>
                  <input
                    type="date"
                    className="input"
                    value={recordForm.date}
                    onChange={(e) => setRecordForm((p) => ({ ...p, date: e.target.value }))}
                  />
                </div>
              </div>

              <div className="form-grid-3">
                <div className="field">
                  <label>Attending Doctor</label>
                  <input
                    className="input"
                    value={recordForm.doctorName}
                    onChange={(e) => setRecordForm((p) => ({ ...p, doctorName: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Primary Diagnosis *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g., Stage 1 Hypertension"
                    value={recordForm.diagnosis}
                    onChange={(e) => setRecordForm((p) => ({ ...p, diagnosis: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Severity</label>
                  <select className="select" value={recordForm.severity} onChange={(e) => setRecordForm((p) => ({ ...p, severity: e.target.value }))}>
                    <option value="Low">Low</option>
                    <option value="Moderate">Moderate</option>
                    <option value="High">High</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label>Clinical Summary &amp; Notes *</label>
                <textarea
                  className="textarea"
                  required
                  placeholder="Enter key clinical findings, test interpretations, and follow-up plan..."
                  value={recordForm.summary}
                  onChange={(e) => setRecordForm((p) => ({ ...p, summary: e.target.value }))}
                />
              </div>

              <div className="field">
                <label>Prescriptions / Medications</label>
                <input
                  className="input"
                  placeholder="e.g., Telmisartan 40mg OD, Vitamin D3 1000 IU"
                  value={recordForm.medications}
                  onChange={(e) => setRecordForm((p) => ({ ...p, medications: e.target.value }))}
                />
              </div>

              <div>
                <strong style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', marginBottom: 8 }}>
                  Vitals Snapshot (feeds AI/ML Risk Engine)
                </strong>
                <div className="form-grid-3">
                  <div className="field">
                    <label>Systolic BP (mmHg)</label>
                    <input type="number" className="input" value={recordForm.systolicBP} onChange={(e) => setRecordForm((p) => ({ ...p, systolicBP: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label>Diastolic BP (mmHg)</label>
                    <input type="number" className="input" value={recordForm.diastolicBP} onChange={(e) => setRecordForm((p) => ({ ...p, diastolicBP: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label>Fasting Glucose (mg/dL)</label>
                    <input type="number" className="input" value={recordForm.glucose} onChange={(e) => setRecordForm((p) => ({ ...p, glucose: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label>Heart Rate (bpm)</label>
                    <input type="number" className="input" value={recordForm.heartRate} onChange={(e) => setRecordForm((p) => ({ ...p, heartRate: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label>SpO2 (%)</label>
                    <input type="number" className="input" value={recordForm.spo2} onChange={(e) => setRecordForm((p) => ({ ...p, spo2: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label>BMI</label>
                    <input type="number" step="0.1" className="input" value={recordForm.bmi} onChange={(e) => setRecordForm((p) => ({ ...p, bmi: e.target.value }))} />
                  </div>
                </div>
              </div>

              <div className="field">
                <label>Optional Report Attachment (digested via SHA-256 locally)</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Choose File
                    <input type="file" hidden onChange={handleAttachmentSelect} />
                  </label>
                  {recordForm.attachment ? (
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent)' }}>
                      {recordForm.attachment.name} • SHA-256: {shortHash(recordForm.attachment.sha256, 8)}
                    </span>
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No file selected</span>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setRecordModal({ open: false, mode: 'create', targetId: null })}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                <ShieldCheck size={16} />
                {recordModal.mode === 'create' ? 'Anchor & Save Record' : 'Sign Update & Append Block'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}

// ==================== HOSPITAL ACCESS CARD ====================
function HospitalAccessCard({ hospital, permission, onAuthorize, onRevoke }) {
  const [scope, setScope] = useState(permission?.scope || 'read_write');
  const isAuthorized = Boolean(permission);

  return (
    <div className="hospital-card">
      <div className="hospital-card-head">
        <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
          <div className="avatar">{getInitials(hospital.name)}</div>
          <div>
            <strong style={{ fontSize: 15 }}>{hospital.name}</strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{hospital.specialty}</div>
          </div>
        </div>
        <span className={`badge ${isAuthorized ? 'green' : 'gray'}`}>
          {isAuthorized ? 'Authorized' : 'No Access'}
        </span>
      </div>

      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'grid', gap: 3 }}>
        <span><strong>Hospital ID:</strong> <span className="mono">{hospital.id}</span></span>
        <span><strong>License:</strong> {hospital.licenseNo}</span>
        <span><strong>Location:</strong> {hospital.city}</span>
        {isAuthorized && <span><strong>Granted:</strong> {formatDate(permission.grantedAt)}</span>}
      </div>

      <div className="divider" />

      <div className="field">
        <label style={{ fontSize: 11.5 }}>Permission Level</label>
        <select className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="read_write">Read &amp; Update Records</option>
          <option value="read">Read Only</option>
        </select>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-accent btn-sm" style={{ flex: 1 }} onClick={() => onAuthorize(scope)}>
          <UserCheck size={14} /> {isAuthorized ? 'Update Scope' : 'Authorize'}
        </button>
        {isAuthorized && (
          <button className="btn btn-danger-outline btn-sm" onClick={onRevoke}>
            Revoke
          </button>
        )}
      </div>
    </div>
  );
}

// ==================== AUTH PORTAL ====================
function AuthPortal({ onLogin, onRegister, stats }) {
  const [mode, setMode] = useState('login');
  const [role, setRole] = useState('patient');
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
    age: 32,
    gender: 'Male',
    bloodGroup: 'O+',
    allergies: '',
    specialty: '',
    licenseNo: '',
    city: '',
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    if (!form.email.trim() || !form.password) {
      setError('Please enter your email and password.');
      return;
    }
    if (mode === 'login') {
      const res = onLogin(form.email, form.password);
      if (!res.ok) setError(res.error);
    } else {
      if (!form.name.trim()) {
        setError('Please enter your full name or hospital name.');
        return;
      }
      if (form.password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (form.password !== form.confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      const res = onRegister({ ...form, role });
      if (!res.ok) setError(res.error);
    }
  };

  return (
    <div className="auth-shell">
      <section className="auth-hero">
        <div className="auth-brand">
          <div className="brand-mark brand-mark-light">
            <ShieldCheck size={22} />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 19 }}>MedChain AI</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.8)' }}>Healthcare Blockchain Platform</div>
          </div>
        </div>

        <div style={{ marginTop: 18, marginBottom: 18 }}>
          <h1>Blockchain-Secured Medical Records with AI/ML Intelligence</h1>
          <p className="auth-hero-sub">
            Empowering patients and hospitals with tamper-evident SHA-256 record verification, instant hospital access authorization, and live clinical pattern analytics.
          </p>

          <div className="auth-feature-list">
            <div className="auth-feature-item">
              <div className="auth-feature-icon"><ShieldCheck size={18} /></div>
              <div>
                <strong>Cryptographic SHA-256 Ledger</strong>
                <span>Every prescription, lab report, and diagnosis is hash-linked and continuously verified for tampering.</span>
              </div>
            </div>
            <div className="auth-feature-item">
              <div className="auth-feature-icon"><KeyRound size={18} /></div>
              <div>
                <strong>Patient-Controlled Hospital Sharing</strong>
                <span>Grant Read-Only or Read &amp; Update access to any registered hospital with one-click revocation.</span>
              </div>
            </div>
            <div className="auth-feature-item">
              <div className="auth-feature-icon"><Brain size={18} /></div>
              <div>
                <strong>Real-Time AI/ML Health Insights</strong>
                <span>Automatic risk scoring, Z-score vital anomaly detection, and OLS linear trend projections.</span>
              </div>
            </div>
          </div>
        </div>

        <div className="auth-hero-footer">
          <div className="auth-hero-stat">
            <b>{stats.hospitals}</b>
            <span>Hospitals</span>
          </div>
          <div className="auth-hero-stat">
            <b>{stats.patients}</b>
            <span>Patients</span>
          </div>
          <div className="auth-hero-stat">
            <b>{stats.records}</b>
            <span>Records Anchored</span>
          </div>
          <div className="auth-hero-stat">
            <b>{stats.blocks}</b>
            <span>SHA-256 Blocks</span>
          </div>
        </div>
      </section>

      <section className="auth-form-pane">
        <div className="auth-card">
          <h2>{mode === 'login' ? 'Sign in to MedChain AI' : 'Create an account'}</h2>
          <p className="auth-card-sub">
            {mode === 'login'
              ? 'Access your clinical dashboard, records, and AI analytics.'
              : 'Register as a patient or licensed healthcare provider.'}
          </p>

          <div className="segmented">
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => { setMode('login'); setError(''); }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => { setMode('register'); setError(''); }}
            >
              <UserPlus size={14} /> Register
            </button>
          </div>

          {mode === 'register' && (
            <div className="segmented" style={{ marginTop: 10 }}>
              <button type="button" className={role === 'patient' ? 'active' : ''} onClick={() => setRole('patient')}>
                <User size={14} /> Patient
              </button>
              <button type="button" className={role === 'hospital' ? 'active' : ''} onClick={() => setRole('hospital')}>
                <Building2 size={14} /> Hospital
              </button>
            </div>
          )}

          <form className="form-stack" style={{ marginTop: 18 }} onSubmit={handleSubmit}>
            {error && <div className="alert danger">{error}</div>}

            {mode === 'register' && (
              <div className="field">
                <label>{role === 'hospital' ? 'Hospital / Clinic Name' : 'Full Name'}</label>
                <input
                  className="input"
                  required
                  placeholder={role === 'hospital' ? 'e.g., Sunrise Medical Center' : 'e.g., Priya Nair'}
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
            )}

            <div className="field">
              <label>Email Address</label>
              <input
                type="email"
                className="input"
                required
                placeholder="you@example.com"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              />
            </div>

            {mode === 'register' && role === 'patient' && (
              <div className="form-grid-3">
                <div className="field">
                  <label>Age</label>
                  <input type="number" className="input" min={1} max={120} value={form.age} onChange={(e) => setForm((p) => ({ ...p, age: e.target.value }))} />
                </div>
                <div className="field">
                  <label>Gender</label>
                  <select className="select" value={form.gender} onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value }))}>
                    <option>Male</option>
                    <option>Female</option>
                    <option>Other</option>
                  </select>
                </div>
                <div className="field">
                  <label>Blood Group</label>
                  <select className="select" value={form.bloodGroup} onChange={(e) => setForm((p) => ({ ...p, bloodGroup: e.target.value }))}>
                    {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((b) => <option key={b}>{b}</option>)}
                  </select>
                </div>
              </div>
            )}

            {mode === 'register' && role === 'hospital' && (
              <div className="form-grid-2">
                <div className="field">
                  <label>Specialty</label>
                  <input className="input" placeholder="e.g., Cardiology" value={form.specialty} onChange={(e) => setForm((p) => ({ ...p, specialty: e.target.value }))} />
                </div>
                <div className="field">
                  <label>City</label>
                  <input className="input" placeholder="e.g., Hyderabad" value={form.city} onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))} />
                </div>
              </div>
            )}

            <div className={mode === 'register' ? 'form-grid-2' : 'field'}>
              <div className="field">
                <label>Password</label>
                <input
                  type="password"
                  className="input"
                  required
                  placeholder="••••••••"
                  value={form.password}
                  onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                />
              </div>
              {mode === 'register' && (
                <div className="field">
                  <label>Confirm Password</label>
                  <input
                    type="password"
                    className="input"
                    required
                    placeholder="••••••••"
                    value={form.confirmPassword}
                    onChange={(e) => setForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                  />
                </div>
              )}
            </div>

            <button id="auth-submit-btn" type="submit" className="btn btn-primary" style={{ marginTop: 4, width: '100%' }}>
              {mode === 'login' ? 'Sign In' : `Register as ${role === 'hospital' ? 'Hospital' : 'Patient'}`}
            </button>
          </form>

          <div className="demo-box">
            <div className="demo-box-title">Quick Demo Login (One Click)</div>
            <div className="demo-grid">
              <button
                type="button"
                id="demo-hospital-btn"
                className="demo-btn"
                onClick={() => onLogin('admin@apollocity.org', 'password123')}
              >
                <strong>Apollo City Hospital</strong>
                <span>Hospital Portal • HSP-101</span>
              </button>
              <button
                type="button"
                id="demo-hospital2-btn"
                className="demo-btn"
                onClick={() => onLogin('records@mercyheart.org', 'password123')}
              >
                <strong>Mercy Neuro &amp; Heart</strong>
                <span>Hospital Portal • HSP-103</span>
              </button>
              <button
                type="button"
                id="demo-patient-btn"
                className="demo-btn"
                onClick={() => onLogin('aarav@patient.com', 'password123')}
              >
                <strong>Aarav Sharma</strong>
                <span>Patient Portal • PAT-1001</span>
              </button>
              <button
                type="button"
                id="demo-patient2-btn"
                className="demo-btn"
                onClick={() => onLogin('rohan@patient.com', 'password123')}
              >
                <strong>Rohan Verma</strong>
                <span>High-Risk Case • PAT-1003</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// ==================== TOAST NOTIFICATIONS ====================
function ToastStack({ toasts }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-container" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          {t.type === 'error' ? <ShieldAlert size={16} /> : <CheckCircle2 size={16} />}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
