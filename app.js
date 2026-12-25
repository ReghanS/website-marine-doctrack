// ============================================================
// Marine DocTrack — Aplikasi Web Terhubung ke Supabase Cloud
// Auth + Postgres Database (RLS) + Private Storage Buckets
// ============================================================

(function () {
  // 1. Inisialisasi Supabase Client
  const cfg = window.MARINE_DOCTRACK_CONFIG || {};
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_PUBLISHABLE_KEY) {
    const bootText = document.getElementById('bootText');
    if (bootText) {
      bootText.textContent = 'Gagal memuat Supabase SDK. Pastikan koneksi internet aktif dan config.js terisi.';
    }
    return;
  }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  // 2. State Aplikasi (Sinkron dengan Cloud)
  const state = {
    session: null,
    user: null,
    profile: null, // { id, email, full_name, dept_code, role: 'dc' | 'user' }
    documents: [],
    revisions: [],
    loadingData: false,
  };

  let currentView = 'dashboard'; // 'dashboard' | 'catalog' | 'revisions' | 'register'
  let revTab = 'Menunggu Cek';   // 'Menunggu Cek' | 'Perlu Perbaikan' | 'Approved'
  let activityFilter = 'all';    // 'all' | 'upload' | 'revision' | 'review'
  let lastSessionUserId = null;

  const filters = {
    query: '',
    type: 'ALL',
    opu: 'ALL_FILTER',
    dept: 'ALL_FILTER',
  };

  const regDraft = {
    type: 'SOP',
    opu: 'ALL',
    dept: 'HGCI',
    seq: '',
    title: '',
    description: '',
    effectiveDate: todayISO(),
  };

  // Inline SVG Icons
  const ICONS = {
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    file: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
  };

  // Utilities
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function todayISO() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  function formatDateID(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatDateTimeID(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const hasTime = String(iso).includes('T');
    const datePart = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    if (!hasTime) return datePart;
    const timePart = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    return `${datePart} · ${timePart}`;
  }

  function getExt(filename) {
    const idx = String(filename || '').lastIndexOf('.');
    return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
  }

  function validateFile(file, allowedExts, label) {
    if (!file) return `${label} wajib di-upload.`;
    const ext = getExt(file.name);
    if (!allowedExts.includes(ext)) {
      return `${label} harus berformat ${allowedExts.join(', ')}.`;
    }
    if (file.size > DOC_CONSTANTS.MAX_FILE_MB * 1024 * 1024) {
      return `Ukuran ${label} maksimal ${DOC_CONSTANTS.MAX_FILE_MB} MB.`;
    }
    return null;
  }

  function friendlyError(err) {
    const msg = String(err?.message || err || 'Terjadi kesalahan.');
    if (/invalid login credentials/i.test(msg)) return 'Email atau password salah.';
    if (/email not confirmed/i.test(msg)) return 'Email belum dikonfirmasi. Silakan cek kotak masuk atau folder spam email Anda.';
    if (/user already registered/i.test(msg)) return 'Email ini sudah terdaftar. Silakan masuk (login).';
    if (/row-level security/i.test(msg)) return 'Akses ditolak oleh aturan keamanan server (RLS).';
    if (/duplicate key/i.test(msg)) return 'Data dengan nomor tersebut sudah terdaftar.';
    if (/mime type/i.test(msg)) return 'Format file tidak diizinkan oleh penyimpanan server.';
    return msg;
  }

  function showToast(message, type = 'info') {
    const wrap = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  function currentRole() {
    return state.profile?.role === 'dc' ? 'dc' : 'user';
  }

  function currentDisplayName() {
    return state.profile?.full_name || state.user?.email || 'User';
  }

  function getDocById(id) {
    return state.documents.find((d) => d.id === id) || null;
  }

  function suggestNextSeq(type, opu, dept) {
    const prefix = `${type}/${DOC_CONSTANTS.FIXED_UNIT}/${opu}-${dept}/`;
    let maxNum = 0;
    for (const doc of state.documents) {
      if (doc.docNumber.startsWith(prefix)) {
        const n = parseInt(doc.seq, 10);
        if (!Number.isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    return String(maxNum + 1).padStart(3, '0');
  }

  function getPendingCount() {
    return state.revisions.filter((r) => r.status === 'Menunggu Cek').length;
  }

  function getReturnedCount() {
    return state.revisions.filter((r) => r.status === 'Perlu Perbaikan').length;
  }

  // ============================================================
  // Supabase Storage Helpers (Private Buckets + Signed URLs)
  // ============================================================
  async function uploadToBucket(bucket, path, file) {
    const { error } = await sb.storage.from(bucket).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'application/octet-stream',
    });
    if (error) throw error;
    return {
      path,
      name: file.name,
      size: file.size,
    };
  }

  async function downloadFromBucket(bucket, path, displayName) {
    if (!path) {
      showToast('Path file belum tersedia.', 'error');
      return;
    }
    try {
      const { data, error } = await sb.storage
        .from(bucket)
        .createSignedUrl(path, 120, { download: displayName || true });
      if (error || !data?.signedUrl) throw error || new Error('Gagal membuat tautan download.');

      const a = document.createElement('a');
      a.href = data.signedUrl;
      a.download = displayName || 'dokumen';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(`Mengunduh ${displayName || 'file'}`, 'success');
    } catch (err) {
      showToast(friendlyError(err), 'error');
    }
  }

  // ============================================================
  // Supabase Data Fetching & Mapping
  // ============================================================
  function mapDocRow(row, historyRows) {
    const history = historyRows
      .filter((h) => h.document_id === row.id)
      .sort((a, b) => a.rev_num - b.rev_num)
      .map((h) => ({
        revNum: h.rev_num,
        effectiveDate: h.effective_date,
        changeSummary: h.change_summary,
        updatedBy: h.updated_by_name,
        timestamp: h.created_at,
        masterFile: h.master_path
          ? { bucket: DOC_CONSTANTS.BUCKETS.MASTERS, path: h.master_path, name: h.master_name, size: h.master_size }
          : null,
        pdfFile: h.pdf_path
          ? { bucket: DOC_CONSTANTS.BUCKETS.PDFS, path: h.pdf_path, name: h.pdf_name, size: h.pdf_size }
          : null,
        approvalProof: h.approval_proof_path
          ? { bucket: DOC_CONSTANTS.BUCKETS.REVISIONS, path: h.approval_proof_path, name: h.approval_proof_name, size: h.approval_proof_size }
          : null,
      }));

    return {
      id: row.id,
      docNumber: row.doc_number,
      type: row.doc_type,
      unit: row.unit_code,
      opu: row.opu_code,
      dept: row.dept_code,
      seq: row.seq_number,
      title: row.title,
      description: row.description || '',
      activeRev: row.active_rev,
      status: row.status,
      effectiveDate: row.effective_date,
      masterFormat: row.master_format,
      masterFile: {
        bucket: DOC_CONSTANTS.BUCKETS.MASTERS,
        path: row.master_path,
        name: row.master_name,
        size: row.master_size,
      },
      pdfFile: {
        bucket: DOC_CONSTANTS.BUCKETS.PDFS,
        path: row.pdf_path,
        name: row.pdf_name,
        size: row.pdf_size,
      },
      updatedByName: row.updated_by_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      history,
    };
  }

  function mapRevRow(row) {
    return {
      id: row.id,
      documentId: row.document_id,
      docNumber: row.doc_number,
      docTitle: row.doc_title,
      docType: row.doc_type,
      targetRev: row.target_rev,
      submittedById: row.submitted_by,
      submittedBy: row.submitted_by_name,
      changeSummary: row.change_summary,
      draftMasterFile: {
        bucket: DOC_CONSTANTS.BUCKETS.REVISIONS,
        path: row.draft_master_path,
        name: row.draft_master_name,
        size: row.draft_master_size,
      },
      approvalProofFile: {
        bucket: DOC_CONSTANTS.BUCKETS.REVISIONS,
        path: row.approval_proof_path,
        name: row.approval_proof_name,
        size: row.approval_proof_size,
      },
      finalMasterFile: row.final_master_path
        ? { bucket: DOC_CONSTANTS.BUCKETS.MASTERS, path: row.final_master_path, name: row.final_master_name, size: row.final_master_size }
        : null,
      finalPdfFile: row.final_pdf_path
        ? { bucket: DOC_CONSTANTS.BUCKETS.PDFS, path: row.final_pdf_path, name: row.final_pdf_name, size: row.final_pdf_size }
        : null,
      status: row.status,
      resolutionMode: row.resolution_mode,
      dcNote: row.dc_note || '',
      reviewedById: row.reviewed_by,
      reviewedBy: row.reviewed_by_name,
      submittedAt: row.submitted_at,
      reviewedAt: row.reviewed_at,
    };
  }

  async function loadProfile(userId) {
    const { data, error } = await sb
      .from('profiles')
      .select('id, email, full_name, dept_code, role')
      .eq('id', userId)
      .single();
    if (error) throw error;
    state.profile = data;
  }

  async function loadAllData(showSuccessToast = false) {
    state.loadingData = true;
    try {
      const [docsRes, histRes, revsRes] = await Promise.all([
        sb.from('documents').select('*').order('doc_number', { ascending: true }),
        sb.from('document_history').select('*').order('rev_num', { ascending: true }),
        sb.from('revisions').select('*').order('submitted_at', { ascending: false }),
      ]);
      if (docsRes.error) throw docsRes.error;
      if (histRes.error) throw histRes.error;
      if (revsRes.error) throw revsRes.error;

      const histRows = histRes.data || [];
      state.documents = (docsRes.data || []).map((row) => mapDocRow(row, histRows));
      state.revisions = (revsRes.data || []).map(mapRevRow);
      if (showSuccessToast) showToast('Data berhasil disinkronkan dari Supabase.', 'success');
    } catch (err) {
      showToast(`Gagal memuat data: ${friendlyError(err)}`, 'error');
    } finally {
      state.loadingData = false;
      render();
    }
  }

  // ============================================================
  // Auth Screen Controller
  // ============================================================
  function showScreen(screen) {
    document.getElementById('bootScreen').classList.toggle('hidden', screen !== 'boot');
    document.getElementById('authScreen').classList.toggle('hidden', screen !== 'auth');
    document.getElementById('appWrapper').classList.toggle('hidden', screen !== 'app');
  }

  function showAuthMsg(text, type = 'error') {
    const el = document.getElementById('authMessage');
    el.textContent = text;
    el.className = `auth-alert ${type}`;
  }

  function clearAuthMsg() {
    const el = document.getElementById('authMessage');
    el.classList.add('hidden');
  }

  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.dataset.authTab;
      clearAuthMsg();
      document.querySelectorAll('[data-auth-tab]').forEach((t) => t.classList.toggle('active', t.dataset.authTab === mode));
      document.getElementById('loginForm').classList.toggle('hidden', mode !== 'login');
      document.getElementById('signupForm').classList.toggle('hidden', mode !== 'signup');
    });
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAuthMsg();
    const btn = document.getElementById('loginSubmitBtn');
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    btn.disabled = true;
    btn.textContent = 'Memeriksa...';
    try {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } catch (err) {
      showAuthMsg(friendlyError(err), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk ke Dashboard';
    }
  });

  document.getElementById('signupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAuthMsg();
    const btn = document.getElementById('signupSubmitBtn');
    const fullName = document.getElementById('signupName').value.trim();
    const deptCode = document.getElementById('signupDept').value;
    const email = document.getElementById('signupEmail').value.trim();
    const password = document.getElementById('signupPassword').value;

    if (!fullName) return showAuthMsg('Nama lengkap wajib diisi.', 'error');

    btn.disabled = true;
    btn.textContent = 'Mendaftarkan...';
    try {
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, dept_code: deptCode },
        },
      });
      if (error) throw error;

      if (data.session) {
        showToast('Akun berhasil dibuat & langsung masuk!', 'success');
      } else {
        showAuthMsg(
          'Pendaftaran berhasil! Silakan cek inbox/spam email Anda untuk mengonfirmasi akun, lalu login di tab Masuk.',
          'success'
        );
        document.getElementById('signupForm').reset();
      }
    } catch (err) {
      showAuthMsg(friendlyError(err), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Buat Akun Baru';
    }
  });

  async function handleLogout() {
    const { error } = await sb.auth.signOut();
    if (error) {
      showToast(friendlyError(error), 'error');
    } else {
      showToast('Anda telah keluar dari akun.', 'info');
    }
  }

  document.getElementById('logoutBtn').addEventListener('click', handleLogout);
  document.getElementById('mobileLogoutBtn').addEventListener('click', handleLogout);
  document.getElementById('sidebarRefreshBtn').addEventListener('click', () => loadAllData(true));
  document.getElementById('mobileRefreshBtn').addEventListener('click', () => loadAllData(true));

  // React to Auth Session Changes
  async function handleSession(session) {
    state.session = session;
    state.user = session?.user || null;

    if (!session?.user) {
      lastSessionUserId = null;
      state.profile = null;
      state.documents = [];
      state.revisions = [];
      closeModal();
      showScreen('auth');
      return;
    }

    // Hindari reload UI saat token refresh untuk user yang sama
    if (lastSessionUserId === session.user.id && state.profile) {
      return;
    }
    lastSessionUserId = session.user.id;

    try {
      await loadProfile(session.user.id);
      showScreen('app');
      await loadAllData(false);
    } catch (err) {
      showScreen('auth');
      showAuthMsg(`Profil akun gagal dimuat: ${friendlyError(err)}`, 'error');
    }
  }

  sb.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => handleSession(session), 0);
  });

  (async function boot() {
    const { data, error } = await sb.auth.getSession();
    if (error) {
      showScreen('auth');
      showAuthMsg(friendlyError(error), 'error');
      return;
    }
    await handleSession(data.session);
  })();

  // ============================================================
  // Modal Engine
  // ============================================================
  function openModal({ title, subtitle = '', bodyHtml, wide = false, onMount = null }) {
    const backdrop = document.getElementById('modalBackdrop');
    const box = document.getElementById('modalBox');
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalSubtitle').textContent = subtitle;
    document.getElementById('modalBody').innerHTML = bodyHtml;
    box.classList.toggle('wide', wide);
    backdrop.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (typeof onMount === 'function') onMount(document.getElementById('modalBody'));
  }

  function closeModal() {
    document.getElementById('modalBackdrop').classList.remove('open');
    document.body.style.overflow = '';
  }

  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // ============================================================
  // Chrome Sync & Navigation
  // ============================================================
  function syncChrome() {
    const isDC = currentRole() === 'dc';
    if (!isDC && currentView === 'register') currentView = 'dashboard';

    document.getElementById('whoamiName').textContent = currentDisplayName();
    document.getElementById('whoamiEmail').textContent = state.profile?.email || '-';

    const pill = document.getElementById('sidebarRoleBadge');
    pill.textContent = isDC ? 'DC ADMIN' : 'USER';
    pill.classList.toggle('dc', isDC);

    document.getElementById('mobileRoleLabel').textContent = isDC ? 'DC Admin' : 'User';

    const pending = getPendingCount();
    const returned = getReturnedCount();
    const badgeCount = isDC ? pending : returned;

    document.getElementById('navRevLabel').textContent = isDC ? 'Antrian Review' : 'Ajuan Revisi';
    document.getElementById('bottomRevLabel').textContent = isDC ? 'Review' : 'Revisi';

    [document.getElementById('navRevBadge'), document.getElementById('bottomRevBadge')].forEach((b) => {
      b.textContent = badgeCount;
      b.classList.toggle('hidden', badgeCount === 0);
      b.classList.toggle('danger', !isDC && returned > 0);
    });

    document.getElementById('navRegisterBtn').classList.toggle('hidden', !isDC);
    document.getElementById('bottomRegisterBtn').classList.toggle('hidden', !isDC);

    document.querySelectorAll('[data-view]').forEach((el) => {
      el.classList.toggle('active', el.dataset.view === currentView);
    });
  }

  function navigate(view) {
    if (view === 'register' && currentRole() !== 'dc') {
      showToast('Fitur Registrasi Baru hanya untuk Document Controller.', 'warning');
      return;
    }
    currentView = view;
    if (view === 'register' && !regDraft.seq) {
      regDraft.seq = suggestNextSeq(regDraft.type, regDraft.opu, regDraft.dept);
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });

  function render() {
    if (!state.profile) return;
    syncChrome();
    const main = document.getElementById('mainContent');
    if (currentView === 'dashboard') {
      renderDashboard(main);
    } else if (currentView === 'catalog') {
      renderCatalog(main);
    } else if (currentView === 'revisions') {
      renderRevisions(main);
    } else if (currentView === 'register') {
      renderRegister(main);
    }
  }

  function roleBannerHtml() {
    if (currentRole() === 'dc') {
      return `
        <div class="role-banner">
          <div><strong>Document Controller (Admin):</strong> Anda dapat registrasi dokumen baru, mengunduh semua file Master (Word/Excel) & PDF, serta me-review semua ajuan revisi.</div>
        </div>
      `;
    }
    return `
      <div class="role-banner user-mode">
        <div><strong>User (Karyawan):</strong> Semua dokumen resmi dapat dilihat & diunduh versi <strong>PDF</strong>. Untuk file <strong>Master Word/Excel</strong>, hanya tipe <strong>FO (Formulir)</strong> yang bebas diunduh (dijaga oleh Storage RLS).</div>
      </div>
    `;
  }

  // ============================================================
  // VIEW 0: Dashboard Dokumen (Grafik Dept, OPU, & Latest Activity)
  // ============================================================
  function buildActivityFeed() {
    const items = [];
    const revHandledKeys = new Set();

    for (const r of state.revisions) {
      revHandledKeys.add(`${r.documentId}:${r.targetRev}`);

      items.push({
        id: `act-sub-${r.id}`,
        category: 'revision',
        badgeLabel: 'Ajuan Revisi',
        badgeClass: 'act-revision',
        icon: ICONS.upload,
        actor: r.submittedBy || 'User',
        actionText: `mengajukan revisi ${formatRev(r.targetRev)}`,
        docId: r.documentId,
        docNumber: r.docNumber,
        revNum: r.targetRev,
        docTitle: r.docTitle,
        detail: r.changeSummary,
        statusLabel: r.status,
        statusClass: r.status === 'Menunggu Cek' ? 'status-pending' : r.status === 'Perlu Perbaikan' ? 'status-returned' : 'status-active',
        timestamp: r.submittedAt,
        targetView: 'revisions',
        targetTab: r.status,
      });

      if (r.reviewedAt) {
        const isApproved = r.status === 'Approved';
        items.push({
          id: `act-rev-${r.id}`,
          category: 'review',
          badgeLabel: isApproved ? 'Approved DC' : 'Dikembalikan DC',
          badgeClass: isApproved ? 'act-approve' : 'act-return',
          icon: isApproved ? ICONS.check : ICONS.refresh,
          actor: r.reviewedBy || 'Document Controller',
          actionText: isApproved
            ? (r.resolutionMode === 'dc_tidy'
              ? `merapikan format & meregistrasi ${formatRev(r.targetRev)}`
              : `menyetujui & meregistrasi ${formatRev(r.targetRev)}`)
            : `mengembalikan revisi ${formatRev(r.targetRev)} untuk perbaikan`,
          docId: r.documentId,
          docNumber: r.docNumber,
          revNum: r.targetRev,
          docTitle: r.docTitle,
          detail: r.dcNote || r.changeSummary,
          statusLabel: r.status,
          statusClass: isApproved ? 'status-active' : 'status-returned',
          timestamp: r.reviewedAt,
          targetView: 'revisions',
          targetTab: r.status,
        });
      }
    }

    for (const doc of state.documents) {
      for (const h of doc.history || []) {
        if (h.revNum > 0 && revHandledKeys.has(`${doc.id}:${h.revNum}`)) continue;
        const isInitial = h.revNum === 0;
        items.push({
          id: `act-hist-${doc.id}-${h.revNum}`,
          category: isInitial ? 'upload' : 'review',
          badgeLabel: isInitial ? 'Upload Baru' : 'Registrasi Revisi',
          badgeClass: isInitial ? 'act-upload' : 'act-approve',
          icon: isInitial ? ICONS.file : ICONS.check,
          actor: h.updatedBy || 'Document Controller',
          actionText: isInitial
            ? `mengunggah & meregistrasi dokumen baru (${formatRev(0)})`
            : `meregistrasi versi resmi ${formatRev(h.revNum)}`,
          docId: doc.id,
          docNumber: doc.docNumber,
          revNum: h.revNum,
          docTitle: doc.title,
          detail: h.changeSummary,
          statusLabel: h.revNum === doc.activeRev ? 'Aktif' : 'Arsip',
          statusClass: h.revNum === doc.activeRev ? 'status-active' : 'status-archived',
          timestamp: h.timestamp || doc.updatedAt,
          targetView: 'doc',
        });
      }
    }

    return items.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  function buildOpuRadialSvg(opuCounts, total) {
    const tickCount = 48;
    const cx = 100;
    const cy = 100;
    const rInner = 68;
    const rOuter = 84;
    const colors = { ALL: '#fafafa', GTEI: '#34d399', AIM: '#93c5fd', GSI: '#d8b4fe', BTS: '#fbbf24' };

    const tickColors = new Array(tickCount).fill('#27272a');
    if (total > 0) {
      let cursor = 0;
      const nonZero = opuCounts.filter((x) => x.count > 0);
      nonZero.forEach((item, idx) => {
        const isLast = idx === nonZero.length - 1;
        const rawSlots = Math.round((item.count / total) * tickCount);
        const slots = isLast ? Math.max(0, tickCount - cursor) : Math.max(1, rawSlots);
        for (let i = 0; i < slots && cursor < tickCount; i++) {
          tickColors[cursor++] = colors[item.code] || '#a1a1aa';
        }
      });
    }

    const lines = tickColors.map((color, i) => {
      const angle = ((i / tickCount) * 360 - 90) * (Math.PI / 180);
      const x1 = (cx + Math.cos(angle) * rInner).toFixed(2);
      const y1 = (cy + Math.sin(angle) * rInner).toFixed(2);
      const x2 = (cx + Math.cos(angle) * rOuter).toFixed(2);
      const y2 = (cy + Math.sin(angle) * rOuter).toFixed(2);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="3.2" stroke-linecap="round" />`;
    }).join('');

    return `
      <svg viewBox="0 0 200 200" class="radial-gauge" role="img" aria-label="Grafik dokumen per OPU">
        ${lines}
        <text x="100" y="92" text-anchor="middle" class="radial-label">Total Aktif</text>
        <text x="100" y="118" text-anchor="middle" class="radial-value">${total}</text>
      </svg>
    `;
  }

  function renderDashboard(container) {
    const isDC = currentRole() === 'dc';
    const activeDocs = state.documents.filter((d) => d.status === 'Aktif');
    const totalActive = activeDocs.length;
    const pendingCount = getPendingCount();
    const returnedCount = getReturnedCount();
    const allActivities = buildActivityFeed();

    const deptCounts = DOC_CONSTANTS.DEPTS.map((d) => ({
      code: d.code,
      label: d.label,
      count: activeDocs.filter((doc) => doc.dept === d.code).length,
    }));
    const maxDeptCount = Math.max(1, ...deptCounts.map((d) => d.count));

    const opuColors = { ALL: '#fafafa', GTEI: '#34d399', AIM: '#93c5fd', GSI: '#d8b4fe', BTS: '#fbbf24' };
    const opuCounts = DOC_CONSTANTS.OPUS.map((o) => ({
      code: o.code,
      label: o.label,
      color: opuColors[o.code] || '#a1a1aa',
      count: activeDocs.filter((doc) => doc.opu === o.code).length,
    }));

    const typeCounts = DOC_CONSTANTS.TYPES.map((t) => ({
      code: t.code,
      short: t.short,
      count: activeDocs.filter((doc) => doc.type === t.code).length,
      segClass: `seg-${t.code.toLowerCase()}`,
    }));

    const visibleActivities = (activityFilter === 'all'
      ? allActivities
      : allActivities.filter((a) => a.category === activityFilter)
    ).slice(0, 12);

    const lastUpload = allActivities.find((a) => a.category === 'upload');
    const lastRevision = allActivities.find((a) => a.category === 'revision');

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Dashboard Dokumen</h1>
          <p class="page-subtitle">Ringkasan jumlah dokumen per departemen, per OPU, dan aktivitas terbaru tim MARINE.</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-navy" id="dashGoCatalog">${ICONS.file} Lihat Katalog</button>
          ${isDC
            ? `<button type="button" class="btn btn-primary" id="dashGoRegister">${ICONS.plus} Registrasi Baru</button>`
            : `<button type="button" class="btn btn-primary" id="dashReqRev" ${totalActive === 0 ? 'disabled' : ''}>${ICONS.upload} Ajukan Revisi</button>`}
        </div>
      </div>

      ${roleBannerHtml()}

      <div class="stats-grid">
        <button type="button" class="stat-card clickable" id="dashStatActive">
          <div class="stat-label">Total Dokumen Aktif</div>
          <div class="stat-value">${totalActive}</div>
          <div class="stat-foot">${deptCounts.filter((d) => d.count > 0).length} departemen · ${opuCounts.filter((o) => o.count > 0).length} OPU aktif</div>
        </button>
        <button type="button" class="stat-card clickable" id="dashStatPending">
          <div class="stat-label">Menunggu Cek DC</div>
          <div class="stat-value">${pendingCount}</div>
          <div class="stat-foot">${lastRevision ? `Terakhir: ${esc(lastRevision.actor.split(' ')[0])}` : 'Belum ada ajuan'}</div>
        </button>
        <button type="button" class="stat-card clickable" id="dashStatReturned">
          <div class="stat-label">Perlu Perbaikan</div>
          <div class="stat-value">${returnedCount}</div>
          <div class="stat-foot">Revisi dikembalikan ke user</div>
        </button>
        <div class="stat-card">
          <div class="stat-label">Aktivitas Tercatat</div>
          <div class="stat-value">${allActivities.length}</div>
          <div class="stat-foot">${lastUpload ? `Upload terakhir: ${formatDateID(lastUpload.timestamp)}` : 'Log upload & revisi'}</div>
        </div>
      </div>

      <div class="dash-grid">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="dash-card-title">Dokumen per Departemen</h2>
              <div class="dash-card-sub">Klik batang departemen untuk langsung filter di Katalog</div>
            </div>
            <span class="rev-chip">${totalActive} Dokumen</span>
          </div>
          <div class="panel-body">
            <div class="bar-chart" role="img" aria-label="Grafik batang jumlah dokumen per departemen">
              <div class="bar-grid-lines" aria-hidden="true">
                <span>${maxDeptCount}</span>
                <span>${Math.round(maxDeptCount / 2)}</span>
                <span>0</span>
              </div>
              <div class="bar-columns">
                ${deptCounts.map((d) => {
                  const pct = totalActive === 0 ? 0 : Math.round((d.count / maxDeptCount) * 100);
                  const isTop = d.count > 0 && d.count === maxDeptCount;
                  return `
                    <button type="button" class="bar-col" data-jump-dept="${d.code}" title="Lihat dokumen Dept ${d.code} (${d.count})">
                      <span class="bar-val ${isTop ? 'top' : ''}">${d.count}</span>
                      <span class="bar-track">
                        <span class="bar-fill ${isTop ? 'top' : ''}" style="height:${d.count === 0 ? 2 : Math.max(pct, 10)}%"></span>
                      </span>
                      <span class="bar-lbl ${isTop ? 'top' : ''}">${d.code}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>

            <div class="type-comp">
              <div class="type-comp-head">
                <span class="dash-card-sub" style="margin:0">Komposisi Tipe Dokumen</span>
                <span class="dash-card-sub" style="margin:0">${typeCounts.map((t) => `${t.count} ${t.code}`).join(' · ')}</span>
              </div>
              <div class="seg-bar">
                ${typeCounts.filter((t) => t.count > 0).map((t) => {
                  const w = totalActive > 0 ? (t.count / totalActive) * 100 : 0;
                  return `<button type="button" class="seg-piece ${t.segClass}" style="width:${w}%" data-jump-type="${t.code}" title="${t.code}: ${t.count} dokumen (${Math.round(w)}%)"></button>`;
                }).join('')}
              </div>
              <div class="seg-legend">
                ${typeCounts.map((t) => {
                  const pct = totalActive > 0 ? Math.round((t.count / totalActive) * 100) : 0;
                  return `
                    <button type="button" class="seg-leg-btn" data-jump-type="${t.code}">
                      <span class="seg-dot ${t.segClass}"></span>
                      <span>${t.code}</span>
                      <strong>${pct}%</strong>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="dash-card-title">Dokumen per OPU</h2>
              <div class="dash-card-sub">Klik OPU untuk filter daftar dokumen</div>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:14px">
            <div class="radial-wrap">
              ${buildOpuRadialSvg(opuCounts, totalActive)}
            </div>
            <div class="opu-list">
              ${opuCounts.map((o) => {
                const pct = totalActive > 0 ? Math.round((o.count / totalActive) * 100) : 0;
                return `
                  <button type="button" class="opu-row" data-jump-opu="${o.code}">
                    <span class="opu-row-name">
                      <span class="opu-dot" style="background:${o.color}"></span>
                      <strong>${o.code === 'ALL' ? 'ALL OPU' : esc(o.code)}</strong>
                    </span>
                    <span class="opu-row-bar">
                      <span class="opu-row-fill" style="width:${pct}%;background:${o.color}"></span>
                    </span>
                    <span class="opu-row-count">${o.count} <small>${pct}%</small></span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </section>
      </div>

      <div class="dash-highlights">
        <div class="highlight-card">
          <div class="highlight-label">Terakhir Upload Dokumen</div>
          ${lastUpload ? `
            <div class="highlight-actor">${esc(lastUpload.actor)}</div>
            <div class="highlight-meta">
              <span class="doc-code">${esc(lastUpload.docNumber)}</span>
              <span>${formatDateTimeID(lastUpload.timestamp)}</span>
            </div>
          ` : `<div class="highlight-meta">Belum ada upload dokumen di database cloud.</div>`}
        </div>
        <div class="highlight-card">
          <div class="highlight-label">Terakhir Ajukan Revisi</div>
          ${lastRevision ? `
            <div class="highlight-actor">${esc(lastRevision.actor)}</div>
            <div class="highlight-meta">
              <span class="doc-code">${esc(lastRevision.docNumber)}</span>
              <span class="rev-chip">→ ${formatRev(lastRevision.revNum)}</span>
              <span>${formatDateTimeID(lastRevision.timestamp)}</span>
            </div>
          ` : `<div class="highlight-meta">Belum ada pengajuan revisi.</div>`}
        </div>
      </div>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="dash-card-title">Latest Activity</h2>
            <div class="dash-card-sub">Jejak siapa yang upload dokumen, mengajukan revisi, dan me-review dokumen.</div>
          </div>
          <div class="type-pills">
            <button type="button" class="pill-btn ${activityFilter === 'all' ? 'active' : ''}" data-act-filter="all">Semua</button>
            <button type="button" class="pill-btn ${activityFilter === 'upload' ? 'active' : ''}" data-act-filter="upload">Upload</button>
            <button type="button" class="pill-btn ${activityFilter === 'revision' ? 'active' : ''}" data-act-filter="revision">Ajuan Revisi</button>
            <button type="button" class="pill-btn ${activityFilter === 'review' ? 'active' : ''}" data-act-filter="review">Review DC</button>
          </div>
        </div>

        ${visibleActivities.length === 0 ? `
          <div class="empty-state">
            ${ICONS.refresh}
            <h4>Belum ada aktivitas tercatat</h4>
            <p style="margin:0 0 12px">${isDC ? 'Mulai dengan meregistrasi dokumen pertama Anda di Supabase Cloud.' : 'Belum ada upload atau pengajuan revisi dari tim.'}</p>
            ${isDC ? `<button type="button" class="btn btn-primary btn-sm" id="dashEmptyRegBtn">${ICONS.plus} Registrasi Dokumen Pertama</button>` : ''}
          </div>
        ` : `
          <div class="activity-list">
            ${visibleActivities.map((act) => `
              <button type="button" class="activity-item" data-act-target="${act.targetView}" data-act-doc="${act.docId}" data-act-tab="${esc(act.targetTab || '')}">
                <span class="activity-icon ${act.badgeClass}">${act.icon}</span>
                <div class="activity-main">
                  <div class="activity-line">
                    <strong>${esc(act.actor)}</strong>
                    <span>${esc(act.actionText)}</span>
                  </div>
                  <div class="activity-doc">
                    <span class="doc-code">${esc(act.docNumber)}</span>
                    <span class="rev-chip">${formatRev(act.revNum)}</span>
                    <span class="activity-doc-title">${esc(act.docTitle)}</span>
                  </div>
                  ${act.detail ? `<div class="activity-detail">${esc(act.detail)}</div>` : ''}
                </div>
                <div class="activity-side">
                  <span class="badge ${act.statusClass}">${esc(act.statusLabel)}</span>
                  <span class="activity-time">${formatDateTimeID(act.timestamp)}</span>
                </div>
              </button>
            `).join('')}
          </div>
        `}
      </section>
    `;

    container.querySelector('#dashGoCatalog').addEventListener('click', () => navigate('catalog'));
    const goReg = container.querySelector('#dashGoRegister');
    if (goReg) goReg.addEventListener('click', () => navigate('register'));
    const emptyReg = container.querySelector('#dashEmptyRegBtn');
    if (emptyReg) emptyReg.addEventListener('click', () => navigate('register'));
    const reqRev = container.querySelector('#dashReqRev');
    if (reqRev) reqRev.addEventListener('click', openPickDocForRevisionModal);

    container.querySelector('#dashStatActive').addEventListener('click', () => {
      filters.type = 'ALL';
      filters.opu = 'ALL_FILTER';
      filters.dept = 'ALL_FILTER';
      navigate('catalog');
    });
    container.querySelector('#dashStatPending').addEventListener('click', () => {
      revTab = 'Menunggu Cek';
      navigate('revisions');
    });
    container.querySelector('#dashStatReturned').addEventListener('click', () => {
      revTab = 'Perlu Perbaikan';
      navigate('revisions');
    });

    container.querySelectorAll('[data-jump-dept]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.dept = btn.dataset.jumpDept;
        filters.opu = 'ALL_FILTER';
        filters.type = 'ALL';
        filters.query = '';
        navigate('catalog');
      });
    });
    container.querySelectorAll('[data-jump-opu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.opu = btn.dataset.jumpOpu;
        filters.dept = 'ALL_FILTER';
        filters.type = 'ALL';
        filters.query = '';
        navigate('catalog');
      });
    });
    container.querySelectorAll('[data-jump-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.type = btn.dataset.jumpType;
        filters.opu = 'ALL_FILTER';
        filters.dept = 'ALL_FILTER';
        filters.query = '';
        navigate('catalog');
      });
    });
    container.querySelectorAll('[data-act-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activityFilter = btn.dataset.actFilter;
        renderDashboard(container);
      });
    });
    container.querySelectorAll('[data-act-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.actTarget === 'revisions') {
          revTab = btn.dataset.actTab || 'Menunggu Cek';
          navigate('revisions');
        } else {
          openDocDetailModal(btn.dataset.actDoc);
        }
      });
    });
  }

  // ============================================================
  // VIEW 1: Katalog Dokumen
  // ============================================================
  function getFilteredDocs() {
    const q = filters.query.trim().toLowerCase();
    return state.documents
      .filter((d) => d.status === 'Aktif')
      .filter((d) => (filters.type === 'ALL' ? true : d.type === filters.type))
      .filter((d) => (filters.opu === 'ALL_FILTER' ? true : d.opu === filters.opu))
      .filter((d) => (filters.dept === 'ALL_FILTER' ? true : d.dept === filters.dept))
      .filter((d) => {
        if (!q) return true;
        return (
          d.docNumber.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          d.opu.toLowerCase().includes(q) ||
          d.dept.toLowerCase().includes(q) ||
          d.type.toLowerCase().includes(q) ||
          (d.description || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.docNumber.localeCompare(b.docNumber));
  }

  function docPendingBadge(docId) {
    const hasPending = state.revisions.some((r) => r.documentId === docId && r.status === 'Menunggu Cek');
    const hasReturned = state.revisions.some((r) => r.documentId === docId && r.status === 'Perlu Perbaikan');
    if (hasPending) return `<span class="badge status-pending">Ada Revisi Masuk</span>`;
    if (hasReturned) return `<span class="badge status-returned">Perlu Perbaikan</span>`;
    return '';
  }

  function renderCatalog(container) {
    const isDC = currentRole() === 'dc';
    const activeDocs = state.documents.filter((d) => d.status === 'Aktif');
    const pendingCount = getPendingCount();
    const returnedCount = getReturnedCount();
    const foCount = activeDocs.filter((d) => d.type === 'FO').length;
    const filtered = getFilteredDocs();

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Katalog Dokumen Resmi</h1>
          <p class="page-subtitle">Pusat dokumen MARINE — tersinkronisasi dari Supabase Cloud.</p>
        </div>
        <div class="header-actions">
          ${isDC ? `<button type="button" class="btn btn-primary" id="btnGoRegister">${ICONS.plus} Registrasi Dokumen</button>` : ''}
        </div>
      </div>

      ${roleBannerHtml()}

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Dokumen Aktif</div>
          <div class="stat-value">${activeDocs.length}</div>
          <div class="stat-foot">${activeDocs.filter((d) => d.type === 'SOP').length} SOP · ${activeDocs.filter((d) => d.type === 'WI').length} WI · ${foCount} FO · ${activeDocs.filter((d) => d.type === 'SD').length} SD</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Formulir (FO)</div>
          <div class="stat-value">${foCount}</div>
          <div class="stat-foot">Master Word/Excel bebas unduh user</div>
        </div>
        <button type="button" class="stat-card clickable" id="statPendingBtn">
          <div class="stat-label">Menunggu Cek DC</div>
          <div class="stat-value">${pendingCount}</div>
          <div class="stat-foot">Klik untuk buka antrian review</div>
        </button>
        <button type="button" class="stat-card clickable" id="statReturnedBtn">
          <div class="stat-label">Perlu Perbaikan</div>
          <div class="stat-value">${returnedCount}</div>
          <div class="stat-foot">Menunggu perbaikan & upload ulang</div>
        </button>
      </div>

      <section class="panel">
        <div class="filter-bar">
          <div class="filter-row">
            <div class="search-wrap">
              ${ICONS.search}
              <input type="text" class="search-input" id="searchInput" placeholder="Cari nomor dokumen, judul, OPU, atau departemen..." value="${esc(filters.query)}" />
            </div>
            <select class="select-control" id="opuFilter" aria-label="Filter OPU">
              <option value="ALL_FILTER">Semua OPU</option>
              ${DOC_CONSTANTS.OPUS.map((o) => `<option value="${o.code}" ${filters.opu === o.code ? 'selected' : ''}>OPU: ${o.code}${o.code === 'ALL' ? ' (Semua)' : ''}</option>`).join('')}
            </select>
            <select class="select-control" id="deptFilter" aria-label="Filter Departemen">
              <option value="ALL_FILTER">Semua Dept</option>
              ${DOC_CONSTANTS.DEPTS.map((d) => `<option value="${d.code}" ${filters.dept === d.code ? 'selected' : ''}>Dept: ${d.code}</option>`).join('')}
            </select>
          </div>
          <div class="type-pills">
            <button type="button" class="pill-btn ${filters.type === 'ALL' ? 'active' : ''}" data-type="ALL">Semua Tipe</button>
            ${DOC_CONSTANTS.TYPES.map((t) => `<button type="button" class="pill-btn ${filters.type === t.code ? 'active' : ''}" data-type="${t.code}">${t.code}</button>`).join('')}
            <span class="result-count">Menampilkan <strong>${filtered.length}</strong> dari ${activeDocs.length} dokumen</span>
          </div>
        </div>

        ${filtered.length === 0 ? `
          <div class="empty-state">
            ${ICONS.file}
            <h4>${activeDocs.length === 0 ? 'Belum ada dokumen terdaftar' : 'Tidak ada dokumen yang cocok'}</h4>
            <p style="margin:0 0 12px">${activeDocs.length === 0
              ? (isDC ? 'Klik tombol di bawah untuk meregistrasi dokumen pertama ke database cloud.' : 'Hubungi Document Controller untuk registrasi dokumen resmi.')
              : 'Coba ubah kata kunci pencarian atau reset filter.'}</p>
            ${activeDocs.length === 0
              ? (isDC ? `<button type="button" class="btn btn-primary btn-sm" id="emptyRegBtn">${ICONS.plus} Registrasi Dokumen Pertama</button>` : '')
              : `<button type="button" class="btn btn-outline btn-sm" id="resetFiltersBtn">Reset Filter</button>`}
          </div>
        ` : `
          <div class="table-wrap">
            <table class="doc-table">
              <thead>
                <tr>
                  <th>Nomor & Revisi</th>
                  <th>Judul Dokumen</th>
                  <th>Tipe</th>
                  <th>OPU / Dept</th>
                  <th>Efektif</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((doc) => renderTableRow(doc)).join('')}
              </tbody>
            </table>
          </div>

          <div class="mobile-cards">
            ${filtered.map((doc) => renderMobileCard(doc)).join('')}
          </div>
        `}
      </section>
    `;

    bindCatalogEvents(container);
  }

  function renderTableRow(doc) {
    const typeMeta = getTypeMeta(doc.type);
    const allowMaster = canDownloadMaster(currentRole(), doc.type);
    return `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span class="doc-code">${esc(doc.docNumber)}</span>
            <span class="rev-chip">${formatRev(doc.activeRev)}</span>
          </div>
        </td>
        <td>
          <div class="doc-title-cell" data-open-doc="${doc.id}">${esc(doc.title)}</div>
          <div class="doc-meta-line">
            <span>Master: ${esc(doc.masterFormat || getExt(doc.masterFile?.name))}</span>
            ${docPendingBadge(doc.id)}
          </div>
        </td>
        <td><span class="badge ${typeMeta.color}">${doc.type}</span></td>
        <td>
          <div style="font-weight:600;color:var(--text)">${doc.opu === 'ALL' ? 'ALL OPU' : esc(doc.opu)}</div>
          <div style="font-size:11.5px;color:var(--text-subtle)">${esc(doc.dept)}</div>
        </td>
        <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${formatDateID(doc.effectiveDate)}</td>
        <td>
          <div class="action-group">
            <button type="button" class="btn btn-outline btn-sm" data-open-doc="${doc.id}">${ICONS.eye} Detail</button>
            <button type="button" class="btn btn-navy btn-sm" data-dl-pdf="${doc.id}" title="Download PDF Resmi">${ICONS.download} PDF</button>
            ${allowMaster
              ? `<button type="button" class="btn btn-outline btn-sm" data-dl-master="${doc.id}" title="Download Master Word/Excel">${ICONS.download} ${esc((doc.masterFormat || '').replace('.', '').toUpperCase() || 'Master')}</button>`
              : `<span class="lock-chip" title="Hanya tipe FO yang master-nya bebas diunduh user">${ICONS.lock} PDF saja</span>`
            }
          </div>
        </td>
      </tr>
    `;
  }

  function renderMobileCard(doc) {
    const typeMeta = getTypeMeta(doc.type);
    const allowMaster = canDownloadMaster(currentRole(), doc.type);
    return `
      <article class="doc-card">
        <div class="doc-card-top">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span class="doc-code">${esc(doc.docNumber)}</span>
            <span class="rev-chip">${formatRev(doc.activeRev)}</span>
          </div>
          <span class="badge ${typeMeta.color}">${doc.type}</span>
        </div>
        <div class="doc-card-title" data-open-doc="${doc.id}">${esc(doc.title)}</div>
        <div class="doc-card-meta">
          <span><strong>${doc.opu === 'ALL' ? 'ALL OPU' : esc(doc.opu)}</strong> · ${esc(doc.dept)}</span>
          <span>• Efektif ${formatDateID(doc.effectiveDate)}</span>
          ${docPendingBadge(doc.id)}
        </div>
        <div class="doc-card-actions">
          <button type="button" class="btn btn-outline btn-sm" data-open-doc="${doc.id}">${ICONS.eye} Detail</button>
          <button type="button" class="btn btn-navy btn-sm" data-dl-pdf="${doc.id}">${ICONS.download} PDF</button>
          ${allowMaster
            ? `<button type="button" class="btn btn-outline btn-sm" data-dl-master="${doc.id}">${ICONS.download} Master</button>`
            : `<span class="lock-chip">${ICONS.lock} PDF saja</span>`
          }
        </div>
      </article>
    `;
  }

  function bindCatalogEvents(container) {
    const goReg = container.querySelector('#btnGoRegister');
    if (goReg) goReg.addEventListener('click', () => navigate('register'));
    const emptyReg = container.querySelector('#emptyRegBtn');
    if (emptyReg) emptyReg.addEventListener('click', () => navigate('register'));

    container.querySelector('#statPendingBtn').addEventListener('click', () => {
      revTab = 'Menunggu Cek';
      navigate('revisions');
    });
    container.querySelector('#statReturnedBtn').addEventListener('click', () => {
      revTab = 'Perlu Perbaikan';
      navigate('revisions');
    });

    const search = container.querySelector('#searchInput');
    search.addEventListener('input', (e) => {
      filters.query = e.target.value;
      const pos = e.target.selectionStart;
      renderCatalog(container);
      const next = container.querySelector('#searchInput');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (err) {}
      }
    });

    container.querySelector('#opuFilter').addEventListener('change', (e) => {
      filters.opu = e.target.value;
      renderCatalog(container);
    });
    container.querySelector('#deptFilter').addEventListener('change', (e) => {
      filters.dept = e.target.value;
      renderCatalog(container);
    });
    container.querySelectorAll('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.type = btn.dataset.type;
        renderCatalog(container);
      });
    });

    const resetBtn = container.querySelector('#resetFiltersBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        filters.query = '';
        filters.type = 'ALL';
        filters.opu = 'ALL_FILTER';
        filters.dept = 'ALL_FILTER';
        renderCatalog(container);
      });
    }

    container.querySelectorAll('[data-open-doc]').forEach((el) => {
      el.addEventListener('click', () => openDocDetailModal(el.dataset.openDoc));
    });
    container.querySelectorAll('[data-dl-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const doc = getDocById(btn.dataset.dlPdf);
        if (doc) downloadFromBucket(doc.pdfFile.bucket, doc.pdfFile.path, doc.pdfFile.name);
      });
    });
    container.querySelectorAll('[data-dl-master]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const doc = getDocById(btn.dataset.dlMaster);
        if (doc && canDownloadMaster(currentRole(), doc.type)) {
          downloadFromBucket(doc.masterFile.bucket, doc.masterFile.path, doc.masterFile.name);
        }
      });
    });
  }

  // ============================================================
  // MODAL: Detail Dokumen & Riwayat Revisi
  // ============================================================
  function openDocDetailModal(docId) {
    const doc = getDocById(docId);
    if (!doc) return;
    const isDC = currentRole() === 'dc';
    const typeMeta = getTypeMeta(doc.type);
    const allowMaster = canDownloadMaster(currentRole(), doc.type);
    const historyDesc = [...(doc.history || [])].sort((a, b) => b.revNum - a.revNum);

    openModal({
      title: doc.title,
      subtitle: `${doc.docNumber} ${formatRev(doc.activeRev)}`,
      wide: true,
      bodyHtml: `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="doc-code" style="font-size:14px">${esc(doc.docNumber)}</span>
          <span class="rev-chip" style="font-size:12px">${formatRev(doc.activeRev)}</span>
          <span class="badge ${typeMeta.color}">${doc.type} · ${typeMeta.short}</span>
          <span class="badge status-active">${esc(doc.status)}</span>
          ${docPendingBadge(doc.id)}
        </div>

        ${doc.description ? `<p style="margin:0;color:var(--text-muted);font-size:13px">${esc(doc.description)}</p>` : ''}

        <div class="detail-meta">
          <div class="meta-box">
            <div class="k">Unit (Tetap)</div>
            <div class="v">${DOC_CONSTANTS.FIXED_UNIT} (MARINE)</div>
          </div>
          <div class="meta-box">
            <div class="k">Cakupan OPU</div>
            <div class="v">${doc.opu === 'ALL' ? 'ALL (Semua OPU)' : esc(doc.opu)}</div>
          </div>
          <div class="meta-box">
            <div class="k">Departemen</div>
            <div class="v">${esc(doc.dept)}</div>
          </div>
          <div class="meta-box">
            <div class="k">Tanggal Efektif</div>
            <div class="v">${formatDateID(doc.effectiveDate)}</div>
          </div>
        </div>

        <div class="file-box-grid">
          <div class="file-card pdf">
            <div>
              <div class="file-card-title">File PDF Resmi (Siap Baca / Cetak)</div>
              <div class="file-card-name">${esc(doc.pdfFile?.name || '-')} ${doc.pdfFile?.size ? `(${formatBytes(doc.pdfFile.size)})` : ''}</div>
            </div>
            <div class="action-group">
              <button type="button" class="btn btn-primary btn-sm" id="detailPreviewPdf">${ICONS.eye} Preview PDF</button>
              <button type="button" class="btn btn-navy btn-sm" id="detailDownloadPdf">${ICONS.download} Download PDF</button>
            </div>
          </div>

          ${allowMaster ? `
            <div class="file-card master">
              <div>
                <div class="file-card-title">File Master (${esc(doc.masterFormat || 'Word/Excel')})</div>
                <div class="file-card-name">${esc(doc.masterFile?.name || '-')} ${doc.masterFile?.size ? `(${formatBytes(doc.masterFile.size)})` : ''}</div>
                ${doc.type === 'FO' && !isDC ? `<div class="field-hint" style="color:var(--success);font-weight:600;margin-top:2px">Tipe FO: bebas diunduh user dalam format Word/Excel.</div>` : ''}
              </div>
              <div class="action-group">
                <button type="button" class="btn btn-outline btn-sm" id="detailDownloadMaster">${ICONS.download} Download Master</button>
              </div>
            </div>
          ` : `
            <div class="file-card locked">
              <div>
                <div class="file-card-title" style="display:flex;align-items:center;gap:6px;color:var(--text-secondary)">${ICONS.lock} File Master Terkontrol</div>
                <div style="font-size:12px;color:var(--text-subtle);margin-top:4px">
                  Untuk tipe <strong>${doc.type}</strong>, user hanya dapat melihat & mengunduh versi <strong>PDF resmi</strong>. File Master Word/Excel hanya bebas diunduh user untuk tipe <strong>FO (Formulir)</strong> (dijaga di Supabase Storage RLS).
                </div>
              </div>
            </div>
          `}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding-top:4px">
          <strong style="color:var(--text);font-size:13.5px">Riwayat Versi & Arsip (${historyDesc.length})</strong>
          <button type="button" class="btn btn-primary btn-sm" id="detailRequestRevBtn">${ICONS.upload} Ajukan Revisi (${formatRev(doc.activeRev + 1)})</button>
        </div>

        <div class="timeline">
          ${historyDesc.map((h) => {
            const canSeeProof = isDC || (h.approvalProof && h.approvalProof.path && h.approvalProof.path.startsWith(`${state.user.id}/`));
            return `
              <div class="timeline-item ${h.revNum === doc.activeRev ? 'current' : ''}">
                <div class="timeline-head">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <span class="rev-chip">${formatRev(h.revNum)}</span>
                    <span class="badge ${h.revNum === doc.activeRev ? 'status-active' : 'status-archived'}">${h.revNum === doc.activeRev ? 'Versi Aktif' : 'Arsip'}</span>
                    <span style="font-size:11.5px;color:var(--text-subtle)">${formatDateID(h.effectiveDate)} · oleh ${esc(h.updatedBy || '-')}</span>
                  </div>
                  <div class="action-group">
                    ${h.pdfFile ? `<button type="button" class="btn btn-outline btn-sm" data-hist-pdf="${h.revNum}">${ICONS.download} PDF</button>` : ''}
                    ${allowMaster && h.masterFile ? `<button type="button" class="btn btn-outline btn-sm" data-hist-master="${h.revNum}">${ICONS.download} Master</button>` : ''}
                    ${canSeeProof ? `<button type="button" class="btn btn-outline btn-sm" data-hist-proof="${h.revNum}">${ICONS.eye} Bukti</button>` : ''}
                  </div>
                </div>
                <div style="font-size:12.5px;color:var(--text-secondary)">${esc(h.changeSummary)}</div>
              </div>
            `;
          }).join('')}
        </div>
      `,
      onMount(body) {
        body.querySelector('#detailPreviewPdf').addEventListener('click', () => {
          openFilePreviewModal(doc.pdfFile, `Preview PDF Resmi — ${buildFullDocCode(doc)}`);
        });
        body.querySelector('#detailDownloadPdf').addEventListener('click', () => {
          downloadFromBucket(doc.pdfFile.bucket, doc.pdfFile.path, doc.pdfFile.name);
        });
        const dlMaster = body.querySelector('#detailDownloadMaster');
        if (dlMaster) {
          dlMaster.addEventListener('click', () => downloadFromBucket(doc.masterFile.bucket, doc.masterFile.path, doc.masterFile.name));
        }
        body.querySelector('#detailRequestRevBtn').addEventListener('click', () => {
          openSubmitRevisionModal(doc.id, null);
        });
        body.querySelectorAll('[data-hist-pdf]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const h = doc.history.find((x) => x.revNum === Number(btn.dataset.histPdf));
            if (h?.pdfFile) downloadFromBucket(h.pdfFile.bucket, h.pdfFile.path, h.pdfFile.name);
          });
        });
        body.querySelectorAll('[data-hist-master]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const h = doc.history.find((x) => x.revNum === Number(btn.dataset.histMaster));
            if (h?.masterFile && allowMaster) downloadFromBucket(h.masterFile.bucket, h.masterFile.path, h.masterFile.name);
          });
        });
        body.querySelectorAll('[data-hist-proof]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const h = doc.history.find((x) => x.revNum === Number(btn.dataset.histProof));
            if (h?.approvalProof) openFilePreviewModal(h.approvalProof, `Bukti Persetujuan — ${doc.docNumber} ${formatRev(h.revNum)}`);
          });
        });
      },
    });
  }

  // ============================================================
  // MODAL: Preview PDF / Bukti Persetujuan via Signed URL
  // ============================================================
  function openFilePreviewModal(fileMeta, title) {
    if (!fileMeta?.path) {
      showToast('File tidak tersedia untuk dipratinjau.', 'error');
      return;
    }
    const isImg = /\.(png|jpg|jpeg|webp)$/i.test(fileMeta.name || '');

    openModal({
      title,
      subtitle: `${fileMeta.name}${fileMeta.size ? ` · ${formatBytes(fileMeta.size)}` : ''}`,
      wide: true,
      bodyHtml: `<div id="previewStage" style="min-height:240px;display:flex;align-items:center;justify-content:center;color:var(--text-subtle)">Menyiapkan tautan aman (Signed URL)...</div>
                 <div class="form-actions">
                   <button type="button" class="btn btn-outline" id="previewCloseBtn">Tutup</button>
                   <button type="button" class="btn btn-navy" id="previewDlBtn">${ICONS.download} Download File</button>
                 </div>`,
      async onMount(body) {
        body.querySelector('#previewCloseBtn').addEventListener('click', closeModal);
        body.querySelector('#previewDlBtn').addEventListener('click', () => {
          downloadFromBucket(fileMeta.bucket, fileMeta.path, fileMeta.name);
        });

        const stage = body.querySelector('#previewStage');
        try {
          const { data, error } = await sb.storage.from(fileMeta.bucket).createSignedUrl(fileMeta.path, 300);
          if (error || !data?.signedUrl) throw error || new Error('Tautan pratinjau gagal dibuat.');
          if (isImg) {
            stage.innerHTML = `<img src="${data.signedUrl}" alt="${esc(fileMeta.name)}" class="preview-img" />`;
          } else {
            stage.innerHTML = `<iframe src="${data.signedUrl}" class="pdf-iframe" title="${esc(fileMeta.name)}"></iframe>`;
          }
        } catch (err) {
          stage.innerHTML = `<div class="form-error">${esc(friendlyError(err))}</div>`;
        }
      },
    });
  }

  // ============================================================
  // VIEW 2: Antrian Review (DC) / Ajuan Revisi (User)
  // ============================================================
  function renderRevisions(container) {
    const isDC = currentRole() === 'dc';
    const pending = state.revisions.filter((r) => r.status === 'Menunggu Cek');
    const returned = state.revisions.filter((r) => r.status === 'Perlu Perbaikan');
    const approved = state.revisions.filter((r) => r.status === 'Approved');

    const mapTab = { 'Menunggu Cek': pending, 'Perlu Perbaikan': returned, Approved: approved };
    const list = (mapTab[revTab] || pending).slice().sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    const hasDocs = state.documents.some((d) => d.status === 'Aktif');

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${isDC ? 'Antrian Review Revisi' : 'Status Ajuan Revisi'}</h1>
          <p class="page-subtitle">${isDC ? 'Cek format draft revisi & bukti persetujuan sebelum diregistrasi sebagai versi resmi.' : 'Pantau status pengajuan revisi dan perbaiki jika ada catatan dari Document Controller.'}</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-primary" id="btnPickDocRev" ${hasDocs ? '' : 'disabled'}>${ICONS.upload} Ajukan Revisi Baru</button>
        </div>
      </div>

      ${roleBannerHtml()}

      <section class="panel">
        <div class="tabs">
          <button type="button" class="tab-btn ${revTab === 'Menunggu Cek' ? 'active' : ''}" data-rev-tab="Menunggu Cek">
            Menunggu Cek <span class="tab-count">${pending.length}</span>
          </button>
          <button type="button" class="tab-btn ${revTab === 'Perlu Perbaikan' ? 'active' : ''}" data-rev-tab="Perlu Perbaikan">
            Perlu Perbaikan <span class="tab-count">${returned.length}</span>
          </button>
          <button type="button" class="tab-btn ${revTab === 'Approved' ? 'active' : ''}" data-rev-tab="Approved">
            Disetujui / Riwayat <span class="tab-count">${approved.length}</span>
          </button>
        </div>

        ${list.length === 0 ? `
          <div class="empty-state">
            ${ICONS.refresh}
            <h4>Tidak ada pengajuan di tab "${esc(revTab)}"</h4>
            <p style="margin:0">Semua sudah beres di bagian ini.</p>
          </div>
        ` : `
          <div class="rev-list">
            ${list.map((r) => renderRevisionCard(r, isDC)).join('')}
          </div>
        `}
      </section>
    `;

    const pickBtn = container.querySelector('#btnPickDocRev');
    if (pickBtn) pickBtn.addEventListener('click', openPickDocForRevisionModal);

    container.querySelectorAll('[data-rev-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        revTab = btn.dataset.revTab;
        renderRevisions(container);
      });
    });

    container.querySelectorAll('[data-dl-draft]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rev = state.revisions.find((x) => x.id === btn.dataset.dlDraft);
        if (rev) downloadFromBucket(rev.draftMasterFile.bucket, rev.draftMasterFile.path, rev.draftMasterFile.name);
      });
    });
    container.querySelectorAll('[data-view-proof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rev = state.revisions.find((x) => x.id === btn.dataset.viewProof);
        if (rev) openFilePreviewModal(rev.approvalProofFile, `Bukti Persetujuan — ${rev.docNumber} ${formatRev(rev.targetRev)}`);
      });
    });
    container.querySelectorAll('[data-review-id]').forEach((btn) => {
      btn.addEventListener('click', () => openReviewModal(btn.dataset.reviewId));
    });
    container.querySelectorAll('[data-resubmit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rev = state.revisions.find((x) => x.id === btn.dataset.resubmitId);
        if (rev) openSubmitRevisionModal(rev.documentId, rev.id);
      });
    });
  }

  function renderRevisionCard(r, isDC) {
    const typeMeta = getTypeMeta(r.docType);
    const isOwner = r.submittedById === state.user.id;
    const statusCls =
      r.status === 'Menunggu Cek' ? 'status-pending' : r.status === 'Perlu Perbaikan' ? 'status-returned' : 'status-active';

    return `
      <article class="rev-item">
        <div class="rev-item-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
              <span class="doc-code">${esc(r.docNumber)}</span>
              <span class="rev-chip">→ ${formatRev(r.targetRev)}</span>
              <span class="badge ${typeMeta.color}">${r.docType}</span>
              <span class="badge ${statusCls}">${esc(r.status)}</span>
            </div>
            <div style="font-weight:600;font-size:14.5px;color:var(--text)">${esc(r.docTitle)}</div>
            <div style="font-size:11.5px;color:var(--text-subtle);margin-top:2px">
              Diajukan oleh <strong>${esc(r.submittedBy)}</strong> · ${formatDateTimeID(r.submittedAt)}
              ${r.reviewedAt ? ` · Di-review ${formatDateTimeID(r.reviewedAt)}` : ''}
            </div>
          </div>
          <div class="action-group">
            ${isDC && r.status === 'Menunggu Cek' ? `<button type="button" class="btn btn-primary btn-sm" data-review-id="${r.id}">${ICONS.check} Review Sekarang</button>` : ''}
            ${isOwner && r.status === 'Perlu Perbaikan' ? `<button type="button" class="btn btn-warning btn-sm" data-resubmit-id="${r.id}">${ICONS.upload} Perbaiki & Upload Ulang</button>` : ''}
          </div>
        </div>

        <div class="rev-summary">
          <strong>Ringkasan Perubahan:</strong> ${esc(r.changeSummary)}
        </div>

        ${r.status === 'Perlu Perbaikan' && r.dcNote ? `
          <div class="dc-note-box danger">
            <strong>Catatan Perbaikan dari DC (${esc(r.reviewedBy || 'DC')}):</strong> ${esc(r.dcNote)}
          </div>
        ` : ''}

        ${r.status === 'Approved' ? `
          <div class="dc-note-box success">
            <strong>Disetujui & Diregistrasi (${r.resolutionMode === 'dc_tidy' ? 'DC merapikan & upload versi final' : 'Approve langsung'})</strong>
            ${r.dcNote ? `<div style="margin-top:3px">Catatan DC: ${esc(r.dcNote)}</div>` : ''}
          </div>
        ` : ''}

        <div class="rev-files">
          ${(isDC || isOwner) ? `
            <button type="button" class="btn btn-outline btn-sm" data-dl-draft="${r.id}">${ICONS.download} Draft: ${esc(r.draftMasterFile?.name || '-')}</button>
            <button type="button" class="btn btn-outline btn-sm" data-view-proof="${r.id}">${ICONS.eye} Bukti Persetujuan</button>
          ` : `
            <span class="lock-chip">${ICONS.lock} Lampiran draft & bukti khusus pengaju & DC</span>
          `}
        </div>
      </article>
    `;
  }

  function openPickDocForRevisionModal() {
    const docs = state.documents.filter((d) => d.status === 'Aktif');
    if (docs.length === 0) {
      showToast('Belum ada dokumen aktif untuk direvisi.', 'warning');
      return;
    }
    openModal({
      title: 'Pilih Dokumen untuk Revisi',
      subtitle: 'Pastikan Anda sudah memiliki bukti persetujuan revisi sebelum mengajukan.',
      bodyHtml: `
        <div class="field">
          <label for="pickDocSelect">Dokumen Aktif</label>
          <select id="pickDocSelect" class="input-control">
            ${docs.map((d) => `<option value="${d.id}">${esc(d.docNumber)} ${formatRev(d.activeRev)} — ${esc(d.title)}</option>`).join('')}
          </select>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" id="pickCancelBtn">Batal</button>
          <button type="button" class="btn btn-primary" id="pickNextBtn">Lanjut Isi Form Revisi</button>
        </div>
      `,
      onMount(body) {
        body.querySelector('#pickCancelBtn').addEventListener('click', closeModal);
        body.querySelector('#pickNextBtn').addEventListener('click', () => {
          openSubmitRevisionModal(body.querySelector('#pickDocSelect').value, null);
        });
      },
    });
  }

  // ============================================================
  // MODAL: Ajukan Revisi / Upload Ulang Perbaikan
  // ============================================================
  function openSubmitRevisionModal(docId, resubmitRevId = null) {
    const doc = getDocById(docId);
    if (!doc) return;
    const existingRev = resubmitRevId ? state.revisions.find((r) => r.id === resubmitRevId) : null;
    const targetRev = existingRev ? existingRev.targetRev : doc.activeRev + 1;

    openModal({
      title: existingRev ? `Upload Ulang Perbaikan — ${formatRev(targetRev)}` : `Ajukan Revisi — ${formatRev(targetRev)}`,
      subtitle: `${doc.docNumber} · ${doc.title}`,
      bodyHtml: `
        ${existingRev?.dcNote ? `
          <div class="dc-note-box danger">
            <strong>Catatan DC sebelumnya:</strong> ${esc(existingRev.dcNote)}
          </div>
        ` : ''}

        <div id="revFormError" class="form-error hidden"></div>

        <form id="submitRevForm" style="display:flex;flex-direction:column;gap:14px">
          <div class="field">
            <label>Pengaju</label>
            <input type="text" class="input-control" value="${esc(currentDisplayName())} (${esc(state.profile?.email || '')})" disabled />
          </div>

          <div class="field">
            <label for="revDraftFile">File Revisi Word / Excel <span class="req">*</span></label>
            <div class="file-drop">
              <input type="file" id="revDraftFile" accept=".doc,.docx,.xls,.xlsx" />
              <div class="field-hint">Format diizinkan: .doc, .docx, .xls, .xlsx (maks. ${DOC_CONSTANTS.MAX_FILE_MB} MB)</div>
              <div class="file-picked" id="revDraftPicked"></div>
            </div>
          </div>

          <div class="field">
            <label for="revProofFile">Bukti Persetujuan Revisi ${existingRev ? '(Opsional ganti file)' : '<span class="req">*</span>'}</label>
            <div class="file-drop">
              <input type="file" id="revProofFile" accept=".pdf,.jpg,.jpeg,.png" />
              <div class="field-hint">Wajib dilampirkan untuk pengajuan baru. Format: PDF, JPG, PNG (maks. ${DOC_CONSTANTS.MAX_FILE_MB} MB).</div>
              ${existingRev?.approvalProofFile?.name ? `<div class="file-picked">Bukti sebelumnya tersimpan: ${esc(existingRev.approvalProofFile.name)}</div>` : `<div class="file-picked" id="revProofPicked"></div>`}
            </div>
          </div>

          <div class="field">
            <label for="revSummary">Ringkasan Perubahan <span class="req">*</span></label>
            <textarea id="revSummary" class="textarea-control" placeholder="Jelaskan bagian mana yang berubah pada dokumen ini...">${esc(existingRev?.changeSummary || '')}</textarea>
          </div>

          <div class="form-actions">
            <button type="button" class="btn btn-outline" id="revCancelBtn">Batal</button>
            <button type="submit" class="btn btn-primary" id="revSubmitBtn">${ICONS.upload} ${existingRev ? 'Kirim Ulang ke DC' : 'Kirim Pengajuan Revisi'}</button>
          </div>
        </form>
      `,
      onMount(body) {
        const draftInput = body.querySelector('#revDraftFile');
        const proofInput = body.querySelector('#revProofFile');
        const errBox = body.querySelector('#revFormError');
        const submitBtn = body.querySelector('#revSubmitBtn');

        draftInput.addEventListener('change', () => {
          const f = draftInput.files[0];
          body.querySelector('#revDraftPicked').textContent = f ? `Dipilih: ${f.name} (${formatBytes(f.size)})` : '';
        });
        proofInput.addEventListener('change', () => {
          const f = proofInput.files[0];
          const el = body.querySelector('#revProofPicked');
          if (el) el.textContent = f ? `Dipilih: ${f.name} (${formatBytes(f.size)})` : '';
        });
        body.querySelector('#revCancelBtn').addEventListener('click', closeModal);

        body.querySelector('#submitRevForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.classList.add('hidden');
          const showErr = (m) => {
            errBox.textContent = m;
            errBox.classList.remove('hidden');
          };

          const summary = body.querySelector('#revSummary').value.trim();
          const draftFile = draftInput.files[0];
          const proofFile = proofInput.files[0];

          const draftErr = validateFile(draftFile, DOC_CONSTANTS.MASTER_EXTS, 'File Revisi Word/Excel');
          if (draftErr) return showErr(draftErr);

          if (!existingRev || proofFile) {
            const proofErr = validateFile(proofFile, DOC_CONSTANTS.PROOF_EXTS, 'Bukti Persetujuan Revisi');
            if (proofErr) return showErr(proofErr);
          }

          if (!summary) return showErr('Ringkasan perubahan wajib diisi.');

          submitBtn.disabled = true;
          submitBtn.textContent = 'Mengunggah ke Cloud...';

          try {
            const ts = Date.now();
            const uid = state.user.id;
            const draftPath = `${uid}/draft/${ts}_${sanitizeStorageName(draftFile.name)}`;
            const uploadedDraft = await uploadToBucket(DOC_CONSTANTS.BUCKETS.REVISIONS, draftPath, draftFile);

            let uploadedProof = null;
            if (proofFile) {
              const proofPath = `${uid}/proof/${ts}_${sanitizeStorageName(proofFile.name)}`;
              uploadedProof = await uploadToBucket(DOC_CONSTANTS.BUCKETS.REVISIONS, proofPath, proofFile);
            }

            if (existingRev) {
              const payload = {
                change_summary: summary,
                draft_master_path: uploadedDraft.path,
                draft_master_name: uploadedDraft.name,
                draft_master_size: uploadedDraft.size,
                status: 'Menunggu Cek',
                dc_note: '',
                reviewed_by: null,
                reviewed_by_name: null,
                reviewed_at: null,
                submitted_at: new Date().toISOString(),
              };
              if (uploadedProof) {
                payload.approval_proof_path = uploadedProof.path;
                payload.approval_proof_name = uploadedProof.name;
                payload.approval_proof_size = uploadedProof.size;
              }
              const { error } = await sb.from('revisions').update(payload).eq('id', existingRev.id);
              if (error) throw error;
            } else {
              const { error } = await sb.from('revisions').insert({
                document_id: doc.id,
                doc_number: doc.docNumber,
                doc_title: doc.title,
                doc_type: doc.type,
                target_rev: targetRev,
                submitted_by: uid,
                submitted_by_name: currentDisplayName(),
                change_summary: summary,
                draft_master_path: uploadedDraft.path,
                draft_master_name: uploadedDraft.name,
                draft_master_size: uploadedDraft.size,
                approval_proof_path: uploadedProof.path,
                approval_proof_name: uploadedProof.name,
                approval_proof_size: uploadedProof.size,
                status: 'Menunggu Cek',
              });
              if (error) throw error;
            }

            closeModal();
            revTab = 'Menunggu Cek';
            currentView = 'revisions';
            await loadAllData(false);
            showToast('Pengajuan revisi berhasil diunggah ke Supabase Cloud!', 'success');
          } catch (err) {
            showErr(friendlyError(err));
            submitBtn.disabled = false;
            submitBtn.innerHTML = `${ICONS.upload} ${existingRev ? 'Kirim Ulang ke DC' : 'Kirim Pengajuan Revisi'}`;
          }
        });
      },
    });
  }

  // ============================================================
  // MODAL: Review Revisi DC (3 Jalur Aksi)
  // ============================================================
  function openReviewModal(revId) {
    const rev = state.revisions.find((r) => r.id === revId);
    const doc = rev ? getDocById(rev.documentId) : null;
    if (!rev || !doc) return;

    let mode = 'direct'; // 'direct' | 'tidy' | 'return'

    openModal({
      title: `Review Revisi — ${rev.docNumber} ${formatRev(rev.targetRev)}`,
      subtitle: rev.docTitle,
      wide: true,
      bodyHtml: `
        <div class="rev-summary">
          <div><strong>Pengaju:</strong> ${esc(rev.submittedBy)} · ${formatDateTimeID(rev.submittedAt)}</div>
          <div style="margin-top:4px"><strong>Ringkasan Perubahan:</strong> ${esc(rev.changeSummary)}</div>
        </div>

        <div class="rev-files">
          <button type="button" class="btn btn-outline btn-sm" id="rvDlDraft">${ICONS.download} Download Draft User (${esc(rev.draftMasterFile?.name || '-')})</button>
          <button type="button" class="btn btn-outline btn-sm" id="rvViewProof">${ICONS.eye} Lihat Bukti Persetujuan</button>
        </div>

        <div>
          <div style="font-size:12px;font-weight:600;color:var(--text);margin-bottom:8px">Pilih Keputusan Review DC:</div>
          <div class="mode-grid">
            <button type="button" class="mode-card direct active" data-mode="direct">
              <strong>1. Approve Langsung</strong>
              <span>Format revisi user sudah sesuai. Upload PDF resmi & terbitkan ${formatRev(rev.targetRev)}.</span>
            </button>
            <button type="button" class="mode-card tidy" data-mode="tidy">
              <strong>2. Rapikan & Upload Final</strong>
              <span>DC merapikan format di Word/Excel, lalu upload Master Final + PDF resmi & terbitkan.</span>
            </button>
            <button type="button" class="mode-card return" data-mode="return">
              <strong>3. Perlu Perbaikan</strong>
              <span>Kembalikan ke user beserta catatan agar user memperbaiki & upload ulang.</span>
            </button>
          </div>
        </div>

        <div id="reviewError" class="form-error hidden"></div>

        <form id="reviewForm" style="display:flex;flex-direction:column;gap:14px">
          <div id="fieldFinalMaster" class="field hidden">
            <label for="rvFinalMaster">Upload Master Final (Word / Excel hasil rapihan DC) <span class="req">*</span></label>
            <div class="file-drop">
              <input type="file" id="rvFinalMaster" accept=".doc,.docx,.xls,.xlsx" />
              <div class="file-picked" id="rvFinalMasterPicked"></div>
            </div>
          </div>

          <div id="fieldFinalPdf" class="field">
            <label for="rvFinalPdf">Upload File PDF Resmi ${formatRev(rev.targetRev)} <span class="req">*</span></label>
            <div class="file-drop">
              <input type="file" id="rvFinalPdf" accept=".pdf" />
              <div class="field-hint">PDF resmi ini yang akan langsung dibaca & diunduh user (termasuk di HP).</div>
              <div class="file-picked" id="rvFinalPdfPicked"></div>
            </div>
          </div>

          <div class="field">
            <label for="rvNote">Catatan DC <span id="rvNoteReq" class="req hidden">*</span></label>
            <textarea id="rvNote" class="textarea-control" placeholder="Opsional untuk Approve; wajib diisi jika dikembalikan ke user..."></textarea>
          </div>

          <div class="form-actions">
            <button type="button" class="btn btn-outline" id="rvCancelBtn">Batal</button>
            <button type="submit" class="btn btn-success" id="rvSubmitBtn">${ICONS.check} Approve & Register ${formatRev(rev.targetRev)}</button>
          </div>
        </form>
      `,
      onMount(body) {
        const errBox = body.querySelector('#reviewError');
        const fMaster = body.querySelector('#fieldFinalMaster');
        const fPdf = body.querySelector('#fieldFinalPdf');
        const noteReq = body.querySelector('#rvNoteReq');
        const submitBtn = body.querySelector('#rvSubmitBtn');

        body.querySelector('#rvDlDraft').addEventListener('click', () => {
          downloadFromBucket(rev.draftMasterFile.bucket, rev.draftMasterFile.path, rev.draftMasterFile.name);
        });
        body.querySelector('#rvViewProof').addEventListener('click', () => {
          openFilePreviewModal(rev.approvalProofFile, `Bukti Persetujuan — ${rev.docNumber} ${formatRev(rev.targetRev)}`);
        });
        body.querySelector('#rvCancelBtn').addEventListener('click', closeModal);

        body.querySelector('#rvFinalMaster').addEventListener('change', (e) => {
          const f = e.target.files[0];
          body.querySelector('#rvFinalMasterPicked').textContent = f ? `Dipilih: ${f.name} (${formatBytes(f.size)})` : '';
        });
        body.querySelector('#rvFinalPdf').addEventListener('change', (e) => {
          const f = e.target.files[0];
          body.querySelector('#rvFinalPdfPicked').textContent = f ? `Dipilih: ${f.name} (${formatBytes(f.size)})` : '';
        });

        const resetSubmitLabel = () => {
          submitBtn.disabled = false;
          if (mode === 'direct') {
            submitBtn.className = 'btn btn-success';
            submitBtn.innerHTML = `${ICONS.check} Approve & Register ${formatRev(rev.targetRev)}`;
          } else if (mode === 'tidy') {
            submitBtn.className = 'btn btn-primary';
            submitBtn.innerHTML = `${ICONS.upload} Simpan Versi Final & Register ${formatRev(rev.targetRev)}`;
          } else {
            submitBtn.className = 'btn btn-warning';
            submitBtn.innerHTML = `Kembalikan ke User (Perlu Perbaikan)`;
          }
        };

        body.querySelectorAll('[data-mode]').forEach((btn) => {
          btn.addEventListener('click', () => {
            mode = btn.dataset.mode;
            errBox.classList.add('hidden');
            body.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
            fMaster.classList.toggle('hidden', mode !== 'tidy');
            fPdf.classList.toggle('hidden', mode === 'return');
            noteReq.classList.toggle('hidden', mode !== 'return');
            resetSubmitLabel();
          });
        });

        body.querySelector('#reviewForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.classList.add('hidden');
          const showErr = (m) => {
            errBox.textContent = m;
            errBox.classList.remove('hidden');
          };

          const note = body.querySelector('#rvNote').value.trim();
          const finalMasterFile = body.querySelector('#rvFinalMaster').files[0];
          const finalPdfFile = body.querySelector('#rvFinalPdf').files[0];

          if (mode === 'return') {
            if (!note) return showErr('Catatan perbaikan wajib diisi agar user tahu apa yang harus diperbaiki.');
            submitBtn.disabled = true;
            submitBtn.textContent = 'Menyimpan...';
            try {
              const { error } = await sb.from('revisions').update({
                status: 'Perlu Perbaikan',
                dc_note: note,
                reviewed_by: state.user.id,
                reviewed_by_name: currentDisplayName(),
                reviewed_at: new Date().toISOString(),
              }).eq('id', rev.id);
              if (error) throw error;

              closeModal();
              revTab = 'Perlu Perbaikan';
              await loadAllData(false);
              showToast('Revisi dikembalikan ke user dengan catatan perbaikan.', 'warning');
            } catch (err) {
              showErr(friendlyError(err));
              resetSubmitLabel();
            }
            return;
          }

          if (mode === 'tidy') {
            const mErr = validateFile(finalMasterFile, DOC_CONSTANTS.MASTER_EXTS, 'Master Final Word/Excel');
            if (mErr) return showErr(mErr);
          }

          const pErr = validateFile(finalPdfFile, DOC_CONSTANTS.PDF_EXTS, 'File PDF Resmi');
          if (pErr) return showErr(pErr);

          submitBtn.disabled = true;
          submitBtn.textContent = 'Mengunggah & Meregistrasi...';

          try {
            const ts = Date.now();
            const docSlug = slugDocNumber(doc.docNumber);
            const revLabel = formatRev(rev.targetRev);

            // Upload PDF resmi ke bucket doc-pdfs/{TYPE}/{DOC_SLUG}/...
            const pdfPath = `${doc.type}/${docSlug}/${revLabel}_${ts}_${sanitizeStorageName(finalPdfFile.name)}`;
            const uploadedPdf = await uploadToBucket(DOC_CONSTANTS.BUCKETS.PDFS, pdfPath, finalPdfFile);

            // Tentukan Master resmi & salin ke bucket doc-masters/{TYPE}/{DOC_SLUG}/...
            // Penting agar aturan FO/ di Storage RLS selalu berlaku konsisten!
            let uploadedMaster;
            if (mode === 'tidy') {
              const masterPath = `${doc.type}/${docSlug}/${revLabel}_${ts}_${sanitizeStorageName(finalMasterFile.name)}`;
              uploadedMaster = await uploadToBucket(DOC_CONSTANTS.BUCKETS.MASTERS, masterPath, finalMasterFile);
            } else {
              const dlRes = await sb.storage.from(DOC_CONSTANTS.BUCKETS.REVISIONS).download(rev.draftMasterFile.path);
              if (dlRes.error) throw dlRes.error;
              const masterPath = `${doc.type}/${docSlug}/${revLabel}_${ts}_${sanitizeStorageName(rev.draftMasterFile.name)}`;
              const upRes = await sb.storage.from(DOC_CONSTANTS.BUCKETS.MASTERS).upload(masterPath, dlRes.data, {
                cacheControl: '3600',
                upsert: false,
                contentType: dlRes.data.type || 'application/octet-stream',
              });
              if (upRes.error) throw upRes.error;
              uploadedMaster = {
                path: masterPath,
                name: rev.draftMasterFile.name,
                size: rev.draftMasterFile.size || dlRes.data.size,
              };
            }

            const nowIso = new Date().toISOString();
            const effDate = todayISO();

            // 1. Update dokumen induk
            const { error: docErr } = await sb.from('documents').update({
              active_rev: rev.targetRev,
              effective_date: effDate,
              master_format: getExt(uploadedMaster.name) || doc.masterFormat,
              master_path: uploadedMaster.path,
              master_name: uploadedMaster.name,
              master_size: uploadedMaster.size,
              pdf_path: uploadedPdf.path,
              pdf_name: uploadedPdf.name,
              pdf_size: uploadedPdf.size,
              updated_by_name: currentDisplayName(),
              updated_at: nowIso,
            }).eq('id', doc.id);
            if (docErr) throw docErr;

            // 2. Tambah jejak riwayat arsip
            const { error: histErr } = await sb.from('document_history').insert({
              document_id: doc.id,
              rev_num: rev.targetRev,
              effective_date: effDate,
              change_summary: rev.changeSummary,
              updated_by_name: `${rev.submittedBy} / di-approve ${currentDisplayName()}`,
              master_path: uploadedMaster.path,
              master_name: uploadedMaster.name,
              master_size: uploadedMaster.size,
              pdf_path: uploadedPdf.path,
              pdf_name: uploadedPdf.name,
              pdf_size: uploadedPdf.size,
              approval_proof_path: rev.approvalProofFile?.path || null,
              approval_proof_name: rev.approvalProofFile?.name || null,
              approval_proof_size: rev.approvalProofFile?.size || null,
            });
            if (histErr) throw histErr;

            // 3. Tandai revisi selesai (Approved)
            const { error: revErr } = await sb.from('revisions').update({
              final_master_path: uploadedMaster.path,
              final_master_name: uploadedMaster.name,
              final_master_size: uploadedMaster.size,
              final_pdf_path: uploadedPdf.path,
              final_pdf_name: uploadedPdf.name,
              final_pdf_size: uploadedPdf.size,
              status: 'Approved',
              resolution_mode: mode,
              dc_note: note,
              reviewed_by: state.user.id,
              reviewed_by_name: currentDisplayName(),
              reviewed_at: nowIso,
            }).eq('id', rev.id);
            if (revErr) throw revErr;

            closeModal();
            revTab = 'Approved';
            await loadAllData(false);
            showToast(`${doc.docNumber} resmi naik ke ${revLabel}! Versi lama tersimpan di arsip.`, 'success');
          } catch (err) {
            showErr(friendlyError(err));
            resetSubmitLabel();
          }
        });
      },
    });
  }

  // ============================================================
  // VIEW 3: Form Registrasi Dokumen Baru (Khusus DC)
  // ============================================================
  function renderRegister(container) {
    if (!regDraft.seq) {
      regDraft.seq = suggestNextSeq(regDraft.type, regDraft.opu, regDraft.dept);
    }
    const candidate = buildDocNumber(regDraft.type, regDraft.opu, regDraft.dept, regDraft.seq);
    const isDuplicate = state.documents.some((d) => d.docNumber === candidate);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Registrasi Dokumen Baru</h1>
          <p class="page-subtitle">Susun nomor dokumen otomatis sesuai standar MARINE & unggah file Master + PDF resmi ke Supabase Storage.</p>
        </div>
      </div>

      ${roleBannerHtml()}

      <section class="panel">
        <form id="registerForm" class="panel-body" style="display:flex;flex-direction:column;gap:18px">
          <div class="number-preview">
            <div>
              <div class="number-preview-label">Preview Nomor Dokumen Resmi</div>
              <div class="number-preview-value" id="numPreview">${esc(candidate)} Rev.00</div>
            </div>
            <span class="badge" style="background:#fafafa;color:#09090b;border-color:#fafafa;font-weight:700">Terbit sebagai Rev.00</span>
          </div>

          <div id="dupWarn" class="duplicate-warn ${isDuplicate ? '' : 'hidden'}">
            Nomor dokumen ini sudah terdaftar! Gunakan nomor urut lain agar unik.
          </div>

          <div class="form-grid-4">
            <div class="field">
              <label for="regType">Tipe Dokumen <span class="req">*</span></label>
              <select id="regType" class="input-control">
                ${DOC_CONSTANTS.TYPES.map((t) => `<option value="${t.code}" ${regDraft.type === t.code ? 'selected' : ''}>${t.code} — ${t.short}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Unit</label>
              <div class="fixed-unit-box" title="Tetap — Dokumen MARINE">MAR</div>
            </div>
            <div class="field">
              <label for="regOpu">OPU <span class="req">*</span></label>
              <select id="regOpu" class="input-control">
                ${DOC_CONSTANTS.OPUS.map((o) => `<option value="${o.code}" ${regDraft.opu === o.code ? 'selected' : ''}>${o.code}${o.code === 'ALL' ? ' (Semua OPU)' : ''}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="regDept">Departemen <span class="req">*</span></label>
              <select id="regDept" class="input-control">
                ${DOC_CONSTANTS.DEPTS.map((d) => `<option value="${d.code}" ${regDraft.dept === d.code ? 'selected' : ''}>${d.code}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="regSeq">Nomor Urut <span class="req">*</span></label>
              <input type="text" id="regSeq" class="input-control" maxlength="3" placeholder="001" value="${esc(regDraft.seq)}" />
            </div>
          </div>

          <div class="form-grid">
            <div class="field">
              <label for="regTitle">Judul Dokumen <span class="req">*</span></label>
              <input type="text" id="regTitle" class="input-control" placeholder="Contoh: Prosedur Penanganan Limbah Kapal" value="${esc(regDraft.title)}" />
            </div>
            <div class="field">
              <label for="regDate">Tanggal Efektif <span class="req">*</span></label>
              <input type="date" id="regDate" class="input-control" value="${esc(regDraft.effectiveDate)}" />
            </div>
            <div class="field full-span">
              <label for="regDesc">Deskripsi Singkat (Opsional)</label>
              <textarea id="regDesc" class="textarea-control" placeholder="Tujuan singkat atau catatan penggunaan dokumen...">${esc(regDraft.description)}</textarea>
            </div>
          </div>

          <div class="form-grid">
            <div class="field">
              <label for="regMasterFile">File Master (Word / Excel) <span class="req">*</span></label>
              <div class="file-drop">
                <input type="file" id="regMasterFile" accept=".doc,.docx,.xls,.xlsx" />
                <div class="field-hint">Format: .doc, .docx, .xls, .xlsx (maks. ${DOC_CONSTANTS.MAX_FILE_MB} MB). Hanya tipe FO yang bisa diunduh user.</div>
                <div class="file-picked" id="regMasterPicked"></div>
              </div>
            </div>
            <div class="field">
              <label for="regPdfFile">File PDF Resmi <span class="req">*</span></label>
              <div class="file-drop">
                <input type="file" id="regPdfFile" accept=".pdf" />
                <div class="field-hint">Format: .pdf (maks. ${DOC_CONSTANTS.MAX_FILE_MB} MB). Untuk preview langsung & download semua user.</div>
                <div class="file-picked" id="regPdfPicked"></div>
              </div>
            </div>
          </div>

          <div id="regError" class="form-error hidden"></div>

          <div class="form-actions">
            <button type="button" class="btn btn-outline" id="regCancelBtn">Batal</button>
            <button type="submit" class="btn btn-primary" id="regSubmitBtn">${ICONS.check} Simpan & Registrasi Rev.00</button>
          </div>
        </form>
      </section>
    `;

    const updatePreview = (autoSeq = false) => {
      regDraft.type = container.querySelector('#regType').value;
      regDraft.opu = container.querySelector('#regOpu').value;
      regDraft.dept = container.querySelector('#regDept').value;
      if (autoSeq) {
        regDraft.seq = suggestNextSeq(regDraft.type, regDraft.opu, regDraft.dept);
        container.querySelector('#regSeq').value = regDraft.seq;
      } else {
        regDraft.seq = container.querySelector('#regSeq').value;
      }
      const code = buildDocNumber(regDraft.type, regDraft.opu, regDraft.dept, regDraft.seq);
      container.querySelector('#numPreview').textContent = `${code} Rev.00`;
      container.querySelector('#dupWarn').classList.toggle('hidden', !state.documents.some((d) => d.docNumber === code));
    };

    container.querySelector('#regType').addEventListener('change', () => updatePreview(true));
    container.querySelector('#regOpu').addEventListener('change', () => updatePreview(true));
    container.querySelector('#regDept').addEventListener('change', () => updatePreview(true));
    container.querySelector('#regSeq').addEventListener('input', () => updatePreview(false));

    container.querySelector('#regMasterFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      container.querySelector('#regMasterPicked').textContent = f ? `Dipilih: ${f.name} (${formatBytes(f.size)})` : '';
    });
    container.querySelector('#regPdfFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      container.querySelector('#regPdfPicked').textContent = f ? `Dipilih: ${f.name} (${formatBytes(f.size)})` : '';
    });
    container.querySelector('#regCancelBtn').addEventListener('click', () => navigate('catalog'));

    container.querySelector('#registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = container.querySelector('#regError');
      const submitBtn = container.querySelector('#regSubmitBtn');
      errBox.classList.add('hidden');
      const showErr = (m) => {
        errBox.textContent = m;
        errBox.classList.remove('hidden');
      };

      const title = container.querySelector('#regTitle').value.trim();
      const effectiveDate = container.querySelector('#regDate').value;
      const description = container.querySelector('#regDesc').value.trim();
      const seqFormatted = formatSeq(container.querySelector('#regSeq').value);
      const docNumber = buildDocNumber(regDraft.type, regDraft.opu, regDraft.dept, seqFormatted);

      if (state.documents.some((d) => d.docNumber === docNumber)) {
        return showErr(`Nomor dokumen ${docNumber} sudah terdaftar. Silakan ganti nomor urut.`);
      }
      if (!title) return showErr('Judul dokumen wajib diisi.');
      if (!effectiveDate) return showErr('Tanggal efektif wajib diisi.');

      const masterFile = container.querySelector('#regMasterFile').files[0];
      const pdfFile = container.querySelector('#regPdfFile').files[0];
      const mErr = validateFile(masterFile, DOC_CONSTANTS.MASTER_EXTS, 'File Master Word/Excel');
      if (mErr) return showErr(mErr);
      const pErr = validateFile(pdfFile, DOC_CONSTANTS.PDF_EXTS, 'File PDF Resmi');
      if (pErr) return showErr(pErr);

      submitBtn.disabled = true;
      submitBtn.textContent = 'Mengunggah ke Cloud...';

      try {
        const ts = Date.now();
        const docSlug = slugDocNumber(docNumber);
        const masterPath = `${regDraft.type}/${docSlug}/Rev.00_${ts}_${sanitizeStorageName(masterFile.name)}`;
        const pdfPath = `${regDraft.type}/${docSlug}/Rev.00_${ts}_${sanitizeStorageName(pdfFile.name)}`;

        const [uploadedMaster, uploadedPdf] = await Promise.all([
          uploadToBucket(DOC_CONSTANTS.BUCKETS.MASTERS, masterPath, masterFile),
          uploadToBucket(DOC_CONSTANTS.BUCKETS.PDFS, pdfPath, pdfFile),
        ]);

        const { data: insertedDoc, error: insErr } = await sb.from('documents').insert({
          doc_number: docNumber,
          doc_type: regDraft.type,
          unit_code: DOC_CONSTANTS.FIXED_UNIT,
          opu_code: regDraft.opu,
          dept_code: regDraft.dept,
          seq_number: seqFormatted,
          title,
          description,
          active_rev: 0,
          status: 'Aktif',
          effective_date: effectiveDate,
          master_format: getExt(masterFile.name),
          master_path: uploadedMaster.path,
          master_name: uploadedMaster.name,
          master_size: uploadedMaster.size,
          pdf_path: uploadedPdf.path,
          pdf_name: uploadedPdf.name,
          pdf_size: uploadedPdf.size,
          created_by: state.user.id,
          updated_by_name: currentDisplayName(),
        }).select('id').single();
        if (insErr) throw insErr;

        const { error: histErr } = await sb.from('document_history').insert({
          document_id: insertedDoc.id,
          rev_num: 0,
          effective_date: effectiveDate,
          change_summary: 'Penerbitan perdana dokumen.',
          updated_by_name: currentDisplayName(),
          master_path: uploadedMaster.path,
          master_name: uploadedMaster.name,
          master_size: uploadedMaster.size,
          pdf_path: uploadedPdf.path,
          pdf_name: uploadedPdf.name,
          pdf_size: uploadedPdf.size,
        });
        if (histErr) throw histErr;

        regDraft.title = '';
        regDraft.description = '';
        regDraft.seq = '';

        currentView = 'catalog';
        await loadAllData(false);
        showToast(`${docNumber} Rev.00 berhasil diregistrasi di Supabase Cloud!`, 'success');
      } catch (err) {
        showErr(friendlyError(err));
        submitBtn.disabled = false;
        submitBtn.innerHTML = `${ICONS.check} Simpan & Registrasi Rev.00`;
      }
    });
  }
})();
