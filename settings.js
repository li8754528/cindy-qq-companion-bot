'use strict';
const $ = (id) => document.getElementById(id),
  ids = ['bot1', 'bot2', 'bot3', 'bot4'],
  key = (id) => (id === 'bot1' ? 'qq_app_secret' : 'qq_app_secret_' + id.slice(3));
const channel = new BroadcastChannel('qq-companion-bot-ui'),
  pending = new Map();
let config = {
    schema: 3,
    bots: [],
    lanDownload: { enabled: true, port: 18765, publicHost: '', retentionDays: 7 },
    wakeupNotice: { enabled: true, thresholdMinutes: 60 }
  },
  selected = '',
  snapshot = null,
  projects = [],
  secrets = [],
  busy = false,
  uiError = '',
  privateRoute = null,
  usageStats = null,
  usageGroup = '',
  usagePeriod = 'total';
const states = {
  idle: '已暂停',
  connecting: '连接中',
  connected: '运行中',
  needs_config: '需要配置',
  error: '连接失败'
};
const jobs = {
  queued: '排队中',
  sending: '正在投递',
  waiting: '等待最终答案',
  replying: '正在回复原消息',
  proactive_sending: '正在主动补发',
  reply_rejected: '原消息回复失败',
  replied: '已回群',
  failed: '发送失败',
  cancelled: '已取消',
  uncertain: '结果不确定，未补发'
};

const btwDrafts = new Map(),
  groupLabelDrafts = new Map();
const lanViews = new Map(),
  btwMembersCache = new Map();
let lastGroupsSig = '',
  lastNavSig = '',
  usageSequence = 0,
  usagePending = false,
  usageDeferred = false;
let confirmation = null;
const CODE_LABELS = {
  BOOT_PENDING: '等待初始化',
  CONFIG_REQUIRED: '请完善账号配置',
  BOT_CONFIG_INVALID: '机器人配置无效',
  QQ_SECRET_REQUIRED: '请保存 AppSecret',
  PERMISSION_DENIED: '缺少权限',
  HOST_UNSUPPORTED: '当前客户端不支持此操作',
  QQ_CONNECTION_FAILED: 'QQ 连接失败',
  CONNECT_FAILED: '连接失败',
  NODE_REQUEST_FAILED: '后台服务请求失败',
  EVENT_TIME_INVALID: '消息时间无效',
  INBOX_FULL: '消息队列已满',
  GROUP_CONFIG_REQUIRED: '请先选择群项目和模型',
  GROUP_CONFIG_CHANGED: '群配置已变化',
  WAITING_FINAL_ATTENTION: '等待最终答案超时，请查看任务',
  QUIET_UNAVAILABLE: '当前项目不支持静默运行',
  CONFIRMATION_REQUIRED: '尚未确认授权',
  LAN_SERVER_UNAVAILABLE: '内网服务不可用',
  LAN_PORT_IN_USE: '监听端口已被占用',
  LAN_PORT_FORBIDDEN: '无权监听此端口',
  QQ_API_40054010: 'QQ 拦截了消息中的外链',
  QQ_API_40034005: 'QQ 拒绝了原消息回复',
  BTW_ADMIN_REVOKED: '/btw 管理员授权已撤销',
  BTW_FORBIDDEN: '/btw 无管理员权限',
  BTW_NO_ACTIVE_SESSION: '/btw 目标无活跃会话',
  BTW_TARGET_NOT_FOUND: '/btw 未找到目标成员',
  BTW_TARGET_AMBIGUOUS: '/btw 目标成员重名',
  BTW_INVALID: '/btw 用法或内容无效',
  REAL_NAME_REQUIRED: '需先发送 /name 真实姓名 登记',
  SESSION_RESET: '已结束该成员的续聊'
};

function formatCode(code, label) {
  if (!code) return '';
  const text = label || (Object.hasOwn(CODE_LABELS, code) && CODE_LABELS[code]);
  return text ? text + '（' + code + '）' : String(code);
}

function feedback(text, tone = 'success') {
  const node = $('feedback');
  node.textContent = text;
  if (text) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

async function copyText(text, label) {
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      feedback('已复制' + label + '。');
      return;
    }
  } catch {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  try {
    if (!document.execCommand('copy')) throw new Error();
    feedback('已复制' + label + '。');
  } catch {
    feedback('复制失败，请手动复制：' + text, 'error');
  } finally {
    ta.remove();
  }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}
function formatShortTime(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms),
    p = (v) => String(v).padStart(2, '0');
  return d.getMonth() + 1 + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

class ServiceError extends Error {}
async function api(path, options) {
  let r;
  try {
    r = await fetch(path, options);
  } catch {
    throw new ServiceError('无法连接插件服务，请重新自检。');
  }
  if (!r.ok) throw new ServiceError('操作失败（HTTP ' + r.status + '），原配置未替换。');
  return r;
}

function normalizeLan(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: v.enabled !== false,
    port: Number.isInteger(v.port) && v.port >= 1024 && v.port <= 65535 ? v.port : 18765,
    publicHost: typeof v.publicHost === 'string' ? v.publicHost.trim() : '',
    retentionDays:
      Number.isInteger(v.retentionDays) && v.retentionDays >= 0 && v.retentionDays <= 30 ? v.retentionDays : 7
  };
}
function normalizeWakeup(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: v.enabled !== false,
    thresholdMinutes:
      Number.isInteger(v.thresholdMinutes) && v.thresholdMinutes >= 10 && v.thresholdMinutes <= 1440
        ? v.thresholdMinutes
        : 60
  };
}
function normalizePrivate(p) {
  const pc = p && typeof p === 'object' ? p : {};
  return {
    enabled: pc.enabled === true,
    projectId: typeof pc.projectId === 'string' ? pc.projectId : '',
    route: pc.route ?? null,
    allowSendImages: pc.allowSendImages !== false,
    allowSendFiles: pc.allowSendFiles !== false,
    quiet: pc.quiet === true,
    quietPermission: pc.quietPermission || 'follow',
    ...(pc.quietGrant ? { quietGrant: pc.quietGrant } : {}),
    adminOpenids: Array.isArray(pc.adminOpenids) ? pc.adminOpenids : []
  };
}
function normalize(raw) {
  if (raw.schema !== undefined && ![1, 2, 3].includes(raw.schema))
    throw new ServiceError('配置版本不兼容，原配置未覆盖。');
  const rows = Array.isArray(raw.bots) ? raw.bots : [{ ...raw, id: 'bot1', name: '机器人 1' }];
  return {
    schema: 3,
    lanDownload: normalizeLan(raw.lanDownload),
    wakeupNotice: normalizeWakeup(raw.wakeupNotice),
    bots: rows.map((b) => ({
      id: b.id,
      idleMinutes: b.idleMinutes ?? 120,
      waitAttentionMinutes: b.waitAttentionMinutes ?? 20,
      name: b.name || b.id,
      appId: b.appId || '',
      enabled: b.enabled === true && !b.paused,
      paused: b.paused === true || (b.paused !== false && b.enabled === false && !!b.appId && !!b.targetId),
      sandbox: b.sandbox === true,
      groupMode: 'all',
      groups: raw.schema === 3 && Array.isArray(b.groups) ? b.groups : [],
      ...(b.privateChat === undefined ? {} : { privateChat: normalizePrivate(b.privateChat) })
    }))
  };
}
function request(action, botId = selected, extra = {}) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID(),
      msg = { type: 'ui-request', id, action, botId, ...extra };
    const timeout = setTimeout(
      () => {
        pending.delete(id);
        reject(new ServiceError('插件未响应，请检查状态后重试；原请求不会重投。'));
      },
      ['pick-model', 'quiet-prepare'].includes(action) ? 100000 : 35000
    );
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timeout);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timeout);
        reject(e);
      }
    });
    channel.postMessage(msg);
  });
}

