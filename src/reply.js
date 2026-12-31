async function sourceRequest(name, args) {
  if (!ready || busy) throw Error('拾遗忙碌中，请稍后再试。');
  const r = await app.callServerTool({ name, arguments:args }, {
    timeout:60000, maxTotalTimeout:60000, signal:controller.signal,
  });
  if (r?.isError) return {error:r.content?.find(x => x.type === 'text')?.text || '操作失败'};
  return r?.structuredContent;
}
// Keep draft state in this view only. Never transfer text to another source.
const editors = new Map();
function mountReply(row, detail, actions, trigger, focus = false) {
  let state = editors.get(row.id);
  const choices = [...new Map(row.sources.filter(s => !s.archived && s.session && s.key)
    .map(s => [s.key, s])).values()];
  if (!choices.length || (!state && !focus)) return;
  if (!state) {
    state = { key: choices[0].key, drafts: new Map(), pending: false };
    editors.set(row.id, state);
  }
  if (!choices.some(s => s.key === state.key)) {
    editors.delete(row.id);
    return;
  }
  detail.querySelector('.lookup')?.remove();
  actions.hidden = true;
  trigger.setAttribute('aria-expanded', 'true');
  const box = el('div', '', 'replyBox');
  const dest = el('select');
  dest.setAttribute('aria-label', '选择原会话');
  for (const s of choices) {
    const option = el('option', s.title + ' · ' + s.device);
    option.value = s.key;
    dest.append(option);
  }
  dest.value = state.key;
  const field = el('textarea');
  field.rows = 2;
  field.maxLength = 4000;
  field.placeholder = '继续这段对话…';
  field.setAttribute('aria-label', '回复内容');
  const hint = el('span', '', 'replyHint');
  hint.setAttribute('role', 'status');
  const close = (message) => {
    if (state.pending || editors.get(row.id) !== state) return;
    editors.delete(row.id);
    box.remove();
    actions.hidden = false;
    trigger.setAttribute('aria-expanded', 'false');
    if (message) {
      const receipt = el('div', message, 'replyReceipt');
      receipt.setAttribute('role', 'status');
      detail.insertBefore(receipt, actions);
    }
    if (focus || detail.contains(document.activeElement))
      trigger.focus({preventScroll:true});
  };
  const cancel = btn('取消', () => close(), 'quiet');
  const send = btn('发送', async () => {
    if (state.pending || send.disabled || !field.value.trim()) return;
    state.pending = true;
    paint();
    let answer;
    try {
      answer = await sourceRequest('reply_source', {
        id: row.id, rev: db.rev, key: state.key, message: field.value,
      });
    } catch {}
    state.pending = false;
    if (answer?.accepted) {
      state.close(answer.queued ? '消息已排队' : '已发送到原会话');
    } else {
      state.error = answer?.error || '送达状态未知，请先查看原会话，避免重复发送。';
      state.paint();
    }
  }, 'primary');
  state.close = close;
  state.paint = paint;
  const shortcut = /Mac/.test(navigator.platform) ? '⌘ + Enter' : 'Ctrl + Enter';
  send.title = shortcut + ' 发送';
  function paint() {
    field.readOnly = !!state.error || state.pending;
    dest.disabled = !!state.error || state.pending;
    cancel.disabled = state.pending;
    cancel.textContent = state.error ? '收起' : '取消';
    send.disabled = field.readOnly || !field.value.trim();
    send.hidden = !!state.error;
    send.textContent = state.pending ? '发送中…' : '发送';
    hint.textContent = state.error || shortcut + ' 发送';
    hint.classList.toggle('error', !!state.error);
  }
  function resize() {
    field.style.height = 'auto';
    field.style.height = Math.min(192, Math.max(64,field.scrollHeight + 2)) + 'px';
  }
  field.oninput = () => {
    state.drafts.set(state.key, field.value);
    resize();
    paint();
  };
  field.onkeydown = e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (!e.repeat) send.click();
    }
  };
  dest.onchange = () => {
    state.key = dest.value;
    field.value = state.drafts.get(state.key) || '';
    resize();
    paint();
    field.focus();
  };
  field.value = state.drafts.get(state.key) || '';
  const footer = el('div', '', 'replyFooter');
  footer.append(hint, cancel, send);
  box.append(choices.length > 1 ? dest : el('div', '回复 · ' + choices[0].title + ' · ' + choices[0].device, 'replyTarget'), field, footer);
  detail.querySelector('.replyReceipt')?.remove();
  detail.append(box);
  paint();
  requestAnimationFrame(() => {
    if (!box.isConnected) return;
    resize();
    if (focus) {
      field.focus({preventScroll:true});
      box.scrollIntoView({block:'nearest'});
    }
  });
}
