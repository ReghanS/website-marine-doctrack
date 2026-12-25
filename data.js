// ============================================================
// Marine DocTrack — Konstanta & Helper Penomoran / File
// Data asli disimpan di Supabase Postgres & Private Storage.
// ============================================================

const DOC_CONSTANTS = {
  FIXED_UNIT: 'MAR',
  TYPES: [
    { code: 'SOP', label: 'Standard Operating Procedure', short: 'SOP', color: 'type-sop' },
    { code: 'WI',  label: 'Work Instruction', short: 'WI', color: 'type-wi' },
    { code: 'FO',  label: 'Formulir (Master Bebas Unduh User)', short: 'Formulir', color: 'type-fo' },
    { code: 'SD',  label: 'Supporting Document', short: 'Supporting Doc', color: 'type-sd' },
  ],
  OPUS: [
    { code: 'ALL',  label: 'Semua OPU Marine' },
    { code: 'GTEI', label: 'GTEI' },
    { code: 'AIM',  label: 'AIM' },
    { code: 'GSI',  label: 'GSI' },
    { code: 'BTS',  label: 'BTS' },
  ],
  DEPTS: [
    { code: 'HGCI', label: 'HGCI' },
    { code: 'FIN',  label: 'FIN' },
    { code: 'TEC',  label: 'TEC' },
    { code: 'SCM',  label: 'SCM' },
    { code: 'OPR',  label: 'OPR' },
    { code: 'MKT',  label: 'MKT' },
    { code: 'QHSE', label: 'QHSE' },
  ],
  BUCKETS: {
    PDFS: 'doc-pdfs',
    MASTERS: 'doc-masters',
    REVISIONS: 'doc-revisions',
  },
  MAX_FILE_MB: 20,
  MASTER_EXTS: ['.doc', '.docx', '.xls', '.xlsx'],
  PDF_EXTS: ['.pdf'],
  PROOF_EXTS: ['.pdf', '.jpg', '.jpeg', '.png'],
};

function formatRev(num) {
  return `Rev.${String(num ?? 0).padStart(2, '0')}`;
}

function formatSeq(val) {
  const digits = String(val || '').replace(/\D/g, '');
  if (!digits) return '001';
  return digits.padStart(3, '0').slice(-3);
}

function buildDocNumber(type, opu, dept, seq) {
  return `${type}/${DOC_CONSTANTS.FIXED_UNIT}/${opu}-${dept}/${formatSeq(seq)}`;
}

function buildFullDocCode(doc, revNum = doc.activeRev) {
  return `${doc.docNumber} ${formatRev(revNum)}`;
}

// Aturan terkonfirmasi: User biasa hanya boleh download Master untuk tipe FO
// (Juga ditegakkan langsung di level server oleh Supabase Storage RLS!)
function canDownloadMaster(role, docType) {
  if (role === 'dc') return true;
  return docType === 'FO';
}

function getTypeMeta(code) {
  return DOC_CONSTANTS.TYPES.find((t) => t.code === code) || DOC_CONSTANTS.TYPES[0];
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return '';
  const n = Number(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Amankan nama folder/file agar cocok untuk path Supabase Storage
function sanitizeStorageName(name) {
  return String(name || 'file')
    .normalize('NFKD')
    .replace(/[^\w.\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function slugDocNumber(docNumber) {
  return String(docNumber || 'doc').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
