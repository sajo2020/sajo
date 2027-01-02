import {
  STATIONS,
  LEVELS,
  bonusPool,
  checklistProgress,
  monthlyGoalProgress,
  calculateEmployeeBonus,
  coefficientForScore,
  nextStationSuggestions,
  summarizeLevels,
  stageProgress,
  tenureDays,
  coverageSummary,
  assessmentAdjustments,
  adjustmentSummaryText,
  levelShortName,
} from './calculations.js?v=20270102h';
import {
  buildLineAuthorizeUrl, pkceChallenge, randomToken,
  saveLineAuthPending, loadLineAuthPending, clearLineAuthPending,
} from './line-auth.js?v=20270102h';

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
  assessmentReview: null,
  bonusContext: null,
  members: [],
  settings: null,
  myAttendance: null,
  attendanceSummary: null,
  payroll: null,
  myPayroll: null,
  editingMemberId: null,
  activeTab: 'home',
  adminGroup: 'today',
  monthlyGoal: null,
  checklists: { opening: null, closing: null },
  checklistKind: 'opening',
  dailyReports: null,
  loginActivity: null,
  loginEventsExpanded: false,
  myLeave: null,
  leaveRequests: null,
  appraisal: null,
  closureCalendar: null,
  closureMonth: null,
  storeClosures: null,
  sopContents: [],
  checklistTemplate: null,
  adminReminders: null,
  submittedAssessments: [],
  partTimeSummary: null,
  gratitude: null,
  growth: null,
  teamCoverage: null,
  celebrations: null,
  recertAlerts: [],
  reconciliation: null,
  recognitionComposer: null,
};

const demoEmployees = [
  { id: 'demo-wu', display_name: '吳耿誌（示範）', role: 'admin', pool_type: 'management', employment_type: 'full_time', hire_date: null, base_salary: null, hourly_wage: null, active: true, bound: true },
  { id: 'demo-wife', display_name: '老闆娘（示範）', role: 'supervisor', pool_type: 'management', employment_type: 'full_time', hire_date: null, base_salary: 50000, hourly_wage: null, active: true, bound: false },
  { id: 'demo-meiyao', display_name: '美瑤（示範）', role: 'employee', pool_type: 'employee', employment_type: 'full_time', hire_date: null, base_salary: null, hourly_wage: null, active: true, bound: false },
  { id: 'demo-miaoci', display_name: '妙慈（示範）', role: 'employee', pool_type: 'employee', employment_type: 'full_time', hire_date: null, base_salary: null, hourly_wage: null, active: true, bound: false },
  { id: 'demo-agan', display_name: '阿甘（示範）', role: 'employee', pool_type: 'employee', employment_type: 'full_time', hire_date: null, base_salary: null, hourly_wage: null, active: true, bound: false },
  { id: 'demo-pt', display_name: '兼職小幫手（示範）', role: 'employee', pool_type: 'none', employment_type: 'part_time', hire_date: null, base_salary: null, hourly_wage: 205, active: true, bound: false },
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

const TAB_NAMES = ['home', 'clock', 'checklist', 'sop', 'assess', 'money', 'admin'];

function applyAdminGroup() {
  document.querySelectorAll('[data-admin-group]').forEach((card) => {
    card.classList.toggle('admin-group-hidden', card.dataset.adminGroup !== state.adminGroup);
  });
  document.querySelectorAll('[data-admin-group-button]').forEach((button) => {
    button.classList.toggle('active', button.dataset.adminGroupButton === state.adminGroup);
  });
}

function applyTab() {
  if (!TAB_NAMES.includes(state.activeTab)) state.activeTab = 'home';
  document.querySelectorAll('[data-tab-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.tabPanel !== state.activeTab);
  });
  document.querySelectorAll('[data-tab]').forEach((button) => {
    const active = button.dataset.tab === state.activeTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  applyAdminGroup();
}

function switchTab(tab) {
  if (tab === 'admin' && !['supervisor', 'admin'].includes(state.employee?.role)) tab = 'home';
  state.activeTab = tab;
  applyTab();
  window.scrollTo({ top: 0, behavior: 'smooth' });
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

function taipeiTodayValue() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
}

function taipeiMonthValue(offset = 0) {
  const [year, month] = taipeiTodayValue().split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthValue(value, offset) {
  const [year, month] = (value || taipeiMonthValue()).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

const weekdayLabel = (weekday) => (
  ['週日', '週一', '週二', '週三', '週四', '週五', '週六'][Number(weekday)] ?? '週日'
);

// 示範模式月曆：固定週日公休，另放一筆示範額外公休公告。
function buildDemoClosureCalendar(monthValue = taipeiMonthValue()) {
  const [year, month] = monthValue.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const today = taipeiTodayValue();
  const extraDate = `${monthValue}-${String(Math.min(15, daysInMonth)).padStart(2, '0')}`;
  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const date = `${monthValue}-${String(day).padStart(2, '0')}`;
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const isFixed = weekday === 0;
    const isExtra = date === extraDate && !isFixed;
    return {
      date,
      weekday,
      is_fixed_closure: isFixed,
      is_extra_closure: isExtra,
      is_closure: isFixed || isExtra,
      closure_id: isExtra ? 'demo-closure' : null,
      closure_title: isExtra ? '示範：設備保養店休' : null,
      is_today: date === today,
    };
  });
  return {
    month: `${monthValue}-01`,
    today,
    fixed_closure_weekday: 0,
    days,
    extra_closures: days.filter((day) => day.is_extra_closure).map((day) => ({
      id: day.closure_id,
      closure_date: day.date,
      title: day.closure_title,
      created_by_name: '吳耿誌（示範）',
    })),
  };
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

// 自評即時預估：點選站位等級的同時更新，讓員工看到努力方向。
// 僅為自評試算，不改變正式積分／加給；正式以主管評鑑／認證為準。
function renderSelfEstimate(self, formal) {
  const signedMoney = (value) => (value > 0 ? `+${money(value)}` : value < 0 ? `-${money(-value)}` : money(0));
  const diff = self.skillAllowance - formal.skillAllowance;
  const isPartTime = state.employee?.employment_type === 'part_time';
  const next = nextStationSuggestions(state.selfLevels)[0] ?? null;
  const nextText = !next
    ? '八站全 L2，下一步教夥伴'
    : next.allowanceGain > 0
      ? `下一步 ${escapeHtml(next.stationName)}→${escapeHtml(levelName(next.toLevel))} 再 ${signedMoney(next.allowanceGain)}`
      : `下一步 ${escapeHtml(next.stationName)}→${escapeHtml(levelName(next.toLevel))} +${next.pointsGain} 分`;
  $('selfEstimateSummary').innerHTML = `
    <div class="self-estimate-line">
      <strong>自評 ${self.totalPoints} 分・${escapeHtml(self.stage)}</strong>
      <span>預計加給 <strong class="estimate-up">${money(self.skillAllowance)}</strong>（比正式 ${signedMoney(diff)}）</span>
      <span>${nextText}</span>
    </div>
    <div class="self-estimate-sub">自評預估，正式以主管評鑑／認證為準${isPartTime ? '；兼職以時薪結算，加給僅供參考' : ''}</div>
  `;
}

function renderSummary() {
  const formal = summarizeLevels(state.formalLevels);
  const self = summarizeLevels(state.selfLevels);
  renderSelfEstimate(self, formal);
  $('formalPoints').textContent = formal.totalPoints;
  $('formalStage').textContent = formal.stage;
  $('selfPoints').textContent = self.totalPoints;
  $('skillAllowance').textContent = money(formal.skillAllowance);
  $('formulaSalary').textContent = `公式月薪 ${money(formal.formulaSalary)}（未含年資等）`;
  $('assessmentStatus').textContent = state.assessmentStatus === 'submitted' ? '已送出給主管' : '草稿／尚未送出';

  const suggestions = nextStationSuggestions(state.formalLevels).slice(0, 3);
  $('welcomeGreeting').textContent = `你好，${state.employee?.display_name ?? ''}`;
  $('welcomeStageLine').textContent =
    `目前級別：${formal.stage}（正式積分 ${formal.totalPoints} 分，技能加給 ${money(formal.skillAllowance)}，公式月薪 ${money(formal.formulaSalary)}）`;
  $('welcomeNext').textContent = suggestions.length
    ? `${suggestions[0].stationName}：${levelName(suggestions[0].fromLevel)} → ${levelName(suggestions[0].toLevel)}，+${suggestions[0].pointsGain} 分，技能加給預估 +${money(suggestions[0].allowanceGain)}`
    : '八站都已達 L2。';
  $('nextSuggestions').innerHTML = `
    <h3>下一步學什麼最划算（依正式等級）</h3>
    ${suggestions.length ? `<ol>${suggestions.map((item) => `
      <li><strong>${escapeHtml(item.stationName)}</strong>：${escapeHtml(levelName(item.fromLevel))} → ${escapeHtml(levelName(item.toLevel))}，
      +${item.pointsGain} 分，技能加給預估 +${money(item.allowanceGain)}</li>`).join('')}</ol>`
      : '<p>八站都已達 L2。</p>'}
  `;
}

// 通用工作提示（品質／食安／回報／交接），依日期輪替一則；
// 主提示固定為依正式等級建議的下一個學習目標，將來與 SOP 內容同步。
const GENERAL_WORK_TIPS = [
  '品質：出餐前多看一眼——份量、醬料是否均勻，客人拿到的是我們的心意。',
  '食安：接觸食材前先洗手，生熟食分開，食材標示日期、過期不用。',
  '回報：遇到異常先記錄、再回報值班負責人，不要自己默默處理完就算了。',
  '交接：交班時講清楚未完成事項與數量，讓下一班不用猜。',
  '服務：需要客人等待時，先告知大約時間，客人最怕不知道要等多久。',
  '訂單：所有訂單都留在系統裡，不放口袋、不靠記憶，避免漏單。',
  '整潔：隨手擦檯面、隨手歸位，尖峰時才不會手忙腳亂找東西。',
];

function taipeiDayIndex() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const [year, month, day] = parts.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

function renderWorkTip() {
  const suggestions = nextStationSuggestions(state.formalLevels);
  if (suggestions.length) {
    const next = suggestions[0];
    const requirement = next.toLevel === 'l2'
      ? '能教新人並驗收'
      : '尖峰能獨立完成並通過實作驗收';
    const allowance = next.allowanceGain > 0
      ? `，技能加給預估 +${money(next.allowanceGain)}`
      : '，積分與獎金占比也會跟著提升';
    $('workTipMain').textContent =
      `今天的小目標：往「${next.stationName}」${levelName(next.toLevel)} 邁進——${requirement}（+${next.pointsGain} 分${allowance}）。練習時對照 SOP 分頁的位階要求，找機會跟做或請主管驗收。`;
  } else {
    $('workTipMain').textContent =
      '八站都已達 L2，今天把經驗傳下去：帶一位夥伴練習一站、幫忙驗收品質，傳承也是你的級別的一部分。';
  }
  $('workTipGeneral').textContent =
    `今日提醒：${GENERAL_WORK_TIPS[taipeiDayIndex() % GENERAL_WORK_TIPS.length]}`;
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
    $('welcomeBonus').textContent = `已鎖定結算：${$('myBonus').textContent}（占比 ${$('myShare').textContent}）`;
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
  $('welcomeBonus').textContent = `預估 ${$('myBonus').textContent}（占比 ${$('myShare').textContent}，月底鎖定後才是正式結算）`;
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

const SOP_LEVEL_REQUIREMENTS = [
  { code: 'l0', name: 'L0 學習中', requirement: '跟做與熟悉流程' },
  { code: 'l1', name: 'L1 獨立作業', requirement: '尖峰獨立完成並通過實作驗收' },
  { code: 'l2', name: 'L2 備援教學', requirement: '能教新人並驗收' },
];

function sopContentFor(stationCode, levelCode) {
  const row = (state.sopContents ?? []).find(
    (item) => item.station_code === stationCode && item.level === levelCode);
  return row?.content?.trim() ? row.content : '';
}

function renderSop() {
  $('sopList').innerHTML = STATIONS.map((station) => {
    const formalLevel = state.formalLevels[station.code] ?? 'not_exposed';
    const hasCustom = SOP_LEVEL_REQUIREMENTS.some(
      (level) => sopContentFor(station.code, level.code));
    return `
      <details class="sop-item">
        <summary>
          <span class="sop-title">
            <span class="type">${station.type === 'critical' ? '關鍵站' : '一般站'}</span>
            <strong>${escapeHtml(station.name)}</strong>
          </span>
          <span class="badge ${formalLevel === 'not_exposed' ? 'neutral' : ''}">正式：${escapeHtml(levelName(formalLevel))}</span>
        </summary>
        <ul class="sop-levels">
          ${SOP_LEVEL_REQUIREMENTS.map((level) => {
            const custom = sopContentFor(station.code, level.code);
            return `
            <li class="${formalLevel === level.code ? 'current' : ''}">
              <strong>${escapeHtml(level.name)}</strong>：${escapeHtml(level.requirement)}
              ${formalLevel === level.code ? '<span class="sop-current-tag">你目前在這裡</span>' : ''}
              ${custom ? `<div class="sop-custom-content">${escapeHtml(custom)}</div>` : ''}
            </li>`;
          }).join('')}
        </ul>
        ${hasCustom ? '' : '<p class="small">詳細步驟由主管在管理頁補充。</p>'}
      </details>`;
  }).join('');
}

// ---------- 開閉店與 SOP 內容管理（migration 015） ----------
// textarea 只在「尚未被使用者改過」時才由程式填入，避免 renderAll 覆蓋編輯中內容：
// dataset.filledValue 記錄上次程式填入的值，使用者改過（值不同）就不覆蓋。
function fillTextareaIfUntouched(id, value) {
  const el = $(id);
  if (document.activeElement === el) return;
  if (el.dataset.filledValue !== undefined && el.value !== el.dataset.filledValue) return;
  el.value = value;
  el.dataset.filledValue = value;
}

function forceFillTextarea(id, value) {
  const el = $(id);
  el.value = value;
  el.dataset.filledValue = value;
}

function renderContentAdmin() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  const stationSelect = $('sopContentStation');
  if (!stationSelect.options.length) {
    stationSelect.innerHTML = STATIONS.map((station) =>
      `<option value="${station.code}">${escapeHtml(station.name)}</option>`).join('');
  }
  const template = state.checklistTemplate;
  if (template) {
    fillTextareaIfUntouched('openingTemplateText', (template.opening ?? []).join('\n'));
    fillTextareaIfUntouched('closingTemplateText', (template.closing ?? []).join('\n'));
  }
  fillTextareaIfUntouched('sopContentText',
    sopContentFor(stationSelect.value || STATIONS[0].code, $('sopContentLevel').value));
}

async function saveChecklistTemplate(kind) {
  const textId = kind === 'opening' ? 'openingTemplateText' : 'closingTemplateText';
  const label = kind === 'opening' ? '開店' : '閉店';
  const titles = $(textId).value.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!titles.length) throw new Error(`${label}檢查表至少需要 1 項。`);
  if (titles.length > 50) throw new Error(`${label}檢查表最多 50 項。`);
  if (titles.some((title) => title.length > 100)) throw new Error('每個檢查項目最多 100 字。');
  if (state.demo) {
    state.checklistTemplate = { ...(state.checklistTemplate ?? {}), [kind]: titles };
  } else {
    const { data, error } = await supabase.rpc('save_checklist_template', {
      p_kind: kind, p_titles: titles,
    });
    if (error) throw error;
    state.checklistTemplate = data;
  }
  forceFillTextarea(textId, titles.join('\n'));
  const message = `${label}檢查表已儲存（${titles.length} 項）；明天起（或重置今日檢查表後）生效，今日已建立的紀錄不受影響。`;
  $('checklistTemplateResult').textContent = message;
  setStatus(message, 'success');
}

async function saveSopContent() {
  const stationCode = $('sopContentStation').value;
  const level = $('sopContentLevel').value;
  const content = $('sopContentText').value;
  const stationName = STATIONS.find((station) => station.code === stationCode)?.name ?? stationCode;
  const levelNameText = SOP_LEVEL_REQUIREMENTS.find((item) => item.code === level)?.name ?? level;
  if (state.demo) {
    state.sopContents = [
      ...(state.sopContents ?? []).filter(
        (item) => !(item.station_code === stationCode && item.level === level)),
      { station_code: stationCode, level, content, updated_at: new Date().toISOString() },
    ];
  } else {
    const { data, error } = await supabase.rpc('update_sop_content', {
      p_station_code: stationCode, p_level: level, p_content: content,
    });
    if (error) throw error;
    state.sopContents = data ?? [];
  }
  forceFillTextarea('sopContentText', content);
  renderSop();
  const message = `${stationName} ${levelNameText} SOP 已儲存，員工在 SOP 分頁點開該站即可看到。`;
  $('sopContentResult').textContent = message;
  setStatus(message, 'success');
}

function bindContentAdminEvents() {
  const loadSopEditor = () => {
    forceFillTextarea('sopContentText',
      sopContentFor($('sopContentStation').value, $('sopContentLevel').value));
    $('sopContentResult').textContent = '';
  };
  $('sopContentStation').addEventListener('change', loadSopEditor);
  $('sopContentLevel').addEventListener('change', loadSopEditor);
  $('saveOpeningTemplateButton').addEventListener('click', () =>
    saveChecklistTemplate('opening').catch((error) => setStatus(error.message, 'error')));
  $('saveClosingTemplateButton').addEventListener('click', () =>
    saveChecklistTemplate('closing').catch((error) => setStatus(error.message, 'error')));
  $('saveSopContentButton').addEventListener('click', () =>
    saveSopContent().catch((error) => setStatus(error.message, 'error')));
}

function goAdminGroup(group) {
  state.adminGroup = group;
  switchTab('admin');
}

function goAdminCard(group, cardId) {
  state.adminGroup = group;
  switchTab('admin');
  window.setTimeout(() => {
    const card = $(cardId);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    card.classList.remove('card-flash');
    void card.offsetWidth;
    card.classList.add('card-flash');
    window.setTimeout(() => card.classList.remove('card-flash'), 2600);
  }, 80);
}


// ---------- 主管送祝福／肯定訊息（send_recognition，migration 023／026） ----------
// 從管理提醒送生日／週年祝福時帶 contextKey，送完該件從待處理移除；
// 人事頁送肯定不帶 context，不影響生日／週年提醒。
// 就地輸入框共用於管理提醒（生日／週年）與人事成員清單；
// 草稿存在 state，重繪（renderAll）不會遺失輸入中內容。
function recognitionComposerHtml(key) {
  const composer = state.recognitionComposer;
  if (!composer || composer.key !== key) return '';
  return `
    <div class="recognition-composer">
      <label class="field">
        <span>送給 ${escapeHtml(composer.employeeName)} 的${escapeHtml(composer.label)}</span>
        <textarea data-recognition-message rows="3" maxlength="300"
          placeholder="寫一句想對他說的話…">${escapeHtml(composer.message)}</textarea>
      </label>
      <div class="recognition-actions">
        <button type="button" class="primary-button" data-recognition-send
          ${composer.sending ? 'disabled' : ''}>${composer.sending ? '送出中…' : '送出'}</button>
        <button type="button" class="ghost-button" data-recognition-cancel
          ${composer.sending ? 'disabled' : ''}>取消</button>
        <span class="small">最多 300 字；送出後員工在首頁「主管的肯定」看得到。</span>
      </div>
    </div>`;
}

function bindRecognitionControls(container) {
  if (!container) return;
  container.querySelectorAll('[data-open-recognition]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.openRecognition;
      if (state.recognitionComposer?.key === key) {
        state.recognitionComposer = null;
      } else {
        state.recognitionComposer = {
          key,
          employeeId: button.dataset.employeeId,
          employeeName: button.dataset.employeeName,
          label: button.dataset.recognitionLabel,
          contextKey: button.dataset.recognitionContextKey ?? null,
          message: button.dataset.recognitionTemplate ?? '',
          sending: false,
        };
      }
      renderAdminReminders();
      renderMembers();
      const textarea = document.querySelector('[data-recognition-message]');
      if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      }
    });
  });
  const textarea = container.querySelector('[data-recognition-message]');
  if (textarea) {
    textarea.addEventListener('input', () => {
      if (state.recognitionComposer) state.recognitionComposer.message = textarea.value;
    });
  }
  container.querySelector('[data-recognition-cancel]')?.addEventListener('click', () => {
    state.recognitionComposer = null;
    renderAdminReminders();
    renderMembers();
  });
  container.querySelector('[data-recognition-send]')?.addEventListener('click', () => {
    sendRecognition().catch((error) => setStatus(error.message, 'error'));
  });
}

