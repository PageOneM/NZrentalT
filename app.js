'use strict';

const STORAGE_KEY = 'nzRentalTaxTracker.v1';

const CATEGORIES = {
  rent: { label: '租金收入', type: 'income', badge: 'badge-income' },
  rates: { label: '地税', type: 'expense', badge: 'badge-expense' },
  insurance: { label: '房屋保险', type: 'expense', badge: 'badge-expense' },
  repairs: { label: '维修与维护', type: 'expense', badge: 'badge-expense' },
  loan_repayment: { label: '贷款利息（纯利息）', type: 'loan', badge: 'badge-nondeductible' },
  other_deductible: { label: '其他可抵扣支出', type: 'expense', badge: 'badge-expense' },
  non_deductible: { label: '不可抵扣支出（如本金）', type: 'nondeductible', badge: 'badge-nondeductible' }
};

const CATEGORY_ALIASES = {
  rent: ['rent', 'rental', '租金', '出租', 'income'],
  rates: ['rates', 'council', '地税', 'city council'],
  insurance: ['insurance', '保险'],
  repairs: ['repair', 'repairs', 'maintenance', '维修', '维护', 'handyman'],
  loan_repayment: ['loan', 'mortgage', 'interest', '利息', '贷款', '还款'],
  other_deductible: ['expense', 'deductible', '支出', '费用'],
  non_deductible: ['principal', 'capital', '本金', '装修', 'improvement']
};

let state = loadState();
let pendingImport = null;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function loadState() {
  const fallback = defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizeState(parsed, fallback);
    }
  } catch (err) {
    console.warn('无法读取本地数据，使用默认状态', err);
  }
  return fallback;
}

function normalizeState(parsed, fallback) {
  const state = fallback;
  state.settings = Object.assign({}, fallback.settings, parsed.settings || {});
  state.properties = Array.isArray(parsed.properties) ? parsed.properties : fallback.properties;
  state.entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  state.selectedFy = typeof parsed.selectedFy === 'number' ? parsed.selectedFy : fallback.selectedFy;
  if (!state.properties.length) {
    state.properties.push(defaultProperty('Te Atatu Peninsula Property'));
  }
  return state;
}

function defaultState() {
  const now = new Date();
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    version: 1,
    properties: [defaultProperty('Te Atatu Peninsula Property')],
    entries: [],
    settings: { marginalTaxRate: 30, ringFence: true, defaultDeductiblePct: 47.06 },
    selectedFy: startYear
  };
}

function defaultProperty(name) {
  return { id: createId('prop'), name: name || 'Te Atatu Peninsula Property' };
}

function createId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function parseDateToISO(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return isValidDate(raw) ? raw : '';
  }
  const parts = raw.match(/^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})$/);
  if (!parts) return '';
  let a = parseInt(parts[1], 10);
  let b = parseInt(parts[2], 10);
  let c = parseInt(parts[3], 10);
  if (a >= 1000) {
    const iso = `${a}-${pad2(b)}-${pad2(c)}`;
    return isValidDate(iso) ? iso : '';
  }
  let day;
  let month;
  if (a > 12) {
    day = a;
    month = b;
  } else if (b > 12) {
    day = b;
    month = a;
  } else {
    day = a;
    month = b;
  }
  const year = c < 100 ? 2000 + c : c;
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return isValidDate(iso) ? iso : '';
}

function isValidDate(iso) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function fyStartYear(dateIso) {
  const parts = String(dateIso || '').split('-').map(Number);
  if (parts.length !== 3) return state.selectedFy;
  return parts[1] >= 4 ? parts[0] : parts[0] - 1;
}

function fyLabel(startYear) {
  return `${startYear}/${String(startYear + 1).slice(2)} 财年`;
}

function fyRangeLabel(startYear) {
  return `${startYear}-04-01 至 ${startYear + 1}-03-31`;
}