function refreshUsageInBackground() {
  if (busy) {
    usagePending = true;
    return;
  }
  void loadUsage().catch((e) => {
    if (e instanceof ServiceError) {
      uiError = e.message;
      health();
    }
    if (!usageStats) $('usage-list').replaceChildren(element('p', e.message, 'empty'));
  });
}

channel.onmessage = ({ data }) => {
  if (data?.type === 'ui-response') {
    const p = pending.get(data.id);
    if (!p) return;
    pending.delete(data.id);
    if (data.ok) p.resolve(data.data);
    else {
      const { message, code } = data.error || {};
      const ErrorType = [
        'HOST_UNSUPPORTED',
        'NODE_REQUEST_FAILED',
        'CONFIG_UNSUPPORTED',
        'REQUEST_FAILED'
      ].includes(code)
        ? ServiceError
        : Error;
      p.reject(new ErrorType(formatCode(code, message) || message || '操作未完成。'));
    }
  } else if (data?.type === 'snapshot') render(data.snapshot);
  else if (data?.type === 'usage-updated') refreshUsageInBackground();
  else if (data?.type === 'lan-updated') {
    if (data.botId && data.groupId) lanViews.get(data.botId + ':' + data.groupId)?.invalidate();
    else for (const view of lanViews.values()) view.invalidate();
  } else if (data?.type === 'boot-error') {
    uiError = formatCode(data.error.code, data.error.message) || data.error.message;
    health();
  }
};

const active = () => config.bots.find((b) => b.id === selected),
  botState = () => snapshot?.bots?.find((b) => b.id === selected);
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function pill(text, state) {
  const node = element('span', text, 'status-pill');
  node.dataset.state = state;
  return node;
}

function groupIds(b, state) {
  return [
    ...new Set([...(b?.groups || []).map((g) => g.groupOpenid), ...(state?.groups || []).map((g) => g.id)])
  ];
}

function navigation() {
  const cards = config.bots.map((b) => {
    const state = snapshot?.bots?.find((s) => s.id === b.id);
    return {
      id: b.id,
      name: b.name,
      app: b.appId,
      sandbox: b.sandbox,
      connection: state?.connection,
      count: groupIds(b, state).length
    };
  });
  const sig = JSON.stringify([selected, cards]);
  if (sig === lastNavSig) return;
  lastNavSig = sig;
  const nav = $('bots');
  nav.replaceChildren();
  for (const b of cards) {
    const button = element('button', undefined, 'bot-card');
    button.setAttribute('aria-current', String(b.id === selected));
    const title = element('span', undefined, 'section-heading');
    title.append(
      element('strong', b.name),
      pill(states[b.connection] || '待配置', b.connection || 'needs_config')
    );
    button.append(
      title,
      element(
        'small',
        (b.app ? 'AppID ' + b.app : '未填写 AppID') + ' · ' + b.count + ' 群' + (b.sandbox ? ' · 沙箱' : '')
      )
    );
    button.onclick = () => {
      if (selected !== b.id) {
        switchBot(b.id);
        refreshUsageInBackground();
      }
      feedback('');
    };
    nav.append(button);
  }
  $('fleet-summary').textContent = cards.length + ' / ' + ids.length;
  $('bot-editor').hidden = !active();
  $('empty-state').hidden = !!cards.length;
}

function health() {
  const lan = snapshot?.lanDownload;
  const errors = [
    uiError,
    snapshot?.bootError?.message,
    snapshot?.wakeupError?.message,
    lan?.state === 'error' && '内网下载服务：' + formatCode(lan.code || 'LAN_SERVER_UNAVAILABLE'),
    ...(snapshot?.bots || [])
      .filter((b) => b.connection === 'error' || b.connection === 'needs_config')
      .map((b) => b.name + '：' + (formatCode(b.connectionCode) || states[b.connection]))
  ].filter(Boolean);
  $('health-alert').hidden = !errors.length;
  $('health-message').textContent = [...new Set(errors)].join('；');
}

function syncDisabledState() {
  const lan = snapshot?.lanDownload;
  for (const el of document.querySelectorAll('button,input,select,textarea')) {
    const disabled =
      busy ||
      el.hasAttribute('data-locked') ||
      (el.id === 'add-bot' && config.bots.length >= ids.length) ||
      (el.id === 'copy-lan-home' && (lan?.state !== 'running' || !lan.baseUrl));
    if (el.disabled !== disabled) el.disabled = disabled;
  }
}

function disarmConfirm() {
  if (!confirmation) return;
  const { button, original, cancel, timer } = confirmation;
  clearTimeout(timer);
  button.textContent = original;
  button.classList.remove('is-confirming');
  cancel.remove();
  confirmation = null;
}

function armConfirm(button, { confirmText, onConfirm }) {
  button.classList.add('danger');
  button.onclick = () => {
    if (busy) return;
    const confirmed = confirmation?.button === button;
    disarmConfirm();
    if (confirmed) return act(onConfirm);
    const cancel = element('button', '取消');
    cancel.type = 'button';
    cancel.onclick = () => {
      disarmConfirm();
      button.focus();
    };
    confirmation = { button, original: button.textContent, cancel, timer: setTimeout(disarmConfirm, 6000) };
    button.classList.add('is-confirming');
    button.textContent = confirmText;
    button.after(cancel);
  };
}

function fillLanInputs() {
  const lan = normalizeLan(config.lanDownload);
  $('lan-enabled').checked = lan.enabled;
  $('lan-port').value = lan.port;
  $('lan-retention-days').value = lan.retentionDays;
  $('lan-public-host').value = lan.publicHost;
}
function fillWakeupInputs() {
  const wk = normalizeWakeup(config.wakeupNotice);
  $('wakeup-enabled').checked = wk.enabled;
  $('wakeup-threshold-minutes').value = wk.thresholdMinutes;
}
function renderWakeupGlobal() {
  const pill = $('wakeup-status'),
    summary = $('wakeup-summary');
  const wk = snapshot?.wakeupNotice;
  const cfg = normalizeWakeup(config.wakeupNotice);
  if (snapshot?.wakeupError) {
    pill.textContent = '状态异常 · 已停止播报';
    pill.dataset.state = 'error';
    summary.textContent = snapshot.wakeupError.message;
    return;
  }
  const enabled = wk ? wk.enabled !== false : cfg.enabled;
  const mins = wk?.thresholdMinutes ?? cfg.thresholdMinutes;
  if (!enabled) {
    pill.textContent = '已关闭';
    pill.dataset.state = 'idle';
  } else {
    pill.textContent =
      '已启用 · 停机 ≥ ' +
      mins +
      ' 分钟触发' +
      (wk?.lastAliveAt ? ' · 心跳 ' + formatShortTime(wk.lastAliveAt) : '');
    pill.dataset.state = 'connected';
  }
  const pending = wk?.pendingCycle;
  const recent = Array.isArray(wk?.recentCycles) && wk.recentCycles.length ? wk.recentCycles.at(-1) : null;
  if (pending) {
    const targets = Array.isArray(pending.targets) ? pending.targets : [];
    const sent = targets.filter((t) => t.state === 'sent').length;
    const failed = targets.filter((t) => t.state === 'failed' || t.state === 'uncertain').length;
    summary.textContent =
      '本次恢复（' +
      formatShortTime(pending.detectedAt) +
      '，停机约 ' +
      Math.max(1, Math.floor((pending.downtimeMs || 0) / 60000)) +
      ' 分钟）：已报到 ' +
      sent +
      ' 个群' +
      (failed ? '，未确认/失败 ' + failed + ' 个群' : '') +
      '。';
  } else if (recent) {
    summary.textContent =
      '最近一次停机恢复报到：' +
      formatShortTime(recent.detectedAt) +
      '（停机约 ' +
      Math.max(1, Math.floor((recent.downtimeMs || 0) / 60000)) +
      ' 分钟），已报到 ' +
      (recent.sentCount || 0) +
      ' 个群' +
      (recent.failedCount || recent.uncertainCount
        ? '，失败/未确认 ' + ((recent.failedCount || 0) + (recent.uncertainCount || 0)) + ' 个群'
        : '') +
      '。';
  } else {
    summary.textContent =
      'Cindy 停机或休眠超过设定时长（默认 60 分钟）后，已启用机器人重连成功会自动向已配置且开启本开关的群发送一句俏皮就绪消息，每次恢复每群最多发 1 次。';
  }
}
function renderLanGlobal() {
  const pill = $('lan-status'),
    ipsEl = $('lan-detected-ips');
  const lan = snapshot?.lanDownload;
  if (!lan) {
    pill.textContent = config.lanDownload?.enabled === false ? '已关闭' : '等待启动';
    pill.dataset.state = 'idle';
    ipsEl.textContent = '';
    return;
  }
  if (lan.state === 'running') {
    pill.textContent = '运行中 · ' + lan.baseUrl + '（共 ' + (lan.totalFiles || 0) + ' 个文件）';
    pill.dataset.state = 'connected';
  } else if (lan.state === 'error') {
    pill.textContent = '启动失败 · ' + formatCode(lan.code || 'LAN_SERVER_UNAVAILABLE');
    pill.dataset.state = 'error';
  } else {
    pill.textContent = '已关闭';
    pill.dataset.state = 'idle';
  }
  const detected = Array.isArray(lan.detectedIps) ? lan.detectedIps : [];
  ipsEl.textContent = detected.length
    ? '探测到的本机内网 IP：' +
      detected.map((i) => i.address + '（' + i.name + (i.virtual ? ' · 虚拟网卡' : '') + '）').join('、')
    : '未探测到局域网 IPv4 地址（当前回退 127.0.0.1），可手动填写对外访问地址。';
}

