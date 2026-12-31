import {
  STATIONS,
  LEVELS,
  bonusPool,
  calculateEmployeeBonus,
  coefficientForScore,
  nextStationSuggestions,
  summarizeLevels,
} from './calculations.js';
import { buildLineAuthorizeUrl, pkceChallenge, randomToken } from './line-auth.js';

const $ = (id) => document.getElementById(id);
const money = (value) => `$${Math.round(Number(value) || 0).toLocaleString('zh-TW')}`;
const levelName = (code) => LEVELS.find((level) => level.code === code)?.name ?? code;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
}[char]));

const config = window.SAJO_CONFIG ?? {};
const hasConfig = Boolean(
  config.supabaseUrl &&
  config.supabaseAnonKey &&
  !config.supabaseUrl.includes('YOUR_') &&
  !config.supabaseAnonKey.includes('YOUR_')
);
const supabase = hasConfig && window.supabase
  ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey)
  : null;

const state = {
  demo: !supabase,
  user: null,
  employee: null,
  employees: [],
  identities: [],
  selfLevels: {},
  formalLevels: {},
  assessmentStatus: 'draft',
  bonusContext: null,
};

const demoEmployees = [
  { id: 'demo-wu', display_name: '吳耿誌（示範）', role: 'admin', pool_type: 'management' },
  { id: 'demo-wife', display_name: '老闆娘（示範）', role: 'supervisor', pool_type: 'management' },
  { id: 'demo-meiyao', display_name: '美瑤（示範）', role: 'employee', pool_type: 'employee' },
  { id: 'demo-miaoci', display_name: '妙慈（示範）', role: 'employee', pool_type: 'employee' },
  { id: 'demo-agan', display_name: '阿甘（示範）', role: 'employee', pool_type: 'employee' },
];

function setStatus(message, type = '') {
  const banner = $('statusBanner');
  banner.textContent = message;
  banner.className = `banner ${type}`.trim();
}

function showOnly(view) {
  $('loginCard').classList.toggle('hidden', view !== 'login');
  $('pendingCard').classList.toggle('hidden', view !== 'pending');
  $('appView').classList.toggle('hidden', view !== 'app');
  $('logoutButton').classList.toggle('hidden', view === 'login' || state.demo);
}

function currentMonthValue(offset = 0) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthDate(value) {
  return `${value || currentMonthValue()}-01`;
}

function roleLabel(role) {
  return { admin: '管理員', supervisor: '主管', employee: '員工' }[role] ?? role;
}

function renderStations() {
  $('stationList').innerHTML = STATIONS.map((station) => {
    const selfLevel = state.selfLevels[station.code] ?? 'not_exposed';
    const formalLevel = state.formalLevels[station.code] ?? 'not_exposed';
    return `
      <article class="station">
        <div class="station-head">
          <div>
            <div class="type">${station.type === 'critical' ? '關鍵站' : '一般站'}</div>
            <h3>${escapeHtml(station.name)}</h3>
          </div>
          <div class="formal-level">正式<br>${escapeHtml(levelName(formalLevel))}</div>
        </div>
        <div class="level-buttons" aria-label="${escapeHtml(station.name)}自評">
          ${LEVELS.map((level) => `
            <button type="button" data-station="${station.code}" data-level="${level.code}"
              class="${selfLevel === level.code ? 'selected' : ''}"
              aria-pressed="${selfLevel === level.code}">${escapeHtml(level.name)}</button>
          `).join('')}
        </div>
      </article>`;
  }).join('');

  document.querySelectorAll('[data-station][data-level]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selfLevels[button.dataset.station] = button.dataset.level;
      state.assessmentStatus = 'draft';
      renderAll();
    });
  });
}

