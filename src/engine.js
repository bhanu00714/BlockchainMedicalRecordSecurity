// MedChain AI — Core Storage, SHA-256 Blockchain Engine & AI/ML Analytics
export const STORAGE_KEY = 'medchain_ai_state_v1';
export const SESSION_KEY = 'medchain_ai_session_v1';

// ---------------------------------------------------------------------------
// 1. REAL SHA-256 HASHING (Web Crypto API + Pure-JS fallback for HTTP LAN IPs)
// ---------------------------------------------------------------------------
function sha256Fallback(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const maxWord = Math.pow(2, 32);
  let result = '';
  const words = [];
  const asciiBitLength = ascii.length * 8;
  let hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};

  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    hash = hash.slice(0, 8);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? 0 : '') + b.toString(16);
    }
  }
  return result;
}

export async function sha256Hex(input) {
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  try {
    if (window.crypto && window.crypto.subtle) {
      const bytes = new TextEncoder().encode(text);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if Web Crypto is unavailable
  }
  const utf8 = unescape(encodeURIComponent(text));
  return sha256Fallback(utf8);
}

export async function sha256BufferHex(arrayBuffer) {
  try {
    if (window.crypto && window.crypto.subtle) {
      const digest = await window.crypto.subtle.digest('SHA-256', arrayBuffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback
  }
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  for (let i = 0; i < Math.min(bytes.length, 65536); i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return sha256Fallback(binary);
}

// Canonical payload hashed onto the blockchain for every medical record
export function buildRecordCanonicalPayload(record) {
  return JSON.stringify({
    id: record.id,
    patientId: record.patientId,
    hospitalId: record.hospitalId,
    doctorName: record.doctorName,
    type: record.type,
    title: record.title,
    date: record.date,
    diagnosis: record.diagnosis,
    severity: record.severity,
    summary: record.summary,
    medications: (record.medications || '').trim(),
    vitals: {
      systolicBP: Number(record.vitals?.systolicBP || 0),
      diastolicBP: Number(record.vitals?.diastolicBP || 0),
      heartRate: Number(record.vitals?.heartRate || 0),
      glucose: Number(record.vitals?.glucose || 0),
      spo2: Number(record.vitals?.spo2 || 0),
      bmi: Number(record.vitals?.bmi || 0),
    },
    attachmentHash: record.attachment?.sha256 || '',
    version: record.version || 1,
  });
}

export async function computeBlockHash(block, dataPayload) {
  const preimage = JSON.stringify({
    index: block.index,
    timestamp: block.timestamp,
    previousHash: block.previousHash,
    action: block.action,
    recordId: block.recordId || 'GENESIS',
    actorId: block.actorId || 'SYSTEM',
    dataHash: await sha256Hex(dataPayload),
    nonce: block.nonce || 0,
  });
  return sha256Hex(preimage);
}

export async function verifyBlockchain(blockchain, records) {
  const recordMap = Object.fromEntries(records.map((r) => [r.id, r]));
  const latestBlockByRecord = {};

  for (const blk of blockchain) {
    if (blk.recordId) latestBlockByRecord[blk.recordId] = blk.index;
  }

  const blockResults = [];
  const recordStatus = {};
  let validCount = 0;
  let chainBrokenFrom = null;

  for (let i = 0; i < blockchain.length; i++) {
    const blk = blockchain[i];
    const prevBlock = i > 0 ? blockchain[i - 1] : null;
    const prevLinkValid = i === 0 ? blk.previousHash === '0'.repeat(64) : blk.previousHash === prevBlock.hash;

    let payloadValid = true;
    let recalculatedHash = blk.hash;
    let expectedDataHash = blk.dataHash;

    if (blk.action === 'GENESIS') {
      const payload = blk.snapshot || 'MEDCHAIN_GENESIS_BLOCK_V1';
      expectedDataHash = await sha256Hex(payload);
      recalculatedHash = await computeBlockHash(blk, payload);
      payloadValid = expectedDataHash === blk.dataHash && recalculatedHash === blk.hash;
    } else if (blk.recordId && latestBlockByRecord[blk.recordId] === blk.index && recordMap[blk.recordId]) {
      // Live record compared directly against its latest anchored block
      const livePayload = buildRecordCanonicalPayload(recordMap[blk.recordId]);
      expectedDataHash = await sha256Hex(livePayload);
      recalculatedHash = await computeBlockHash(blk, livePayload);
      payloadValid = expectedDataHash === blk.dataHash && recalculatedHash === blk.hash;
      recordStatus[blk.recordId] = {
        verified: payloadValid && prevLinkValid && chainBrokenFrom === null,
        contentMatch: payloadValid,
        linkMatch: prevLinkValid,
        blockIndex: blk.index,
        storedHash: blk.hash,
        computedHash: recalculatedHash,
        storedDataHash: blk.dataHash,
        computedDataHash: expectedDataHash,
      };
    } else {
      // Historical block verified against its anchored snapshot
      const histPayload = blk.snapshot || '';
      expectedDataHash = await sha256Hex(histPayload);
      recalculatedHash = await computeBlockHash(blk, histPayload);
      payloadValid = expectedDataHash === blk.dataHash && recalculatedHash === blk.hash;
    }

    if (!payloadValid || !prevLinkValid) {
      if (chainBrokenFrom === null) chainBrokenFrom = i;
    }

    const blockValid = payloadValid && prevLinkValid;
    if (blockValid) validCount++;

    blockResults.push({
      index: blk.index,
      valid: blockValid,
      payloadValid,
      prevLinkValid,
      downstreamAffected: chainBrokenFrom !== null && i > chainBrokenFrom,
      recalculatedHash,
      expectedDataHash,
      storedHash: blk.hash,
      storedDataHash: blk.dataHash,
    });
  }

  return {
    isChainValid: chainBrokenFrom === null && validCount === blockchain.length,
    totalBlocks: blockchain.length,
    validBlocks: validCount,
    tamperedBlocks: blockchain.length - validCount,
    chainBrokenFrom,
    blockResults,
    recordStatus,
    verifiedAt: new Date().toISOString(),
  };
}

export async function appendRecordBlock({ blockchain, record, action, actorId, actorName }) {
  const prev = blockchain[blockchain.length - 1];
  const payload = buildRecordCanonicalPayload(record);
  const dataHash = await sha256Hex(payload);
  const index = blockchain.length;
  const timestamp = new Date().toISOString();
  const nonce = Math.floor(1000 + Math.random() * 8999);
  const draft = {
    index,
    timestamp,
    previousHash: prev.hash,
    action,
    recordId: record.id,
    recordTitle: record.title,
    patientId: record.patientId,
    actorId,
    actorName,
    dataHash,
    snapshot: payload,
    nonce,
  };
  const hash = await computeBlockHash(draft, payload);
  return { ...draft, hash };
}

// ---------------------------------------------------------------------------
// 2. SEED DATA (Realistic sample hospitals, patients, records, permissions)
// ---------------------------------------------------------------------------
const SEED_USERS = [
  {
    id: 'HSP-101',
    role: 'hospital',
    name: 'Apollo City Hospital',
    email: 'admin@apollocity.org',
    password: 'password123',
    specialty: 'Cardiology & Multi-Specialty',
    licenseNo: 'MED-REG-88421',
    city: 'Bengaluru',
    phone: '+91 80 4123 9000',
    createdAt: '2025-11-10',
  },
  {
    id: 'HSP-102',
    role: 'hospital',
    name: 'GreenLeaf Diagnostics & Care',
    email: 'care@greenleafhealth.org',
    password: 'password123',
    specialty: 'Endocrinology & Pathology',
    licenseNo: 'MED-REG-55309',
    city: 'Mumbai',
    phone: '+91 22 6190 4420',
    createdAt: '2025-12-02',
  },
  {
    id: 'HSP-103',
    role: 'hospital',
    name: 'Mercy Neuro & Heart Institute',
    email: 'records@mercyheart.org',
    password: 'password123',
    specialty: 'Neurology & Cardiac Imaging',
    licenseNo: 'MED-REG-77104',
    city: 'Delhi NCR',
    phone: '+91 11 4908 2210',
    createdAt: '2026-01-14',
  },
  {
    id: 'PAT-1001',
    role: 'patient',
    name: 'Aarav Sharma',
    email: 'aarav@patient.com',
    password: 'password123',
    age: 46,
    gender: 'Male',
    bloodGroup: 'O+',
    phone: '+91 98450 22310',
    allergies: 'Penicillin',
    createdAt: '2025-11-18',
  },
  {
    id: 'PAT-1002',
    role: 'patient',
    name: 'Maya Patel',
    email: 'maya@patient.com',
    password: 'password123',
    age: 34,
    gender: 'Female',
    bloodGroup: 'A+',
    phone: '+91 98201 77412',
    allergies: 'None known',
    createdAt: '2025-12-05',
  },
  {
    id: 'PAT-1003',
    role: 'patient',
    name: 'Rohan Verma',
    email: 'rohan@patient.com',
    password: 'password123',
    age: 58,
    gender: 'Male',
    bloodGroup: 'B+',
    phone: '+91 99102 65098',
    allergies: 'Sulfa drugs',
    createdAt: '2026-01-08',
  },
  {
    id: 'PAT-1004',
    role: 'patient',
    name: 'Ananya Iyer',
    email: 'ananya@patient.com',
    password: 'password123',
    age: 29,
    gender: 'Female',
    bloodGroup: 'AB+',
    phone: '+91 94441 18824',
    allergies: 'Dust mites',
    createdAt: '2026-02-11',
  },
];

const SEED_RECORDS = [
  {
    id: 'REC-2001',
    patientId: 'PAT-1001',
    hospitalId: 'HSP-101',
    doctorName: 'Dr. Kavita Rao',
    type: 'Lab Report',
    title: 'Comprehensive Metabolic & Lipid Panel',
    date: '2026-07-12',
    diagnosis: 'Borderline Hypertension',
    severity: 'Moderate',
    summary: 'Fasting glucose slightly above baseline; LDL cholesterol moderately elevated. Advised DASH diet, 30 min daily walk, and repeat panel in 6 weeks.',
    medications: 'Amlodipine 5mg once daily',
    vitals: { systolicBP: 136, diastolicBP: 86, heartRate: 76, glucose: 118, spo2: 98, bmi: 26.8 },
    version: 1,
    updatedAt: '2026-07-12T09:15:00.000Z',
    history: [],
  },
  {
    id: 'REC-2002',
    patientId: 'PAT-1001',
    hospitalId: 'HSP-102',
    doctorName: 'Dr. Vikram Nair',
    type: 'Prescription',
    title: 'Cardio-Metabolic Follow-up Rx',
    date: '2026-09-04',
    diagnosis: 'Pre-Diabetes / HTN',
    severity: 'Moderate',
    summary: 'Patient reports good adherence to low-sodium diet. Home BP averaging 138/88. Added low-dose Metformin after HbA1c reached 6.1%.',
    medications: 'Amlodipine 5mg OD, Metformin 500mg BD with meals',
    vitals: { systolicBP: 141, diastolicBP: 89, heartRate: 79, glucose: 134, spo2: 97, bmi: 27.1 },
    version: 1,
    updatedAt: '2026-09-04T11:30:00.000Z',
    history: [],
  },
  {
    id: 'REC-2003',
    patientId: 'PAT-1001',
    hospitalId: 'HSP-101',
    doctorName: 'Dr. Kavita Rao',
    type: 'Diagnosis',
    title: 'Quarterly Cardiac Review',
    date: '2026-11-18',
    diagnosis: 'Hypertension Stage 1',
    severity: 'Moderate',
    summary: 'Mild upward trend in fasting glucose and systolic BP noted over 4 months. Scheduled ECG and stress test; reinforced medication adherence.',
    medications: 'Telmisartan 40mg OD, Metformin 500mg BD',
    vitals: { systolicBP: 146, diastolicBP: 92, heartRate: 83, glucose: 149, spo2: 97, bmi: 27.6 },
    version: 1,
    updatedAt: '2026-11-18T14:20:00.000Z',
    history: [],
  },
  {
    id: 'REC-2004',
    patientId: 'PAT-1002',
    hospitalId: 'HSP-101',
    doctorName: 'Dr. Priya Menon',
    type: 'Lab Report',
    title: 'Annual Wellness Blood Work',
    date: '2026-08-03',
    diagnosis: 'Normal Wellness Screening',
    severity: 'Low',
    summary: 'Complete blood count, thyroid panel, vitamin D, and fasting glucose all within optimal reference ranges.',
    medications: 'Vitamin D3 1000 IU daily supplement',
    vitals: { systolicBP: 114, diastolicBP: 74, heartRate: 68, glucose: 88, spo2: 99, bmi: 21.6 },
    version: 1,
    updatedAt: '2026-08-03T08:45:00.000Z',
    history: [],
  },
  {
    id: 'REC-2005',
    patientId: 'PAT-1002',
    hospitalId: 'HSP-102',
    doctorName: 'Dr. Neha Kapoor',
    type: 'Vaccination',
    title: 'Seasonal Influenza Immunization',
    date: '2026-10-21',
    diagnosis: 'Preventive Care',
    severity: 'Low',
    summary: 'Quadrivalent inactivated influenza vaccine administered in left deltoid. No acute adverse reactions after 20-minute observation.',
    medications: 'None required',
    vitals: { systolicBP: 116, diastolicBP: 76, heartRate: 70, glucose: 91, spo2: 99, bmi: 21.8 },
    version: 1,
    updatedAt: '2026-10-21T16:10:00.000Z',
    history: [],
  },
  {
    id: 'REC-2006',
    patientId: 'PAT-1003',
    hospitalId: 'HSP-101',
    doctorName: 'Dr. Arvind Mehta',
    type: 'Imaging / Scan',
    title: '2D Echocardiogram & Doppler Study',
    date: '2026-08-29',
    diagnosis: 'Type 2 Diabetes & CAD Risk',
    severity: 'High',
    summary: 'Mild left ventricular hypertrophy observed. Ejection fraction preserved at 56%. Recommend tight glycemic and blood pressure control.',
    medications: 'Atorvastatin 20mg HS, Metformin 1000mg BD, Losartan 50mg OD',
    vitals: { systolicBP: 158, diastolicBP: 96, heartRate: 92, glucose: 196, spo2: 95, bmi: 30.2 },
    version: 1,
    updatedAt: '2026-08-29T10:05:00.000Z',
    history: [],
  },
  {
    id: 'REC-2007',
    patientId: 'PAT-1003',
    hospitalId: 'HSP-103',
    doctorName: 'Dr. Sameer Kulkarni',
    type: 'Discharge Summary',
    title: 'Observation Discharge — Hyperglycemia',
    date: '2026-11-28',
    diagnosis: 'Uncontrolled Type 2 Diabetes',
    severity: 'High',
    summary: 'Admitted for 24-hour stabilization due to fasting glucose spike (224 mg/dL) and elevated BP. Discharged stable with basal insulin adjustment.',
    medications: 'Insulin Glargine 12 units HS, Atorvastatin 20mg HS, Losartan 50mg OD',
    vitals: { systolicBP: 162, diastolicBP: 98, heartRate: 96, glucose: 214, spo2: 94, bmi: 30.8 },
    version: 1,
    updatedAt: '2026-11-28T17:40:00.000Z',
    history: [],
  },
  {
    id: 'REC-2008',
    patientId: 'PAT-1004',
    hospitalId: 'HSP-101',
    doctorName: 'Dr. Priya Menon',
    type: 'Prescription',
    title: 'Seasonal Allergic Rhinitis Plan',
    date: '2026-10-09',
    diagnosis: 'Allergic Rhinitis',
    severity: 'Low',
    summary: 'Intermittent nasal congestion triggered by seasonal dust exposure. Vitals healthy; prescribed intranasal spray and oral antihistamine PRN.',
    medications: 'Cetirizine 10mg PRN, Fluticasone nasal spray',
    vitals: { systolicBP: 112, diastolicBP: 72, heartRate: 66, glucose: 86, spo2: 99, bmi: 20.9 },
    version: 1,
    updatedAt: '2026-10-09T12:15:00.000Z',
    history: [],
  },
  {
    id: 'REC-2009',
    patientId: 'PAT-1004',
    hospitalId: 'HSP-102',
    doctorName: 'Dr. Neha Kapoor',
    type: 'Lab Report',
    title: 'CBC & Iron Studies Follow-up',
    date: '2026-12-06',
    diagnosis: 'Mild Iron Deficiency',
    severity: 'Low',
    summary: 'Hemoglobin 11.4 g/dL, ferritin borderline low. Recommended dietary iron enrichment and gentle oral supplementation for 8 weeks.',
    medications: 'Ferrous Ascorbate 100mg OD after lunch',
    vitals: { systolicBP: 110, diastolicBP: 70, heartRate: 71, glucose: 89, spo2: 99, bmi: 20.7 },
    version: 1,
    updatedAt: '2026-12-06T09:50:00.000Z',
    history: [],
  },
];

const SEED_PERMISSIONS = [
  { id: 'PRM-1', patientId: 'PAT-1001', hospitalId: 'HSP-101', scope: 'read_write', status: 'authorized', grantedAt: '2025-11-18' },
  { id: 'PRM-2', patientId: 'PAT-1001', hospitalId: 'HSP-102', scope: 'read_write', status: 'authorized', grantedAt: '2026-06-20' },
  { id: 'PRM-3', patientId: 'PAT-1002', hospitalId: 'HSP-101', scope: 'read_write', status: 'authorized', grantedAt: '2025-12-05' },
  { id: 'PRM-4', patientId: 'PAT-1002', hospitalId: 'HSP-102', scope: 'read', status: 'authorized', grantedAt: '2026-10-01' },
  { id: 'PRM-5', patientId: 'PAT-1003', hospitalId: 'HSP-101', scope: 'read_write', status: 'authorized', grantedAt: '2026-01-08' },
  { id: 'PRM-6', patientId: 'PAT-1003', hospitalId: 'HSP-103', scope: 'read_write', status: 'authorized', grantedAt: '2026-11-26' },
  { id: 'PRM-7', patientId: 'PAT-1004', hospitalId: 'HSP-101', scope: 'read_write', status: 'authorized', grantedAt: '2026-02-11' },
  { id: 'PRM-8', patientId: 'PAT-1004', hospitalId: 'HSP-102', scope: 'read_write', status: 'authorized', grantedAt: '2026-11-15' },
];

export async function createSeedState() {
  const genesisPayload = 'MEDCHAIN_AI_GENESIS::2025-11-01::NETWORK_MAINNET';
  const genesisDataHash = await sha256Hex(genesisPayload);
  const genesisDraft = {
    index: 0,
    timestamp: '2025-11-01T00:00:00.000Z',
    previousHash: '0'.repeat(64),
    action: 'GENESIS',
    recordId: null,
    recordTitle: 'MedChain AI Genesis Block',
    patientId: null,
    actorId: 'SYSTEM',
    actorName: 'MedChain Network Authority',
    dataHash: genesisDataHash,
    snapshot: genesisPayload,
    nonce: 2025,
  };
  const genesisHash = await computeBlockHash(genesisDraft, genesisPayload);
  const blockchain = [{ ...genesisDraft, hash: genesisHash }];

  const hospitalMap = Object.fromEntries(SEED_USERS.filter((u) => u.role === 'hospital').map((u) => [u.id, u.name]));
  const records = SEED_RECORDS.map((r) => ({ ...r, vitals: { ...r.vitals }, history: [] }));

  for (const rec of records) {
    const blk = await appendRecordBlock({
      blockchain,
      record: rec,
      action: 'CREATE',
      actorId: rec.hospitalId,
      actorName: hospitalMap[rec.hospitalId] || rec.hospitalId,
    });
    blockchain.push(blk);
    rec.blockIndex = blk.index;
    rec.blockHash = blk.hash;
  }

  const accessLogs = [
    {
      id: 'LOG-1',
      patientId: 'PAT-1001',
      hospitalId: 'HSP-102',
      action: 'GRANTED',
      scope: 'read_write',
      timestamp: '2026-06-20T10:15:00.000Z',
      consentHash: (await sha256Hex('PAT-1001|HSP-102|GRANTED|read_write|2026-06-20')).slice(0, 24),
    },
    {
      id: 'LOG-2',
      patientId: 'PAT-1003',
      hospitalId: 'HSP-103',
      action: 'GRANTED',
      scope: 'read_write',
      timestamp: '2026-11-26T09:00:00.000Z',
      consentHash: (await sha256Hex('PAT-1003|HSP-103|GRANTED|read_write|2026-11-26')).slice(0, 24),
    },
    {
      id: 'LOG-3',
      patientId: 'PAT-1004',
      hospitalId: 'HSP-102',
      action: 'GRANTED',
      scope: 'read_write',
      timestamp: '2026-11-15T14:40:00.000Z',
      consentHash: (await sha256Hex('PAT-1004|HSP-102|GRANTED|read_write|2026-11-15')).slice(0, 24),
    },
  ];

  return {
    users: SEED_USERS,
    records,
    permissions: SEED_PERMISSIONS,
    blockchain,
    accessLogs,
    tamperedBackups: {},
  };
}

export async function loadOrSeedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.blockchain) && parsed.blockchain.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Re-seed if localStorage is corrupted
  }
  const seeded = await createSeedState();
  saveState(seeded);
  return seeded;
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSavedSession(userId) {
  if (!userId) localStorage.removeItem(SESSION_KEY);
  else localStorage.setItem(SESSION_KEY, JSON.stringify({ userId }));
}

// ---------------------------------------------------------------------------
// 3. REAL CLIENT-SIDE AI / ML ANALYSIS ENGINE
//    - Multi-factor logistic-style Risk Scoring Model
//    - Z-Score Statistical Anomaly Detection
//    - Ordinary Least Squares (OLS) Linear Regression Trend Projection
//    - Diagnosis Pattern & Risk Clustering Summary
// ---------------------------------------------------------------------------
function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

export function computeRiskPrediction({ age = 40, systolicBP = 120, heartRate = 72, glucose = 95, spo2 = 98, bmi = 24 }) {
  // Feature engineering (clinical thresholds centered around healthy baselines)
  const fBP = Math.max(0, (systolicBP - 118) / 14);
  const fGlu = Math.max(0, (glucose - 98) / 30);
  const fHR = Math.max(0, (Math.abs(heartRate - 70) - 10) / 12);
  const fSpO2 = Math.max(0, (97 - spo2) / 1.8);
  const fBMI = Math.max(0, (bmi - 24) / 3.5);
  const fAge = Math.max(0, (age - 35) / 15);

  const z = -2.35 + fBP * 0.92 + fGlu * 1.05 + fHR * 0.55 + fSpO2 * 1.15 + fBMI * 0.48 + fAge * 0.42;
  const score = Math.round(Math.min(98, Math.max(5, sigmoid(z) * 100)));

  let tier = 'Low';
  let color = '#0d9468';
  let cluster = 'Stable Wellness Cluster';
  if (score >= 65) {
    tier = 'Elevated';
    color = '#d13438';
    cluster = 'High-Priority Cardio-Metabolic Cluster';
  } else if (score >= 35) {
    tier = 'Moderate';
    color = '#c87a08';
    cluster = 'Preventive Monitoring Cluster';
  }

  const factors = [
    { name: 'Blood Pressure', impact: Math.round(Math.min(100, fBP * 34)), value: `${systolicBP} mmHg` },
    { name: 'Fasting Glucose', impact: Math.round(Math.min(100, fGlu * 32)), value: `${glucose} mg/dL` },
    { name: 'Oxygen (SpO2)', impact: Math.round(Math.min(100, fSpO2 * 40)), value: `${spo2}%` },
    { name: 'BMI Index', impact: Math.round(Math.min(100, fBMI * 26)), value: `${Number(bmi).toFixed(1)}` },
    { name: 'Heart Rate', impact: Math.round(Math.min(100, fHR * 28)), value: `${heartRate} bpm` },
    { name: 'Age Factor', impact: Math.round(Math.min(100, fAge * 24)), value: `${age} yrs` },
  ].sort((a, b) => b.impact - a.impact);

  const recommendations = [];
  if (systolicBP >= 140) recommendations.push('Schedule ambulatory blood pressure monitoring and reduce sodium intake.');
  else if (systolicBP >= 130) recommendations.push('Track weekly home blood pressure readings and maintain regular aerobic activity.');
  if (glucose >= 140) recommendations.push('Order confirmatory HbA1c test and review glycemic control medication plan.');
  else if (glucose >= 110) recommendations.push('Monitor fasting glucose monthly and prioritize low-glycemic nutrition.');
  if (spo2 < 95) recommendations.push('Evaluate respiratory status promptly; SpO2 below 95% warrants clinical review.');
  if (bmi >= 28) recommendations.push('Incorporate structured weight and metabolic wellness coaching.');
  if (heartRate >= 90) recommendations.push('Assess resting heart rate trend and screen for stress or arrhythmia.');
  if (recommendations.length === 0) {
    recommendations.push('All biometric markers are within optimal ranges. Continue annual preventive screening.');
  }

  return { score, tier, color, cluster, factors, recommendations };
}

function linearRegression(points) {
  const n = points.length;
  if (n < 2) return { slope: 0, intercept: points[0]?.y || 0, r2: 0, projected: points[0]?.y || 0 };
  const sumX = points.reduce((s, p) => s + p.x, 0);
  const sumY = points.reduce((s, p) => s + p.y, 0);
  const sumXY = points.reduce((s, p) => s + p.x * p.y, 0);
  const sumX2 = points.reduce((s, p) => s + p.x * p.x, 0);
  const denom = n * sumX2 - sumX * sumX;
  const slope = denom === 0 ? 0 : (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  const meanY = sumY / n;
  const ssTot = points.reduce((s, p) => s + Math.pow(p.y - meanY, 2), 0);
  const ssRes = points.reduce((s, p) => s + Math.pow(p.y - (slope * p.x + intercept), 2), 0);
  const r2 = ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot);
  return {
    slope: Number(slope.toFixed(2)),
    intercept: Number(intercept.toFixed(2)),
    r2: Number(r2.toFixed(2)),
    projected: Number((slope * n + intercept).toFixed(1)),
  };
}

export function runClinicalMLAnalysis(patients, records) {
  const metricKeys = [
    { key: 'glucose', label: 'Fasting Glucose', unit: 'mg/dL' },
    { key: 'systolicBP', label: 'Systolic BP', unit: 'mmHg' },
    { key: 'heartRate', label: 'Heart Rate', unit: 'bpm' },
    { key: 'spo2', label: 'SpO2', unit: '%' },
    { key: 'bmi', label: 'BMI', unit: '' },
  ];

  // 1. Dataset means & std deviations for Z-score anomaly detection
  const stats = {};
  for (const m of metricKeys) {
    const vals = records.map((r) => Number(r.vitals?.[m.key])).filter((v) => !Number.isNaN(v) && v > 0);
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    const variance = vals.length ? vals.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / vals.length : 0;
    const std = Math.sqrt(variance) || 1;
    stats[m.key] = { ...m, mean: Number(mean.toFixed(1)), std: Number(std.toFixed(1)) };
  }

  // 2. Detect Z-score outliers across records (|z| >= 1.45)
  const anomalies = [];
  const patientMap = Object.fromEntries(patients.map((p) => [p.id, p]));
  for (const rec of records) {
    for (const m of metricKeys) {
      const val = Number(rec.vitals?.[m.key]);
      if (!val || Number.isNaN(val)) continue;
      const z = (val - stats[m.key].mean) / stats[m.key].std;
      if (Math.abs(z) >= 1.45) {
        anomalies.push({
          id: `${rec.id}-${m.key}`,
          recordId: rec.id,
          patientId: rec.patientId,
          patientName: patientMap[rec.patientId]?.name || rec.patientId,
          date: rec.date,
          metric: m.label,
          value: `${val}${m.unit ? ' ' + m.unit : ''}`,
          mean: `${stats[m.key].mean}${m.unit ? ' ' + m.unit : ''}`,
          zScore: Number(z.toFixed(2)),
          direction: z > 0 ? 'High' : 'Low',
          severity: Math.abs(z) >= 2.0 ? 'High' : 'Moderate',
        });
      }
    }
  }
  anomalies.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

  // 3. Per-patient risk scoring + OLS trend projection
  const patientInsights = patients.map((p) => {
    const pRecs = records
      .filter((r) => r.patientId === p.id)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    const latest = pRecs[pRecs.length - 1];
    const vitals = latest?.vitals || { systolicBP: 120, diastolicBP: 80, heartRate: 72, glucose: 95, spo2: 98, bmi: 23 };
    const prediction = computeRiskPrediction({ age: p.age || 35, ...vitals });

    const gluPts = pRecs.map((r, i) => ({ x: i, y: Number(r.vitals?.glucose || 0) })).filter((pt) => pt.y > 0);
    const bpPts = pRecs.map((r, i) => ({ x: i, y: Number(r.vitals?.systolicBP || 0) })).filter((pt) => pt.y > 0);

    return {
      patientId: p.id,
      patientName: p.name,
      age: p.age || 35,
      recordCount: pRecs.length,
      latestDate: latest?.date || '—',
      latestVitals: vitals,
      ...prediction,
      glucoseTrend: linearRegression(gluPts),
      bpTrend: linearRegression(bpPts),
      timeline: pRecs.map((r) => ({
        date: r.date.slice(5),
        fullDate: r.date,
        glucose: Number(r.vitals?.glucose || 0),
        systolicBP: Number(r.vitals?.systolicBP || 0),
        heartRate: Number(r.vitals?.heartRate || 0),
      })),
    };
  });

  // 4. Diagnosis pattern frequency
  const diagCounts = {};
  for (const r of records) {
    const key = (r.diagnosis || 'Unspecified').trim();
    diagCounts[key] = (diagCounts[key] || 0) + 1;
  }
  const diagnosisPatterns = Object.entries(diagCounts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  // 5. Scatter data for BP vs Glucose clustering plot
  const scatterPoints = records.map((r) => {
    const p = patientMap[r.patientId];
    const pred = computeRiskPrediction({ age: p?.age || 35, ...(r.vitals || {}) });
    return {
      name: p?.name || r.patientId,
      recordTitle: r.title,
      date: r.date,
      systolicBP: Number(r.vitals?.systolicBP || 0),
      glucose: Number(r.vitals?.glucose || 0),
      riskScore: pred.score,
      tier: pred.tier,
    };
  });

  // 6. Auto-generated clinical pattern takeaways
  const insights = [];
  const elevated = patientInsights.filter((p) => p.tier === 'Elevated');
  if (elevated.length > 0) {
    insights.push({
      level: 'danger',
      title: `${elevated.length} patient${elevated.length > 1 ? 's' : ''} in Elevated Risk Cluster`,
      detail: `${elevated.map((e) => `${e.patientName} (${e.score}/100)`).join(', ')} exhibit elevated combined BP and glycemic markers requiring proactive follow-up.`,
    });
  }
  const risingGlu = patientInsights.filter((p) => p.recordCount >= 2 && p.glucoseTrend.slope > 8);
  if (risingGlu.length > 0) {
    insights.push({
      level: 'warning',
      title: 'Upward Glucose Trajectory Detected (OLS Regression)',
      detail: `${risingGlu.map((p) => `${p.patientName} (+${p.glucoseTrend.slope} mg/dL/visit, projected ${p.glucoseTrend.projected})`).join('; ')}.`,
    });
  }
  if (anomalies.length > 0) {
    insights.push({
      level: 'info',
      title: `${anomalies.length} Statistical Vital Outlier${anomalies.length > 1 ? 's' : ''} Flagged`,
      detail: `Z-score scan (|z| ≥ 1.45) identified strongest deviation in ${anomalies[0].patientName}: ${anomalies[0].metric} at ${anomalies[0].value} (z = ${anomalies[0].zScore}).`,
    });
  } else {
    insights.push({
      level: 'success',
      title: 'No Extreme Vital Outliers Found',
      detail: 'All recorded vital signs sit within normal statistical variance across the active cohort.',
    });
  }
  const stableCount = patientInsights.filter((p) => p.tier === 'Low').length;
  if (stableCount > 0) {
    insights.push({
      level: 'success',
      title: `${stableCount} Stable Wellness Profile${stableCount > 1 ? 's' : ''}`,
      detail: 'Low-risk patients show consistent vitals and optimal oxygen saturation (≥ 98%).',
    });
  }

  return {
    stats,
    anomalies,
    patientInsights,
    diagnosisPatterns,
    scatterPoints,
    insights,
    avgRisk: patientInsights.length
      ? Math.round(patientInsights.reduce((s, p) => s + p.score, 0) / patientInsights.length)
      : 0,
  };
}

export function getInitials(name = 'MC') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function shortHash(h = '', len = 10) {
  if (!h) return '—';
  return `${h.slice(0, len)}…${h.slice(-6)}`;
}

export const RECORD_TYPES = [
  'Diagnosis',
  'Prescription',
  'Lab Report',
  'Imaging / Scan',
  'Vaccination',
  'Discharge Summary',
];
