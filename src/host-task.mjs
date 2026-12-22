import { fault } from './controller.mjs';

export function routeMatchesTask(task, desiredRoute) {
  if (!task || !desiredRoute || typeof desiredRoute !== 'object') return false;
  // Smart route (modelGroup) bindings are not exposed on task.resolvedConfig;
  // keep calling setModel so the host can evaluate or maintain the group binding.
  if (desiredRoute.modelGroup) return false;
  const current = task.resolvedConfig && typeof task.resolvedConfig === 'object'
    ? task.resolvedConfig
    : (task.route && typeof task.route === 'object' ? task.route : null);
  if (!current || current.modelGroup) return false;
  const normKind = k => (k === 'claude-code' ? 'cc' : k);
  const normEffort = v => (typeof v === 'string' ? v : '');
  const normFast = v => (v === 'ultrafast' ? 'ultrafast' : v === true);
  const normDevice = v => (typeof v === 'string' && v && v !== 'local' ? v : undefined);
  return normKind(current.agentKind) === normKind(desiredRoute.agentKind)
    && (current.providerId || '') === (desiredRoute.providerId || '')
    && current.model === desiredRoute.model
    && normEffort(current.effort) === normEffort(desiredRoute.effort)
    && normFast(current.fastMode) === normFast(desiredRoute.fastMode)
    && normDevice(current.agentDeviceId) === normDevice(desiredRoute.agentDeviceId);
}

// Read the public pipe envelope: Electron contextBridge can discard custom
// properties on Errors thrown by the convenience API. Never authorize by text.
export async function getHostTask(taskId) {
  const result = await cindy.send({ type: 'tasks-request', kind: 'get', taskId });
  if (result?.ok === true) return result.data;
  const code = result?.ok === false && typeof result.error?.code === 'string' && result.error.code.trim()
    ? result.error.code.trim() : 'SOURCE_UNCERTAIN';
  throw fault(code, result?.error?.message || '宿主任务来源查询未确认。');
}

export async function setHostTaskModel({ taskId, expectedRevision, route }) {
  let result;
  try {
    result = await cindy.send({ type: 'tasks-request', kind: 'setModel', taskId, expectedRevision, route });
  } catch (error) {
    throw fault(error?.code || 'MODEL_SYNC_FAILED', error?.message);
  }
  if (result?.ok === true) return result.data;
  const code = result?.ok === false && typeof result.error?.code === 'string' && result.error.code.trim()
    ? result.error.code.trim() : 'MODEL_SYNC_FAILED';
  throw fault(code, result?.error?.message || '群模型同步失败，消息尚未投递。');
}