function renderSummary() {
  const formal = summarizeLevels(state.formalLevels);
  const self = summarizeLevels(state.selfLevels);
  $('formalPoints').textContent = formal.totalPoints;
  $('formalStage').textContent = formal.stage;
  $('selfPoints').textContent = self.totalPoints;
  $('skillAllowance').textContent = money(formal.skillAllowance);
  $('formulaSalary').textContent = `公式月薪 ${money(formal.formulaSalary)}（未含年資等）`;
  $('assessmentStatus').textContent = state.assessmentStatus === 'submitted' ? '已送出給主管' : '草稿／尚未送出';

  const suggestions = nextStationSuggestions(state.formalLevels).slice(0, 3);
  $('nextSuggestions').innerHTML = `
    <h3>下一步學什麼最划算（依正式等級）</h3>
    ${suggestions.length ? `<ol>${suggestions.map((item) => `
      <li><strong>${escapeHtml(item.stationName)}</strong>：${escapeHtml(levelName(item.fromLevel))} → ${escapeHtml(levelName(item.toLevel))}，
      +${item.pointsGain} 分，技能加給預估 +${money(item.allowanceGain)}</li>`).join('')}</ol>`
      : '<p>八站都已達 L2。</p>'}
  `;
}

function renderBonus() {
  const month = $('bonusMonth').value || currentMonthValue();
  $('bonusMonthLabel').textContent = month;
  const context = state.bonusContext ?? {
    eligible_count: 3,
    total_employee_points: 29,
    my_formal_points: summarizeLevels(state.formalLevels).totalPoints,
    locked_run: null,
  };
  $('teamPoints').textContent = context.total_employee_points ?? 0;
  $('teamCount').textContent = `合格 ${context.eligible_count ?? 0} 人`;

  if (context.locked_run) {
    const locked = context.locked_run;
    $('chickenCount').value = locked.chicken_count;
    $('qualityScore').value = locked.quality_score;
    $('grossPool').textContent = money(locked.gross_pool);
    $('employeePool').textContent = money(locked.employee_pool);
    $('myShare').textContent = locked.my_share == null ? '—' : `${(locked.my_share * 100).toFixed(2)}%`;
    $('myBonus').textContent = locked.my_amount == null ? '—' : money(locked.my_amount);
    $('lockedBonusText').textContent = '這個月份已鎖定，以上是正式結算結果。';
    return;
  }

  const coefficient = coefficientForScore($('qualityScore').value, $('majorIncident').checked);
  const pool = bonusPool($('chickenCount').value, coefficient);
  const employeePool = Math.round(pool * 0.8);
  const count = Math.max(1, Number(context.eligible_count) || 1);
  const totalPoints = Number(context.total_employee_points) || 0;
  const myPoints = Number(context.my_formal_points) || 0;
  const share = state.employee?.pool_type === 'employee'
    ? 0.5 / count + 0.5 * (totalPoints > 0 ? myPoints / totalPoints : 1 / count)
    : 0;

  $('grossPool').textContent = money(pool);
  $('employeePool').textContent = money(employeePool);
  $('myShare').textContent = state.employee?.pool_type === 'employee' ? `${(share * 100).toFixed(2)}%` : '管理池';
  $('myBonus').textContent = state.employee?.pool_type === 'employee' ? money(employeePool * share) : '依值班天數';
  $('lockedBonusText').textContent = `係數 ${(coefficient * 100).toFixed(0)}%；這是預估，月底鎖定後才是正式結算。`;
}

function renderEmployeeOptions() {
  const options = state.employees.map((employee) =>
    `<option value="${employee.id}">${escapeHtml(employee.display_name)}（${roleLabel(employee.role)}）</option>`
  ).join('');
  $('certEmployee').innerHTML = options;
  $('bindEmployee').innerHTML = options;
  $('certStation').innerHTML = STATIONS.map((station) =>
    `<option value="${station.code}">${escapeHtml(station.name)}</option>`
  ).join('');
  $('certLevel').innerHTML = LEVELS.map((level) =>
    `<option value="${level.code}">${escapeHtml(level.name)}</option>`
  ).join('');

  const unbound = state.identities.filter((identity) => !identity.employee_id);
  $('unboundIdentity').innerHTML = unbound.length
    ? unbound.map((identity) => `
      <option value="${identity.auth_user_id}">${escapeHtml(identity.display_name || '未命名 LINE 身分')}（${escapeHtml(identity.provider || 'oauth')}）</option>
    `).join('')
    : '<option value="">目前沒有待綁定身分</option>';

  const employeePool = state.employees.filter((employee) => employee.pool_type === 'employee' && employee.active !== false);
  $('participantInputs').innerHTML = employeePool.map((employee) => `
    <div class="participant-row" data-participant="${employee.id}">
      <strong>${escapeHtml(employee.display_name)}</strong>
      <label class="check-field"><input type="checkbox" data-eligible checked><span>合格</span></label>
      <label class="field"><span>出勤比例</span>
        <input type="number" data-attendance min="0" max="1" step="0.01" value="1">
      </label>
    </div>`).join('');

  const management = state.employees.filter((employee) => employee.pool_type === 'management' && employee.active !== false);
  $('dutyInputs').innerHTML = management.map((employee) => `
    <div class="participant-row" data-duty="${employee.id}">
      <strong>${escapeHtml(employee.display_name)}</strong>
      <span class="muted">店長／副店長</span>
      <label class="field"><span>實際值班天數</span>
        <input type="number" data-days min="0" step="0.5" value="0">
      </label>
    </div>`).join('');
}