async function readConfig() {
  return normalize(await (await api('/kv')).json());
}

async function writeConfig(current, reconnectId = null) {
  const text = JSON.stringify(current);
  if (new TextEncoder().encode(text).length > 64000) throw new Error('群配置超过存储上限，未覆盖。');
  await api('/kv', { method: 'PUT', body: text });
  config = current;
  snapshot = await request('reload', reconnectId);
}

async function commitLan(lanNext) {
  const current = await readConfig();
  current.lanDownload = normalizeLan(lanNext);
  await writeConfig(current);
  fillLanInputs();
}
async function commitWakeup(wakeupNext) {
  const current = await readConfig();
  current.wakeupNotice = normalizeWakeup(wakeupNext);
  await writeConfig(current);
  fillWakeupInputs();
}

async function commit(next, reconnect = false) {
  const current = await readConfig(),
    index = current.bots.findIndex((b) => b.id === next.id);
  if (index < 0) current.bots.push(next);
  else current.bots[index] = next;
  if (current.bots.length > 4) throw new Error('最多四个机器人。');
  if (next.appId && current.bots.some((b) => b.id !== next.id && b.appId === next.appId))
    throw new Error('AppID重复。');
  await writeConfig(current, reconnect ? next.id : null);
}

function groupRows() {
  const b = active(),
    ids = groupIds(b, botState());
  $('group-count').textContent = ' (' + ids.length + ')';
  // Runtime pushes can change URLs and counts without touching the editable configuration.
  for (const view of lanViews.values()) view.refresh();
  const sig = JSON.stringify([selected, b?.groups, ids, projects]);
  const list = $('groups');
  if (lastGroupsSig === sig || busy || list.contains(document.activeElement)) return;
  lastGroupsSig = sig;
  if (list.contains(confirmation?.button)) disarmConfirm();
  const expanded = new Set(Array.from(list.querySelectorAll('details[open]'), (d) => d.dataset.key));
  lanViews.clear();
  list.replaceChildren();
  if (!ids.length) {
    list.append(
      element('p', snapshot ? '尚未观察到群，请先在目标群内 @ 机器人。' : '正在读取群配置…', 'empty')
    );
    if (!snapshot) lastGroupsSig = '';
    return;
  }
  for (const id of ids) {
    const g = b.groups.find((g) => g.groupOpenid === id) || { groupOpenid: id, projectId: '', route: null };
    list.append(groupCard(g, expanded));
  }
}

$('groups').addEventListener('focusout', (event) => {
  if ($('groups').contains(event.relatedTarget)) return;
  // Wait for focus to land on the next control, including a manual save button.
  queueMicrotask(() => {
    if (!busy && !$('groups').contains(document.activeElement)) groupRows();
  });
});