// 祝福送出成功後，本地立即把該件從待處理移除並更新總數／徽章（不等重整）。
function removeCelebrationReminder(contextKey) {
  if (!contextKey) return 0;
  const matches = (item) => (item.context_key
    ?? `celebration:${item.employee_id}:${item.type}:${item.date}`) === contextKey;
  let removed = 0;
  if (state.adminReminders?.celebrations_upcoming) {
    const before = state.adminReminders.celebrations_upcoming.length;
    state.adminReminders.celebrations_upcoming =
      state.adminReminders.celebrations_upcoming.filter((item) => !matches(item));
    removed = before - state.adminReminders.celebrations_upcoming.length;
    if (removed > 0 && typeof state.adminReminders.total === 'number') {
      state.adminReminders.total = Math.max(0, state.adminReminders.total - removed);
    }
  }
  if (state.celebrations?.upcoming) {
    state.celebrations.upcoming =
      state.celebrations.upcoming.filter((item) => !matches(item));
  }
  return removed;
}

async function sendRecognition() {
  const composer = state.recognitionComposer;
  if (!composer || composer.sending) return;
  const message = composer.message.trim();
  if (!message) {
    setStatus('請先寫下想說的話。', 'error');
    document.querySelector('[data-recognition-message]')?.focus();
    return;
  }
  if (message.length > 300) {
    setStatus('訊息最多 300 字，請縮短一點。', 'error');
    return;
  }
  composer.sending = true;
  renderAdminReminders();
  renderMembers();
  try {
    if (state.demo) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const removedDemo = removeCelebrationReminder(composer.contextKey);
      state.recognitionComposer = null;
      renderAdminReminders();
      renderMembers();
      setStatus(`示範模式：已模擬送給 ${composer.employeeName}，正式版會出現在他的首頁「主管的肯定」${removedDemo ? '，該件已從待處理移除' : ''}。`, 'success');
      return;
    }
    // 只有提醒送祝福才帶 p_context_key；人事送肯定不帶，舊簽名也可送。
    const payload = {
      p_employee_id: composer.employeeId,
      p_message: message,
      p_kind: 'supervisor',
    };
    if (composer.contextKey) payload.p_context_key = composer.contextKey;
    const { error } = await supabase.rpc('send_recognition', payload);
    if (error) {
      // migration 026 未執行時不假裝已處理：保留草稿與提醒件，提示先更新。
      if (composer.contextKey && (error.code === 'PGRST202'
          || /send_recognition|p_context_key|schema cache/i.test(error.message ?? ''))) {
        throw new Error('祝福尚未送出：系統尚未完成資料庫更新（migration 026），請先執行更新後再送，提醒件會保留。');
      }
      throw error;
    }
    const removed = removeCelebrationReminder(composer.contextKey);
    state.recognitionComposer = null;
    renderAdminReminders();
    renderMembers();
    setStatus(`已送給 ${composer.employeeName}，他登入後在首頁「主管的肯定」看得到${removed ? '，該件已從待處理移除' : ''}。`, 'success');
  } catch (error) {
    // 失敗不假裝成功：保留輸入框與草稿，讓主管改完再送。
    composer.sending = false;
    renderAdminReminders();
    renderMembers();
    throw error;
  }
}

function renderAdminReminders() {
  const isSupervisor = ['supervisor', 'admin'].includes(state.employee?.role);
  const reminders = state.adminReminders;
  const total = isSupervisor ? (reminders?.total ?? 0) : 0;
  const badge = $('adminTabBadge');
  badge.textContent = String(total);
  badge.classList.toggle('hidden', total <= 0);
  const groupCounts = {
    people: (reminders?.unbound_identities?.length ?? 0)
      + (reminders?.celebrations_upcoming?.length ?? 0),
    attendance: reminders?.pending_leaves?.length ?? 0,
    certify: (reminders?.submitted_assessments?.length ?? 0)
      + (reminders?.recertification_alerts?.length ?? 0),
    today: 0, money: 0,
  };
  document.querySelectorAll('[data-group-badge]').forEach((el) => {
    const count = isSupervisor ? (groupCounts[el.dataset.groupBadge] ?? 0) : 0;
    el.textContent = String(count);
    el.classList.toggle('hidden', count <= 0);
  });
  const card = $('adminReminderCard');
  card.classList.toggle('hidden', !isSupervisor || total <= 0);
  if (!isSupervisor || total <= 0) { $('adminReminderList').innerHTML = ''; return; }
  $('adminReminderBadge').textContent = `${total} 件待處理`;
  const leaves = reminders.pending_leaves ?? [];
  const assessments = reminders.submitted_assessments ?? [];
  const unbound = reminders.unbound_identities ?? [];
  const celebrations = reminders.celebrations_upcoming ?? [];
  const recerts = reminders.recertification_alerts ?? [];
  const summary = [
    leaves.length ? `待審請假 ${leaves.length} 件` : '',
    assessments.length ? `自評送件 ${assessments.length} 件` : '',
    unbound.length ? `待綁定 LINE ${unbound.length} 件` : '',
    celebrations.length ? `生日／週年 ${celebrations.length} 件` : '',
    recerts.length ? `認證到期 ${recerts.length} 件` : '',
  ].filter(Boolean).join('・');
  const itemButton = (text, group, cardId) =>
    `<li><button type="button" class="reminder-item" data-reminder-group="${group}" data-reminder-card="${cardId}"><span>${text}</span><span class="reminder-go">前往處理 ›</span></button></li>`;
  const group = (title, items) => items.length ? `
    <div class="reminder-group">
      <h3>${title}（${items.length}）</h3>
      <ul>${items.join('')}</ul>
    </div>` : '';
  $('adminReminderList').innerHTML =
    `<p class="reminder-summary">${escapeHtml(summary)}，點每一件直接跳到處理位置。</p>`
    + group('待審請假', leaves.map((leave) => itemButton(
      `${escapeHtml(leave.employee_name)}｜${escapeHtml(leave.leave_date)} ${leaveTypeLabel(leave.leave_type)}`,
      'attendance', 'appraisalCard')))
    + group('自評送件待審核', assessments.map((item) => itemButton(
      `${escapeHtml(item.employee_name)}｜${formatDateTime(item.submitted_at)} 送出`,
      'certify', 'submittedAssessmentsCard')))
    + group('待綁定 LINE', unbound.map((item) => itemButton(
      `${escapeHtml(item.display_name ?? '（無顯示名稱）')}｜${formatDateTime(item.created_at)} 首次登錄`,
      'people', 'adminCard')))
    + group('認證到期（30 天內／已過期）', recerts.map((item) => itemButton(
      `${escapeHtml(item.employee_name)}｜${escapeHtml(item.station_name)} ${levelName(item.level)}｜${item.overdue ? `已過期 ${Math.abs(item.days_remaining)} 天` : `${item.days_remaining} 天後到期`}（${escapeHtml(item.recertify_due_on)}）`,
      'certify', 'supervisorCard')))
    + group('生日／到職週年（未來 7 天）', celebrations.map((item) => {
      const key = `celebration:${item.employee_id}:${item.type}:${item.date}`;
      const label = item.type === 'birthday' ? '生日祝福' : '週年祝福';
      const template = item.type === 'birthday'
        ? '生日快樂！謝謝你和砂舟一起努力，今年也一起把每一餐做好。'
        : `到職 ${item.years} 週年快樂！謝謝你一路和砂舟同行，今年也一起把每一餐做好。`;
      return `<li class="reminder-celebration">
        <div class="reminder-celebration-row">
          <button type="button" class="reminder-item" data-reminder-group="people" data-reminder-card="memberCard">
            <span>${escapeHtml(item.display_name)}｜${item.type === 'birthday' ? '生日' : `到職 ${item.years} 週年`}｜${escapeHtml(item.date)}${item.days_until === 0 ? '（今天）' : `（${item.days_until} 天後）`}</span>
            <span class="reminder-go">前往人事 ›</span>
          </button>
          <button type="button" class="secondary-button reminder-recognition-button"
            data-open-recognition="${escapeHtml(key)}"
            data-employee-id="${escapeHtml(item.employee_id)}"
            data-employee-name="${escapeHtml(item.display_name)}"
            data-recognition-label="${escapeHtml(label)}"
            data-recognition-context-key="${escapeHtml(item.context_key ?? key)}"
            data-recognition-template="${escapeHtml(template)}">送祝福</button>
        </div>
        ${recognitionComposerHtml(key)}
      </li>`;
    }));
  document.querySelectorAll('[data-reminder-card]').forEach((button) => {
    button.addEventListener('click', () =>
      goAdminCard(button.dataset.reminderGroup, button.dataset.reminderCard));
  });
  bindRecognitionControls($('adminReminderList'));
}

function renderAssessmentReview() {
  const review = state.assessmentReview;
  const html = review?.review_decision ? `
    <strong>${review.review_decision === 'approved' ? '主管已核可你的自評' : '主管退件：請依回覆補強後重新送出'}</strong>
    ${review.review_message ? `<p>${escapeHtml(review.review_message)}</p>` : ''}
    <p class="small">${escapeHtml(review.reviewer_name ?? '主管')}｜${formatDateTime(review.reviewed_at)}</p>` : '';
  for (const id of ['assessmentReviewBanner', 'homeAssessmentReview']) {
    const banner = $(id);
    if (!banner) continue;
    banner.className = review?.review_decision
      ? `assessment-review-banner ${review.review_decision === 'approved' ? 'approved' : 'returned'}`
      : 'assessment-review-banner hidden';
    banner.innerHTML = html;
  }
}

function collectReviewLevels(employeeId) {
  const levels = {};
  document.querySelectorAll(`[data-review-level="${employeeId}"]`).forEach((select) => {
    levels[select.dataset.station] = select.value;
  });
  return levels;
}

async function reviewAssessment(employeeId, decision) {
  const textarea = document.querySelector(`[data-review-message="${employeeId}"]`);
  const message = textarea?.value.trim() ?? '';
  if (decision === 'returned' && !message) {
    setStatus('退件必須填寫回覆訊息，說明需補強之處。', 'error');
    textarea?.focus();
    return;
  }
  const item = state.submittedAssessments.find((entry) => entry.employee_id === employeeId);
  const adjustedLevels = collectReviewLevels(employeeId);
  const adjustments = decision === 'approved'
    ? assessmentAdjustments(item?.items, adjustedLevels) : [];
  const summary = adjustmentSummaryText(adjustments);
  if (state.demo) {
    if (item) {
      item.review_decision = decision;
      item.review_message = [message, summary].filter(Boolean).join('\n') || null;
      item.adjusted_items = adjustments.length
        ? Object.fromEntries(adjustments.map((adj) => [adj.stationCode, adj.toLevel]))
        : null;
      item.reviewed_at = new Date().toISOString();
      item.reviewer_name = state.employee.display_name;
    }
    if (state.adminReminders) {
      const before = state.adminReminders.submitted_assessments?.length ?? 0;
      state.adminReminders.submitted_assessments =
        (state.adminReminders.submitted_assessments ?? []).filter((entry) => entry.employee_id !== employeeId);
      state.adminReminders.total -= before - state.adminReminders.submitted_assessments.length;
    }
    renderAll();
    setStatus(decision === 'approved'
      ? `示範模式：已模擬核可${summary ? `（${summary}）` : ''}並回覆員工。`
      : '示範模式：已模擬退件並回覆員工。', 'success');
    return;
  }
  const applyFormal = document.querySelector(`[data-review-apply="${employeeId}"]`)?.checked ?? true;
  const adjustedPayload = adjustments.length
    ? Object.fromEntries(adjustments.map((adj) => [adj.stationCode, adj.toLevel]))
    : null;
  let { data, error } = await supabase.rpc('review_self_assessment', {
    p_employee_id: employeeId,
    p_decision: decision,
    p_message: message || null,
    p_apply_formal: applyFormal,
    p_adjusted_levels: adjustedPayload,
  });
  if (error && (error.code === 'PGRST202'
      || /review_self_assessment|schema cache/i.test(error.message ?? ''))) {
    // migration 024 未執行：有調整就擋下，不假裝調整已生效；無調整退回舊簽名。
    if (adjustments.length) {
      throw new Error('主管調整尚未生效：系統尚未完成資料庫更新（migration 024），請先執行更新後再核可，或取消調整照自評核可。');
    }
    ({ data, error } = await supabase.rpc('review_self_assessment', {
      p_employee_id: employeeId,
      p_decision: decision,
      p_message: message || null,
      p_apply_formal: applyFormal,
    }));
  }
  if (error) throw error;
  state.submittedAssessments = data ?? [];
  const { data: reminders, error: remindersError } = await supabase.rpc('get_admin_reminders');
  if (!remindersError) state.adminReminders = reminders;
  renderAll();
  setStatus(decision === 'approved'
    ? `已核可${applyFormal ? '並同步正式等級' : ''}${summary ? `（${summary}）` : ''}，員工在首頁與自評分頁看得到回覆。`
    : '已退件，員工在自評分頁看得到補強說明。', 'success');
}