async function renderTeamTable() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  if (state.demo) {
    $('teamTable').innerHTML = '<p class="small">示範模式不顯示真實員工資料。接上 Supabase 後，這裡會顯示全員正式積分與自評狀態。</p>';
    return;
  }

  const month = monthDate($('bonusMonth').value);
  const rows = [];
  for (const employee of state.employees.filter((item) => item.active !== false)) {
    const { data, error } = await supabase.rpc('employee_formal_points', {
      p_employee_id: employee.id,
      p_month: month,
    });
    rows.push({ employee, points: error ? '—' : data });
  }
  $('teamTable').innerHTML = `
    <table>
      <thead><tr><th>員工</th><th>角色</th><th>獎金池</th><th>${escapeHtml($('bonusMonth').value)} 正式積分</th><th>LINE 綁定</th></tr></thead>
      <tbody>${rows.map(({ employee, points }) => `
        <tr>
          <td>${escapeHtml(employee.display_name)}</td>
          <td>${roleLabel(employee.role)}</td>
          <td>${employee.pool_type === 'employee' ? '員工池' : employee.pool_type === 'management' ? '管理池' : '不參加'}</td>
          <td>${points}</td>
          <td>${employee.auth_user_id ? '已綁定' : '未綁定'}</td>
        </tr>`).join('')}</tbody>
    </table>`;
}

function renderAll() {
  if (!state.employee) return;
  $('employeeName').textContent = state.employee.display_name;
  $('employeeMeta').textContent = state.demo
    ? '示範模式：尚未接上 Supabase 與 LINE Login'
    : '已用 LINE 登錄並綁定員工資料';
  $('roleBadge').textContent = roleLabel(state.employee.role);
  $('supervisorCard').classList.toggle('hidden', !['supervisor', 'admin'].includes(state.employee.role));
  $('bonusAdminCard').classList.toggle('hidden', !['supervisor', 'admin'].includes(state.employee.role));
  $('adminCard').classList.toggle('hidden', state.employee.role !== 'admin');
  renderStations();
  renderSummary();
  renderBonus();
  renderEmployeeOptions();
  renderTeamTable();
}

async function loadBonusContext() {
  if (state.demo) {
    state.bonusContext = {
      eligible_count: 3,
      total_employee_points: 29,
      my_formal_points: summarizeLevels(state.formalLevels).totalPoints,
      locked_run: null,
    };
    return;
  }
  const { data, error } = await supabase.rpc('get_my_bonus_context', {
    p_month: monthDate($('bonusMonth').value),
  });
  if (error) throw error;
  state.bonusContext = data;
}

async function loadAppData() {
  const employeeId = state.employee.id;

  const { data: assessment, error: assessmentError } = await supabase
    .from('self_assessments')
    .select('id,status,note')
    .eq('employee_id', employeeId)
    .maybeSingle();
  if (assessmentError) throw assessmentError;

  state.selfLevels = {};
  state.assessmentStatus = assessment?.status ?? 'draft';
  $('assessmentNote').value = assessment?.note ?? '';
  if (assessment) {
    const { data: items, error } = await supabase
      .from('self_assessment_items')
      .select('station_code,level')
      .eq('assessment_id', assessment.id);
    if (error) throw error;
    for (const item of items ?? []) state.selfLevels[item.station_code] = item.level;
  }

  const { data: formalRows, error: formalError } = await supabase.rpc('employee_formal_levels', {
    p_employee_id: employeeId,
    p_month: monthDate($('bonusMonth').value),
  });
  if (formalError) throw formalError;
  state.formalLevels = Object.fromEntries((formalRows ?? []).map((row) => [row.station_code, row.level]));

  if (['supervisor', 'admin'].includes(state.employee.role)) {
    const { data, error } = await supabase
      .from('employees')
      .select('id,display_name,role,pool_type,auth_user_id,active')
      .order('display_name');
    if (error) throw error;
    state.employees = data ?? [];
  } else {
    state.employees = [state.employee];
  }

  if (state.employee.role === 'admin') {
    const { data, error } = await supabase
      .from('login_identities')
      .select('auth_user_id,employee_id,provider,display_name,last_seen_at')
      .order('last_seen_at', { ascending: false });
    if (error) throw error;
    state.identities = data ?? [];
  }

  await loadBonusContext();
  renderAll();
}

