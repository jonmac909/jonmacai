// Emily calls page (src/emily_calls.js): read-only, GET only.
(() => {
  const API = '/dash/api/emily-calls';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (iso) => { if (!iso) return '-'; const d = new Date(iso); return isNaN(d) ? '-' : d.toLocaleString('en-US', { timeZone: 'America/Vancouver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); };
  const fmtDur = (s) => (s == null ? '-' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
  const fmtPhone = (p) => { const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p || ''); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (p || '-'); };
  let win = '7d'; let loading = false;

  function kpi(n, l, cls = '') { return `<div class="kpi ${cls}"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`; }
  function render(d) {
    const rs = d.recording?.status || 'unknown';
    const recLabel = rs === 'on' ? 'ON' : rs === 'off' ? 'OFF' : 'Unknown';
    const t = d.totals || {};
    $('kpis').innerHTML = [
      kpi(t.calls ?? '-', `Calls (${t.outbound ?? 0} out, ${t.inbound ?? 0} in)`),
      kpi(t.connected ?? '-', 'Connected', ''),
      kpi((t.no_answer ?? 0) + (t.voicemail ?? 0) + (t.failed ?? 0), `No answer ${t.no_answer ?? 0} / VM ${t.voicemail ?? 0} / failed ${t.failed ?? 0}`),
      kpi(t.recordings ?? '-', 'Recordings'),
      kpi(recLabel, "Emily's recording setting (read only)", `rec-${rs}`),
    ].join('');
    const rows = d.rows || [];
    if (!rows.length) { $('list').innerHTML = `<div class="empty">No calls in this window.</div>`; return; }
    const recCell = (r) => (r.recording ? `<audio controls preload="none" src="${esc(r.recording.url)}"></audio><br><a href="${esc(r.recording.url)}" target="_blank" rel="noopener">Open recording</a>` : `<span class="none">${rs === 'off' ? 'Recording off' : 'None'}</span>`);
    $('list').innerHTML = `<table><thead><tr><th>Date / time</th><th>Lead / phone</th><th>Status</th><th>Duration</th><th>Outcome</th><th>Recording</th></tr></thead><tbody>${rows.map((r) => `<tr>
      <td data-l="When">${esc(fmtTime(r.started_at))}<div class="dir">${r.direction === 'inbound' ? 'Inbound' : 'Outbound'}</div></td>
      <td data-l="Lead">${r.lead?.name ? `<span class="lead">${esc(r.lead.name)}</span><br>` : ''}${esc(fmtPhone(r.phone))}</td>
      <td data-l="Status"><span class="pill ${esc(String(r.status).replace(/\s+/g, '-'))}">${esc(r.status)}</span></td>
      <td data-l="Duration" class="num">${esc(fmtDur(r.duration_s))}</td>
      <td data-l="Outcome">${esc(r.outcome || '-')}${r.summary ? `<div class="summary">${esc(r.summary)}</div>` : ''}</td>
      <td data-l="Recording">${recCell(r)}</td></tr>`).join('')}</tbody></table>`;
  }
  async function load() {
    if (loading) return; loading = true;
    const st = $('status'); st.className = 'status'; st.textContent = 'Loading...';
    try {
      const res = await fetch(`${API}?window=${encodeURIComponent(win)}`, { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 401) { location.href = '/dash/'; return; }
      const d = await res.json();
      if (!d.ok) {
        st.className = 'status err';
        st.textContent = d.error === 'telnyx_key_missing' ? 'Telnyx key is not set on the Worker, so no call data can be read.' : d.error === 'assistant_not_set' ? 'No Emily assistant is set in the B2B settings.' : `Could not load (${d.error || res.status}).`;
        render(d); return;
      }
      render(d);
      st.textContent = `Updated ${fmtTime(d.generated_at)}${d.warnings?.length ? ` - note: ${d.warnings.join('; ')}` : ''}`;
    } catch (e) { st.className = 'status err'; st.textContent = 'Could not load. Check the connection and press Refresh.'; }
    finally { loading = false; }
  }
  document.querySelectorAll('.windows button').forEach((b) => b.addEventListener('click', () => {
    win = b.dataset.w; document.querySelectorAll('.windows button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load();
  }));
  $('refresh').addEventListener('click', load);
  load();
})();