function groupCard(g, expanded) {
  const id = g.groupOpenid,
    scopeKey = selected + ':' + id;
  const row = element('article', undefined, 'group-config');
  const heading = element('div', undefined, 'section-heading group-title');
  const title = element('div', undefined, 'inline');
  const configured = g.projectId && g.route;
  title.append(
    element('strong', g.label || id, g.label ? '' : 'openid'),
    pill(configured ? '已配置' : '待配置项目与模型', configured ? 'connected' : 'needs_config')
  );
  heading.append(title);
  if (g.label) heading.append(element('code', 'OpenID ' + id, 'openid'));
  row.append(heading);
  const grid = element('div', undefined, 'form-grid');
  const label = element('label', '项目'),
    select = element('select');
  select.setAttribute('aria-label', '群 ' + id + ' 的项目');
  projectOptions(select, g.projectId);
  label.append(select);
  grid.append(label);

  const update = async (patch, message = '群配置已保存；项目或模型改变后下次 @ 使用新会话。') => {
    const current = await readConfig(),
      bot = current.bots.find((item) => item.id === selected);
    const latest = bot?.groups?.find((item) => item.groupOpenid === id) || g;
    if (!bot || latest.projectId !== g.projectId || JSON.stringify(latest.route) !== JSON.stringify(g.route))
      throw new Error('群项目或模型已改变，请刷新后重试。');
    const resolvedPatch = typeof patch === 'function' ? patch(latest) : patch;
    const next = { ...latest, ...resolvedPatch };
    const index = bot.groups.indexOf(latest);
    if (index < 0) bot.groups.push(next);
    else bot.groups[index] = next;
    await commit(bot);
    feedback(message);
  };
  select.onchange = () =>
    act(() =>
      update(
        { projectId: select.value, quiet: false, quietPermission: 'follow', quietGrant: undefined },
        '项目已保存；如需静默运行，请重新开启。'
      )
    );
  const model = element(
    'button',
    g.route ? g.route.model + ' · ' + (g.route.effort || '默认强度') : '选择模型与推理强度'
  );
  model.onclick = () =>
    act(async () => {
      const chosen = await request('pick-model', selected, g.route ? { initial: g.route } : {});
      if (chosen.ok) await update({ route: chosen.route });
      else if (chosen.errorCode !== 'CANCELLED') throw new Error(chosen.message || '模型选择不可用。');
    });
  const modelField = element('div', '模型与推理强度', 'field');
  modelField.append(model);
  grid.append(modelField);

  const labelWrap = element('label', '群备注'),
    labelInput = element('input');
  labelInput.value = groupLabelDrafts.get(scopeKey) ?? g.label ?? '';
  labelInput.maxLength = 60;
  labelInput.placeholder = '可选，失焦自动保存';
  labelInput.setAttribute('aria-label', '群 ' + id + ' 备注');
  labelInput.oninput = () => groupLabelDrafts.set(scopeKey, labelInput.value);
  labelInput.onchange = () =>
    act(async () => {
      await update({ label: labelInput.value.trim() }, '群备注已保存。');
      groupLabelDrafts.delete(scopeKey);
    });
  labelWrap.append(labelInput);
  grid.append(labelWrap);

  const quietControls = element('div', undefined, 'quiet-controls');
  const quietLabel = element('label', undefined, 'check'),
    quiet = element('input');
  quiet.type = 'checkbox';
  quiet.checked = g.quiet === true;
  quiet.setAttribute('aria-label', '群 ' + id + ' 静默运行');
  quiet.onchange = () =>
    act(async () => {
      if (!quiet.checked) {
        await update({ quiet: false, quietGrant: undefined }, '静默运行已关闭，后续消息使用普通任务。');
        return;
      }
      const permission = g.quietPermission || 'follow';
      const prepared = await request('quiet-prepare', selected, { groupId: id, permission });
      await update(
        { quiet: true, quietPermission: permission, quietGrant: prepared.grant },
        '静默运行已开启，后续消息使用后台任务。'
      );
    });
  quietLabel.append(quiet, document.createTextNode('静默运行'));
  quietControls.append(quietLabel);
  const permission = element('select');
  permission.setAttribute('aria-label', '群 ' + id + ' 静默任务权限');
  for (const [value, text] of [
    ['follow', '跟随 IM 项目权限'],
    ['ask', '询问'],
    ['auto', '自动审批'],
    ['bypassPermissions', '完全访问']
  ])
    permission.append(new Option(text, value));
  permission.value = g.quietPermission || 'follow';
  permission.toggleAttribute('data-locked', !g.quiet);
  permission.disabled = !g.quiet;
  permission.onchange = () =>
    act(async () => {
      const prepared = await request('quiet-prepare', selected, {
        groupId: id,
        permission: permission.value
      });
      await update(
        { quietPermission: permission.value, quietGrant: prepared.grant },
        '静默任务权限已保存；后续消息使用对应设置。'
      );
    });
  quietControls.append(permission);

  const quietField = element('div', '静默任务权限', 'field');
  quietField.append(quietControls);
  grid.append(quietField);
  row.append(grid);

  // Outbound media is opt-in per group (closed by default); LAN download and wakeup notice are opt-out (enabled by default).
  const toggle = (field, labelText, defaultOn = false, feedbackText = '') => {
    const wrap = element('label', undefined, 'check');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = defaultOn ? g[field] !== false : g[field] === true;
    input.setAttribute('aria-label', '群 ' + id + ' ' + labelText);
    input.onchange = () =>
      act(() =>
        update(
          { [field]: input.checked },
          feedbackText ||
            (defaultOn
              ? '本群内网下载开关已保存；关闭后旧链接与提取码立即失效。'
              : '群发送开关已保存；成员连续会话不受影响。')
        )
      );
    wrap.append(input, document.createTextNode(labelText));
    return wrap;
  };
  const toggles = element('div', undefined, 'toggle-row');
  toggles.append(
    toggle('allowSendImages', '允许发送图片'),
    toggle('allowSendFiles', '允许发送文件/文档'),
    toggle('allowLanDownload', '允许内网文件下载（本群隔离）', true),
    toggle('allowWakeupNotice', '停机恢复自动报到', true, '本群停机恢复自动报到开关已保存。'),
    toggle('requireRealName', '要求实名登记（/name 真名）', true, '本群实名准入开关已保存。'),
    toggle('allowProdAggregateStats', '允许正式服聚合统计（充值/活跃/排行等）', false, '本群正式服聚合统计开关已保存。')
  );

  row.append(toggles, lanPanel(g, scopeKey, expanded), btwPanel(g, scopeKey, expanded, update));
  const footer = element('div', undefined, 'group-footer');
  const actions = element('div', undefined, 'actions');
  const endSession = element('button', '结束此群续聊');
  armConfirm(endSession, {
    confirmText: '确认结束？',
    onConfirm: async () => {
      const result = await request('end-group-session', selected, { groupId: id });
      snapshot = result.snapshot;
      feedback('已结束此群续聊；下一次 @ 会新建会话。');
    }
  });
  actions.append(endSession);
  footer.append(element('p', '可在「后台任务」接手静默任务。', 'muted'), actions);
  row.append(footer);
  return row;
}

function lanPanel(g, scopeKey, expanded) {
  const id = g.groupOpenid,
    botId = selected;
  const lanBox = element('div', undefined, 'lan-group-box');
  const urlLine = element('p', undefined, 'muted');
  const actions = element('div', undefined, 'actions');
  const copyPortal = element('button', '复制本群下载页');
  const rotatePortal = element('button', '重置本群链接');
  rotatePortal.title = '重置后旧链接和旧提取码立即失效';
  copyPortal.onclick = () => copyText(portalUrl, '本群专属下载页链接');
  armConfirm(rotatePortal, {
    confirmText: '确认重置？',
    onConfirm: async () => {
      const res = await request('lan-rotate-token', botId, { groupId: id });
      snapshot = res.snapshot;
      invalidate();
      feedback('已重置本群专属下载页链接；旧链接与旧提取码均已立即失效。');
    }
  });
  actions.append(copyPortal, rotatePortal);
  const details = element('details', undefined, 'lan-files-details');
  details.dataset.key = 'lan:' + scopeKey;
  const summary = element('summary');
  const filesBody = element('div', undefined, 'lan-files-body');
  const bar = element('div', undefined, 'actions');
  const refBtn = element('button', '刷新文件'),
    clrBtn = element('button', '清空本群文件');
  bar.append(refBtn, clrBtn);
  details.append(summary, bar, filesBody);
  lanBox.append(urlLine, actions, details);
  let portalUrl = '',
    cached = null,
    loadId = 0;
  refBtn.onclick = () => act(() => loadFiles(), '本群文件已刷新。');
  armConfirm(clrBtn, {
    confirmText: '确认清空？',
    onConfirm: async () => {
      const res = await request('lan-clear-group', botId, { groupId: id });
      snapshot = res.snapshot;
      invalidate();
      feedback('已清空本群内网文件。');
    }
  });

  function refresh() {
    const lan = snapshot?.lanDownload,
      info = lan?.groups?.[scopeKey];
    const allowed = g.allowLanDownload !== false;
    const url = allowed && lan?.running ? info?.portalUrl || '' : '';
    if (url !== portalUrl && confirmation?.button === rotatePortal) disarmConfirm();
    portalUrl = url;
    actions.hidden = !url;
    if (url) {
      if (urlLine.querySelector('code')?.textContent !== url)
        urlLine.replaceChildren(document.createTextNode('本群专属下载页 '), element('code', url, 'lan-url'));
    } else {
      urlLine.textContent = !allowed
        ? '本群已关闭内网文件下载，历史链接与提取码已失效。'
        : lan?.enabled === false
          ? '全局内网文件下载服务已关闭。'
          : '内网文件下载服务启动后将显示本群专属下载页链接。';
    }
    const count = info?.fileCount ?? cached?.total_count ?? cached?.files?.length ?? 0;
    summary.textContent = '本群内网文件（' + count + ' 个）';
    const empty = !count && !cached?.files?.length;
    clrBtn.toggleAttribute('data-locked', empty);
    clrBtn.disabled = busy || empty;
  }

  async function loadFiles(offset = 0) {
    const seq = ++loadId;
    let next;
    try {
      next = await request('lan-list-files', botId, { groupId: id, offset });
    } catch (e) {
      if (seq !== loadId || !details.isConnected) return;
      throw e;
    }
    if (seq !== loadId || !details.isConnected) return;
    if (offset && cached) {
      const seen = new Set(cached.files.map((x) => x.file_id));
      const merged = [...cached.files, ...(next.files || []).filter((x) => !seen.has(x.file_id))];
      cached = {
        ...next,
        files: merged,
        has_more: merged.length < (next.total_count || 0) && merged.length > offset
      };
    } else cached = next;
    refresh();
    renderFilesBody();
  }

  function invalidate() {
    cached = null;
    refresh();
    if (!details.open) {
      ++loadId;
      return;
    }
    filesBody.replaceChildren(element('p', '读取本群文件中…', 'muted'));
    void loadFiles().catch((e) => {
      filesBody.replaceChildren(element('p', e.message, 'error'));
    });
  }

  function renderFilesBody() {
    filesBody.replaceChildren();
    if (!cached.files?.length) {
      filesBody.append(element('p', '本群暂无有效内网文件。', 'empty'));
      return;
    }
    for (const f of cached.files) {
      const item = element('div', undefined, 'lan-file-item');
      const info = element('div', undefined, 'lan-file-meta');

      const meta = element('p', undefined, 'muted');
      meta.append(
        document.createTextNode(formatBytes(f.bytes) + ' · 提取码 '),
        element('code', f.pickup_code),
        document.createTextNode(
          ' · ' +
            (f.expires_at === null ? '永久有效' : '到期 ' + formatShortTime(f.expires_at)) +
            ' · 访问/下载 ' +
            (f.download_count || 0) +
            ' 次 · 发布 ' +
            formatShortTime(f.created_at) +
            (f.note ? ' · ' + f.note : '')
        )
      );
      info.append(element('strong', f.file_name), meta);
      const del = element('button', '删除', 'danger');
      del.disabled = busy;
      del.onclick = () =>
        act(async () => {
          const res = await request('lan-delete-file', botId, { groupId: id, fileId: f.file_id });
          snapshot = res.snapshot;
          await loadFiles();
          feedback('已删除文件：' + f.file_name);
        });
      item.append(info, del);
      filesBody.append(item);
    }
    if (cached.has_more || cached.files.length < (cached.total_count || 0)) {
      const moreWrap = element('div', undefined, 'actions');
      const moreBtn = element(
        'button',
        '加载更多（已显示 ' + cached.files.length + ' / ' + cached.total_count + '）'
      );
      moreBtn.type = 'button';
      moreBtn.disabled = busy;

      moreBtn.onclick = () => act(() => loadFiles(cached.files.length), '已加载更多文件。');
      moreWrap.append(moreBtn);
      filesBody.append(moreWrap);
    }
  }
  lanViews.set(scopeKey, { refresh, invalidate });
  refresh();
  details.ontoggle = () => {
    if (details.open && !cached) invalidate();
  };
  details.open = expanded.has(details.dataset.key);
  return lanBox;
}