async function handleSession(session) {
  state.user = session?.user ?? null;
  if (!state.user) {
    state.employee = null;
    showOnly('login');
    setStatus('請用 LINE 登錄。');
    return;
  }

  const { data: employee, error } = await supabase
    .from('employees')
    .select('id,display_name,role,pool_type,auth_user_id,active')
    .eq('auth_user_id', state.user.id)
    .maybeSingle();
  if (error) throw error;

  if (!employee) {
    state.employee = null;
    showOnly('pending');
    const displayName = state.user.user_metadata?.display_name || state.user.user_metadata?.name || state.user.user_metadata?.full_name || 'LINE 使用者';
    $('pendingText').textContent = `${displayName} 已登錄成功，但尚未綁定員工資料。請通知管理員在系統中完成綁定，然後重新整理。`;
    setStatus('LINE 登錄成功，等待管理員綁定。');
    return;
  }

  state.employee = employee;
  showOnly('app');
  await loadAppData();
  setStatus('已登錄，正式積分與獎金占比已依目前資料更新。', 'success');
}

function initDemo() {
  state.employee = demoEmployees[0];
  state.employees = demoEmployees;
  state.selfLevels = {
    chopping: 'l1', chicken_cooking: 'not_exposed', prep_sauce: 'not_exposed',
    rice: 'l1', noodles: 'l2', drinks: 'l2', cashier_pickup: 'l0', inventory: 'not_exposed',
  };
  state.formalLevels = { ...state.selfLevels };
  showOnly('app');
  loadBonusContext().then(renderAll);
  setStatus('目前是示範模式：介面與計算可操作，但尚未接上 Supabase／LINE，資料不會保存。');
}

async function saveAssessment(submit) {
  if (state.demo) {
    state.assessmentStatus = submit ? 'submitted' : 'draft';
    renderAll();
    setStatus(submit ? '示範模式：已模擬送出給主管。' : '示範模式：已模擬儲存草稿。', 'success');
    return;
  }
  const { error } = await supabase.rpc('submit_self_assessment', {
    p_items: state.selfLevels,
    p_note: $('assessmentNote').value || null,
    p_submit: submit,
  });
  if (error) throw error;
  state.assessmentStatus = submit ? 'submitted' : 'draft';
  renderAll();
  setStatus(submit ? '自評已送出給主管。' : '自評草稿已儲存。', 'success');
}

function collectBonusInputs() {
  const participants = [...document.querySelectorAll('[data-participant]')].map((row) => ({
    employee_id: row.dataset.participant,
    eligible: row.querySelector('[data-eligible]').checked,
    attendance_ratio: Number(row.querySelector('[data-attendance]').value) || 0,
  }));
  const dutyDays = [...document.querySelectorAll('[data-duty]')].map((row) => ({
    employee_id: row.dataset.duty,
    days: Number(row.querySelector('[data-days]').value) || 0,
  }));
  return { participants, dutyDays };
}

function renderBonusPreview(preview) {
  const rows = preview.participants ?? [];
  $('bonusPreview').innerHTML = `
    <p><strong>獎金池 ${money(preview.gross_pool)}</strong>；員工池 ${money(preview.employee_pool)}；
    管理池 ${money(preview.management_pool)}；員工池總積分 ${preview.total_employee_points} 分。</p>
    <table>
      <thead><tr><th>員工</th><th>正式積分</th><th>出勤比例</th><th>占比</th><th>獎金</th></tr></thead>
      <tbody>${rows.map((row) => `
        <tr>
          <td>${escapeHtml(row.display_name)}</td>
          <td>${row.formal_points}</td>
          <td>${Math.round(row.attendance_ratio * 100)}%</td>
          <td>${(row.share * 100).toFixed(2)}%</td>
          <td>${money(row.amount)}</td>
        </tr>`).join('')}</tbody>
    </table>`;
}