function renderSubmittedAssessments() {
  const list = state.submittedAssessments ?? [];
  // 保留主管正在輸入的回覆、調整階級與同步勾選，避免重繪時被洗掉。
  const drafts = {};
  document.querySelectorAll('[data-review-message]').forEach((textarea) => {
    drafts[textarea.dataset.reviewMessage] = textarea.value;
  });
  const levelDrafts = {};
  document.querySelectorAll('[data-review-level]').forEach((select) => {
    (levelDrafts[select.dataset.reviewLevel] ??= {})[select.dataset.station] = select.value;
  });
  const applyDrafts = {};
  document.querySelectorAll('[data-review-apply]').forEach((checkbox) => {
    applyDrafts[checkbox.dataset.reviewApply] = checkbox.checked;
  });
  $('submittedAssessmentsList').innerHTML = list.length ? list.map((item) => {
    const reviewed = Boolean(item.review_decision);
    const approved = item.review_decision === 'approved';
    const currentLevels = Object.fromEntries(STATIONS.map((station) => [
      station.code,
      levelDrafts[item.employee_id]?.[station.code]
        ?? item.adjusted_items?.[station.code]
        ?? item.items?.[station.code] ?? 'not_exposed',
    ]));
    const summary = adjustmentSummaryText(assessmentAdjustments(item.items, currentLevels));
    return `
    <article class="submitted-assessment">
      <h3>${escapeHtml(item.employee_name)}
        ${reviewed
          ? `<span class="badge ${approved ? 'badge-approved' : 'badge-returned'}">${approved ? '已核可' : '已退件'}</span>`
          : '<span class="badge neutral">待審核</span>'}
      </h3>
      <p class="small">送出時間：${formatDateTime(item.submitted_at)}${item.note ? `｜備註：${escapeHtml(item.note)}` : ''}</p>
      <p class="small">各站階級預填員工自評；不同意可直接調整後核可，調整摘要會附在回覆讓員工看懂。</p>
      <div class="review-level-grid">${STATIONS.map((station) => {
        const selfLevel = item.items?.[station.code] ?? 'not_exposed';
        const current = currentLevels[station.code];
        const adjusted = current !== selfLevel;
        return `
        <label class="review-level-row${adjusted ? ' adjusted' : ''}">
          <span class="review-level-name">${escapeHtml(station.name)}</span>
          <select data-review-level="${escapeHtml(item.employee_id)}" data-station="${station.code}"
            data-self-level="${selfLevel}" aria-label="${escapeHtml(station.name)}核定階級">
            ${LEVELS.map((level) =>
              `<option value="${level.code}"${level.code === current ? ' selected' : ''}>${escapeHtml(level.name)}</option>`).join('')}
          </select>
          <span class="review-adjust-tag" data-adjust-tag="${station.code}"${adjusted ? '' : ' hidden'}>主管調整（自評 ${levelShortName(selfLevel)}）</span>
        </label>`;
      }).join('')}
      </div>
      <p class="small review-adjust-summary" data-review-summary="${escapeHtml(item.employee_id)}"${summary ? '' : ' hidden'}>${escapeHtml(summary)}</p>
      ${reviewed ? `<p class="small">審核回覆：${escapeHtml(item.reviewer_name ?? '主管')}｜${formatDateTime(item.reviewed_at)}${item.review_message ? `｜${escapeHtml(item.review_message)}` : ''}</p>` : ''}
      <div class="assessment-review-form">
        <label class="field">
          <span>${reviewed ? '重新審核回覆（改判時填寫）' : '審核回覆訊息'}</span>
          <textarea rows="2" data-review-message="${escapeHtml(item.employee_id)}"
            placeholder="核可原因，或退件需補強之處（退件必填；調整摘要會自動附上）">${escapeHtml(drafts[item.employee_id] ?? '')}</textarea>
        </label>
        <label class="check-row">
          <input type="checkbox" data-review-apply="${escapeHtml(item.employee_id)}"${applyDrafts[item.employee_id] === false ? '' : ' checked'}>
          <span>核可時同步核定為正式等級（本月生效，級別／積分／加給立即連動；有調整時以調整後階級為準）</span>
        </label>
        <div class="button-row">
          <button type="button" class="primary-button" data-review-decision="approved" data-review-employee="${escapeHtml(item.employee_id)}">核可</button>
          <button type="button" class="secondary-button" data-review-decision="returned" data-review-employee="${escapeHtml(item.employee_id)}">退件</button>
        </div>
      </div>
    </article>`;
  }).join('')
    : '<p class="small">目前沒有員工送出自評。員工在「自評」分頁送出後，會出現在這裡並在首頁提醒。</p>';
  document.querySelectorAll('[data-review-level]').forEach((select) => {
    select.addEventListener('change', () => {
      const employeeId = select.dataset.reviewLevel;
      const item = list.find((entry) => entry.employee_id === employeeId);
      const row = select.closest('.review-level-row');
      const adjusted = select.value !== select.dataset.selfLevel;
      row?.classList.toggle('adjusted', adjusted);
      const tag = row?.querySelector('[data-adjust-tag]');
      if (tag) tag.hidden = !adjusted;
      const summaryEl = document.querySelector(`[data-review-summary="${employeeId}"]`);
      if (summaryEl) {
        const text = adjustmentSummaryText(
          assessmentAdjustments(item?.items, collectReviewLevels(employeeId)));
        summaryEl.textContent = text;
        summaryEl.hidden = !text;
      }
    });
  });
  document.querySelectorAll('[data-review-decision]').forEach((button) => {
    button.addEventListener('click', () =>
      reviewAssessment(button.dataset.reviewEmployee, button.dataset.reviewDecision)
        .catch((error) => setStatus(error.message, 'error')));
  });
}

function renderAll() {
  if (!state.employee) return;
  $('employeeName').textContent = state.employee.display_name;
  $('employeeMeta').textContent = state.demo
    ? '示範模式：尚未接上 Supabase 與 LINE Login'
    : '已用 LINE 登錄並綁定員工資料';
  $('roleBadge').textContent = roleLabel(state.employee.role);
  const isSupervisor = ['supervisor', 'admin'].includes(state.employee.role);
  $('supervisorCard').classList.toggle('hidden', !isSupervisor);
  $('bonusAdminCard').classList.toggle('hidden', !isSupervisor);
  $('reconciliationCard').classList.toggle('hidden', !isSupervisor);
  $('bringDailyChickenButton').classList.toggle('hidden', !isSupervisor);
  $('memberCard').classList.toggle('hidden', !isSupervisor);
  $('attendanceAdminCard').classList.toggle('hidden', !isSupervisor);
  $('payrollAdminCard').classList.toggle('hidden', !isSupervisor);
  $('partTimeAdminCard').classList.toggle('hidden', !isSupervisor);
  $('memberFormWrap').classList.toggle('hidden', state.employee.role !== 'admin');
  $('settingsCard').classList.toggle('hidden', state.employee.role !== 'admin');
  $('adminCard').classList.toggle('hidden', state.employee.role !== 'admin');
  $('adminTabButton').classList.toggle('hidden', !isSupervisor);
  $('todayOverviewCard').classList.toggle('hidden', !isSupervisor);
  $('chickenCountCard').classList.toggle('hidden', !isSupervisor);
  $('dailyReportCard').classList.toggle('hidden', !isSupervisor);
  $('appraisalCard').classList.toggle('hidden', !isSupervisor);
  $('closureSettingsCard').classList.toggle('hidden', !isSupervisor);
  $('loginActivityCard').classList.toggle('hidden', !isSupervisor);
  $('contentAdminCard').classList.toggle('hidden', !isSupervisor);
  $('submittedAssessmentsCard').classList.toggle('hidden', !isSupervisor);
  $('saveChickenTargetButton').classList.toggle('hidden', state.employee.role !== 'admin');
  $('checklistResetButton').classList.toggle('hidden', !isSupervisor);
  if (state.activeTab === 'admin' && !isSupervisor) state.activeTab = 'home';
  renderStations();
  renderSummary();
  renderWorkTip();
  renderBonus();
  renderEmployeeOptions();
  renderTeamTable();
  renderMembers();
  renderSettings();
  renderClock();
  renderAttendanceAdmin();
  renderPayroll();
  renderPartTime();
  renderSop();
  renderMonthlyGoal();
  renderDailyReports();
  renderLoginActivity();
  renderClosureCalendar();
  renderClosureSettings();
  renderLeave();
  renderAppraisal();
  renderChecklist();
  renderContentAdmin();
  renderAdminReminders();
  renderSubmittedAssessments();
  renderAssessmentReview();
  renderBelonging();
  renderReconciliation();
  renderTodayOverview();
  applyTab();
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
  state.assessmentReview = null;
  const { data: review, error: reviewError } = await supabase.rpc('get_my_self_assessment_review');
  if (!reviewError) state.assessmentReview = review;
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
      .select('id,display_name,role,pool_type,auth_user_id,active,employment_type,hire_date,birth_date,phone,base_salary,hourly_wage')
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
  await loadExpansionData();
  renderAll();
}