function btwPanel(g, btwKey, expanded, update) {
  const id = g.groupOpenid;
  const btwBox = element('div', undefined, 'btw-group-box');
  const btwDetails = element('details', undefined, 'btw-admin-details');
  const btwAdmins = Array.isArray(g.btwAdminOpenids) ? g.btwAdminOpenids : [];
  btwDetails.append(element('summary', '/btw 管理员（' + btwAdmins.length + ' 人）'));
  const btwBody = element('div', undefined, 'btw-admin-body');
  btwDetails.append(btwBody);

  btwDetails.dataset.key = 'btw:' + btwKey;
  const area = element('textarea');
  area.rows = 3;
  area.placeholder = '群成员 member_openid，逗号或换行分隔，最多 40 人';
  area.value = btwDrafts.get(btwKey) ?? btwAdmins.join('\n');
  area.setAttribute('aria-label', '群 ' + id + ' /btw 管理员');
  const dirty = element('span', '未保存更改', 'tag dirty');
  area.oninput = () => {
    if (area.value === btwAdmins.join('\n')) btwDrafts.delete(btwKey);
    else btwDrafts.set(btwKey, area.value);
    dirty.hidden = !btwDrafts.has(btwKey);
  };
  dirty.hidden = !btwDrafts.has(btwKey);
  const hint = element('div', undefined, 'inline');
  hint.append(
    element('span', '手动保存', 'tag'),
    dirty,
    element('span', '名单留空不授权任何人。仅管理员可用 /btw 切入其他成员的活跃会话。', 'muted')
  );
  const bar = element('div', undefined, 'actions');
  const saveBtw = element('button', '保存 /btw 管理员', 'primary');
  saveBtw.onclick = () =>
    act(async () => {
      const admins = parseAdmins(area.value, 'member_openid');
      await update({ btwAdminOpenids: admins }, '群 /btw 管理员已保存。');
      btwDrafts.delete(btwKey);
      area.value = admins.join('\n');
      dirty.hidden = true;
    });
  const loadMembers = element('button', '加载已知成员');
  loadMembers.onclick = () =>
    act(async () => {
      btwMembersCache.set(btwKey, await request('group-members', selected, { groupId: id }));
      renderMembers();
      feedback('本群已知成员已加载。');
    });
  bar.append(saveBtw, loadMembers);
  const membersBox = element('div');
  btwBody.append(hint, area, bar, membersBox);
  function renderMembers() {
    membersBox.replaceChildren();
    const cached = btwMembersCache.get(btwKey);
    if (!cached) return;
    loadMembers.textContent = '刷新已知成员';
    const members = cached.members || [];
    if (!members.length) {
      membersBox.append(element('p', '本群暂无已知成员，请先让成员在群内 @ 机器人或设置备注。', 'empty'));
      return;
    }
    membersBox.append(element('p', '勾选即保存，仅列出有交互或备注的成员。', 'muted'));
    const listWrap = element('div', undefined, 'btw-member-list');
    for (const m of members) {
      const wrap = element('label', undefined, 'check btw-member-item'),
        box = element('input');
      box.type = 'checkbox';
      box.checked = btwAdmins.includes(m.member_openid);
      box.disabled = busy;
      box.setAttribute('aria-label', '设为 /btw 管理员 ' + m.member_openid);

      box.onchange = () =>
        act(async () => {
          const memberId = m.member_openid;
          await update((latest) => {
            const set = new Set(Array.isArray(latest.btwAdminOpenids) ? latest.btwAdminOpenids : []);
            if (box.checked) set.add(memberId);
            else set.delete(memberId);
            return { btwAdminOpenids: [...set] };
          }, '群 /btw 管理员已保存。');
          // Save only the checkbox delta. Mirror it in the draft without submitting other typed IDs.
          if (btwDrafts.has(btwKey)) {
            const draft = btwDrafts.get(btwKey);
            const parts = draft.split(/[\s,;，；]+/).filter(Boolean);
            if (box.checked && !parts.includes(memberId)) parts.push(memberId);
            const next = box.checked ? parts : parts.filter((part) => part !== memberId);
            btwDrafts.set(btwKey, next.join('\n'));
          }
        });
      wrap.append(
        box,
        element(
          'span',
          (m.name || m.alias || m.observed_name || m.member_openid) + '（' + m.member_openid + '）'
        )
      );
      listWrap.append(wrap);
    }

    membersBox.append(listWrap);
  }
  btwDetails.ontoggle = () => {
    if (btwDetails.open) renderMembers();
  };
  btwDetails.open = expanded.has(btwDetails.dataset.key);
  btwBox.append(btwDetails);
  return btwBox;
}