async function previewOrLockBonus(lock) {
  const { participants, dutyDays } = collectBonusInputs();
  const args = {
    p_month: monthDate($('bonusMonth').value),
    p_chicken_count: Number($('chickenCount').value) || 0,
    p_quality_score: Number($('qualityScore').value) || 0,
    p_major_food_safety_incident: $('majorIncident').checked,
    p_participants: participants,
    p_duty_days: dutyDays,
  };

  if (state.demo) {
    const coefficient = coefficientForScore(args.p_quality_score, args.p_major_food_safety_incident);
    const pool = bonusPool(args.p_chicken_count, coefficient);
    const demoPoints = { 'demo-meiyao': 13, 'demo-miaoci': 12, 'demo-agan': 4 };
    const result = calculateEmployeeBonus({
      pool,
      participants: participants.map((person) => ({
        ...person,
        display_name: state.employees.find((employee) => employee.id === person.employee_id)?.display_name,
        points: demoPoints[person.employee_id] ?? 0,
        attendanceRatio: person.attendance_ratio,
      })),
    });
    renderBonusPreview({
      gross_pool: pool,
      employee_pool: result.employeePool,
      management_pool: result.managementPool,
      total_employee_points: result.totalPoints,
      participants: result.rows.map((row) => ({
        display_name: row.display_name,
        formal_points: row.points,
        attendance_ratio: row.attendanceRatio,
        share: row.share,
        amount: row.amount,
      })),
    });
    setStatus(lock ? '示範模式：已模擬鎖定，不會保存。' : '示範模式：全員獎金預覽已更新。', 'success');
    return;
  }

  if (lock && !window.confirm(`確定鎖定 ${$('bonusMonth').value} 的獎金結算？鎖定後不能直接覆寫。`)) return;
  const { data, error } = await supabase.rpc(lock ? 'lock_bonus_run' : 'preview_bonus', args);
  if (error) throw error;
  if (lock) {
    await loadBonusContext();
    renderAll();
    setStatus('這個月份的獎金已鎖定，員工登錄後會看到正式結算。', 'success');
  } else {
    renderBonusPreview(data);
    setStatus('全員獎金預覽已依正式積分更新。', 'success');
  }
}

const LINE_AUTH_STORAGE_KEY = 'sajo-line-auth';

function lineRedirectUri() {
  return config.lineRedirectUri || `${window.location.origin}${window.location.pathname}`;
}

async function startLineLogin() {
  if (!config.lineChannelId) throw new Error('尚未設定 LINE Channel ID。');
  const codeVerifier = randomToken(64);
  const pending = {
    state: randomToken(43),
    nonce: randomToken(43),
    codeVerifier,
    redirectUri: lineRedirectUri(),
  };
  sessionStorage.setItem(LINE_AUTH_STORAGE_KEY, JSON.stringify(pending));
  window.location.assign(buildLineAuthorizeUrl({
    channelId: config.lineChannelId,
    redirectUri: pending.redirectUri,
    state: pending.state,
    nonce: pending.nonce,
    codeChallenge: await pkceChallenge(codeVerifier),
  }));
}

// LINE 授權後回到本頁（?code=...&state=...）：驗證 state，把 code 交給
// Edge Function 換 token 並建立 Supabase session。失敗時顯示明確錯誤。
async function handleLineCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const lineError = params.get('error');
  if (!code && !lineError) return false;

  try {
    if (lineError) {
      throw new Error(params.get('error_description') || lineError);
    }
    const pending = JSON.parse(sessionStorage.getItem(LINE_AUTH_STORAGE_KEY) || 'null');
    if (!pending || pending.state !== returnedState) {
      throw new Error('登錄驗證已失效（state 不符），請重新按「使用 LINE 登錄」。');
    }

    setStatus('LINE 授權完成，正在建立登錄…');
    const functionName = config.lineAuthFunction || 'line-auth';
    const response = await fetch(`${config.supabaseUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.supabaseAnonKey}`,
      },
      body: JSON.stringify({
        code,
        code_verifier: pending.codeVerifier,
        nonce: pending.nonce,
        redirect_uri: pending.redirectUri,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.token_hash) {
      throw new Error(`登錄服務回應異常（${result.error || response.status}），請通知管理員。`);
    }
    const { error } = await supabase.auth.verifyOtp({
      token_hash: result.token_hash,
      type: result.type || 'magiclink',
    });
    if (error) throw error;
    return 'ok';
  } catch (error) {
    showOnly('login');
    setStatus(`LINE 登錄失敗：${error.message}`, 'error');
    return 'failed';
  } finally {
    sessionStorage.removeItem(LINE_AUTH_STORAGE_KEY);
    window.history.replaceState({}, '', window.location.pathname);
  }
}