function currentFyStartYear() {
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

function parseAmount(value) {
  let str = String(value ?? '')
    .replace(/[$,€\s]/g, '')
    .trim();
  if (/^\(.*\)$/.test(str)) {
    str = '-' + str.slice(1, -1);
  }
  const num = parseFloat(str);
  return Number.isFinite(num) ? num : 0;
}

function formatMoney(value) {
  const num = Number(value) || 0;
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num).toLocaleString('en-NZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${sign}$${abs}`;
}

function formatDate(iso) {
  const parts = String(iso || '').split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : '';
}

function entryAmount(entry) {
  return Number(entry.amount) || 0;
}

function entryInterest(entry) {
  return entry.category === 'loan_repayment' ? (Number(entry.interestAmount) || 0) : 0;
}

function entryWeeks(entry) {
  return Math.max(1, Math.round(Number(entry.weeks) || 1));
}

function entryWeeklyRent(entry) {
  return Number(entry.weeklyRent) || 0;
}

function entryDeductiblePct(entry) {
  if (entry.category === 'rent') return 100;
  if (entry.category === 'non_deductible') return 0;
  const pct = Number(entry.deductiblePct);
  return Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : (Number(state.settings.defaultDeductiblePct) || 47.06);
}

function entryDeductible(entry) {
  const amount = entryAmount(entry);
  if (entry.category === 'rent') return amount;
  if (entry.category === 'loan_repayment') {
    const pct = Number(entry.interestDeductiblePct) || 100;
    return (entryInterest(entry) * pct * entryDeductiblePct(entry)) / 10000;
  }
  if (entry.category === 'non_deductible') return 0;
  return (amount * entryDeductiblePct(entry)) / 100;
}

function rentWeeksHint(entry) {
  const weeks = entryWeeks(entry);
  const weekly = entryWeeklyRent(entry);
  if (entry.category !== 'rent' || weekly <= 0) return '';
  return ` · ${weeks} 周 × ${formatMoney(weekly)}`;
}

function entriesForFy(fy) {
  return state.entries.filter((entry) => fyStartYear(entry.date) === fy);
}

function summarizeFy(fy) {
  const sums = {
    income: 0,
    rates: 0,
    insurance: 0,
    repairs: 0,
    loanTotal: 0,
    loanInterest: 0,
    loanInterestRaw: 0,
    otherDeductible: 0,
    nonDeductible: 0
  };
  for (const entry of entriesForFy(fy)) {
    const amount = entryAmount(entry);
    const category = entry.category;
    if (category === 'rent') sums.income += amount;
    else if (category === 'rates') sums.rates += entryDeductible(entry);
    else if (category === 'insurance') sums.insurance += entryDeductible(entry);
    else if (category === 'repairs') sums.repairs += entryDeductible(entry);
    else if (category === 'loan_repayment') {
      sums.loanTotal += amount;
      sums.loanInterestRaw += entryInterest(entry);
      sums.loanInterest += entryDeductible(entry);
    } else if (category === 'other_deductible') sums.otherDeductible += entryDeductible(entry);
    else if (category === 'non_deductible') sums.nonDeductible += amount;
  }
  sums.deductibleTotal = sums.rates + sums.insurance + sums.repairs + sums.loanInterest + sums.otherDeductible;
  sums.net = sums.income - sums.deductibleTotal;
  sums.loanPrincipal = Math.max(0, sums.loanTotal - sums.loanInterestRaw);
  return sums;
}

function allFyYears() {
  const years = new Set(state.entries.map((entry) => fyStartYear(entry.date)));
  years.add(currentFyStartYear());
  years.add(state.selectedFy);
  return Array.from(years).sort((a, b) => a - b);
}

function ringFenceFlow() {
  const years = allFyYears();
  let carry = 0;
  const results = {};
  for (const year of years) {
    const sums = summarizeFy(year);
    const net = sums.net;
    const brought = carry;
    let used = 0;
    let taxable = 0;
    if (state.settings.ringFence) {
      if (net > 0) {
        used = Math.min(carry, net);
        taxable = net - used;
        carry -= used;
      } else {
        taxable = 0;
        carry += Math.abs(net);
      }
    } else {
      taxable = Math.max(0, net);
      carry = 0;
    }
    results[year] = { brought, used, taxable, endingCarry: carry, net };
  }
  return results;
}

function render() {
  renderFyHeader();
  renderSummary();
  renderBreakdown();
  renderChart();
  renderEntries();
  renderAllEntries();
  renderProperties();
  fillCategoryOptions();
  fillPropertyOptions();
  $('marginalRate').value = Number(state.settings.marginalTaxRate) || 0;
  $('defaultDeductiblePct').value = Number(state.settings.defaultDeductiblePct) || 47.06;
  $('ringFenceToggle').checked = state.settings.ringFence !== false;
}

function renderFyHeader() {
  const fy = state.selectedFy;
  $('fyLabel').textContent = fyLabel(fy);
  $('fyRange').textContent = fyRangeLabel(fy);
}

function renderSummary() {
  const fy = state.selectedFy;
  const sums = summarizeFy(fy);
  const flow = ringFenceFlow();
  const current = flow[fy] || { brought: 0, used: 0, taxable: 0, endingCarry: 0, net: sums.net };

  setMoney('sumIncome', sums.income, false);
  setMoney('sumDeductible', sums.deductibleTotal, false);
  setMoney('sumNet', sums.net, true);
  setMoney('sumCarried', current.brought, false);
  setMoney('sumTaxable', current.taxable, false);
  const rate = Number(state.settings.marginalTaxRate) || 0;
  setMoney('sumTax', (current.taxable * rate) / 100, false);
}

function setMoney(id, value, signed) {
  const el = $(id);
  const num = Number(value) || 0;
  el.textContent = formatMoney(signed ? num : Math.abs(num));
  el.classList.remove('positive', 'negative');
  if (signed && num > 0) el.classList.add('positive');
  if (signed && num < 0) el.classList.add('negative');
}

function renderBreakdown() {
  const sums = summarizeFy(state.selectedFy);
  const items = [
    { label: '租金收入', value: sums.income, cls: 'income' },
    { label: '地税（分摊折算后）', value: sums.rates, cls: 'rates' },
    { label: '房屋保险（分摊折算后）', value: sums.insurance, cls: 'rates' },
    { label: '维修与维护（分摊折算后）', value: sums.repairs, cls: 'rates' },
    { label: '贷款利息（分摊折算后）', value: sums.loanInterest, cls: 'loan' },
    { label: '其他可抵扣支出（分摊折算后）', value: sums.otherDeductible, cls: 'other' },
    { label: '贷款本金（不可抵扣）', value: sums.loanPrincipal, cls: 'loan' },
    { label: '其他不可抵扣支出', value: sums.nonDeductible, cls: 'other' }
  ];
  $('breakdownGrid').innerHTML = items.map((item) => `
    <div class="breakdown-item ${item.cls}">
      <span>${escapeHtml(item.label)}</span>
      <strong>${formatMoney(item.value)}</strong>
    </div>
  `).join('');
}

function renderChart() {
  const fy = state.selectedFy;
  const container = $('monthlyChart');
  const monthKeys = [];
  const monthLabels = ['4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月', '1月', '2月', '3月'];
  for (let i = 0; i < 12; i += 1) {
    const month = 4 + i;
    const year = month <= 12 ? fy : fy + 1;
    monthKeys.push(`${year}-${pad2(month <= 12 ? month : month - 12)}`);
  }
  const totals = monthKeys.map((key) => ({ income: 0, expense: 0 }));
  for (const entry of entriesForFy(fy)) {
    const key = String(entry.date).slice(0, 7);
    const idx = monthKeys.indexOf(key);
    if (idx < 0) continue;
    if (entry.category === 'rent') totals[idx].income += entryAmount(entry);
    else totals[idx].expense += entryDeductible(entry);
  }
  const max = Math.max(1, ...totals.flatMap((item) => [item.income, item.expense]));
  container.innerHTML = monthKeys.map((key, idx) => {
    const incomeHeight = Math.max(0, (totals[idx].income / max) * 100);
    const expenseHeight = Math.max(0, (totals[idx].expense / max) * 100);
    return `
      <div class="month-col">
        <span class="month-label">${monthLabels[idx]}</span>
        <div class="bar-area">
          <div class="bar income" title="收入 ${formatMoney(totals[idx].income)}" style="height:${incomeHeight.toFixed(1)}%"></div>
          <div class="bar expense" title="支出 ${formatMoney(totals[idx].expense)}" style="height:${expenseHeight.toFixed(1)}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

function entryRowHtml(entry, extraCell = '') {
  const category = CATEGORIES[entry.category] || CATEGORIES.other_deductible;
  const property = state.properties.find((item) => item.id === entry.propertyId);
  const description = [entry.description, entry.payee].filter(Boolean).join(' · ') + rentWeeksHint(entry);
  return `
    <tr>${extraCell}
      <td>${escapeHtml(formatDate(entry.date))}</td>
      <td>${escapeHtml(property ? property.name : '未命名物业')}</td>
      <td><span class="category-badge ${category.badge}">${escapeHtml(category.label)}</span></td>
      <td>${escapeHtml(description || '-')}</td>
      <td class="num">${formatMoney(entryAmount(entry))}</td>
      <td class="num">${formatMoney(entryDeductible(entry))}</td>
      <td class="num">${entryDeductiblePct(entry)}%</td>
      <td>
        <div class="row-actions">
          <button class="icon-btn" type="button" title="编辑修改" data-edit="${entry.id}">改</button>
          <button class="icon-btn" type="button" title="删除记录" data-delete="${entry.id}">删</button>
        </div>
      </td>
    </tr>
  `;
}

function renderEntries() {
  const entries = entriesForFy(state.selectedFy).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const body = $('entriesBody');
  $('entryCount').textContent = entries.length ? `${entries.length} 条记录` : '';
  body.innerHTML = entries.length
    ? entries.map(entryRowHtml).join('')
    : '<tr class="empty-row"><td colspan="8">本财年还没有记录，可在左侧新增或导入文件[cite: 1, 3]。</td></tr>';
}

function renderAllEntries() {
  const entries = state.entries.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const body = $('allEntriesBody');
  $('allEntryCount').textContent = entries.length ? `${entries.length} 条记录` : '';
  body.innerHTML = entries.length
    ? entries.map((entry) => entryRowHtml(entry, `<td>${escapeHtml(fyLabel(fyStartYear(entry.date)))}</td>`)).join('')
    : '<tr class="empty-row"><td colspan="9">还没有任何记录，可在左侧新增或导入文件[cite: 1, 3]。</td></tr>';
}

function fillCategoryOptions() {
  const select = $('entryCategory');
  const current = select.value;
  select.innerHTML = Object.entries(CATEGORIES).map(([key, cat]) => `
    <option value="${key}" ${key === current ? 'selected' : ''}>${escapeHtml(cat.label)}</option>
  `).join('');
}

function fillPropertyOptions() {
  const select = $('entryProperty');
  const current = select.value || state.properties[0]?.id;
  select.innerHTML = state.properties.map((property) => `
    <option value="${property.id}" ${property.id === current ? 'selected' : ''}>${escapeHtml(property.name)}</option>
  `).join('');
  if (!select.value && state.properties[0]) select.value = state.properties[0].id;
}

function renderProperties() {
  const list = $('propertyList');
  if (!state.properties.length) {
    list.innerHTML = '<p class="hint">还没有物业，请添加。</p>';
    return;
  }
  list.innerHTML = state.properties.map((property) => `
    <div class="property-row">
      <span title="${escapeHtml(property.name)}">${escapeHtml(property.name)}</span>
      <button class="icon-btn" type="button" title="删除物业" data-delete-property="${property.id}">删</button>
    </div>
  `).join('');
}

function updateFormLabels() {
  const category = $('entryCategory').value;
  const loanVisible = category === 'loan_repayment';
  $('loanFields').classList.toggle('hidden', !loanVisible);
  $('rentWeeksFields').classList.toggle('hidden', category !== 'rent');
  const pctVisible = category !== 'rent' && category !== 'non_deductible';
  $('pctFields').classList.toggle('hidden', !pctVisible);
  if (category === 'rent') $('amountLabel').textContent = '总租金收入（NZD）';
  else if (category === 'loan_repayment') $('amountLabel').textContent = '贷款还款总额（NZD）';
  else $('amountLabel').textContent = '费用原始总额（NZD）';
}

function resetForm() {
  $('entryForm').reset();
  $('editId').value = '';
  $('formStateLabel').textContent = '新记录';
  $('cancelEdit').hidden = true;
  $('entryDate').value = new Date().toISOString().slice(0, 10);
  $('entryInterestPct').value = 100;
  $('entryWeeks').value = 52;
  $('entryWeeklyRent').value = '550';
  $('entryAmount').value = '28600';
  $('entryDeductiblePct').value = Number(state.settings.defaultDeductiblePct) || 47.06;
  fillPropertyOptions();
  updateFormLabels();
}

function editEntry(id) {
  const entry = state.entries.find((item) => item.id === id);
  if (!entry) return;
  $('editId').value = entry.id;
  $('entryDate').value = entry.date;
  $('entryProperty').value = entry.propertyId;
  $('entryCategory').value = entry.category;
  $('entryAmount').value = entry.amount;
  $('entryInterest').value = entryInterest(entry);
  $('entryInterestPct').value = entry.interestDeductiblePct || 100;
  $('entryWeeks').value = entryWeeks(entry);
  $('entryWeeklyRent').value = entryWeeklyRent(entry) || '';
  $('entryDeductiblePct').value = entryDeductiblePct(entry);
  $('entryPayee').value = entry.payee || '';
  $('entryDescription').value = entry.description || '';
  $('formStateLabel').textContent = '编辑记录';
  $('cancelEdit').hidden = false;
  updateFormLabels();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function saveEntry(event) {
  event.preventDefault();
  const date = parseDateToISO($('entryDate').value);
  if (!date) {
    showToast('日期格式无效，请使用 YYYY-MM-DD。');
    return;
  }
  const category = $('entryCategory').value;
  const weeklyRent = category === 'rent' ? Math.abs(parseAmount($('entryWeeklyRent').value)) : 0;
  const weeks = category === 'rent' ? Math.max(1, Math.round(Number($('entryWeeks').value) || 1)) : 1;
  let amount = weeklyRent > 0 ? weeks * weeklyRent : Math.abs(parseAmount($('entryAmount').value));
  if (amount < 0) amount = Math.abs(amount);
  if (!amount && category !== 'non_deductible') {
    showToast('请输入大于 0 的金额。');
    return;
  }
  let interestAmount = 0;
  let interestDeductiblePct = 100;
  if (category === 'loan_repayment') {
    interestAmount = Math.min(amount, Math.abs(parseAmount($('entryInterest').value)));
    interestDeductiblePct = Math.min(100, Math.max(0, Number($('entryInterestPct').value) || 100));
  }
  const editId = $('editId').value;
  const record = {
    id: editId || createId('entry'),
    date,
    propertyId: $('entryProperty').value || state.properties[0]?.id,
    category,
    amount,
    weeks: category === 'rent' ? weeks : 1,
    weeklyRent: category === 'rent' ? weeklyRent : 0,
    deductiblePct: entryDeductiblePct({ category, deductiblePct: Number($('entryDeductiblePct').value) || Number(state.settings.defaultDeductiblePct) || 47.06 }),
    interestAmount,
    interestDeductiblePct,
    payee: $('entryPayee').value.trim(),
    description: $('entryDescription').value.trim(),
    updatedAt: new Date().toISOString()
  };
  if (editId) {
    const idx = state.entries.findIndex((item) => item.id === editId);
    if (idx >= 0) state.entries[idx] = record;
  } else {
    state.entries.push(record);
  }
  saveState();
  resetForm();
  render();
  showToast(editId ? '记录已更新。' : '记录已保存。');
}

function deleteEntry(id) {
  if (!confirm('确定删除这条记录？')) return;
  state.entries = state.entries.filter((item) => item.id !== id);
  saveState();
  render();
  showToast('记录已删除。');
}

function addProperty() {
  const input = $('propertyName');
  const name = input.value.trim();
  if (!name) {
    showToast('请输入物业名称或地址。');
    return;
  }
  if (state.properties.some((property) => property.name.toLowerCase() === name.toLowerCase())) {
    showToast('该物业已存在。');
    return;
  }
  const property = defaultProperty(name);
  state.properties.push(property);
  input.value = '';
  saveState();
  render();
  showToast('物业已添加。');
}

function deleteProperty(id) {
  if (state.properties.length <= 1) {
    showToast('至少保留一个物业。');
    return;
  }
  const used = state.entries.some((entry) => entry.propertyId === id);
  if (used) {
    showToast('该物业已有记录，不能删除。');
    return;
  }
  if (!confirm('确定删除这个物业？')) return;
  state.properties = state.properties.filter((property) => property.id !== id);
  saveState();
  render();
  showToast('物业已删除。');
}

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

function downloadBlob(content, filename, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function exportCsv() {
  const header = ['date', 'property', 'category', 'amount', 'weeks', 'weekly_rent', 'deductible_pct', 'interest_amount', 'interest_deductible_pct', 'payee', 'description'];
  const rows = state.entries.map((entry) => {
    const property = state.properties.find((item) => item.id === entry.propertyId);
    return [
      entry.date,
      property ? property.name : '',
      entry.category,
      entryAmount(entry),
      entry.category === 'rent' ? entryWeeks(entry) : '',
      entry.category === 'rent' ? (entryWeeklyRent(entry) || '') : '',
      entryDeductiblePct(entry),
      entry.category === 'loan_repayment' ? entryInterest(entry) : '',
      entry.category === 'loan_repayment' ? (entry.interestDeductiblePct || 100) : '',
      entry.payee || '',
      entry.description || ''
    ];
  });
  const csv = '\ufeff' + [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  downloadBlob(csv, `rental-records-${state.selectedFy}.csv`, 'text/csv;charset=utf-8');
  showToast('CSV 已导出。');
}

function backupJson() {
  const payload = JSON.stringify(state, null, 2);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(payload, `rental-tax-backup-${stamp}.json`, 'application/json;charset=utf-8');
  showToast('JSON 备份已下载。');
}

function exportReport() {
  const fy = state.selectedFy;
  const sums = summarizeFy(fy);
  const flow = ringFenceFlow()[fy] || {};
  const rows = [
    ['报告', `新西兰租金税务报表 ${fyLabel(fy)}`],
    ['财年范围', fyRangeLabel(fy)],
    [],
    ['租金收入', sums.income.toFixed(2)],
    ['地税（分摊折算后）', sums.rates.toFixed(2)],
    ['房屋保险（分摊折算后）', sums.insurance.toFixed(2)],
    ['维修与维护（分摊折算后）', sums.repairs.toFixed(2)],
    ['贷款利息（分摊折算后）', sums.loanInterest.toFixed(2)],
    ['其他可抵扣支出（分摊折算后）', sums.otherDeductible.toFixed(2)],
    ['可抵扣支出合计', sums.deductibleTotal.toFixed(2)],
    ['当年利润 / 亏损', sums.net.toFixed(2)],
    ['年初结转亏损', (flow.brought || 0).toFixed(2)],
    ['本期使用结转亏损', (flow.used || 0).toFixed(2)],
    ['应税租金收入', (flow.taxable || 0).toFixed(2)],
    ['预估税款（边际税率 ' + (Number(state.settings.marginalTaxRate) || 0) + '%）', (((flow.taxable || 0) * (Number(state.settings.marginalTaxRate) || 0)) / 100).toFixed(2)],
    [],
    ['日期', '物业', '类别', '说明/收款方', '原始金额', '周数', '周租金', '抵扣比例', '折算可抵扣金额']
  ];
  for (const entry of entriesForFy(fy).sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    const property = state.properties.find((item) => item.id === entry.propertyId);
    const category = CATEGORIES[entry.category]?.label || entry.category;
    rows.push([
      entry.date,
      property ? property.name : '',
      category,
      [entry.description, entry.payee].filter(Boolean).join(' · '),
      entryAmount(entry).toFixed(2),
      entry.category === 'rent' ? entryWeeks(entry) : '',
      entry.category === 'rent' ? (entryWeeklyRent(entry) || 0).toFixed(2) : '',
      entryDeductiblePct(entry) + '%',
      entryDeductible(entry).toFixed(2)
    ]);
  }
  const csv = '\ufeff' + rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  downloadBlob(csv, `rental-report-${fy}.csv`, 'text/csv;charset=utf-8');
  showToast('本财年报表已导出。');
}

function parseCsvText(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\r') {
      // skip CR
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ''));
}

function normalizeHeader(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
}

function detectColumn(headers, keywords) {
  const normalized = headers.map(normalizeHeader);
  for (let i = 0; i < normalized.length; i += 1) {
    if (keywords.some((keyword) => normalized[i].includes(keyword))) return i;
  }
  return -1;
}

function fillMappingSelect(select, headers, value, includeEmpty, emptyLabel) {
  select.innerHTML = '';
  if (includeEmpty) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = emptyLabel || '不映射';
    select.appendChild(option);
  }
  headers.forEach((header, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `${header || '(空列名)'} (${index + 1})`;
    if (index === value) option.selected = true;
    select.appendChild(option);
  });
}

function handleImportedFile(file) {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'json') {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.entries)) throw new Error('缺少 entries');
        if (!confirm('JSON 备份导入将按 ID 合并现有记录。确定继续？')) return;
        mergeBackup(parsed);
      } catch (err) {
        showImportMessage('error', 'JSON 解析失败：' + err.message);
      }
    };
    reader.readAsText(file);
    return;
  }
  if (['xlsx', 'xls'].includes(ext)) {
    showImportMessage('error', '请先用同目录的 import_helper.py 把 Excel 转换成 CSV 后再导入[cite: 2]。');
    return;
  }
  if (!['csv', 'tsv', 'txt'].includes(ext)) {
    showImportMessage('error', '暂不支持该文件类型。');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    let text = String(reader.result || '');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (ext === 'tsv') text = text.replace(/\t/g, ',');
    const rows = parseCsvText(text);
    if (rows.length < 2) {
      showImportMessage('error', '文件没有可导入的数据行。');
      return;
    }
    const headers = rows[0];
    const dataRows = rows.slice(1);
    pendingImport = { headers, rows: dataRows, fileName: file.name };
    setupMapping(headers, dataRows);
    $('mappingArea').classList.remove('hidden');
    showImportMessage('ok', `已读取 ${dataRows.length} 行，请确认字段映射。`);
  };
  reader.readAsText(file);
}

function mergeBackup(parsed) {
  const normalized = normalizeState(parsed, defaultState());
  const existingIds = new Set(state.entries.map((entry) => entry.id));
  for (const entry of normalized.entries) {
    if (!existingIds.has(entry.id)) {
      state.entries.push(entry);
    }
  }
  const propertyIds = new Set(state.properties.map((property) => property.id));
  for (const property of normalized.properties) {
    if (!propertyIds.has(property.id)) {
      state.properties.push(property);
      propertyIds.add(property.id);
    }
  }
  saveState();
  render();
  closeImportModal();
  showToast('JSON 备份已合并。');
}

function setupMapping(headers, rows) {
  const dateIdx = detectColumn(headers, ['date', '日期', 'transaction', 'posted', 'value']);
  const amountIdx = detectColumn(headers, ['amount', '金额', 'credit', 'debit']);
  const categoryIdx = detectColumn(headers, ['category', '类别', '分类', 'class']);
  const directionIdx = detectColumn(headers, ['direction', 'type', '收支', '类型', 'dr', 'cr', 'debit', 'credit']);
  const descIdx = detectColumn(headers, ['description', 'desc', 'detail', 'narrative', '说明', '摘要', '备注', 'memo', 'particulars', 'reference']);
  const propertyIdx = detectColumn(headers, ['property', '物业', 'address', '地址']);
  const payeeIdx = detectColumn(headers, ['payee', 'counterparty', 'beneficiary', 'merchant', '对方', '收款方', 'name']);
  const weeksIdx = headers.findIndex((header) => /^weeks?$|周数|期间/.test(normalizeHeader(header)));
  const weeklyRentIdx = headers.findIndex((header) => /weeklyrent|周租金|周租/.test(normalizeHeader(header)));
  const deductiblePctIdx = headers.findIndex((header) => /^deductiblepct|抵扣比例|比例/.test(normalizeHeader(header)));
  if (amountIdx < 0) {
    showImportMessage('error', '没有找到金额字段，请在映射中选择。');
    return;
  }
  fillMappingSelect($('mapDate'), headers, dateIdx, false);
  fillMappingSelect($('mapAmount'), headers, amountIdx, false);
  fillMappingSelect($('mapCategory'), headers, categoryIdx, true, '自动判断');
  fillMappingSelect($('mapDirection'), headers, directionIdx, true, '自动判断');
  fillMappingSelect($('mapDescription'), headers, descIdx, false);
  fillMappingSelect($('mapProperty'), headers, propertyIdx, true, '默认物业');
  fillMappingSelect($('mapPayee'), headers, payeeIdx, true, '不映射');
  fillMappingSelect($('mapWeeks'), headers, weeksIdx, true, '不映射');
  fillMappingSelect($('mapWeeklyRent'), headers, weeklyRentIdx, true, '不映射');
  fillMappingSelect($('mapDeductiblePct'), headers, deductiblePctIdx, true, '默认比例');
  renderPreview(headers, rows);
}

function renderPreview(headers, rows) {
  const previewRows = rows.slice(0, 6);
  const head = $('previewHead');
  head.innerHTML = '<tr><th>识别日期</th><th>识别金额</th><th>方向/类别</th><th>说明</th><th>物业</th></tr>';
  $('previewBody').innerHTML = previewRows.map((row) => {
    const mapped = mapRow(row);
    const directionText = mapped.income ? '收入 → 租金收入' : '支出 → ' + (CATEGORIES[mapped.category]?.label || '其他');
    return `
      <tr>
        <td>${escapeHtml(mapped.date || '无效日期')}</td>
        <td>${formatMoney(mapped.amount)}</td>
        <td>${escapeHtml(directionText)}</td>
        <td>${escapeHtml(mapped.description || '-')}</td>
        <td>${escapeHtml(mapped.propertyName || '默认物业')}</td>
      </tr>
    `;
  }).join('');
}

function selectedIndex(select) {
  const value = select.value;
  return value === '' ? -1 : Number(value);
}

function mapRow(row) {
  const dateIdx = selectedIndex($('mapDate'));
  const amountIdx = selectedIndex($('mapAmount'));
  const categoryIdx = selectedIndex($('mapCategory'));
  const directionIdx = selectedIndex($('mapDirection'));
  const descIdx = selectedIndex($('mapDescription'));
  const propertyIdx = selectedIndex($('mapProperty'));
  const payeeIdx = selectedIndex($('mapPayee'));
  const weeksIdx = selectedIndex($('mapWeeks'));
  const weeklyRentIdx = selectedIndex($('mapWeeklyRent'));
  const deductiblePctIdx = selectedIndex($('mapDeductiblePct'));
  const amountRaw = row[amountIdx] || '';
  const amountNum = parseAmount(amountRaw);
  let income = amountNum >= 0;
  if (directionIdx >= 0) {
    const direction = String(row[directionIdx] || '').toLowerCase();
    if (direction.includes('debit') || direction.includes('dr') || direction.includes('支出') || direction.includes('付') || direction.includes('-')) {
      income = false;
    } else if (direction.includes('credit') || direction.includes('cr') || direction.includes('收入') || direction.includes('收') || direction.includes('+')) {
      income = true;
    }
  }
  const description = [row[descIdx] || '', row[payeeIdx] || '', row[propertyIdx] || ''].join(' ').trim();
  const category = (categoryIdx >= 0 && resolveCategory(row[categoryIdx])) || guessCategory(description, income);
  const propertyName = propertyIdx >= 0 ? String(row[propertyIdx] || '').trim() : '';
  const weeklyRent = weeklyRentIdx >= 0 ? Math.abs(parseAmount(row[weeklyRentIdx])) : 0;
  let weeks = weeksIdx >= 0 ? Math.max(1, Math.round(Number(row[weeksIdx]) || 1)) : 1;
  if (weeksIdx < 0 && weeklyRent > 0) weeks = Math.max(1, Math.round((Math.abs(amountNum) || 0) / weeklyRent));
  const defaultPct = Number(state.settings.defaultDeductiblePct) || 47.06;
  const pctRaw = deductiblePctIdx >= 0 ? Number(String(row[deductiblePctIdx] || '').replace(/[^\d.]/g, '')) : defaultPct;
  const deductiblePct = Number.isFinite(pctRaw) ? Math.min(100, Math.max(0, pctRaw)) : defaultPct;
  return {
    date: parseDateToISO(dateIdx >= 0 ? row[dateIdx] : ''),
    amount: Math.abs(amountNum),
    income,
    category,
    description,
    propertyName,
    payee: payeeIdx >= 0 ? String(row[payeeIdx] || '').trim() : '',
    weeks,
    weeklyRent,
    deductiblePct
  };
}

function guessCategory(text, income) {
  const lower = String(text || '').toLowerCase();
  if (income) return 'rent';
  if (/(rates|council|地税)/.test(lower)) return 'rates';
  if (/(insurance|保险)/.test(lower)) return 'insurance';
  if (/(repair|maintenance|维修|维护|handyman)/.test(lower)) return 'repairs';
  if (/(interest|利息)/.test(lower)) return 'loan_repayment';
  if (/(mortgage|loan|贷款|还款)/.test(lower)) return 'loan_repayment';
  if (/(principal|capital|本金|装修|improvement)/.test(lower)) return 'non_deductible';
  return 'other_deductible';
}

function resolveCategory(value) {
  const raw = String(value || '').trim().toLowerCase().replace(/[_\s]+/g, ' ');
  if (!raw) return '';
  for (const [key, aliases] of Object.entries(CATEGORY_ALIASES)) {
    const keyName = key.replace('_', ' ');
    if (raw.includes(keyName) || aliases.some((alias) => raw.includes(alias))) {
      return key;
    }
  }
  return '';
}

function runImport() {
  if (!pendingImport) return;
  const rows = pendingImport.rows;
  let imported = 0;
  let skipped = 0;
  const entriesToAdd = [];
  for (const row of rows) {
    const mapped = mapRow(row);
    if (!mapped.date || mapped.amount <= 0) {
      skipped += 1;
      continue;
    }
    let property = state.properties.find((item) => item.name.toLowerCase() === mapped.propertyName.toLowerCase());
    if (!property && mapped.propertyName) {
      property = defaultProperty(mapped.propertyName);
      state.properties.push(property);
    }
    if (!property) property = state.properties[0];
    const interestAmount = mapped.category === 'loan_repayment' ? mapped.amount : 0;
    const rentWeekly = mapped.category === 'rent' ? (mapped.weeklyRent > 0 ? mapped.weeklyRent : mapped.amount / mapped.weeks) : 0;
    entriesToAdd.push({
      id: createId('entry'),
      date: mapped.date,
      propertyId: property.id,
      category: mapped.category,
      amount: mapped.amount,
      weeks: mapped.weeks,
      weeklyRent: mapped.category === 'rent' ? rentWeekly : 0,
      deductiblePct: mapped.deductiblePct,
      interestAmount,
      interestDeductiblePct: 100,
      payee: mapped.payee,
      description: mapped.description,
      updatedAt: new Date().toISOString()
    });
    imported += 1;
  }
  if (!imported) {
    showImportMessage('error', '没有可导入的有效记录。');
    return;
  }
  state.entries.push(...entriesToAdd);
  saveState();
  render();
  closeImportModal();
  showToast(`导入完成：新增 ${imported} 条，跳过 ${skipped} 条。`);
}

function showImportMessage(kind, message) {
  $('importState').innerHTML = `<div class="import-message ${kind}">${escapeHtml(message)}</div>`;
}

function openImportModal() {
  pendingImport = null;
  $('importFile').value = '';
  $('importState').innerHTML = '';
  $('mappingArea').classList.add('hidden');
  $('importModal').classList.remove('hidden');
  $('importModal').setAttribute('aria-hidden', 'false');
}

function closeImportModal() {
  $('importModal').classList.add('hidden');
  $('importModal').setAttribute('aria-hidden', 'true');
  pendingImport = null;
}

function downloadTemplate() {
  const header = ['date', 'property', 'category', 'amount', 'weeks', 'weekly_rent', 'deductible_pct', 'interest_amount', 'interest_deductible_pct', 'payee', 'description'];
  const sample = [
    ['2025-04-01', 'Te Atatu Peninsula Property', 'rent', '28600', '52', '550', '100', '', '', 'Tenant', '全年租金收入'],
    ['2025-04-05', 'Te Atatu Peninsula Property', 'rates', '5400', '', '', '47.06', '', '', 'Auckland Council', '年度地税总额'],
    ['2025-04-10', 'Te Atatu Peninsula Property', 'loan_repayment', '57200', '', '', '47.06', '57200', '100', 'Bank', '全年房贷纯利息']
  ];
  const csv = '\ufeff' + [header, ...sample].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  downloadBlob(csv, 'rental-import-template.csv', 'text/csv;charset=utf-8');
  showToast('CSV 模板已下载。');
}

function bindEvents() {
  $('entryForm').addEventListener('submit', saveEntry);
  $('entryCategory').addEventListener('change', updateFormLabels);
  $('cancelEdit').addEventListener('click', resetForm);
  $('addPropertyBtn').addEventListener('click', addProperty);
  $('propertyName').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addProperty();
    }
  });
  $('marginalRate').addEventListener('change', () => {
    state.settings.marginalTaxRate = Math.min(100, Math.max(0, Number($('marginalRate').value) || 0));
    saveState();
    renderSummary();
    showToast('边际税率已更新。');
  });
  $('defaultDeductiblePct').addEventListener('change', () => {
    const val = Math.min(100, Math.max(0, Number($('defaultDeductiblePct').value) || 47.06));
    state.settings.defaultDeductiblePct = val;
    saveState();
    $('entryDeductiblePct').value = val;
    showToast('默认房屋分摊比例已更新。');
  });
  $('ringFenceToggle').addEventListener('change', () => {
    state.settings.ringFence = $('ringFenceToggle').checked;
    saveState();
    renderSummary();
    showToast(state.settings.ringFence ? '已启用租金亏损圈围。' : '已关闭租金亏损圈围。');
  });
  $('fyPrevBtn').addEventListener('click', () => {
    state.selectedFy -= 1;
    saveState();
    render();
  });
  $('fyNextBtn').addEventListener('click', () => {
    state.selectedFy += 1;
    saveState();
    render();
  });
  $('fyTodayBtn').addEventListener('click', () => {
    state.selectedFy = currentFyStartYear();
    saveState();
    render();
  });
  $('exportCsvBtn').addEventListener('click', exportCsv);
  $('backupBtn').addEventListener('click', backupJson);
  $('exportReportBtn').addEventListener('click', exportReport);
  $('importBtn').addEventListener('click', openImportModal);
  $('closeImportBtn').addEventListener('click', closeImportModal);
  $('cancelImportBtn').addEventListener('click', closeImportModal);
  $('chooseFileBtn').addEventListener('click', () => $('importFile').click());
  $('templateBtn').addEventListener('click', downloadTemplate);
  $('importFile').addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (file) handleImportedFile(file);
  });
  $('runImportBtn').addEventListener('click', runImport);
  const dropzone = $('dropzone');
  dropzone.addEventListener('click', (event) => {
    if (event.target.tagName !== 'BUTTON') $('importFile').click();
  });
  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.classList.remove('dragover');
    const file = event.dataTransfer.files[0];
    if (file) handleImportedFile(file);
  });
  $('entriesBody').addEventListener('click', (event) => {
    const editId = event.target.dataset.edit;
    const deleteId = event.target.dataset.delete;
    if (editId) editEntry(editId);
    if (deleteId) deleteEntry(deleteId);
  });
  $('allEntriesBody').addEventListener('click', (event) => {
    const editId = event.target.dataset.edit;
    const deleteId = event.target.dataset.delete;
    if (editId) editEntry(editId);
    if (deleteId) deleteEntry(deleteId);
  });
  $('entryWeeks').addEventListener('input', () => {
    if ($('entryCategory').value === 'rent') recalcRentAmount();
  });
  $('entryWeeklyRent').addEventListener('input', () => {
    if ($('entryCategory').value === 'rent') recalcRentAmount();
  });
  $('propertyList').addEventListener('click', (event) => {
    const id = event.target.dataset.deleteProperty;
    if (id) deleteProperty(id);
  });
  ['mapDate', 'mapAmount', 'mapCategory', 'mapDirection', 'mapDescription', 'mapProperty', 'mapPayee', 'mapWeeks', 'mapWeeklyRent', 'mapDeductiblePct'].forEach((id) => {
    $(id).addEventListener('change', () => {
      if (pendingImport) renderPreview(pendingImport.headers, pendingImport.rows);
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('importModal').classList.contains('hidden')) closeImportModal();
  });
}

function recalcRentAmount() {
  const weeks = Math.max(1, Math.round(Number($('entryWeeks').value) || 1));
  const weekly = Math.abs(parseAmount($('entryWeeklyRent').value));
  if (weekly > 0) $('entryAmount').value = (weeks * weekly).toFixed(2);
}

resetForm();
bindEvents();
render();