function formatNum(n) {
  return (Number.isSafeInteger(n) && n > 0 ? n : 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function renderUsage() {
  if (
    $('usage-list').contains(document.activeElement) ||
    document.activeElement.matches('.usage-controls select')
  ) {
    usageDeferred = true;
    return;
  }
  usageDeferred = false;
  const groupSelect = $('usage-group'),
    summary = $('usage-summary'),
    list = $('usage-list'),
    kpis = $('usage-kpis');
  $('usage-period').value = usagePeriod;
  const groups = usageStats?.groups || [];
  groupSelect.replaceChildren(new Option('全部群', ''));
  for (const g of groups)
    groupSelect.append(
      new Option(g.label ? g.label + '（' + g.groupOpenid + '）' : g.groupOpenid, g.groupOpenid)
    );
  groupSelect.value = groups.some((g) => g.groupOpenid === usageGroup) ? usageGroup : '';
  list.replaceChildren();
  kpis.replaceChildren();
  summary.textContent = '';
  if (!usageStats) {
    list.append(element('p', '正在读取用量…', 'empty'));
    return;
  }
  const s = usageStats.summary || {};
  for (const [name, number] of [
    ['今日', s.today_tokens],
    ['本月', s.month_tokens],
    ['累计 · ' + (s.member_count || 0) + ' 人', s.total_tokens]
  ]) {
    const kpi = element('div', undefined, 'kpi');
    kpi.append(element('span', name, 'muted'), element('strong', formatNum(number)));
    kpis.append(kpi);
  }
  summary.textContent =
    '今日（' +
    usageStats.day +
    '）：' +
    formatNum(s.today_tokens) +
    ' · 本月（' +
    usageStats.month +
    '）：' +
    formatNum(s.month_tokens) +
    ' · 累计：' +
    formatNum(s.total_tokens) +
    ' tokens（共 ' +
    (s.member_count || 0) +
    ' 人）';
  if (!usageStats.members?.length) {
    list.append(element('p', '暂无用量记录。升级启用后，群成员提问产生的 Token 会自动累计在这里。', 'empty'));
    return;
  }
  for (const [idx, m] of usageStats.members.entries()) {
    const row = element('article', undefined, 'usage-row');
    const info = element('div'),
      title = element('div', undefined, 'inline');
    title.append(element('span', '#' + (idx + 1), 'rank'), element('strong', m.name || m.member_openid));
    const meta = element('p', undefined, 'muted');
    meta.append(
      document.createTextNode((m.group_label || '群 ' + m.group_openid) + ' · ID '),
      element('span', m.member_openid, 'openid')
    );
    const counts = element(
      'p',
      '今日 ' +
        formatNum(m.today_tokens) +
        ' · 本月 ' +
        formatNum(m.month_tokens) +
        ' · 累计 ' +
        formatNum(m.total_tokens) +
        ' tokens',
      'usage-counts'
    );
    info.append(title, meta, counts);
    const aliasWrap = element('label'),
      aliasInput = element('input');
    const aliasLabel = element('span', '成员备注名 ');
    aliasLabel.append(element('small', '失焦自动保存'));
    aliasInput.value = m.alias || '';
    aliasInput.maxLength = 30;
    aliasInput.placeholder = m.observed_name || '输入备注名';
    aliasInput.disabled = busy;
    aliasInput.setAttribute('aria-label', '成员 ' + m.member_openid + ' 备注名');
    aliasInput.onchange = () =>
      act(async () => {
        ++usageSequence;
        const res = await request('set-member-alias', selected, {
          groupId: m.group_openid,
          memberId: m.member_openid,
          alias: aliasInput.value.trim(),
          filterGroupId: usageGroup,
          period: usagePeriod
        });
        usageStats = res.stats;
        renderUsage();
        feedback('成员备注名已保存。');
      });
    aliasWrap.append(aliasLabel, aliasInput);
    row.append(info, aliasWrap);
    list.append(row);
  }
}

$('sec-usage').addEventListener('focusout', () =>
  queueMicrotask(() => {
    if (usageDeferred && !busy) renderUsage();
  })
);

async function loadUsage() {
  if (!selected) return;
  const seq = ++usageSequence;
  try {
    const stats = await request('usage-stats', selected, { groupId: usageGroup, period: usagePeriod });
    if (seq !== usageSequence) return;
    usageStats = stats;
    renderUsage();
  } catch (e) {
    if (seq === usageSequence) throw e;
  }
}

const REPLY_LABELS = {
  BTW_FORBIDDEN: '已拒绝 /btw（非本群管理员）',
  BTW_NO_ACTIVE_SESSION: '已拒绝 /btw（目标成员无活跃会话）',
  BTW_TARGET_NOT_FOUND: '已拒绝 /btw（未找到目标成员）',
  BTW_TARGET_AMBIGUOUS: '已拒绝 /btw（目标成员重名）',
  BTW_INVALID: '已拒绝 /btw（用法或内容无效）',
  USAGE_QUERY: '已回复个人用量（不消耗流量）',
  USAGE_ADMIN_ONLY: '已拒绝群内排行查询（仅限管理员）',
  ADMIN_USAGE_QUERY: '已回复管理员排行（不消耗流量）',
  LAN_FILES_QUERY: '已回复本群内网文件清单（不消耗流量）',
  REAL_NAME_REQUIRED: '已拦截未实名成员（不消耗流量）'
};

function renderJobs(items) {
  const list = $('jobs');
  $('job-count').textContent = ' (' + items.length + ')';
  const rows = items.map((j) => {
    const row = element('article', undefined, 'job');
    const title = element('div', undefined, 'inline');
    const tone = ['failed', 'reply_rejected'].includes(j.state)
      ? 'error'
      : j.state === 'replied'
        ? 'connected'
        : ['waiting', 'uncertain', 'queued'].includes(j.state)
          ? 'connecting'
          : 'idle';
    let label = j.state === 'replied' ? REPLY_LABELS[j.code] : null;
    if (j.state === 'replied' && j.code === 'MEMBER_ALIAS_UPDATED')
      label = j.commandCommitted ? '已更新成员统计名称' : '已回复名称用法提示（不消耗流量）';
    const stateText =
      label || (j.state === 'replied' && j.code === 'SESSION_RESET') ? '指令回复' : jobs[j.state] || j.state;
    title.append(pill((j.btw ? '/btw 切入 · ' : '') + stateText, tone));
    const detail = formatCode(j.code, label) + (j.commandCommitted && !label ? '（备注已提交）' : '');
    if (detail) title.append(element('strong', detail));
    const where = j.chatType === 'c2c' ? '私聊 ' + j.userId : '群 ' + j.groupId;
    title.append(element('time', formatShortTime(j.createdAt), 'muted'));
    row.append(
      title,
      element(
        'p',
        where +
          (j.btw && j.actorSenderId ? ' · /btw 管理员 ' + j.actorSenderId : '') +
          ' · 成员 ' +
          j.senderId,
        'muted'
      )
    );
    if (j.errorDetail) row.append(element('p', '原因：' + j.errorDetail, 'error'));
    if (j.state === 'waiting')
      row.append(
        element('p', '本请求等待最终答案，你和其他成员都可继续发送消息，Cindy 会按会话顺序处理。', 'muted')
      );
    return row;
  });
  list.replaceChildren(
    ...(rows.length ? rows : [element('p', '暂无任务，在群内 @ 机器人即可提问。', 'empty')])
  );
}

function renderGateway(gateway) {
  const box = $('gateway-info');
  if (!gateway) {
    box.replaceChildren(element('p', '暂无网关诊断数据。'));
    return;
  }
  const g = gateway,
    time = (ms) => formatShortTime(ms) || '—';
  box.replaceChildren(
    element(
      'p',
      '最近心跳 ' +
        time(g.lastHeartbeatSentAt) +
        ' · 确认 ' +
        time(g.lastHeartbeatAckAt) +
        ' · 往返 ' +
        (g.lastHeartbeatRttMs ?? '—') +
        ' ms · 未确认 ' +
        (g.missedHeartbeatAcks || 0) +
        ' 次'
    ),
    element(
      'p',
      '断连 ' +
        (g.counts?.disconnected || 0) +
        ' 次 · 最近断连 ' +
        time(g.lastDisconnectedAt) +
        ' ' +
        [g.lastDisconnectCode, g.lastDisconnectReason].filter((v) => v != null).join(' · ')
    ),
    element(
      'p',
      '最近收信 ' +
        time(g.lastInboundAt) +
        ' · 转发 ' +
        (g.counts?.inboundForwarded || 0) +
        ' 条 · 心跳超时 ' +
        (g.counts?.heartbeatTimeouts || 0) +
        ' 次'
    )
  );
  for (const e of (g.recentEvents || []).slice(-5).reverse())
    box.append(element('p', [time(e.at), e.type, e.code, e.reason].filter(Boolean).join(' · ')));
}

function render(s) {
  snapshot = s;
  $('version').hidden = !s?.version;
  $('version').textContent = s?.version ? 'v' + s.version : '';
  health();
  renderLanGlobal();
  renderWakeupGlobal();
  navigation();
  const state = botState();
  $('connection').textContent =
    (states[state?.connection] || '待配置') +
    (state?.connectionCode ? ' · ' + formatCode(state.connectionCode) : '');
  $('connection').dataset.state = state?.connection || 'needs_config';
  $('history-state').textContent = (state?.conversationCount || 0) + ' 个成员独立会话';
  $('reconnect-hint').textContent = [
    state?.nextReconnectAt && '下次重连 ' + formatShortTime(state.nextReconnectAt),
    state?.lastAutoRecoveryAt && '最近自动恢复 ' + formatShortTime(state.lastAutoRecoveryAt)
  ]
    .filter(Boolean)
    .join(' · ');
  renderJobs(state?.jobs || []);
  renderGateway(state?.gateway);
  groupRows();
  syncDisabledState();
}

function fillPrivate(b) {
  const pc = normalizePrivate(b.privateChat);
  privateRoute = pc.route;
  $('private-enabled').checked = pc.enabled;
  $('private-images').checked = pc.allowSendImages;
  $('private-files').checked = pc.allowSendFiles;
  $('private-admins').value = pc.adminOpenids.join('\n');
  projectOptions($('private-project'), pc.projectId);
  privateModelLabel(privateRoute);
}
function projectOptions(select, value) {
  select.replaceChildren(new Option('请选择项目', ''));
  for (const p of projects) select.append(new Option(p.label, p.id));
  if (value && !projects.some((p) => p.id === value))
    select.append(new Option('原项目不可用：' + value, value));
  select.value = value || '';
}
function privateModelLabel(route) {
  $('private-model').textContent = route
    ? route.model + ' · ' + (route.effort || '默认强度')
    : '选择私聊模型与推理强度';
}

function parseAdmins(text, kind = 'user_openid') {
  const ids = [...new Set(text.split(/[\s,;，；]+/).filter(Boolean))];
  for (const id of ids) if (!/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw new Error(kind + ' 格式无效：' + id);
  if (ids.length > 40)
    throw new Error((kind === 'user_openid' ? '白名单' : '/btw 管理员') + '最多 40 个 ' + kind + '。');
  return ids;
}

function updateDirtyStates() {
  const lan = normalizeLan(config.lanDownload);
  $('lan-dirty').hidden =
    $('lan-enabled').checked === lan.enabled &&
    $('lan-port').value === String(lan.port) &&
    $('lan-retention-days').value === String(lan.retentionDays) &&
    $('lan-public-host').value === lan.publicHost;
  const wk = normalizeWakeup(config.wakeupNotice);
  $('wakeup-dirty').hidden =
    $('wakeup-enabled').checked === wk.enabled &&
    $('wakeup-threshold-minutes').value === String(wk.thresholdMinutes);
  const b = active();
  if (!b) return;
  $('account-dirty').hidden =
    $('bot-name').value === b.name &&
    $('appid').value === b.appId &&
    !$('secret').value &&
    $('sandbox').checked === b.sandbox &&
    $('idle-minutes').value === String(b.idleMinutes ?? 120) &&
    $('wait-attention-minutes').value === String(b.waitAttentionMinutes ?? 20);
  const pc = normalizePrivate(b.privateChat);
  $('private-dirty').hidden =
    $('private-enabled').checked === pc.enabled &&
    $('private-project').value === pc.projectId &&
    JSON.stringify(privateRoute) === JSON.stringify(pc.route) &&
    $('private-admins').value === pc.adminOpenids.join('\n') &&
    $('private-images').checked === pc.allowSendImages &&
    $('private-files').checked === pc.allowSendFiles;
}

for (const id of ['sec-account', 'sec-private', 'lan-section', 'wakeup-section']) {
  $(id).addEventListener('input', updateDirtyStates);
  $(id).addEventListener('change', updateDirtyStates);
}

function fillAccount(b) {
  $('bot-name').value = b.name;
  $('appid').value = b.appId;
  $('idle-minutes').value = b.idleMinutes ?? 120;
  $('wait-attention-minutes').value = b.waitAttentionMinutes ?? 20;
  $('sandbox').checked = b.sandbox;
  $('secret').value = '';
  secretState();
}

function switchBot(id) {
  disarmConfirm();
  selected = id;
  btwDrafts.clear();
  groupLabelDrafts.clear();
  btwMembersCache.clear();
  lanViews.clear();
  lastGroupsSig = '';
  ++usageSequence;
  usageGroup = '';
  usageStats = null;
  renderUsage();
  fillLanInputs();
  fillWakeupInputs();
  const b = active();
  if (b) {
    fillAccount(b);
    fillPrivate(b);
  } else $('secret').value = '';
  updateDirtyStates();
  render(snapshot);
}

function secretState() {
  $('secret-state').textContent = secrets.some((s) => s.key === key(selected) && s.saved)
    ? '（已加密保存）'
    : '（未保存）';
}
async function secretStatus() {
  secrets = await (await api('/secrets')).json();
  secretState();
}
async function save(mode) {
  const b = active(),
    pause = mode === 'pause' || (mode !== 'connect' && b.paused),
    next = {
      ...b,
      idleMinutes: Number($('idle-minutes').value),
      waitAttentionMinutes: Number($('wait-attention-minutes').value),
      name: $('bot-name').value.trim() || b.id,
      appId: $('appid').value.trim(),
      sandbox: $('sandbox').checked,
      enabled: false,
      paused: pause
    };
  if (!Number.isInteger(next.idleMinutes) || next.idleMinutes < 5 || next.idleMinutes > 1200)
    throw new Error('会话时长须为 5 到 1200 之间的整数分钟。');
  if (
    !Number.isInteger(next.waitAttentionMinutes) ||
    next.waitAttentionMinutes < 10 ||
    next.waitAttentionMinutes > 60
  )
    throw new Error('等待提醒时长须为 10 到 60 之间的整数分钟。');
  const secret = $('secret').value;
  try {
    if (secret)
      await api('/secrets/' + key(selected), { method: 'PUT', body: JSON.stringify({ value: secret }) });
  } finally {
    $('secret').value = '';
  }
  await secretStatus();
  const valid = /^[0-9]{4,30}$/.test(next.appId),
    saved = secrets.some((s) => s.key === key(selected) && s.saved);
  if (mode === 'connect' && (!valid || !saved)) throw new Error('请填写正确AppID并保存AppSecret。');
  next.enabled = valid && saved && !pause;
  await commit(next, mode === 'connect' || !!secret);
  fillAccount(next);
  feedback(
    mode === 'pause'
      ? '已暂停此机器人。'
      : pause
        ? '已保存，保留主动暂停。'
        : next.enabled
          ? '已保存并连接。'
          : '草稿已保存。'
  );
}

async function loadProjects() {
  const value = await request('targets');
  projects = value.targets || [];
  projectOptions($('private-project'), $('private-project').value);
}

async function act(fn, successMessage = '') {
  if (busy) return;
  const groupAction = $('groups').contains(document.activeElement);
  disarmConfirm();
  busy = true;
  feedback('处理中…', 'info');
  syncDisabledState();
  try {
    await fn();
    if ($('feedback').dataset.tone === 'info') feedback(successMessage);
  } catch (e) {
    if (e instanceof ServiceError) uiError = e.message;
    feedback(e.message || '操作未完成。', 'error');
    // Revert optimistic switches after a rejected update. Text edits live in their draft maps.
    if (groupAction) lastGroupsSig = '';
  } finally {
    busy = false;
    render(snapshot);
    updateDirtyStates();
    if (usageDeferred) renderUsage();
    if (usagePending) {
      usagePending = false;
      refreshUsageInBackground();
    }
  }
}

const nav = document.querySelector('.section-nav');
for (const button of nav.querySelectorAll('button')) {
  button.onclick = () => {
    const target = $(button.getAttribute('aria-controls'));
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  };
}
const stickyObserver = new ResizeObserver(() => {
  const style = document.documentElement.style;
  style.setProperty(
    '--notice-height',
    $('feedback').offsetHeight ? $('feedback').offsetHeight + 6 + 'px' : '0px'
  );
  style.setProperty('--nav-height', nav.offsetHeight + 'px');
});
stickyObserver.observe($('feedback'));
stickyObserver.observe(nav);

$('save-lan').onclick = () =>
  act(async () => {
    const portEl = $('lan-port'),
      retEl = $('lan-retention-days'),
      portRaw = String(portEl.value ?? '').trim(),
      retRaw = String(retEl.value ?? '').trim(),
      publicHost = $('lan-public-host').value.trim(),
      enabled = $('lan-enabled').checked;
    if (!/^\d+$/.test(portRaw) || portEl.validity?.badInput)
      throw new Error('内网下载端口须为 1024 到 65535 之间的整数。');
    if (!/^\d+$/.test(retRaw) || retEl.validity?.badInput)
      throw new Error('文件保留天数须为 0 到 30 之间的整数（0 表示永久有效）。');
    const port = Number(portRaw),
      retentionDays = Number(retRaw);
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw new Error('内网下载端口须为 1024 到 65535 之间的整数。');
    if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 30)
      throw new Error('文件保留天数须为 0 到 30 之间的整数（0 表示永久有效）。');
    if (
      publicHost.length > 253 ||
      /[\s/\\?#@\u0000-\u001f\u007f]/.test(publicHost) ||
      (publicHost.includes(':') && !/^[0-9a-fA-F:]+$/.test(publicHost))
    )
      throw new Error('对外访问地址格式无效，请仅填写 IP 或主机名（不含协议和端口）。');
    await commitLan({ enabled, port, publicHost, retentionDays });
    if (enabled && snapshot?.lanDownload?.state === 'error') {
      feedback(
        '内网文件下载设置已保存，启动失败：' +
          formatCode(snapshot.lanDownload.code || 'LAN_SERVER_UNAVAILABLE'),
        'error'
      );
      return;
    }
    feedback(enabled ? '内网文件下载设置已保存并生效。' : '内网文件下载服务已关闭。');
  });
$('copy-lan-home').onclick = () =>
  copyText(snapshot?.lanDownload?.baseUrl ? snapshot.lanDownload.baseUrl + '/' : '', '内网提取码首页地址');
$('save-wakeup').onclick = () =>
  act(async () => {
    const el = $('wakeup-threshold-minutes'),
      raw = String(el.value ?? '').trim(),
      enabled = $('wakeup-enabled').checked;
    if (!/^\d+$/.test(raw) || el.validity?.badInput)
      throw new Error('停机唤醒间隔须为 10 到 1440 之间的整数分钟。');
    const thresholdMinutes = Number(raw);
    if (!Number.isInteger(thresholdMinutes) || thresholdMinutes < 10 || thresholdMinutes > 1440)
      throw new Error('停机唤醒间隔须为 10 到 1440 之间的整数分钟。');
    await commitWakeup({ enabled, thresholdMinutes });
    feedback(enabled ? '停机恢复自动报到设置已保存。' : '停机恢复自动报到已关闭。');
  });
$('save-secret').onclick = () => act(() => save('save'));
$('save-config').onclick = () => act(() => save('save'));
$('connect').onclick = () => act(() => save('connect'));
$('pause').onclick = () => act(() => save('pause'));

$('refresh-projects').onclick = () => act(loadProjects, '项目列表已刷新。');
$('refresh-usage').onclick = () => act(loadUsage, '用量统计已刷新。');
$('usage-group').onchange = () =>
  act(async () => {
    usageGroup = $('usage-group').value;
    await loadUsage();
  });
$('usage-period').onchange = () =>
  act(async () => {
    usagePeriod = $('usage-period').value;
    await loadUsage();
  });
$('refresh').onclick = () =>
  act(async () => {
    const keepAccount = !$('account-dirty').hidden,
      keepPrivate = !$('private-dirty').hidden,
      keepLan = !$('lan-dirty').hidden,
      keepWakeup = !$('wakeup-dirty').hidden;
    config = await readConfig();
    snapshot = await request('snapshot');
    await secretStatus();
    if (!active()) switchBot(config.bots[0]?.id || '');
    else {
      if (!keepAccount) fillAccount(active());
      if (!keepPrivate) fillPrivate(active());
      if (!keepLan) fillLanInputs();
      if (!keepWakeup) fillWakeupInputs();
    }
    await loadUsage();
    uiError = '';
    feedback('状态已刷新。');
  });
$('self-check').onclick = () =>
  act(async () => {
    await api('/wake');
    snapshot = await request('self-check');
    uiError = '';
    feedback('自检完成。');
  });
armConfirm($('clear-history'), {
  confirmText: '确认结束？',
  onConfirm: async () => {
    snapshot = await request('clear-history');
    feedback('下一次 @ 将新建会话；原任务、历史与发送记录保留。');
  }
});

$('private-model').onclick = () =>
  act(async () => {
    const chosen = await request('pick-model', selected, privateRoute ? { initial: privateRoute } : {});
    if (chosen.ok) {
      privateRoute = chosen.route;
      privateModelLabel(privateRoute);
      feedback('已选择私聊模型，请保存私聊设置。', 'success');
    } else if (chosen.errorCode !== 'CANCELLED') throw new Error(chosen.message || '模型选择不可用。');
  });
$('save-private').onclick = () =>
  act(async () => {
    const b = active();
    if (!b) throw new Error('请先添加机器人。');
    const enabled = $('private-enabled').checked,
      projectId = $('private-project').value,
      adminOpenids = parseAdmins($('private-admins').value);
    if (enabled && (!projectId || !privateRoute)) throw new Error('开启私聊前请选择项目和模型。');
    const current = normalizePrivate(b.privateChat || {});
    await commit({
      ...b,
      privateChat: {
        ...current,
        enabled,
        projectId,
        route: privateRoute,
        allowSendImages: $('private-images').checked,
        allowSendFiles: $('private-files').checked,
        adminOpenids
      }
    });
    fillPrivate(active());
    feedback('私聊设置已保存；只影响私聊 Admin，群配置不变。');
  });

armConfirm($('clear-secret'), {
  confirmText: '确认清除？',
  onConfirm: async () => {
    await save('pause');
    await api('/secrets/' + key(selected), { method: 'DELETE' });
    await secretStatus();
    feedback('凭证已清除并暂停。');
  }
});
$('add-bot').onclick = () =>
  act(async () => {
    config = await readConfig();
    const id = ids.find((id) => !config.bots.some((b) => b.id === id));
    if (!id) throw new Error('最多四个机器人。');
    await commit({
      id,
      name: '机器人 ' + id.slice(3),
      appId: '',
      enabled: false,
      paused: false,
      sandbox: false,
      groupMode: 'all',
      groups: []
    });
    switchBot(id);
    refreshUsageInBackground();
    feedback('已添加机器人。');
  });
armConfirm($('remove-bot'), {
  confirmText: '确认删除？',
  onConfirm: async () => {
    const id = selected;
    await save('pause');
    if (botState()?.connection !== 'idle') throw new Error('连接尚未停止，未删除。');
    await api('/secrets/' + key(id), { method: 'DELETE' });
    const current = await readConfig();
    current.bots = current.bots.filter((b) => b.id !== id);
    await writeConfig(current);
    switchBot(current.bots[0]?.id || '');
    refreshUsageInBackground();
    feedback('机器人已删除；历史任务与发送去重记录保留。');
  }
});

act(async () => {
  config = await readConfig();
  await secretStatus();
  switchBot(config.bots[0]?.id || '');
  await api('/wake');
  const result = await Promise.allSettled([loadProjects(), request('snapshot'), loadUsage()]);
  if (result[1].status === 'fulfilled') snapshot = result[1].value;
  for (const x of result) if (x.status === 'rejected') throw x.reason;
});