function bindEvents() {
  $('lineLoginButton').addEventListener('click', () => {
    startLineLogin().catch((error) => setStatus(`LINE 登錄失敗：${error.message}`, 'error'));
  });

  $('logoutButton').addEventListener('click', async () => {
    if (supabase) await supabase.auth.signOut();
  });

  $('saveDraftButton').addEventListener('click', () => saveAssessment(false).catch((error) => setStatus(error.message, 'error')));
  $('submitAssessmentButton').addEventListener('click', () => saveAssessment(true).catch((error) => setStatus(error.message, 'error')));

  for (const id of ['chickenCount', 'qualityScore', 'majorIncident']) {
    $(id).addEventListener('input', renderBonus);
    $(id).addEventListener('change', renderBonus);
  }
  $('bonusMonth').addEventListener('change', async () => {
    try {
      if (state.demo) await loadBonusContext();
      else await loadAppData();
      renderAll();
    } catch (error) {
      setStatus(error.message, 'error');
    }
  });

  $('certifyButton').addEventListener('click', async () => {
    try {
      if (state.demo) {
        setStatus('示範模式：正式核定功能已接好介面，接上 Supabase 後才會寫入資料。', 'success');
        return;
      }
      const { error } = await supabase.rpc('certify_employee_station', {
        p_employee_id: $('certEmployee').value,
        p_station_code: $('certStation').value,
        p_level: $('certLevel').value,
        p_status: $('certStatus').value,
        p_assessed_on: $('certDate').value || new Date().toISOString().slice(0, 10),
        p_effective_month: monthDate($('certEffectiveMonth').value),
        p_food_safety_passed: $('certFoodSafety').checked,
        p_gap_note: $('certGap').value || null,
        p_retest_on: null,
      });
      if (error) throw error;
      await loadAppData();
      setStatus('正式等級已核定；生效月份起，個人積分、團隊總積分與獎金占比會自動連動。', 'success');
    } catch (error) {
      setStatus(error.message, 'error');
    }
  });

  $('bindButton').addEventListener('click', async () => {
    try {
      if (state.demo) {
        setStatus('示範模式：接上 Supabase 後，管理員可在這裡綁定員工第一次 LINE 登錄。', 'success');
        return;
      }
      if (!$('unboundIdentity').value) throw new Error('目前沒有待綁定的 LINE 身分。');
      const { error } = await supabase.rpc('bind_login_identity', {
        p_auth_user_id: $('unboundIdentity').value,
        p_employee_id: $('bindEmployee').value,
      });
      if (error) throw error;
      await loadAppData();
      setStatus('LINE 身分已綁定，員工重新整理後即可進入系統。', 'success');
    } catch (error) {
      setStatus(error.message, 'error');
    }
  });

  $('previewBonusButton').addEventListener('click', () =>
    previewOrLockBonus(false).catch((error) => setStatus(error.message, 'error')));
  $('lockBonusButton').addEventListener('click', () =>
    previewOrLockBonus(true).catch((error) => setStatus(error.message, 'error')));
}

async function init() {
  $('bonusMonth').value = currentMonthValue();
  $('certDate').value = new Date().toISOString().slice(0, 10);
  $('certEffectiveMonth').value = currentMonthValue(1);
  bindEvents();

  if (!supabase) {
    initDemo();
    return;
  }

  try {
    const callbackResult = await handleLineCallback();
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session || callbackResult !== 'failed') {
      await handleSession(data.session);
    }
    supabase.auth.onAuthStateChange((_event, session) => {
      handleSession(session).catch((authError) => setStatus(authError.message, 'error'));
    });
  } catch (error) {
    showOnly('login');
    setStatus(`登錄狀態讀取失敗：${error.message}`, 'error');
  }
}

init();
