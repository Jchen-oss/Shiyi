// Accept only sources still attached to the exact displayed board revision.
// Never allow the caller to supply an arbitrary destination or a creation request.
function sourceTarget(db, args) {
  if (args.rev !== db.rev) throw Error('STALE');
  const row = projectBoard(db).find(x => x.id === args.id);
  const source = row?.sources.find(s => s.key === args.key);
  if (!source || !source.session || !source.key) throw Error('ITEM');
  const [sessionId, deviceId, extra] = source.key.split('@');
  if (!/^[\w-]+$/.test(sessionId) || !deviceId || !/^[\w-]+$/.test(deviceId) ||
      extra !== undefined || ![sessionId, deviceId + '::' + sessionId].includes(source.session))
    throw Error('TARGET');
  return {
    source,
    address: deviceId === 'local' ? {sessionId} : {sessionId, deviceId},
    target: deviceId === 'local' ? sessionId : deviceId + '::' + sessionId,
  };
}
async function sessionAction(db, name, args) {
  const {source, address, target} = sourceTarget(db, args);
  if (name === 'open_source') {
    try {
      const answer = await cindy.observe.openSession(address);
      if (!answer?.opened) throw Error();
      return result('已打开原会话。', {opened:true});
    } catch { throw Error('TARGET'); }
  }
  if (source.archived || db.live?.[source.key]?.archived) throw Error('ARCHIVED');
  if (typeof args.message !== 'string' || !args.message.trim() || args.message.length > 4000)
    throw Error('MESSAGE');
  let raw, receipt;
  try {
    raw = await cindy.host.call('cindy_helper','send_to_session',{
      target_session_id:target, message:args.message.trim(),
    });
    receipt = JSON.parse(raw?.content?.find(x => x.type === 'text')?.text || 'null');
  } catch { throw Error('UNCERTAIN'); }
  if (raw?.isError || receipt?.ok === false) {
    const code = receipt?.errorCode || receipt?.code || receipt?.error?.code || '';
    throw Error(/^(NOT_FOUND|TARGET_UNAVAILABLE|REMOTE_UNSUPPORTED|PERMISSION_DENIED|INVALID_ARGS|REMOTE_OFFLINE|DEVICE_OFFLINE|UNSUPPORTED_CAPABILITY)$/.test(code) ? 'REJECTED' : 'UNCERTAIN');
  }
  if (receipt?.ok !== true || receipt.target_session_id !== target ||
      !['queued','already-active','resumed','steered','accepted'].includes(receipt.wake_kind))
    throw Error('UNCERTAIN');
  const queued = receipt.wake_kind === 'queued';
  return result(queued ? '已加入原会话队列。' : '已发送到原会话。', {accepted:true, queued});
}