// 登入綁定成功後記錄一次登入事件（同一 session 只呼叫一次；
// 後端另有 5 分鐘防重複）。失敗（含 migration 006 未執行）直接吞掉，不影響使用。
async function recordLoginOnce() {
  if (state.demo || !state.employee) return;
  const key = `sajo-login-recorded:${state.employee.id}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch { /* sessionStorage 不可用時仍嘗試記錄，後端會防重複 */ }
  try {
    const { data, error } = await supabase.rpc('record_login', {
      p_user_agent: (navigator.userAgent || '').slice(0, 500) || null,
    });
    if (error || !data?.recorded) return;
    // 主管/管理員自己的這次登入要即時出現在紀錄卡，重新抓一次。
    if (['supervisor', 'admin'].includes(state.employee.role)) {
      const { data: activity, error: activityError } = await supabase.rpc('list_login_activity');
      if (!activityError) {
        state.loginActivity = activity;
        renderLoginActivity();
      }
    }
  } catch { /* 記錄失敗不影響系統使用 */ }
}

async function handleSession(session) {
  const nextUser = session?.user ?? null;
  // 同一使用者且已綁定員工：這是 token 自動刷新（TOKEN_REFRESHED，約每小時
  // 或切回分頁時觸發）或重複的 SIGNED_IN/INITIAL_SESSION，不是重新登入。
  // 只更新 session 使用者物件，不重設分頁、不全量重載、不重記登入，
  // 避免使用者在其他分頁設定到一半被跳回首頁、編輯中內容被 renderAll 覆蓋。
  // 未綁定（pending）時不走這裡，綁定完成後的下一次事件仍會完整載入。
  if (nextUser && state.user?.id === nextUser.id
      && state.employee && state.employee.auth_user_id === nextUser.id) {
    state.user = nextUser;
    return;
  }
  state.user = nextUser;
  if (!state.user) {
    state.employee = null;
    showOnly('login');
    setStatus('請用 LINE 登錄。');
    return;
  }

  const { data: employee, error } = await supabase
    .from('employees')
    .select('id,display_name,role,pool_type,auth_user_id,active,employment_type,hire_date,birth_date,phone,base_salary,hourly_wage')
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
  state.activeTab = 'home';
  showOnly('app');
  await loadAppData();
  await recordLoginOnce();
  setStatus('已登錄，正式積分與獎金占比已依目前資料更新。', 'success');
}

function initDemo() {
  state.employee = demoEmployees[0];
  state.employees = demoEmployees;
  state.members = demoEmployees;
  state.selfLevels = {
    chopping: 'l1', chicken_cooking: 'not_exposed', prep_sauce: 'not_exposed',
    rice: 'l1', noodles: 'l2', drinks: 'l2', cashier_pickup: 'l0', inventory: 'not_exposed',
  };
  state.formalLevels = { ...state.selfLevels };
  state.monthlyGoal = {
    month: monthDate(currentMonthValue()), target: 740, total: 512,
    achievement_rate: 69.2, uploaded_days: 16, latest_date: null, latest_count: 34,
    today_count: null, trigger_line: 721, remaining_to_trigger: 209,
    remaining_to_target: 228, estimated_pool: 0,
    milestones: [
      { label: '獎金啟動', value: 721, reached: false },
      { label: '達標', value: 740, reached: false },
      { label: '進階', value: 815, reached: false },
      { label: '挑戰', value: 840, reached: false },
    ],
    daily: [{ work_date: new Date().toISOString().slice(0, 10), chicken_count: 34 }],
  };
  const demoChecklist = (kind, titles) => ({
    kind, work_date: new Date().toISOString().slice(0, 10),
    items: titles.map((title, index) => ({
      id: `demo-${kind}-${index}`, title, sort_order: index + 1,
      status: index === 0 ? 'done' : 'pending',
      done_by_name: index === 0 ? '吳耿誌（示範）' : null, done_at: null, note: null,
    })),
  });
  state.checklists = {
    opening: demoChecklist('opening', ['擦檯面與工作區清潔', '檢查瓦斯與設備', '煮雞備雞', '煮飯', '備料與醬料檢查', '飲料基底準備', '收銀／POS 開機與找零', '線上接單開啟']),
    closing: demoChecklist('closing', ['結清與對帳', '食材保存與標示日期', '設備清潔', '瓦斯關閉確認', '垃圾與回收', '盤點並上傳今日雞量', '線上接單關閉', '門窗水電確認']),
  };
  state.dailyReports = {
    today: new Date().toISOString().slice(0, 10), today_submitted: false,
    month_revenue: 512340, month_expense: 186500, month_reported_days: 16,
    reports: [{ work_date: new Date().toISOString().slice(0, 10), revenue: 34210, expense: 11200, chicken_count: 34, manager_log: '示範日誌', submitted_by_name: '吳耿誌（示範）' }],
  };
  state.loginActivity = {
    today: new Date().toISOString().slice(0, 10),
    employees: demoEmployees.map((employee, index) => ({
      employee_id: employee.id, display_name: employee.display_name,
      role: employee.role, active: true,
      last_login_at: index === 0 ? new Date().toISOString() : null,
      today_count: index === 0 ? 2 : 0,
      month_count: index === 0 ? 18 : 0,
      total_count: index === 0 ? 18 : 0,
    })),
    recent_events: [{ display_name: '吳耿誌（示範）', logged_in_at: new Date().toISOString() }],
  };
  state.closureMonth = taipeiMonthValue();
  state.closureCalendar = buildDemoClosureCalendar(state.closureMonth);
  state.storeClosures = {
    fixed_closure_weekday: 0,
    closures: state.closureCalendar.extra_closures,
  };
  state.sopContents = [
    { station_code: 'rice', level: 'l1', content: '（示範）飯台 L1：\n1. 確認蔥醬均勻\n2. 出餐前核對訂單', updated_at: new Date().toISOString() },
  ];
  state.checklistTemplate = {
    opening: state.checklists.opening.items.map((item) => item.title),
    closing: state.checklists.closing.items.map((item) => item.title),
  };
  state.submittedAssessments = [{
    employee_id: 'demo-wife', employee_name: '老闆娘（示範）',
    submitted_at: new Date().toISOString(), note: '示範備註',
    review_decision: null, review_message: null, reviewed_at: null, reviewer_name: null,
    items: { chopping: 'l1', chicken_cooking: 'not_exposed', prep_sauce: 'not_exposed', rice: 'l1', noodles: 'l2', drinks: 'l2', cashier_pickup: 'l2', inventory: 'l1' },
  }];
  state.partTimeSummary = {
    month: monthDate(currentMonthValue()), lunch_break_minutes: 60,
    employees: [{ employee_id: 'demo-pt', display_name: '兼職小幫手（示範）', work_days: 12, total_hours: 84, hourly_wage: 205, total_pay: 17220 }],
  };
  state.myLeave = {
    month_approved_days: 1, month_personal_days: 1, month_sick_days: 0,
    month_annual_days: 0, month_other_days: 0, pending_count: 0,
    month_approved_hours: 2, month_makeup_pending_hours: 2,
    requests: [{
      id: 'demo-leave-1', leave_date: new Date().toISOString().slice(0, 10),
      leave_type: 'personal', reason: '示範：小時請假待回補', status: 'approved',
      hours: 2, compensation: 'makeup', makeup_done_at: null,
      review_note: '核准，午休回補', attachment_path: null,
    }],
  };
  state.leaveRequests = {
    requests: [{
      id: 'demo-leave-1', employee_id: 'demo-meiyao', display_name: '美瑤（示範）',
      leave_date: new Date().toISOString().slice(0, 10), leave_type: 'personal',
      reason: '示範：小時請假待回補', status: 'approved', hours: 2,
      compensation: 'makeup', makeup_done_at: null, review_note: '核准，午休回補',
      attachment_path: null,
    }],
  };
  state.gratitude = {
    messages: [
      { id: 'demo-gratitude-1', from_employee_id: 'demo-meiyao', from_name: '美瑤（示範）', to_employee_id: 'demo-miaoci', to_name: '妙慈（示範）', message: '謝謝你尖峰幫我補飯台，蔥醬每份都很均勻！', value_tag: '利他', created_at: new Date().toISOString(), mine: false },
      { id: 'demo-gratitude-2', from_employee_id: 'demo-wu', from_name: '吳耿誌（示範）', to_employee_id: null, to_name: null, message: '謝謝全團隊這週把品質顧得穩穩的。', value_tag: '負責', created_at: new Date().toISOString(), mine: true },
    ],
    colleagues: demoEmployees.filter((e) => e.id !== 'demo-wu')
      .map((e) => ({ id: e.id, display_name: e.display_name })),
  };
  state.growth = {
    hire_date: '2020-01-01', tenure_days: tenureDays('2020-01-01', taipeiToday()),
    recent_certifications: [
      { station_code: 'noodles', station_name: '麵台', level: 'l2', assessed_on: taipeiToday(), effective_month: monthDate(currentMonthValue()) },
    ],
    recognitions: [
      { id: 'demo-recognition-1', kind: 'certification', station_code: 'noodles', level: 'l2', message: '麵台教得清楚，新人跟你學很安心，恭喜通過 L2。', from_name: '主管（示範）', created_at: new Date().toISOString() },
    ],
  };
  state.teamCoverage = {
    month: monthDate(currentMonthValue()),
    stations: [
      { station_code: 'chopping', station_name: '剁台', station_type: 'critical', covered_count: 2, teaching_count: 0 },
      { station_code: 'chicken_cooking', station_name: '煮雞', station_type: 'critical', covered_count: 1, teaching_count: 0 },
      { station_code: 'prep_sauce', station_name: '備料／醬料', station_type: 'critical', covered_count: 1, teaching_count: 0 },
      { station_code: 'rice', station_name: '飯台', station_type: 'general', covered_count: 3, teaching_count: 1 },
      { station_code: 'noodles', station_name: '麵台', station_type: 'general', covered_count: 2, teaching_count: 2 },
      { station_code: 'drinks', station_name: '飲料台', station_type: 'general', covered_count: 2, teaching_count: 2 },
      { station_code: 'cashier_pickup', station_name: '收銀／取餐', station_type: 'general', covered_count: 2, teaching_count: 1 },
      { station_code: 'inventory', station_name: '倉庫盤點叫貨', station_type: 'general', covered_count: 1, teaching_count: 0 },
    ],
  };
  state.celebrations = {
    today: [{ employee_id: 'demo-meiyao', display_name: '美瑤（示範）', type: 'birthday', is_me: false }],
    new_hires: [{ employee_id: 'demo-pt', display_name: '兼職小幫手（示範）', days: 5, is_me: false }],
    upcoming: [{ employee_id: 'demo-meiyao', display_name: '美瑤（示範）', type: 'birthday', date: taipeiToday(), days_until: 0 }],
  };
  state.recertAlerts = [
    { employee_id: 'demo-wu', employee_name: '吳耿誌（示範）', station_code: 'noodles', station_name: '麵台', level: 'l2', recertify_due_on: taipeiToday(), days_remaining: 12, overdue: false, is_me: true },
    { employee_id: 'demo-meiyao', employee_name: '美瑤（示範）', station_code: 'drinks', station_name: '飲料台', level: 'l2', recertify_due_on: taipeiToday(), days_remaining: -3, overdue: true, is_me: false },
  ];
  state.reconciliation = {
    month: monthDate(currentMonthValue()),
    daily_chicken_total: 512, daily_chicken_days: 16,
    daily_report_chicken_total: 510, daily_report_chicken_days: 16,
    chicken_diff_daily_vs_report: 2,
    missing_business_days: [], missing_business_day_count: 0,
    bonus_status: null, bonus_chicken_count: null, bonus_chicken_diff_vs_daily: null,
    bonus_gross_pool: null, bonus_allocated_total: null,
    payroll_status: 'draft', payroll_item_count: 6,
    payroll_gross_total: 210000, payroll_net_total: 205000,
    payroll_bonus_total: 0, payroll_bonus_diff_vs_allocated: null,
  };
  state.adminReminders = {
    recertification_alerts: state.recertAlerts,
    celebrations_upcoming: state.celebrations.upcoming,
    pending_leaves: [{ id: 'demo-leave', employee_name: '美瑤（示範）', leave_date: new Date().toISOString().slice(0, 10), leave_type: 'personal', created_at: new Date().toISOString() }],
    submitted_assessments: [{ employee_id: 'demo-wife', employee_name: '老闆娘（示範）', submitted_at: new Date().toISOString() }],
    unbound_identities: [{ display_name: '新員工（示範）', created_at: new Date().toISOString() }],
    total: 6,
  };
  state.activeTab = 'home';
  showOnly('app');
  loadBonusContext().then(renderAll);
  setStatus('目前是示範模式：介面與計算可操作，但尚未接上 Supabase／LINE，資料不會保存。');
}

async function saveAssessment(submit) {
  if (state.demo) {
    state.assessmentStatus = submit ? 'submitted' : 'draft';
    state.assessmentReview = null;
    renderAll();
    setStatus(submit ? '示範模式：已模擬送出給主管。' : '示範模式：已模擬儲存草稿。', 'success');
    return;
  }
  const { error } = await supabase.rpc('submit_self_assessment', {
    p_items: Object.fromEntries(STATIONS.map((station) => [station.code, state.selfLevels[station.code] ?? 'not_exposed'])),
    p_note: $('assessmentNote').value || null,
    p_submit: submit,
  });
  if (error) throw error;
  state.assessmentStatus = submit ? 'submitted' : 'draft';
  state.assessmentReview = null;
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

// pending 存 localStorage 跨分頁（LINE App 回跳常開新分頁），見 line-auth.js。
function lineAuthStorages() {
  let localStorage = null; let sessionStorage = null;
  try { localStorage = window.localStorage; } catch { /* 不可用 */ }
  try { sessionStorage = window.sessionStorage; } catch { /* 不可用 */ }
  return { localStorage, sessionStorage };
}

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
  if (!saveLineAuthPending(lineAuthStorages(), pending)) {
    throw new Error('瀏覽器無法保存登錄驗證資料，請允許網站儲存後再試。');
  }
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
    const pending = loadLineAuthPending(lineAuthStorages());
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
    clearLineAuthPending(lineAuthStorages());
    window.history.replaceState({}, '', window.location.pathname);
  }
}

// ---------- 成員管理 / 打卡 / 計薪（migration 003） ----------
const attendanceStatusLabel = (status) => ({
  normal: '正常', late: '遲到', early_leave: '早退',
  missing_out: '缺下班卡', adjusted: '主管修正',
}[status] ?? status);
const employmentLabel = (type) => (type === 'part_time' ? '兼職' : '正職');
const formatDateTime = (value) => (value
  ? new Date(value).toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  : '—');
const formatTime = (value) => (value
  ? new Date(value).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })
  : '—');
const leaveTypeLabel = (type) => ({
  personal: '事假', sick: '病假', annual: '特休', other: '其他',
}[type] ?? type);
const leaveStatusLabel = (status) => ({
  pending: '待審核', approved: '已核准', rejected: '已駁回', cancelled: '已取消',
}[status] ?? status);
const leaveCompensationLabel = (request) => {
  if ((request.compensation ?? 'deduct') === 'makeup') {
    return request.makeup_done_at ? '午休回補（已完成）' : '午休回補（待回補）';
  }
  return '直接扣薪';
};
const leaveHoursLabel = (request) => {
  const hours = Number(request.hours ?? 8);
  return hours >= 8 ? '整天 8 小時' : `${hours} 小時`;
};

async function loadExpansionData() {
  const month = monthDate($('payrollMonth').value || $('bonusMonth').value);
  const { data: settings, error: settingsError } = await supabase.rpc('get_system_settings');
  if (!settingsError) state.settings = settings;

  const { data: attendance, error: attendanceError } = await supabase.rpc('get_my_attendance', { p_month: month });
  if (!attendanceError) state.myAttendance = attendance;

  // 請假（migration 008）：未執行時失敗吞掉，不影響打卡等既有功能。
  const { data: myLeave, error: myLeaveError } = await supabase.rpc('list_my_leave_requests');
  if (!myLeaveError) state.myLeave = myLeave;

  // 公休月曆（migration 009）：未執行時失敗吞掉，月曆顯示尚未啟用。
  if (!state.closureMonth) state.closureMonth = taipeiMonthValue();
  const { data: closureCalendar, error: closureError } = await supabase.rpc(
    'get_closure_calendar', { p_month: monthDate(state.closureMonth) });
  if (!closureError) state.closureCalendar = closureCalendar;

  // SOP 內容（migration 015）：未執行時失敗吞掉，SOP 分頁顯示預設說明。
  const { data: sopContents, error: sopError } = await supabase.rpc('get_sop_contents');
  if (!sopError) state.sopContents = sopContents ?? [];

  const { data: myPayroll, error: payrollError } = await supabase.rpc('get_my_payroll', { p_month: month });
  if (!payrollError) state.myPayroll = myPayroll;

  // PT 月結算（migration 021）：主管看全部、員工只看自己；未執行時失敗吞掉。
  const { data: partTimeSummary, error: partTimeError } = await supabase.rpc(
    'part_time_month_summary', { p_month: month });
  if (!partTimeError) state.partTimeSummary = partTimeSummary;

  const { data: goal, error: goalError } = await supabase.rpc('get_monthly_goal', { p_month: month });
  if (!goalError) state.monthlyGoal = goal;
  for (const kind of ['opening', 'closing']) {
    const { data: checklist, error: checklistError } = await supabase.rpc('get_checklist', { p_kind: kind });
    if (!checklistError) state.checklists[kind] = checklist;
  }

  // 歸屬感（migration 023）：未執行時失敗吞掉，不擋主畫面。
  const { data: gratitude, error: gratitudeError } = await supabase.rpc('list_gratitude');
  if (!gratitudeError) state.gratitude = gratitude;
  const { data: growth, error: growthError } = await supabase.rpc('get_my_growth');
  if (!growthError) state.growth = growth;
  const { data: teamCoverage, error: coverageError } = await supabase.rpc('get_team_coverage');
  if (!coverageError) state.teamCoverage = teamCoverage;
  const { data: celebrations, error: celebrationsError } = await supabase.rpc('get_celebrations');
  if (!celebrationsError) state.celebrations = celebrations;
  // 認證到期（migration 027）：未執行時失敗吞掉。
  const { data: recertAlerts, error: recertError } = await supabase.rpc('get_recertification_alerts');
  if (!recertError) state.recertAlerts = recertAlerts ?? [];

  if (['supervisor', 'admin'].includes(state.employee.role)) {
    const { data: members, error: membersError } = await supabase.rpc('list_employees');
    if (!membersError) state.members = members ?? [];
    const { data: summary, error: summaryError } = await supabase.rpc('attendance_summary', { p_month: month });
    if (!summaryError) state.attendanceSummary = summary;
    const { data: payroll, error: listError } = await supabase.rpc('list_payroll', { p_month: month });
    if (!listError) state.payroll = payroll;
    const { data: reports, error: reportError } = await supabase.rpc('list_daily_reports');
    if (!reportError) state.dailyReports = reports;
    const { data: loginActivity, error: loginError } = await supabase.rpc('list_login_activity');
    if (!loginError) state.loginActivity = loginActivity;
    const { data: leaveRequests, error: leaveError } = await supabase.rpc('list_leave_requests');
    if (!leaveError) state.leaveRequests = leaveRequests;
    const appraisalMonth = monthDate($('appraisalMonth').value || $('payrollMonth').value);
    const { data: appraisal, error: appraisalError } = await supabase.rpc('appraisal_summary', { p_month: appraisalMonth });
    if (!appraisalError) state.appraisal = appraisal;
    const { data: storeClosures, error: storeClosuresError } = await supabase.rpc('list_store_closures');
    if (!storeClosuresError) state.storeClosures = storeClosures;
    const { data: checklistTemplate, error: templateError } = await supabase.rpc('get_checklist_template');
    if (!templateError) state.checklistTemplate = checklistTemplate;
    // 管理提醒與自評送件（migration 016）：未執行時失敗吞掉。
    const { data: reminders, error: remindersError } = await supabase.rpc('get_admin_reminders');
    if (!remindersError) state.adminReminders = reminders;
    const { data: submitted, error: submittedError } = await supabase.rpc('list_submitted_self_assessments');
    if (!submittedError) state.submittedAssessments = submitted ?? [];
    // 月結對帳（migration 027）：月份跟獎金月份，失敗吞掉。
    const { data: reconciliation, error: reconciliationError } = await supabase.rpc(
      'get_month_reconciliation', { p_month: monthDate($('bonusMonth').value) });
    if (!reconciliationError) state.reconciliation = reconciliation;
  }
}

function renderMembers() {
  const members = state.members.length ? state.members : state.employees;
  const isAdmin = state.employee?.role === 'admin';
  const isSupervisor = ['supervisor', 'admin'].includes(state.employee?.role);
  $('memberTable').innerHTML = `
    <table>
      <thead><tr><th>姓名</th><th>角色</th><th>正職／兼職</th><th>到職日</th><th>生日</th><th>電話</th><th>LINE 綁定</th><th>狀態</th>${isSupervisor ? '<th>操作</th>' : ''}</tr></thead>
      <tbody>${members.map((member) => {
        const key = `member:${member.id}`;
        const canRecognize = isSupervisor && member.active !== false
          && member.id !== state.employee?.id;
        return `
        <tr>
          <td>${escapeHtml(member.display_name)}</td>
          <td>${roleLabel(member.role)}</td>
          <td>${employmentLabel(member.employment_type)}</td>
          <td>${escapeHtml(member.hire_date ?? '—')}</td>
          <td>${escapeHtml(member.birth_date ?? '—')}</td>
          <td>${member.phone ? `<a href="tel:${escapeHtml(member.phone)}">${escapeHtml(member.phone)}</a>` : '—'}</td>
          <td>${(member.bound ?? member.auth_user_id) ? '已綁定' : '未綁定'}</td>
          <td>${member.active === false ? '已停用' : '啟用中'}</td>
          ${isSupervisor ? `<td><div class="row-actions">
            ${canRecognize ? `<button type="button"
              data-open-recognition="${escapeHtml(key)}"
              data-employee-id="${escapeHtml(member.id)}"
              data-employee-name="${escapeHtml(member.display_name)}"
              data-recognition-label="肯定訊息"
              data-recognition-template="謝謝你把工作做得這麼用心，有你在團隊很安心。">送肯定</button>` : ''}
            ${isAdmin ? `<button type="button" data-edit-member="${member.id}">編輯</button>
            <button type="button" data-toggle-member="${member.id}" data-active="${member.active === false}">${member.active === false ? '啟用' : '停用'}</button>` : ''}
          </div></td>` : ''}
        </tr>
        ${state.recognitionComposer?.key === key
          ? `<tr><td colspan="9">${recognitionComposerHtml(key)}</td></tr>` : ''}`;
      }).join('')}</tbody>
    </table>`;
  bindRecognitionControls($('memberTable'));

  document.querySelectorAll('[data-edit-member]').forEach((button) => {
    button.addEventListener('click', () => {
      const member = members.find((item) => item.id === button.dataset.editMember);
      if (!member) return;
      state.editingMemberId = member.id;
      $('memberFormTitle').textContent = `編輯員工：${member.display_name}`;
      $('memberName').value = member.display_name;
      $('memberRole').value = member.role;
      $('memberPool').value = member.pool_type;
      $('memberEmployment').value = member.employment_type ?? 'full_time';
      $('memberHireDate').value = member.hire_date ?? '';
      $('memberBirthDate').value = member.birth_date ?? '';
      $('memberPhone').value = member.phone ?? '';
      $('memberBaseSalary').value = member.base_salary ?? '';
      $('memberHourlyWage').value = member.hourly_wage ?? '';
      $('memberSaveButton').textContent = '儲存編輯';
      $('memberCancelEditButton').classList.remove('hidden');
    });
  });
  document.querySelectorAll('[data-toggle-member]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        if (state.demo) throw new Error('示範模式：接上 Supabase 後才能停用或啟用員工。');
        const { error } = await supabase.rpc('set_employee_active', {
          p_employee_id: button.dataset.toggleMember,
          p_active: button.dataset.active === 'true',
        });
        if (error) throw error;
        await loadAppData();
        setStatus('員工啟用狀態已更新。', 'success');
      } catch (error) {
        setStatus(error.message, 'error');
      }
    });
  });

  // 打卡修正的員工選單沿用成員名單。
  $('adjustEmployee').innerHTML = members
    .filter((member) => member.active !== false)
    .map((member) => `<option value="${member.id}">${escapeHtml(member.display_name)}</option>`)
    .join('');
  renderAdjustRecords();
}

function renderAdjustRecords() {
  const select = $('adjustRecord');
  if (!select) return;
  const employeeId = $('adjustEmployee').value;
  const records = (state.myAttendance?.records ?? [])
    .filter(() => employeeId === state.employee?.id);
  select.innerHTML = '<option value="">新增補登</option>' + records.map((record) =>
    `<option value="${record.id}">${escapeHtml(record.work_date)} ${formatDateTime(record.clock_in_at)}（${attendanceStatusLabel(record.status)}）</option>`
  ).join('');
}

function renderSettings() {
  if (!state.settings) return;
  const settings = state.settings;
  if (document.activeElement?.id?.startsWith('setting')) return;
  $('settingLat').value = settings.store_lat ?? '';
  $('settingLng').value = settings.store_lng ?? '';
  $('settingRadius').value = settings.clock_radius_meters ?? 150;
  $('settingStartTime').value = (settings.work_start_time ?? '07:30').slice(0, 5);
  $('settingEndTime').value = (settings.work_end_time ?? '19:30').slice(0, 5);
  $('settingGrace').value = settings.late_grace_minutes ?? 5;
  $('settingLunchBreak').value = settings.lunch_break_minutes ?? 0;
}

function renderClock() {
  const attendance = state.myAttendance;
  // 每日一筆：上班最早、下班最晚。today_record 為 migration 007 後欄位，
  // 未部署時退回 open_record（舊版僅未下班時有值）。
  const today = attendance?.today_record ?? attendance?.open_record;
  const clockedIn = Boolean(today?.clock_in_at);
  const clockedOut = Boolean(today?.clock_out_at);
  $('clockStateBadge').textContent = clockedOut
    ? `已下班打卡（最晚 ${formatTime(today.clock_out_at)}）`
    : clockedIn
      ? `已上班打卡（最早 ${formatTime(today.clock_in_at)}）`
      : '尚未打卡';
  $('clockInButton').disabled = clockedIn;
  // 下班打卡在已下班後仍可按，更新為更晚時間。
  $('clockOutButton').disabled = !clockedIn;
  $('welcomeClockStatus').textContent = clockedOut
    ? `今日已下班打卡（上班最早 ${formatTime(today.clock_in_at)}、下班最晚 ${formatTime(today.clock_out_at)}）。`
    : clockedIn
      ? `已上班打卡（最早 ${formatTime(today.clock_in_at)}），下班記得打卡。`
      : '尚未打卡，上班時記得先打卡。';
  if (!attendance) {
    $('attendanceSummaryLine').textContent = state.demo
      ? '示範模式：打卡按鈕可操作介面，接上 Supabase 後才會記錄。'
      : '';
    $('myAttendanceTable').innerHTML = '';
    return;
  }
  $('attendanceSummaryLine').textContent =
    `本月總工時 ${attendance.total_hours ?? 0} 小時；遲到 ${attendance.late_count ?? 0} 次。`;
  // 一天一列：migration 007 前若同日有多筆，顯示時合併為最早上班／最晚下班。
  const byDate = new Map();
  for (const record of attendance.records ?? []) {
    const existing = byDate.get(record.work_date);
    if (!existing) { byDate.set(record.work_date, { ...record }); continue; }
    if (record.clock_in_at && (!existing.clock_in_at || record.clock_in_at < existing.clock_in_at)) {
      existing.clock_in_at = record.clock_in_at;
      existing.distance_meters = record.distance_meters;
      existing.status = record.status;
    }
    if (record.clock_out_at && (!existing.clock_out_at || record.clock_out_at > existing.clock_out_at)) {
      existing.clock_out_at = record.clock_out_at;
    }
    existing.hours = existing.clock_in_at && existing.clock_out_at
      ? Math.round((new Date(existing.clock_out_at) - new Date(existing.clock_in_at)) / 36000) / 100
      : null;
  }
  const records = [...byDate.values()].sort((a, b) => b.work_date.localeCompare(a.work_date));
  $('myAttendanceTable').innerHTML = records.length ? `
    <table>
      <thead><tr><th>日期</th><th>上班</th><th>下班</th><th>工時</th><th>狀態</th><th>距離</th></tr></thead>
      <tbody>${records.map((record) => `
        <tr>
          <td>${escapeHtml(record.work_date)}</td>
          <td>${formatDateTime(record.clock_in_at)}</td>
          <td>${formatDateTime(record.clock_out_at)}</td>
          <td>${record.hours ?? '—'}</td>
          <td>${attendanceStatusLabel(record.status)}</td>
          <td>${record.distance_meters == null ? '—' : `${Math.round(record.distance_meters)} m`}</td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">本月尚無打卡紀錄。</p>';
}

function renderAttendanceAdmin() {
  const rows = state.attendanceSummary?.employees ?? [];
  $('attendanceSummaryTable').innerHTML = rows.length ? `
    <table>
      <thead><tr><th>員工</th><th>出勤天數</th><th>總工時</th><th>遲到</th><th>早退</th><th>缺下班卡</th><th>今日狀態</th></tr></thead>
      <tbody>${rows.map((row) => `
        <tr>
          <td>${escapeHtml(row.display_name)}（${employmentLabel(row.employment_type)}）</td>
          <td>${row.work_days}</td>
          <td>${row.total_hours}</td>
          <td>${row.late_count}</td>
          <td>${row.early_leave_count}</td>
          <td>${row.missing_out_count}</td>
          <td>${row.today_clock_out_at
            ? `已下班（最晚 ${formatTime(row.today_clock_out_at)}）`
            : row.open_today
              ? `已上班未下班（最早 ${formatTime(row.today_clock_in_at)}）`
              : row.clocked_in_today ? '已上班打卡' : '—'}</td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">尚無出勤彙總（執行 migration 003 後顯示）。</p>';
}

// ---------- 公休日與每月休假月曆（migration 009） ----------
async function refreshClosureData({ throwOnError = false } = {}) {
  if (!state.closureMonth) state.closureMonth = taipeiMonthValue();
  if (state.demo) {
    state.closureCalendar = buildDemoClosureCalendar(state.closureMonth);
    state.storeClosures = {
      fixed_closure_weekday: state.closureCalendar.fixed_closure_weekday,
      closures: state.closureCalendar.extra_closures,
    };
    return;
  }
  const { data: calendar, error: calendarError } = await supabase.rpc(
    'get_closure_calendar', { p_month: monthDate(state.closureMonth) });
  if (calendarError) {
    if (throwOnError) throw calendarError;
    state.closureCalendar = null;
  } else {
    state.closureCalendar = calendar;
  }
  if (['supervisor', 'admin'].includes(state.employee?.role)) {
    const { data: closures, error: closuresError } = await supabase.rpc('list_store_closures');
    if (closuresError) {
      if (throwOnError) throw closuresError;
      state.storeClosures = null;
    } else {
      state.storeClosures = closures;
    }
  }
}

function renderClosureCalendar() {
  if (!state.closureMonth) state.closureMonth = taipeiMonthValue();
  const [year, month] = state.closureMonth.split('-').map(Number);
  $('closureCalendarTitle').textContent = `${year} 年 ${month} 月`;
  const calendar = state.closureCalendar;
  if (!calendar) {
    $('closureCalendarBadge').textContent = '尚未啟用';
    $('closureCalendarSummary').textContent = state.demo
      ? '示範模式月曆載入中。'
      : '休假月曆尚未啟用（執行 migration 009 後顯示固定公休與額外公休公告）。';
    $('closureCalendarGrid').innerHTML = '';
    return;
  }

  const days = calendar.days ?? [];
  const fixedWeekday = calendar.fixed_closure_weekday ?? 0;
  const fixedCount = days.filter((day) => day.is_fixed_closure).length;
  const extraDays = days.filter((day) => day.is_extra_closure);
  $('closureCalendarBadge').textContent = `固定${weekdayLabel(fixedWeekday)}公休`;
  $('closureCalendarSummary').textContent =
    `本月固定公休 ${fixedCount} 天（每${weekdayLabel(fixedWeekday)}）`
    + (extraDays.length
      ? `；額外公休 ${extraDays.length} 天：${extraDays.map((day) => `${day.date.slice(5)} ${day.closure_title || '店休'}`).join('、')}。`
      : '；本月尚無額外公休公告。')
    + '點非公休日可申請請假。';

  const firstWeekday = days[0]?.weekday ?? new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const blanks = Array.from({ length: firstWeekday }, () =>
    '<span class="closure-day blank" aria-hidden="true"></span>').join('');
  $('closureCalendarGrid').innerHTML = blanks + days.map((day) => {
    const labels = [];
    if (day.is_extra_closure) labels.push(day.closure_title || '額外公休');
    if (day.is_fixed_closure) labels.push('固定公休');
    if (day.is_today) labels.push('今天');
    (day.leaves ?? []).forEach((leave) => {
      labels.push(leave.status === 'pending'
        ? `${leave.employee_name} ${leaveTypeLabel(leave.leave_type)}（待審）`
        : `${leave.employee_name} ${leaveTypeLabel(leave.leave_type)}`);
    });
    const classes = [
      'closure-day',
      day.is_fixed_closure ? 'fixed-closure' : '',
      day.is_extra_closure ? 'extra-closure' : '',
      day.is_today ? 'today' : '',
      (day.leaves ?? []).some((leave) => leave.status === 'approved') ? 'has-leave' : '',
    ].filter(Boolean).join(' ');
    const aria = `${day.date} ${weekdayLabel(day.weekday)}`
      + (day.is_closure ? `，公休${day.closure_title ? `：${day.closure_title}` : ''}` : '，點選申請請假');
    return `
      <button type="button" class="${classes}" data-closure-date="${escapeHtml(day.date)}"
        data-is-closure="${day.is_closure ? 'true' : 'false'}"
        data-closure-title="${escapeHtml(day.closure_title || (day.is_fixed_closure ? '固定公休' : ''))}"
        aria-label="${escapeHtml(aria)}">
        <strong>${Number(day.date.slice(8, 10))}</strong>
        ${labels.map((label) => `<small>${escapeHtml(label)}</small>`).join('')}
      </button>`;
  }).join('');

  document.querySelectorAll('[data-closure-date]').forEach((button) => {
    button.addEventListener('click', () => {
      const date = button.dataset.closureDate;
      if (button.dataset.isClosure === 'true') {
        const title = button.dataset.closureTitle || '公休';
        $('closureCalendarMessage').textContent =
          `${date} 為公休日（${title}），不需申請請假。`;
        setStatus(`${date} 為公休日：${title}。`);
        return;
      }
      $('leaveDate').value = date;
      $('closureCalendarMessage').textContent =
        `已選擇 ${date}，請在下方確認假別與事由後送出請假申請。`;
      $('leaveResult').textContent = `已由休假月曆帶入請假日期：${date}。`;
      $('leaveCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => $('leaveType').focus(), 350);
    });
  });
}

function renderClosureSettings() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  const isAdmin = state.employee.role === 'admin';
  const data = state.storeClosures;
  const fixedWeekday = data?.fixed_closure_weekday
    ?? state.closureCalendar?.fixed_closure_weekday
    ?? state.settings?.fixed_closure_weekday
    ?? 0;
  if (document.activeElement?.id !== 'fixedClosureWeekday') {
    $('fixedClosureWeekday').value = String(fixedWeekday);
  }
  $('fixedClosureWeekday').disabled = !isAdmin || (!data && !state.demo);
  $('saveFixedClosureButton').disabled = !isAdmin || (!data && !state.demo);
  $('addStoreClosureButton').disabled = !data && !state.demo;
  if (!$('extraClosureDate').value) $('extraClosureDate').value = taipeiTodayValue();

  if (!data) {
    $('closureSettingsStatus').textContent = state.demo
      ? '示範模式：公休設定可看介面，接上 Supabase 後才會保存。'
      : '公休日設定尚未啟用（執行 migration 009 後顯示）。';
    $('storeClosureTable').innerHTML = '';
    return;
  }
  $('closureSettingsStatus').textContent = isAdmin
    ? `目前固定公休：每${weekdayLabel(fixedWeekday)}。額外公休公告會即時出現在員工休假月曆。`
    : `目前固定公休：每${weekdayLabel(fixedWeekday)}（只有管理員可改）；主管可新增或刪除額外公休公告。`;

  const closures = data.closures ?? [];
  $('storeClosureTable').innerHTML = closures.length ? `
    <table>
      <thead><tr><th>日期</th><th>公告</th><th>設定者</th><th></th></tr></thead>
      <tbody>${closures.map((closure) => `
        <tr>
          <td>${escapeHtml(closure.closure_date)}</td>
          <td>${escapeHtml(closure.title)}</td>
          <td>${escapeHtml(closure.created_by_name ?? '—')}</td>
          <td><button class="secondary-button" type="button" data-remove-closure="${closure.id}">刪除</button></td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">近期與未來尚無額外公休公告。</p>';

  document.querySelectorAll('[data-remove-closure]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        if (state.demo) throw new Error('示範模式：接上 Supabase 後才能刪除公休公告。');
        if (!window.confirm('確定刪除這筆額外公休公告？員工月曆會同步移除。')) return;
        const { data: updated, error } = await supabase.rpc('remove_store_closure', {
          p_id: button.dataset.removeClosure,
        });
        if (error) throw error;
        state.storeClosures = updated;
        await refreshClosureData();
        if (!state.demo) await loadAppData();
        renderAll();
        setStatus('額外公休公告已刪除，員工月曆已同步。', 'success');
      } catch (error) { setStatus(error.message, 'error'); }
    });
  });
}

// ---------- 請假與考績評鑑（migration 008） ----------
function renderLeave() {
  if (!$('leaveDate').value) {
    $('leaveDate').value = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
  }
  const leave = state.myLeave;
  const lateCount = state.myAttendance?.late_count ?? 0;
  if (!leave) {
    $('myLeaveSummaryLine').textContent = state.demo
      ? '示範模式：接上 Supabase 後可送出請假申請。'
      : '請假功能尚未啟用（執行 migration 008 後顯示）。';
    $('myLeaveTable').innerHTML = '';
    return;
  }
  $('myLeaveSummaryLine').textContent =
    `本月遲到 ${lateCount} 次；請假已核准 ${leave.month_approved_days ?? 0} 筆`
    + `（共 ${leave.month_approved_hours ?? (leave.month_approved_days ?? 0) * 8} 小時；`
    + `事假 ${leave.month_personal_days ?? 0}、病假 ${leave.month_sick_days ?? 0}、`
    + `特休 ${leave.month_annual_days ?? 0}、其他 ${leave.month_other_days ?? 0}）；`
    + `待回補 ${leave.month_makeup_pending_hours ?? 0} 小時（未回補月底轉扣薪）；`
    + `待審核 ${leave.pending_count ?? 0} 筆。`;
  const requests = leave.requests ?? [];
  $('myLeaveTable').innerHTML = requests.length ? `
    <table>
      <thead><tr><th>日期</th><th>假別</th><th>時數</th><th>處理方式</th><th>事由</th><th>附件</th><th>狀態</th><th>主管回覆</th><th></th></tr></thead>
      <tbody>${requests.map((request) => `
        <tr>
          <td>${escapeHtml(request.leave_date)}</td>
          <td>${leaveTypeLabel(request.leave_type)}</td>
          <td>${leaveHoursLabel(request)}</td>
          <td>${leaveCompensationLabel(request)}</td>
          <td>${escapeHtml(request.reason ?? '—')}</td>
          <td>${leaveAttachmentCell(request)}</td>
          <td>${leaveStatusLabel(request.status)}</td>
          <td>${escapeHtml(request.review_note ?? '—')}</td>
          <td>${request.status === 'pending'
            ? `<button class="secondary-button" type="button" data-cancel-leave="${request.id}">取消申請</button>`
            : ''}</td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">尚無請假申請。</p>';
  bindAttachmentButtons();
  document.querySelectorAll('[data-cancel-leave]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        if (state.demo) throw new Error('示範模式：接上 Supabase 後才能取消申請。');
        const { error } = await supabase.rpc('cancel_leave_request', { p_id: button.dataset.cancelLeave });
        if (error) throw error;
        await loadAppData();
        renderAll();
        setStatus('請假申請已取消。', 'success');
      } catch (error) { setStatus(error.message, 'error'); }
    });
  });
}

function leaveAttachmentCell(request) {
  return request.attachment_path
    ? `<button class="secondary-button" type="button" data-view-attachment="${escapeHtml(request.attachment_path)}">查看附件</button>`
    : '—';
}
function bindAttachmentButtons() {
  document.querySelectorAll('[data-view-attachment]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const { data, error } = await supabase.storage.from('leave-attachments')
          .createSignedUrl(button.dataset.viewAttachment, 300);
        if (error) throw error;
        window.open(data.signedUrl, '_blank');
      } catch (error) { setStatus(`附件開啟失敗：${error.message}`, 'error'); }
    });
  });
}

function renderAppraisal() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  if (!$('appraisalMonth').value) $('appraisalMonth').value = currentMonthValue();

  const pending = (state.leaveRequests?.requests ?? []).filter((r) => r.status === 'pending');
  $('pendingLeaveTable').innerHTML = state.leaveRequests
    ? (pending.length ? `
    <table>
      <thead><tr><th>員工</th><th>日期</th><th>假別</th><th>時數</th><th>處理方式</th><th>事由</th><th>附件</th><th>審核</th></tr></thead>
      <tbody>${pending.map((request) => `
        <tr>
          <td>${escapeHtml(request.display_name)}</td>
          <td>${escapeHtml(request.leave_date)}</td>
          <td>${leaveTypeLabel(request.leave_type)}</td>
          <td>${leaveHoursLabel(request)}</td>
          <td>${leaveCompensationLabel(request)}</td>
          <td>${escapeHtml(request.reason ?? '—')}</td>
          <td>${leaveAttachmentCell(request)}</td>
          <td>
            <textarea rows="2" data-leave-review-message="${request.id}" placeholder="主管回覆：核准安排說明，或駁回原因（駁回必填）"></textarea>
            <button class="primary-button" type="button" data-review-leave="${request.id}" data-approved="true">核准</button>
            <button class="secondary-button" type="button" data-review-leave="${request.id}" data-approved="false">駁回</button>
          </td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">目前沒有待審請假。</p>')
    : '<p class="small">請假功能尚未啟用（執行 migration 008 後顯示）。</p>';
  const reviewed = (state.leaveRequests?.requests ?? [])
    .filter((r) => ['approved', 'rejected'].includes(r.status)).slice(0, 20);
  $('reviewedLeaveTable').innerHTML = reviewed.length ? `
    <table>
      <thead><tr><th>員工</th><th>日期</th><th>假別</th><th>時數</th><th>處理方式</th><th>狀態</th><th>主管回覆</th><th>回補／改判</th></tr></thead>
      <tbody>${reviewed.map((request) => `
        <tr>
          <td>${escapeHtml(request.display_name)}</td>
          <td>${escapeHtml(request.leave_date)}</td>
          <td>${leaveTypeLabel(request.leave_type)}</td>
          <td>${leaveHoursLabel(request)}</td>
          <td>${leaveCompensationLabel(request)}</td>
          <td>${leaveStatusLabel(request.status)}</td>
          <td>${escapeHtml(request.review_note ?? '—')}</td>
          <td>
            ${request.status === 'approved' && (request.compensation ?? 'deduct') === 'makeup' && !request.makeup_done_at
              ? `<button class="primary-button" type="button" data-confirm-makeup="${request.id}">確認回補完成</button>`
              : ''}
            <textarea rows="2" data-leave-review-message="${request.id}" placeholder="改判回覆（改駁回必填原因）"></textarea>
            ${request.status === 'approved'
              ? `<button class="secondary-button" type="button" data-review-leave="${request.id}" data-approved="false">改駁回</button>`
              : `<button class="primary-button" type="button" data-review-leave="${request.id}" data-approved="true">改核准</button>`}
          </td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">目前沒有已審核請假。</p>';
  bindAttachmentButtons();
  document.querySelectorAll('[data-review-leave]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const approved = button.dataset.approved === 'true';
        const messageEl = document.querySelector(`[data-leave-review-message="${button.dataset.reviewLeave}"]`);
        const message = messageEl?.value.trim() ?? '';
        if (!approved && !message) {
          setStatus('駁回請假必須填寫回覆訊息，說明原因。', 'error');
          messageEl?.focus();
          return;
        }
        if (state.demo) throw new Error('示範模式：接上 Supabase 後才能審核請假。');
        const { error } = await supabase.rpc('review_leave_request', {
          p_id: button.dataset.reviewLeave,
          p_approved: approved,
          p_note: message || null,
        });
        if (error) throw error;
        await loadAppData();
        renderAll();
        setStatus(button.dataset.approved === 'true' ? '請假已核准。' : '請假已駁回。', 'success');
      } catch (error) { setStatus(error.message, 'error'); }
    });
  });

  document.querySelectorAll('[data-confirm-makeup]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        if (state.demo) {
          const target = (state.leaveRequests?.requests ?? [])
            .find((r) => r.id === button.dataset.confirmMakeup);
          if (target) target.makeup_done_at = new Date().toISOString();
          if (state.myLeave) state.myLeave.month_makeup_pending_hours = 0;
          renderAll();
          setStatus('示範模式：已模擬確認回補完成，不會扣薪。', 'success');
          return;
        }
        const { error } = await supabase.rpc('confirm_makeup', {
          p_id: button.dataset.confirmMakeup,
        });
        if (error) throw error;
        await loadAppData();
        renderAll();
        setStatus('已確認回補完成，這筆請假不會扣薪。', 'success');
      } catch (error) { setStatus(error.message, 'error'); }
    });
  });

  const rows = state.appraisal?.employees ?? [];
  $('appraisalTable').innerHTML = rows.length ? `
    <table>
      <thead><tr><th>員工</th><th>出勤天數</th><th>遲到</th><th>早退</th><th>缺下班卡</th><th>請假（核准）</th><th>請假時數</th><th>待回補</th><th>事／病／特／其他</th><th>待審</th><th>無紀錄（排除公休）</th></tr></thead>
      <tbody>${rows.map((row) => `
        <tr>
          <td>${escapeHtml(row.display_name)}</td>
          <td>${row.work_days}</td>
          <td>${row.late_count}</td>
          <td>${row.early_leave_count}</td>
          <td>${row.missing_out_count}</td>
          <td>${row.leave_approved_days} 筆</td>
          <td>${row.leave_approved_hours ?? row.leave_approved_days * 8} 小時</td>
          <td>${row.leave_makeup_pending_hours ?? 0} 小時</td>
          <td>${row.leave_personal_days}／${row.leave_sick_days}／${row.leave_annual_days}／${row.leave_other_days}</td>
          <td>${row.leave_pending_count}</td>
          <td>${row.no_record_days ?? row.weekday_no_record_days ?? 0} 天</td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">尚無考績彙總（執行 migration 008 後顯示）。</p>';
}

function payrollItemRows(item) {
  const rows = [
    ['基本薪資', item.base_salary],
    ['技能加給', item.skill_allowance],
    ['年資加給', item.seniority_allowance],
    ['值班加給', item.duty_allowance],
    [`加班費（${item.overtime_hours ?? 0} 小時）`, item.overtime_pay],
    [`兼職薪資（${item.part_time_hours ?? 0} 小時 × ${money(item.hourly_wage)}）`, item.part_time_pay],
    ['獎金', item.bonus_amount],
    ['其他加項', item.other_add],
    ['應領合計', item.gross_pay],
    [`請假扣薪（${item.leave_deduction_hours ?? 0} 小時）`, -Number(item.leave_deduction_amount || 0)],
    ['勞保自付', -Number(item.labor_insurance || 0)],
    ['健保自付', -Number(item.health_insurance || 0)],
    ['勞退自提', -Number(item.pension_deduction || 0)],
    ['其他扣項', -Number(item.other_deduct || 0)],
    ['實領', item.net_pay],
  ];
  return rows.filter(([label, value]) => Number(value) !== 0 || ['應領合計', '實領'].includes(label));
}

function renderPayroll() {
  // 員工自己的明細。
  const mine = state.myPayroll;
  $('myPayrollStatus').textContent = !mine?.item
    ? '尚無資料'
    : mine.status === 'locked' ? '已鎖定（正式）' : '草稿（核對中）';
  $('myPayrollDetail').innerHTML = mine?.item ? `
    <table><tbody>${payrollItemRows(mine.item).map(([label, value]) => `
      <tr><td>${escapeHtml(label)}</td><td>${money(value)}</td></tr>`).join('')}
    </tbody></table>
    ${mine.item.note ? `<p class="small">備註：${escapeHtml(mine.item.note)}</p>` : ''}`
    : '<p class="small">這個月份尚未產生薪資。</p>';

  // 主管全員表。
  const payroll = state.payroll;
  const items = payroll?.items ?? [];
  $('payrollAdminStatus').textContent = payroll?.run
    ? `狀態：${payroll.run.status === 'locked' ? '已鎖定' : '草稿'}`
    : '這個月份尚未產生薪資草稿。';
  $('payrollTable').innerHTML = items.length ? `
    <table>
      <thead><tr><th>員工</th><th>類型</th><th>基本</th><th>技能</th><th>年資</th><th>加班</th><th>兼職</th><th>獎金</th><th>請假扣薪</th><th>扣繳</th><th>實領</th></tr></thead>
      <tbody>${items.map((item) => `
        <tr>
          <td>${escapeHtml(item.display_name)}</td>
          <td>${employmentLabel(item.employment_type)}</td>
          <td>${money(item.base_salary)}</td>
          <td>${money(item.skill_allowance)}</td>
          <td>${money(item.seniority_allowance)}</td>
          <td>${money(item.overtime_pay)}</td>
          <td>${money(item.part_time_pay)}</td>
          <td>${money(item.bonus_amount)}</td>
          <td>${money(item.leave_deduction_amount)}${Number(item.leave_deduction_hours || 0) ? `（${item.leave_deduction_hours} 小時）` : ''}</td>
          <td>${money(Number(item.labor_insurance || 0) + Number(item.health_insurance || 0) + Number(item.pension_deduction || 0) + Number(item.other_deduct || 0))}</td>
          <td><strong>${money(item.net_pay)}</strong></td>
        </tr>`).join('')}</tbody>
    </table>` : '';
  $('payrollItemSelect').innerHTML = items.length
    ? items.map((item) => `<option value="${item.id}">${escapeHtml(item.display_name)}（實領 ${money(item.net_pay)}）</option>`).join('')
    : '<option value="">尚無薪資項目</option>';
}

function renderPartTime() {
  const summary = state.partTimeSummary;
  const rows = summary?.employees ?? [];
  const isSupervisor = ['supervisor', 'admin'].includes(state.employee?.role);
  if (isSupervisor) {
    $('partTimeSummaryTable').innerHTML = rows.length ? `
      <table>
        <thead><tr><th>兼職員工</th><th>上班天數</th><th>總時數</th><th>時薪</th><th>薪資總額</th></tr></thead>
        <tbody>${rows.map((row) => `
          <tr>
            <td>${escapeHtml(row.display_name)}</td>
            <td>${row.work_days} 天</td>
            <td>${row.total_hours} 小時</td>
            <td>${money(row.hourly_wage)}</td>
            <td><strong>${money(row.total_pay)}</strong></td>
          </tr>`).join('')}</tbody>
      </table>
      <p class="small">午休扣除 ${summary.lunch_break_minutes ?? 0} 分鐘（當日跨距超過 5 小時才扣）；正式金額以月底計薪鎖定為準。</p>`
      : '<p class="small">目前沒有兼職員工，或兼職月結算尚未啟用（執行 migration 021 後顯示）。</p>';
  }
  const mine = rows.find((row) => row.employee_id === state.employee?.id);
  const showMine = state.employee?.employment_type === 'part_time';
  $('myPartTimeCard').classList.toggle('hidden', !showMine);
  if (showMine) {
    $('myPartTimeDetail').innerHTML = mine ? `
      <table><tbody>
        <tr><td>本月上班天數</td><td>${mine.work_days} 天</td></tr>
        <tr><td>本月累計時數</td><td>${mine.total_hours} 小時</td></tr>
        <tr><td>時薪</td><td>${money(mine.hourly_wage)}</td></tr>
        <tr><td>預估薪資</td><td><strong>${money(mine.total_pay)}</strong></td></tr>
      </tbody></table>`
      : '<p class="small">本月尚無打卡時數，或結算尚未啟用。</p>';
  }
}

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('這支手機的瀏覽器不支援定位，請改用 Chrome 並允許位置權限。'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      (error) => reject(new Error(
        error.code === error.PERMISSION_DENIED
          ? '定位權限被拒絕，請在瀏覽器設定允許位置後再打卡。'
          : '取得 GPS 位置失敗，請確認定位已開啟後再試。'
      )),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

async function handleClock(kind) {
  if (state.demo) {
    setStatus('示範模式：接上 Supabase 並設定店面座標後才能正式打卡。', 'success');
    return;
  }
  $('clockResult').textContent = '正在取得 GPS 位置…';
  const coords = await getCurrentPosition();
  const { data, error } = await supabase.rpc(kind === 'in' ? 'clock_in' : 'clock_out', {
    p_lat: coords.latitude,
    p_lng: coords.longitude,
  });
  if (error) throw error;
  if (kind === 'in') {
    $('clockResult').textContent = data.already
      ? `今日已上班打卡（最早 ${formatTime(data.clock_in_at)}），不重複記錄。`
      : `上班打卡成功（最早 ${formatTime(data.clock_in_at)}，距離店面約 ${data.distance_meters} 公尺，${attendanceStatusLabel(data.status)}）。`;
  } else {
    $('clockResult').textContent = data.updated
      ? `下班時間已更新為最晚 ${formatTime(data.clock_out_at)}（工時 ${data.hours} 小時，${attendanceStatusLabel(data.status)}）。`
      : `下班打卡成功（最晚 ${formatTime(data.clock_out_at)}，距離店面約 ${data.distance_meters} 公尺，工時 ${data.hours} 小時，${attendanceStatusLabel(data.status)}）。`;
  }
  await loadAppData();
  renderAll();
  setStatus(kind === 'in'
    ? (data.already ? '今日已上班打卡，不重複記錄。' : '上班打卡完成。')
    : (data.updated ? '下班時間已更新為最晚。' : '下班打卡完成。'), 'success');
}

function bindExpansionEvents() {
  $('loginEventsToggleButton').addEventListener('click', () => {
    state.loginEventsExpanded = !state.loginEventsExpanded;
    renderLoginActivity();
  });
  $('clockInButton').addEventListener('click', () =>
    handleClock('in').catch((error) => { $('clockResult').textContent = error.message; setStatus(error.message, 'error'); }));
  $('clockOutButton').addEventListener('click', () =>
    handleClock('out').catch((error) => { $('clockResult').textContent = error.message; setStatus(error.message, 'error'); }));

  $('leaveDurationMode').addEventListener('change', () => {
    $('leaveHoursField').classList.toggle('hidden', $('leaveDurationMode').value !== 'hours');
  });

  $('submitLeaveButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能送出請假申請。');
      if (!$('leaveDate').value) throw new Error('請先選請假日期。');
      const leaveHours = $('leaveDurationMode').value === 'hours'
        ? Number($('leaveHours').value) : 8;
      if (!(leaveHours >= 1 && leaveHours <= 8) || !Number.isInteger(leaveHours)) {
        throw new Error('請假時數須為 1 小時單位，介於 1 到 8 小時。');
      }
      const file = $('leaveAttachment').files?.[0] ?? null;
      if ($('leaveType').value === 'sick' && !file) {
        throw new Error('病假需附證明附件（就醫證明照片或 PDF）。');
      }
      let attachmentPath = null;
      if (file) {
        if (file.size > 10 * 1024 * 1024) throw new Error('附件超過 10MB，請壓縮後再上傳。');
        if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
          throw new Error('附件只接受照片或 PDF。');
        }
        const safeName = file.name.replace(/[^\w.\-]+/g, '_');
        attachmentPath = `${state.employee.id}/${Date.now()}-${safeName}`;
        $('leaveResult').textContent = '附件上傳中…';
        const { error: uploadError } = await supabase.storage.from('leave-attachments')
          .upload(attachmentPath, file, { contentType: file.type });
        if (uploadError) throw new Error(`附件上傳失敗：${uploadError.message}`);
      }
      const leaveArgs = {
        p_leave_date: $('leaveDate').value,
        p_leave_type: $('leaveType').value,
        p_reason: $('leaveReason').value.trim() || null,
        p_attachment_path: attachmentPath,
        p_attachment_name: file?.name ?? null,
        p_hours: leaveHours,
        p_compensation: $('leaveCompensation').value,
      };
      let { error } = await supabase.rpc('submit_leave_request', leaveArgs);
      if (error && leaveHours === 8 && leaveArgs.p_compensation === 'deduct') {
        // migration 021 未執行時，整天直接扣薪退回舊簽名送出。
        const { p_hours, p_compensation, ...legacyArgs } = leaveArgs;
        ({ error } = await supabase.rpc('submit_leave_request', legacyArgs));
      }
      if (error) throw error;
      $('leaveReason').value = '';
      $('leaveAttachment').value = '';
      $('leaveResult').textContent = '請假申請已送出，等待主管審核。';
      await loadAppData();
      renderAll();
      setStatus('請假申請已送出。', 'success');
    } catch (error) {
      $('leaveResult').textContent = error.message;
      setStatus(error.message, 'error');
    }
  });

  $('appraisalMonth').addEventListener('change', async () => {
    try {
      if (!state.demo) await loadAppData();
      renderAll();
    } catch (error) { setStatus(error.message, 'error'); }
  });

  $('payrollMonth').addEventListener('change', async () => {
    try {
      if (!state.demo) await loadAppData();
      renderAll();
    } catch (error) { setStatus(error.message, 'error'); }
  });

  $('memberSaveButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能新增或編輯員工。');
      const args = {
        p_display_name: $('memberName').value.trim(),
        p_role: $('memberRole').value,
        p_pool_type: $('memberPool').value,
        p_employment_type: $('memberEmployment').value,
        p_hire_date: $('memberHireDate').value || null,
        p_birth_date: $('memberBirthDate').value || null,
        p_phone: $('memberPhone').value.trim() || null,
        p_base_salary: $('memberBaseSalary').value === '' ? null : Number($('memberBaseSalary').value),
        p_hourly_wage: $('memberHourlyWage').value === '' ? null : Number($('memberHourlyWage').value),
      };
      if (!args.p_display_name) throw new Error('請填姓名。');
      const { error } = state.editingMemberId
        ? await supabase.rpc('update_employee', { p_employee_id: state.editingMemberId, ...args })
        : await supabase.rpc('create_employee', args);
      if (error) throw error;
      state.editingMemberId = null;
      $('memberFormTitle').textContent = '新增員工';
      $('memberSaveButton').textContent = '新增員工';
      $('memberCancelEditButton').classList.add('hidden');
      $('memberName').value = '';
      await loadAppData();
      setStatus('員工資料已儲存；新員工用 LINE 登錄後，請到下方綁定。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
  $('memberCancelEditButton').addEventListener('click', () => {
    state.editingMemberId = null;
    $('memberFormTitle').textContent = '新增員工';
    $('memberSaveButton').textContent = '新增員工';
    $('memberCancelEditButton').classList.add('hidden');
  });

  $('useCurrentLocationButton').addEventListener('click', async () => {
    try {
      const coords = await getCurrentPosition();
      $('settingLat').value = coords.latitude.toFixed(7);
      $('settingLng').value = coords.longitude.toFixed(7);
      setStatus('已填入目前位置，確認無誤後按「儲存打卡設定」。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
  $('saveSettingsButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能儲存設定。');
      const settingsArgs = {
        p_store_lat: $('settingLat').value === '' ? null : Number($('settingLat').value),
        p_store_lng: $('settingLng').value === '' ? null : Number($('settingLng').value),
        p_clock_radius_meters: Number($('settingRadius').value) || null,
        p_work_start_time: $('settingStartTime').value || null,
        p_work_end_time: $('settingEndTime').value || null,
        p_late_grace_minutes: $('settingGrace').value === '' ? null : Number($('settingGrace').value),
        p_lunch_break_minutes: $('settingLunchBreak').value === '' ? null : Number($('settingLunchBreak').value),
      };
      let { error } = await supabase.rpc('update_system_settings', settingsArgs);
      if (error) {
        // migration 021 未執行時退回舊簽名（午休分鐘不會儲存）。
        const { p_lunch_break_minutes, ...legacyArgs } = settingsArgs;
        ({ error } = await supabase.rpc('update_system_settings', legacyArgs));
      }
      if (error) throw error;
      await loadAppData();
      setStatus('打卡設定已儲存。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });

  $('adjustEmployee').addEventListener('change', renderAdjustRecords);
  $('adjustAttendanceButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能修正打卡。');
      if (!$('adjustReason').value.trim()) throw new Error('修正原因必填。');
      const toIso = (value) => (value ? new Date(value).toISOString() : null);
      const { error } = await supabase.rpc('adjust_attendance', {
        p_record_id: $('adjustRecord').value || null,
        p_employee_id: $('adjustEmployee').value,
        p_work_date: $('adjustDate').value,
        p_clock_in_at: toIso($('adjustIn').value),
        p_clock_out_at: toIso($('adjustOut').value),
        p_reason: $('adjustReason').value.trim(),
      });
      if (error) throw error;
      $('adjustReason').value = '';
      await loadAppData();
      setStatus('打卡修正已儲存，原始時間與原因已留紀錄。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });

  $('generatePayrollButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能產生薪資。');
      const { error } = await supabase.rpc('generate_payroll', {
        p_month: monthDate($('payrollMonth').value),
      });
      if (error) throw error;
      await loadAppData();
      setStatus('薪資草稿已依打卡、技能加給、年資與獎金更新；請核對調整後再鎖定。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
  $('lockPayrollButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能鎖定薪資。');
      if (!window.confirm(`確定鎖定 ${$('payrollMonth').value} 薪資？鎖定後不能再調整。`)) return;
      const { error } = await supabase.rpc('lock_payroll', {
        p_month: monthDate($('payrollMonth').value),
      });
      if (error) throw error;
      await loadAppData();
      setStatus('本月薪資已鎖定，員工可查看正式明細。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
  $('updatePayrollItemButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能調整薪資。');
      if (!$('payrollItemSelect').value) throw new Error('尚無薪資項目，請先產生草稿。');
      const num = (id) => ($(id).value === '' ? null : Number($(id).value));
      const { error } = await supabase.rpc('update_payroll_item', {
        p_item_id: $('payrollItemSelect').value,
        p_labor_insurance: num('payLabor'),
        p_health_insurance: num('payHealth'),
        p_pension_deduction: num('payPension'),
        p_other_add: num('payOtherAdd'),
        p_other_deduct: num('payOtherDeduct'),
        p_duty_allowance: num('payDuty'),
        p_note: $('payNote').value || null,
      });
      if (error) throw error;
      await loadAppData();
      setStatus('薪資調整已儲存，實領已重算。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
}


// ---------- 月目標 / 開閉店檢查表 / 今天總覽（migration 004） ----------
function goalProgress() {
  const goal = state.monthlyGoal;
  if (!goal) return null;
  return monthlyGoalProgress({
    total: goal.total, target: goal.target, triggerLine: goal.trigger_line,
  });
}

function renderMonthlyGoal() {
  const goal = state.monthlyGoal;
  const progress = goalProgress();
  if (!goal || !progress) {
    $('monthlyGoalRate').textContent = '尚未啟用';
    $('monthlyGoalLine').textContent = '本月累計 — 支／目標 740 支';
    $('monthlyGoalBar').style.width = '0%';
    $('monthlyGoalBarWrap').setAttribute('aria-valuenow', '0');
    $('monthlyGoalMilestones').innerHTML = '';
    $('monthlyGoalDetail').textContent = '執行 migration 004 後，閉店上傳雞量就會顯示達成率。';
    $('chickenDailyTable').innerHTML = '';
    return;
  }
  $('monthlyGoalRate').textContent = `達成率 ${progress.achievementRate}%`;
  $('monthlyGoalLine').textContent =
    `本月累計 ${progress.total} 支／目標 ${progress.target} 支`;
  $('monthlyGoalBar').style.width = `${progress.progressPercent}%`;
  $('monthlyGoalBarWrap').setAttribute('aria-valuenow', String(progress.progressPercent));
  $('monthlyGoalMilestones').innerHTML = progress.milestones.map((milestone) => `
    <span class="milestone ${milestone.reached ? 'reached' : ''}">
      ${milestone.reached ? '✓ ' : ''}${escapeHtml(milestone.label)} ${milestone.value} 支
    </span>`).join('');
  const parts = [];
  if (goal.latest_count != null) {
    parts.push(`最近上傳 ${escapeHtml(goal.latest_date ?? '')}：${goal.latest_count} 支（已上傳 ${goal.uploaded_days ?? 0} 天）`);
  } else {
    parts.push('本月尚未上傳雞量，閉店後請主管上傳。');
  }
  if (progress.remainingToTrigger > 0) {
    parts.push(`距獎金啟動線 ${progress.triggerLine} 支還差 ${progress.remainingToTrigger} 支`);
  } else {
    parts.push(`已過獎金啟動線，預估獎金池 ${money(progress.estimatedPool)}（未乘品質係數，月底鎖定為準）`);
  }
  if (progress.remainingToTarget > 0) parts.push(`距達標還差 ${progress.remainingToTarget} 支`);
  $('monthlyGoalDetail').textContent = parts.join('；') + '。';
  const celebration = $('monthlyGoalCelebration');
  if (progress.total >= progress.target) {
    celebration.textContent = '🎉 團隊達標！這是大家一起完成的，謝謝每一位夥伴的付出。';
    celebration.classList.remove('hidden');
  } else {
    celebration.textContent = '';
    celebration.classList.add('hidden');
  }

  if (document.activeElement?.id !== 'chickenTarget') {
    $('chickenTarget').value = goal.target ?? 740;
  }
  const daily = goal.daily ?? [];
  $('chickenDailyTable').innerHTML = daily.length ? `
    <table>
      <thead><tr><th>日期</th><th>雞量（支）</th></tr></thead>
      <tbody>${daily.map((row) => `
        <tr><td>${escapeHtml(row.work_date)}</td><td>${row.chicken_count}</td></tr>`).join('')}
      </tbody>
    </table>` : '<p class="small">本月尚無上傳紀錄。</p>';
}

function checklistSummary(kind) {
  const checklist = state.checklists[kind];
  if (!checklist) return null;
  return { checklist, progress: checklistProgress(checklist.items ?? []) };
}

function renderChecklist() {
  const kind = state.checklistKind;
  $('checklistOpeningButton').classList.toggle('active-kind', kind === 'opening');
  $('checklistClosingButton').classList.toggle('active-kind', kind === 'closing');
  const summary = checklistSummary(kind);
  if (!summary) {
    $('checklistProgressBadge').textContent = '尚未啟用';
    $('checklistNext').textContent = '執行 migration 004 後顯示今日檢查表。';
    $('checklistBar').style.width = '0%';
    $('checklistBarWrap').setAttribute('aria-valuenow', '0');
    $('checklistItems').innerHTML = '';
    $('checklistNote').textContent = '';
    return;
  }
  const { checklist, progress } = summary;
  $('checklistProgressBadge').textContent =
    `${kind === 'opening' ? '開店' : '閉店'} ${progress.handled}／${progress.total}`;
  $('checklistNext').textContent = progress.next
    ? `建議依序做：${progress.next.title}`
    : '全部完成，今天辛苦了。';
  $('checklistBar').style.width = `${progress.percent}%`;
  $('checklistBarWrap').setAttribute('aria-valuenow', String(progress.percent));
  $('checklistItems').innerHTML = (checklist.items ?? []).map((item) => `
    <div class="checklist-item status-${escapeHtml(item.status)}">
      <div class="checklist-item-main">
        <strong>${item.sort_order}. ${escapeHtml(item.title)}</strong>
        <span class="small">${item.status === 'done'
          ? `已完成${item.done_by_name ? `・${escapeHtml(item.done_by_name)}` : ''}${item.done_at ? `・${formatDateTime(item.done_at)}` : ''}`
          : item.status === 'skipped'
            ? `已略過${item.done_by_name ? `・${escapeHtml(item.done_by_name)}` : ''}`
            : '未完成'}</span>
      </div>
      <div class="row-actions">
        ${item.status !== 'done' ? `<button type="button" data-checklist-done="${item.id}">完成</button>` : ''}
        ${item.status === 'pending' ? `<button type="button" data-checklist-skip="${item.id}">略過</button>` : ''}
        ${item.status !== 'pending' ? `<button type="button" data-checklist-undo="${item.id}">復原</button>` : ''}
      </div>
    </div>`).join('');
  $('checklistNote').textContent =
    `${checklist.work_date ?? ''}・完成 ${progress.done} 項、略過 ${progress.skipped} 項、未完成 ${progress.pending} 項。`;

  const bind = (selector, status) => {
    document.querySelectorAll(selector).forEach((button) => {
      button.addEventListener('click', () =>
        toggleChecklistItem(button.dataset.checklistDone
          || button.dataset.checklistSkip || button.dataset.checklistUndo, status)
          .catch((error) => setStatus(error.message, 'error')));
    });
  };
  bind('[data-checklist-done]', 'done');
  bind('[data-checklist-skip]', 'skipped');
  bind('[data-checklist-undo]', 'pending');
}

async function toggleChecklistItem(itemId, status) {
  if (state.demo) {
    const checklist = state.checklists[state.checklistKind];
    const item = checklist?.items.find((row) => row.id === itemId);
    if (item) {
      item.status = status;
      item.done_by_name = status === 'pending' ? null : state.employee.display_name;
      item.done_at = status === 'pending' ? null : new Date().toISOString();
    }
    renderAll();
    setStatus('示範模式：檢查表已模擬更新，不會保存。', 'success');
    return;
  }
  const { data, error } = await supabase.rpc('toggle_checklist_item', {
    p_run_item_id: itemId, p_status: status,
  });
  if (error) throw error;
  state.checklists[state.checklistKind] = data;
  renderAll();
}

function renderTodayOverview() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  $('todayOverviewDate').textContent =
    `${new Date().toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'long' })}・今日營運總覽`;

  const progress = goalProgress();
  $('todayGoalRate').textContent = progress ? `${progress.achievementRate}%` : '—';
  $('todayGoalLine').textContent = progress
    ? `累計 ${progress.total}／${progress.target} 支`
    : '尚未啟用（migration 004）';

  const attendanceRows = state.attendanceSummary?.employees ?? [];
  const clocked = attendanceRows.filter((row) => row.clocked_in_today ?? row.open_today).length;
  $('todayClocked').textContent = attendanceRows.length ? `${clocked} 人` : '—';
  $('todayNotClocked').textContent = attendanceRows.length
    ? `在職 ${attendanceRows.length} 人・尚未上班打卡 ${attendanceRows.length - clocked} 人`
    : '尚無出勤彙總';

  for (const [kind, progressId, nextId] of [
    ['opening', 'todayOpeningProgress', 'todayOpeningNext'],
    ['closing', 'todayClosingProgress', 'todayClosingNext'],
  ]) {
    const summary = checklistSummary(kind);
    $(progressId).textContent = summary
      ? `${summary.progress.handled}／${summary.progress.total}` : '—';
    $(nextId).textContent = summary
      ? (summary.progress.next ? `下一項：${summary.progress.next.title}` : '全部完成')
      : '尚未啟用';
  }

  const tasks = [];
  const unbound = state.identities.filter((identity) => !identity.employee_id).length;
  if (state.employee.role === 'admin' && unbound > 0) {
    tasks.push(`有 ${unbound} 個 LINE 身分待綁定（管理分頁下方綁定）`);
  }
  const missingOut = attendanceRows.reduce(
    (sum, row) => sum + (Number(row.missing_out_count) || 0), 0);
  if (missingOut > 0) tasks.push(`本月缺下班卡 ${missingOut} 次，請在出勤總覽修正`);
  for (const [kind, label] of [['opening', '開店'], ['closing', '閉店']]) {
    const summary = checklistSummary(kind);
    if (summary && summary.progress.pending > 0) {
      tasks.push(`${label}檢查表還有 ${summary.progress.pending} 項未完成（下一項：${summary.progress.next.title}）`);
    }
  }
  if (state.dailyReports && !state.dailyReports.today_submitted) {
    tasks.push('今日業績尚未回報（管理分頁上方「每日業績回報」）');
  }
  if (state.monthlyGoal && state.monthlyGoal.today_count == null) {
    tasks.push('今日雞量尚未上傳（閉店後在下方上傳）');
  }
  if (progress && progress.remainingToTrigger > 0) {
    tasks.push(`距獎金啟動線還差 ${progress.remainingToTrigger} 支`);
  }
  $('todayTasks').innerHTML = tasks.length
    ? tasks.map((task) => `<li>${escapeHtml(task)}</li>`).join('')
    : '<li>目前沒有待處理事項。</li>';
}


function renderLoginActivity() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  const data = state.loginActivity;
  if (!data) {
    $('loginActivityStatus').textContent = '尚未啟用：執行 migration 006 後即可追蹤員工登入時間與次數。';
    $('loginActivityTable').innerHTML = '';
    $('loginEventsTable').innerHTML = '';
    $('loginEventsTable').classList.add('hidden');
    $('loginEventsToggleButton').classList.add('hidden');
    return;
  }
  const employees = data.employees ?? [];
  const todayTotal = employees.reduce((sum, row) => sum + (Number(row.today_count) || 0), 0);
  $('loginActivityStatus').textContent =
    `今日全員共登入 ${todayTotal} 次；次數以每次開啟系統並完成登入計算，5 分鐘內重複開啟不重複計。`;
  $('loginActivityTable').innerHTML = employees.length ? `
    <table>
      <thead><tr><th>員工</th><th>最後登入</th><th>今日</th><th>本月</th><th>累計</th></tr></thead>
      <tbody>${employees.map((row) => `
        <tr>
          <td>${escapeHtml(row.display_name)}${row.active === false ? '（已停用）' : ''}</td>
          <td>${row.last_login_at ? formatDateTime(row.last_login_at) : '從未登入'}</td>
          <td>${row.today_count ?? 0}</td>
          <td>${row.month_count ?? 0}</td>
          <td>${row.total_count ?? 0}</td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">尚無員工資料。</p>';
  const events = data.recent_events ?? [];
  const toggle = $('loginEventsToggleButton');
  toggle.classList.remove('hidden');
  toggle.textContent = state.loginEventsExpanded
    ? '收合最近登入事件'
    : `展開最近登入事件（最近 ${events.length} 筆）`;
  toggle.setAttribute('aria-expanded', String(state.loginEventsExpanded));
  $('loginEventsTable').classList.toggle('hidden', !state.loginEventsExpanded);
  $('loginEventsTable').innerHTML = !state.loginEventsExpanded ? '' : events.length ? `
    <table>
      <thead><tr><th>員工</th><th>登入時間</th></tr></thead>
      <tbody>${events.map((event) => `
        <tr>
          <td>${escapeHtml(event.display_name ?? '—')}</td>
          <td>${formatDateTime(event.logged_in_at)}</td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">尚無登入事件，員工登入後會出現在這裡。</p>';
}

function renderDailyReports() {
  if (!['supervisor', 'admin'].includes(state.employee?.role)) return;
  const data = state.dailyReports;
  if (!data) {
    $('dailyReportStatus').textContent = '尚未啟用：執行 migration 005 後即可回報每日業績。';
    $('dailyReportMonthSummary').textContent = '';
    $('dailyReportTable').innerHTML = '';
    return;
  }
  $('dailyReportStatus').textContent = data.today_submitted
    ? '今日業績已回報；需要修正時改完再送出一次即可覆寫。'
    : '今日業績尚未回報，打烊後請填寫送出。';
  $('dailyReportMonthSummary').textContent =
    `本月已回報 ${data.month_reported_days ?? 0} 天・營業額合計 ${money(data.month_revenue)}・支出合計 ${money(data.month_expense)}`;
  const reports = data.reports ?? [];
  $('dailyReportTable').innerHTML = reports.length ? `
    <table>
      <thead><tr><th>日期</th><th>營業額</th><th>支出</th><th>雞量</th><th>回報人</th><th>主管日誌</th><th></th></tr></thead>
      <tbody>${reports.map((report) => `
        <tr>
          <td>${escapeHtml(report.work_date)}</td>
          <td>${money(report.revenue)}</td>
          <td>${money(report.expense)}</td>
          <td>${report.chicken_count ?? '—'}</td>
          <td>${escapeHtml(report.submitted_by_name ?? '—')}</td>
          <td>${escapeHtml(report.manager_log ?? '')}</td>
          <td><button type="button" data-edit-report="${escapeHtml(report.work_date)}">編輯</button></td>
        </tr>`).join('')}</tbody>
    </table>` : '<p class="small">最近 31 天尚無回報。</p>';
  document.querySelectorAll('[data-edit-report]').forEach((button) => {
    button.addEventListener('click', () => {
      const report = reports.find((item) => item.work_date === button.dataset.editReport);
      if (!report) return;
      $('dailyReportDate').value = report.work_date;
      $('dailyReportRevenue').value = report.revenue ?? '';
      $('dailyReportExpense').value = report.expense ?? '';
      $('dailyReportChicken').value = report.chicken_count ?? '';
      $('dailyReportLog').value = report.manager_log ?? '';
      $('dailyReportCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function bindClosureEvents() {
  const changeMonth = async (offset) => {
    state.closureMonth = shiftMonthValue(state.closureMonth || taipeiMonthValue(), offset);
    $('closureCalendarMessage').textContent = '';
    await refreshClosureData();
    renderClosureCalendar();
    renderClosureSettings();
  };
  $('closurePrevMonthButton').addEventListener('click', () =>
    changeMonth(-1).catch((error) => setStatus(error.message, 'error')));
  $('closureNextMonthButton').addEventListener('click', () =>
    changeMonth(1).catch((error) => setStatus(error.message, 'error')));

  $('saveFixedClosureButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能修改固定公休日。');
      const weekday = Number($('fixedClosureWeekday').value);
      const { data, error } = await supabase.rpc('set_fixed_closure_weekday', {
        p_weekday: weekday,
      });
      if (error) throw error;
      state.storeClosures = data;
      await loadAppData();
      renderAll();
      setStatus(`固定公休日已改為每${weekdayLabel(weekday)}，員工月曆與考績估算已同步。`, 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });

  $('addStoreClosureButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能新增公休公告。');
      if (!$('extraClosureDate').value) throw new Error('請選額外公休日期。');
      const { data, error } = await supabase.rpc('add_store_closure', {
        p_closure_date: $('extraClosureDate').value,
        p_title: $('extraClosureTitle').value.trim() || '店休',
      });
      if (error) throw error;
      state.storeClosures = data;
      state.closureMonth = $('extraClosureDate').value.slice(0, 7);
      $('extraClosureTitle').value = '';
      await loadAppData();
      renderAll();
      setStatus('額外公休公告已新增，員工休假月曆已同步。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
}

function bindGoalChecklistEvents() {
  $('checklistOpeningButton').addEventListener('click', () => {
    state.checklistKind = 'opening'; renderChecklist();
  });
  $('checklistClosingButton').addEventListener('click', () => {
    state.checklistKind = 'closing'; renderChecklist();
  });
  $('checklistResetButton').addEventListener('click', async () => {
    try {
      const label = state.checklistKind === 'opening' ? '開店' : '閉店';
      if (!window.confirm(`確定重置今日${label}檢查表？完成紀錄會清除並依範本重建。`)) return;
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能重置檢查表。');
      const { data, error } = await supabase.rpc('reset_checklist', {
        p_kind: state.checklistKind,
      });
      if (error) throw error;
      state.checklists[state.checklistKind] = data;
      renderAll();
      setStatus(`今日${label}檢查表已重置。`, 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });

  $('submitDailyReportButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能回報業績。');
      if (!$('dailyReportDate').value) throw new Error('請選日期。');
      if ($('dailyReportRevenue').value === '') throw new Error('請填營業額。');
      const chicken = $('dailyReportChicken').value;
      const { data, error } = await supabase.rpc('submit_daily_report', {
        p_work_date: $('dailyReportDate').value,
        p_revenue: Number($('dailyReportRevenue').value),
        p_expense: $('dailyReportExpense').value === '' ? 0 : Number($('dailyReportExpense').value),
        p_chicken_count: chicken === '' ? null : Number(chicken),
        p_manager_log: $('dailyReportLog').value.trim() || null,
      });
      if (error) throw error;
      state.dailyReports = data;
      if (chicken !== '') {
        const { data: goal, error: goalError } = await supabase.rpc('get_monthly_goal', {
          p_month: monthDate($('bonusMonth').value),
        });
        if (!goalError) state.monthlyGoal = goal;
      }
      renderAll();
      setStatus('每日業績回報已送出。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
  $('saveChickenCountButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能上傳雞量。');
      if (!$('chickenDate').value) throw new Error('請選日期。');
      if ($('chickenDailyCount').value === '') throw new Error('請填當日雞量。');
      const { data, error } = await supabase.rpc('set_daily_chicken_count', {
        p_work_date: $('chickenDate').value,
        p_chicken_count: Number($('chickenDailyCount').value),
      });
      if (error) throw error;
      state.monthlyGoal = data;
      renderAll();
      setStatus('雞量已上傳，首頁月目標達成率已更新。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
  $('saveChickenTargetButton').addEventListener('click', async () => {
    try {
      if (state.demo) throw new Error('示範模式：接上 Supabase 後才能調整月目標。');
      const { data, error } = await supabase.rpc('update_monthly_chicken_target', {
        p_target: Number($('chickenTarget').value),
      });
      if (error) throw error;
      state.monthlyGoal = data;
      renderAll();
      setStatus('月目標已更新。', 'success');
    } catch (error) { setStatus(error.message, 'error'); }
  });
}

function bindEvents() {
  document.querySelectorAll('[data-admin-group-button]').forEach((button) => {
    button.addEventListener('click', () => {
      state.adminGroup = button.dataset.adminGroupButton;
      applyAdminGroup();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => switchTab(button.dataset.tab));
  });
  document.querySelectorAll('[data-go-tab]').forEach((button) => {
    button.addEventListener('click', () => switchTab(button.dataset.goTab));
  });
  $('goClockButton').addEventListener('click', () => switchTab('clock'));

  $('lineLoginButton').addEventListener('click', () => {
    startLineLogin().catch((error) => setStatus(`LINE 登錄失敗：${error.message}`, 'error'));
  });

  $('logoutButton').addEventListener('click', async () => {
    try {
      Object.keys(sessionStorage)
        .filter((key) => key.startsWith('sajo-login-recorded:'))
        .forEach((key) => sessionStorage.removeItem(key));
    } catch { /* 忽略 */ }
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
      const certifyParams = {
        p_employee_id: $('certEmployee').value,
        p_station_code: $('certStation').value,
        p_level: $('certLevel').value,
        p_status: $('certStatus').value,
        p_assessed_on: $('certDate').value || new Date().toISOString().slice(0, 10),
        p_effective_month: monthDate($('certEffectiveMonth').value),
        p_food_safety_passed: $('certFoodSafety').checked,
        p_gap_note: $('certGap').value || null,
        p_retest_on: null,
        p_message: $('certMessage').value.trim() || null,
      };
      let { error } = await supabase.rpc('certify_employee_station', certifyParams);
      if (error && /p_message|function/i.test(error.message ?? '')) {
        // migration 023 未執行：退回舊簽名，肯定訊息先不送。
        const { p_message: _ignored, ...legacyParams } = certifyParams;
        ({ error } = await supabase.rpc('certify_employee_station', legacyParams));
      }
      if (error) throw error;
      $('certMessage').value = '';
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


// ---------- 歸屬感與價值感（migration 023） ----------
function taipeiToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}


function renderReconciliation() {
  const wrap = $('reconciliationBody');
  if (!wrap) return;
  const r = state.reconciliation;
  if (!r) {
    wrap.innerHTML = '<p class="small">尚未啟用：執行 migration 027 後即可月結對帳。</p>';
    return;
  }
  const check = (ok, label, detail) =>
    `<li class="recon-line ${ok ? 'recon-ok' : 'recon-diff'}">${ok ? '✓' : '⚠'} ${label}：${detail}</li>`;
  const missing = r.missing_business_days ?? [];
  wrap.innerHTML = `<ul class="recon-list">
    ${check((r.chicken_diff_daily_vs_report ?? 0) === 0,
      '每日雞量 vs 業績回報',
      `每日上傳 ${r.daily_chicken_total} 支（${r.daily_chicken_days} 天）／回報 ${r.daily_report_chicken_total} 支（${r.daily_report_chicken_days} 天），差異 ${r.chicken_diff_daily_vs_report} 支`)}
    ${check(missing.length === 0, '缺漏營業日',
      missing.length ? `${missing.length} 天未上傳雞量：${missing.map(escapeHtml).join('、')}` : '無缺漏（已排除公休）')}
    ${r.bonus_status
      ? check(r.bonus_chicken_diff_vs_daily === 0, '獎金鎖定雞量',
          `鎖定 ${r.bonus_chicken_count} 支 vs 每日總和 ${r.daily_chicken_total} 支，差異 ${r.bonus_chicken_diff_vs_daily} 支；獎金池 ${money(r.bonus_gross_pool)}、已分配 ${money(r.bonus_allocated_total)}`)
      : '<li class="recon-line">○ 獎金尚未鎖定</li>'}
    ${r.payroll_status
      ? check(r.payroll_bonus_diff_vs_allocated == null || r.payroll_bonus_diff_vs_allocated === 0,
          `薪資${r.payroll_status === 'locked' ? '已鎖定' : '草稿'}`,
          `${r.payroll_item_count} 人，實發合計 ${money(r.payroll_net_total)}；薪資內獎金合計 ${money(r.payroll_bonus_total)}`
          + (r.payroll_bonus_diff_vs_allocated == null ? '（獎金未鎖定，無法核對）'
             : ` vs 獎金分配合計 ${money(r.bonus_allocated_total)}，差異 ${money(r.payroll_bonus_diff_vs_allocated)}`))
      : '<li class="recon-line">○ 薪資尚未產生草稿</li>'}
  </ul>`;
}

async function bringDailyChickenTotal() {
  if (state.demo) {
    $('chickenCount').value = state.reconciliation?.daily_chicken_total ?? state.monthlyGoal?.total ?? 0;
    renderBonus();
    setStatus('示範模式：已帶入每日上傳總和，仍可手動修改。', 'success');
    return;
  }
  const { data, error } = await supabase.rpc('get_month_reconciliation', {
    p_month: monthDate($('bonusMonth').value),
  });
  if (error) throw error;
  state.reconciliation = data;
  $('chickenCount').value = data.daily_chicken_total;
  renderBonus();
  renderReconciliation();
  setStatus(`已帶入 ${$('bonusMonth').value} 每日上傳總和 ${data.daily_chicken_total} 支，仍可手動修改。`, 'success');
}

function renderBelonging() {
  renderCelebrations();
  renderGrowth();
  renderGratitude();
  renderTeamCoverage();
}

function renderCelebrations() {
  const today = state.celebrations?.today ?? [];
  const card = $('celebrationCard');
  card.classList.toggle('hidden', today.length === 0);
  $('celebrationList').innerHTML = today.map((item) => {
    const text = item.type === 'birthday'
      ? (item.is_me ? '🎂 生日快樂！謝謝你成為砂舟的一份子。'
        : `🎂 今天是 ${escapeHtml(item.display_name)} 的生日，一起祝他生日快樂！`)
      : (item.is_me ? `🎉 到職 ${item.years} 週年，謝謝你一路同行。`
        : `🎉 ${escapeHtml(item.display_name)} 到職 ${item.years} 週年，謝謝他的付出！`);
    return `<p class="celebration-line">${text}</p>`;
  }).join('');
}

function renderGrowth() {
  const formal = summarizeLevels(state.formalLevels);
  const progress = stageProgress(state.formalLevels);
  const hireDate = state.growth?.hire_date ?? state.employee?.hire_date ?? null;
  const days = state.growth?.tenure_days ?? tenureDays(hireDate, taipeiToday());
  $('growthStageBadge').textContent = formal.stage;
  const nextText = progress.isTopStage
    ? '已達儲備幹部，往店長之路邁進'
    : `距${progress.nextStage}還差 ${progress.pointsToNext} 分`
      + (progress.nextStage === '儲備幹部' && progress.criticalNeeded > 0
        ? `，並需再 ${progress.criticalNeeded} 個關鍵站達 L1` : '');
  $('growthLine').textContent =
    `${days == null ? '到職日待補' : `在砂舟第 ${days + 1} 天`}・已認證 ${formal.independentStations} 站`
    + `（可教學 ${formal.teachingStations} 站）・正式積分 ${formal.totalPoints} 分・${nextText}`;
  const myRecerts = (state.recertAlerts ?? []).filter((item) => item.is_me);
  $('growthRecert').innerHTML = myRecerts.length
    ? `<p class="recert-line">⏰ 認證到期提醒：${myRecerts.map((item) =>
        `${escapeHtml(item.station_name)} ${levelName(item.level)} ${item.overdue ? `已過期 ${Math.abs(item.days_remaining)} 天` : `${item.days_remaining} 天後到期`}`).join('、')}。過期不會自動扣加給，請找主管安排複核；暫停需主管核定。</p>`
    : '';
  const recognitions = state.growth?.recognitions ?? [];
  $('growthRecognitions').innerHTML = recognitions.length
    ? `<h3>主管的肯定</h3>${recognitions.map((item) => `
      <p class="recognition-line">💛 ${escapeHtml(item.message)}
        <span class="small">— ${escapeHtml(item.from_name ?? '主管')}｜${formatDateTime(item.created_at)}</span></p>`).join('')}`
    : '';
  const certifications = state.growth?.recent_certifications ?? [];
  $('growthCertifications').innerHTML = certifications.length
    ? `<h3>最近認證</h3><ul class="growth-cert-list">${certifications.map((item) =>
      `<li>✓ ${escapeHtml(item.station_name)} ${escapeHtml(levelName(item.level))}（${escapeHtml(item.assessed_on)}）</li>`).join('')}</ul>`
    : '<p class="small">完成第一次站位認證後，里程碑會出現在這裡。</p>';
}

function renderGratitude() {
  const isSupervisor = ['supervisor', 'admin'].includes(state.employee?.role);
  const newHires = state.celebrations?.new_hires ?? [];
  $('gratitudeWelcome').innerHTML = newHires.map((item) =>
    `<p class="welcome-new-line">👋 歡迎 ${escapeHtml(item.display_name)} 加入砂舟（到職第 ${item.days + 1} 天），大家多多照顧新夥伴！</p>`).join('');
  const messages = state.gratitude?.messages ?? [];
  $('gratitudeList').innerHTML = messages.length ? messages.map((item) => `
    <article class="gratitude-item">
      <p><strong>${escapeHtml(item.from_name)}</strong> 謝謝 <strong>${escapeHtml(item.to_name ?? '全團隊')}</strong>
      ${item.value_tag ? `<span class="badge neutral">${escapeHtml(item.value_tag)}</span>` : ''}</p>
      <p>${escapeHtml(item.message)}</p>
      <p class="small">${formatDateTime(item.created_at)}
      ${(item.mine || isSupervisor) ? `<button type="button" class="ghost-button gratitude-delete" data-delete-gratitude="${item.id}">刪除</button>` : ''}</p>
    </article>`).join('')
    : '<p class="small">還沒有感謝訊息，成為第一個說謝謝的人吧。</p>';
  document.querySelectorAll('[data-delete-gratitude]').forEach((button) => {
    button.addEventListener('click', () =>
      deleteGratitude(button.dataset.deleteGratitude)
        .catch((error) => setStatus(error.message, 'error')));
  });
  const colleagues = state.gratitude?.colleagues
    ?? (state.demo ? demoEmployees.filter((e) => e.id !== state.employee.id) : []);
  const select = $('gratitudeTo');
  const current = select.value;
  select.innerHTML = '<option value="">全團隊</option>' + colleagues.map((item) =>
    `<option value="${item.id}">${escapeHtml(item.display_name)}</option>`).join('');
  if ([...select.options].some((option) => option.value === current)) select.value = current;
}

async function postGratitude() {
  const message = $('gratitudeMessage').value.trim();
  if (!message) throw new Error('請先寫下想說的話。');
  const toId = $('gratitudeTo').value || null;
  const tag = $('gratitudeTag').value || null;
  if (state.demo) {
    const to = demoEmployees.find((e) => e.id === toId);
    state.gratitude.messages.unshift({
      id: `demo-gratitude-${Date.now()}`, from_employee_id: state.employee.id,
      from_name: state.employee.display_name, to_employee_id: toId,
      to_name: to?.display_name ?? null, message, value_tag: tag,
      created_at: new Date().toISOString(), mine: true,
    });
    $('gratitudeMessage').value = '';
    renderGratitude();
    $('gratitudeResult').textContent = '示範模式：感謝已模擬送出。';
    return;
  }
  const { data, error } = await supabase.rpc('post_gratitude', {
    p_to_employee_id: toId, p_message: message, p_value_tag: tag,
  });
  if (error) throw error;
  state.gratitude = data;
  $('gratitudeMessage').value = '';
  renderGratitude();
  $('gratitudeResult').textContent = '感謝已送出，夥伴們都看得到。';
}

async function deleteGratitude(id) {
  if (state.demo) {
    state.gratitude.messages = state.gratitude.messages.filter((item) => item.id !== id);
    renderGratitude();
    setStatus('示範模式：感謝訊息已模擬刪除。', 'success');
    return;
  }
  const { data, error } = await supabase.rpc('delete_gratitude', { p_id: id });
  if (error) throw error;
  state.gratitude = data;
  renderGratitude();
  setStatus('感謝訊息已刪除。', 'success');
}

function renderTeamCoverage() {
  const wrap = $('teamCoverage');
  if (!state.teamCoverage) { wrap.innerHTML = ''; return; }
  const summary = coverageSummary(state.teamCoverage.stations ?? []);
  wrap.innerHTML = `
    <h3>團隊站位覆蓋（${summary.coveredStations}／8 站已有備援）</h3>
    <div class="coverage-grid">${summary.stations.map((item) => `
      <span class="coverage-chip ${item.needsBackup ? 'needs-backup' : 'covered'}">
        ${escapeHtml(item.stationName)} ${item.coveredCount} 人${item.needsBackup ? '・待補備援' : ''}
      </span>`).join('')}</div>
    ${summary.backupGaps.length
      ? `<p class="small">團隊待補備援：${summary.backupGaps.map(escapeHtml).join('、')}——一起把每一站都補到至少三個人能獨立作業。</p>`
      : '<p class="small">每一站都有備援，休假也能安心交給夥伴。</p>'}`;
}

function bindBelongingEvents() {
  $('postGratitudeButton').addEventListener('click', () =>
    postGratitude().catch((error) => setStatus(error.message, 'error')));
  $('bringDailyChickenButton').addEventListener('click', () =>
    bringDailyChickenTotal().catch((error) => setStatus(error.message, 'error')));
}

async function init() {
  $('bonusMonth').value = currentMonthValue();
  $('payrollMonth').value = currentMonthValue();
  $('adjustDate').value = new Date().toISOString().slice(0, 10);
  $('chickenDate').value = new Date().toISOString().slice(0, 10);
  $('dailyReportDate').value = new Date().toISOString().slice(0, 10);
  $('certDate').value = new Date().toISOString().slice(0, 10);
  $('certEffectiveMonth').value = currentMonthValue(1);
  state.closureMonth = taipeiMonthValue();
  bindEvents();
  bindExpansionEvents();
  bindClosureEvents();
  bindGoalChecklistEvents();
  bindContentAdminEvents();
  bindBelongingEvents();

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
    supabase.auth.onAuthStateChange((event, session) => {
      // init 已用 getSession 處理過目前 session，訂閱後立刻送來的
      // INITIAL_SESSION 是同一份，不重跑（避免全量重載與跳回首頁，
      // 也保留 LINE callback 失敗時已顯示的錯誤訊息）。
      if (event === 'INITIAL_SESSION') return;
      // TOKEN_REFRESHED / USER_UPDATED：同使用者已綁定時 handleSession
      // 會直接略過；未綁定或換使用者才完整處理（例如剛完成綁定）。
      // SIGNED_OUT 走 handleSession(null) 回登入畫面；
      // SIGNED_IN（真的重新登入）完整載入並回首頁。
      handleSession(session).catch((authError) => setStatus(authError.message, 'error'));
    });
  } catch (error) {
    showOnly('login');
    setStatus(`登錄狀態讀取失敗：${error.message}`, 'error');
  }
}

init();
