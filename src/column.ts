import { batchLimit, dateTextLimit } from './lib/errors.ts';

export const columnClient = String.raw`
  function waitForRetry(header, signal, progress) {
    const seconds = header && /^\d+$/.test(header) ? Number(header) : NaN;
    const delay = Number.isFinite(seconds)
      ? seconds * 1000
      : Math.max(0, (Date.parse(header) || Date.now() + 60000) - Date.now());
    progress('Rate limited. Retrying this group in ' + Math.ceil(delay / 1000) + ' seconds.');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel);
        resolve();
      }, delay);
      function cancel() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) cancel();
    });
  }

  async function readColumn(values, send, progress, signal) {
    const { column = '', ...settings } = values;
    const lines = column.split(/\r?\n/);
    if (lines.length > 2000) throw new Error('Use at most 2,000 rows, including blank rows.');
    const indexes = [];
    const results = lines.map((text, index) => {
      if (text.length > ${dateTextLimit})
        throw new Error('Row ' + (index + 1) + ' exceeds ${dateTextLimit} characters.');
      if (text.trim()) indexes.push(index);
      return { text: '', normalized_iso: '', resolution: 'blank' };
    });
    const orders = ['DMY', 'MDY', 'YMD', 'YDM'];
    const possible = new Set(orders);
    const supported = new Set(orders);
    const witnesses = [];
    let invalid = false;
    for (let start = 0; start < indexes.length; start += ${batchLimit}) {
      const group = indexes.slice(start, start + ${batchLimit});
      const request = {
        method: 'POST',
        path: '/v1/interpret?compact=1',
        body: { ...settings, texts: group.map(i => lines[i]) },
      };
      let response;
      do {
        signal.throwIfAborted();
        progress(
          'Reading ' + (start + 1) + '–' + (start + group.length) + ' of ' + indexes.length + ' nonblank rows…',
          start,
          indexes.length,
        );
        response = await send(request);
        if (response.status === 429) await waitForRetry(response.headers.get('Retry-After'), signal, progress);
      } while (response.status === 429);
      if (!response.ok) throw Object.assign(new Error(response.data.error.message), response.data.error);
      const rows = response.data.results;
      for (const [position, row] of rows.entries()) {
        const index = group[position];
        results[index] = { ...row, text: lines[index] };
        if (row.resolution === 'invalid') invalid = true;
        if (['explicit_format', 'invalid'].includes(row.resolution)) continue;
        const matches = row.readings.map(reading => reading.order);
        const before = possible.size;
        for (const order of orders) {
          if (matches.includes(order)) continue;
          possible.delete(order);
          if (row.resolution !== 'inferred_century') supported.delete(order);
        }
        if (possible.size < before) witnesses.push({ number: index + 1, matches });
        if (!possible.size) {
          // A vague row may have narrowed the set without causing the conflict.
          const conflict = witnesses.slice();
          for (const witness of witnesses) {
            const others = conflict.filter(item => item !== witness);
            if (!orders.some(order => others.every(item => item.matches.includes(order)))) {
              conflict.splice(conflict.indexOf(witness), 1);
            }
          }
          throw new Error(
            'Conflicting date orders in rows ' +
              conflict.map(item => item.number).join(', ') +
              '. Check these rows before exporting.',
          );
        }
      }
      progress(
        'Checked ' + (start + group.length) + ' of ' + indexes.length + ' nonblank rows.',
        start + group.length,
        indexes.length,
      );
    }
    // Recheck the entire column, including groups that had no decisive evidence.
    const singleOrder = !invalid && possible.size === 1 && supported.size === 1 ? [...possible][0] : null;
    for (const row of results) {
      if (!['column_order', 'ambiguous', 'conflicting_orders', 'unambiguous'].includes(row.resolution)) continue;
      const dates = new Set(row.readings.filter(r => !singleOrder || r.order === singleOrder).map(r => r.date));
      row.normalized_iso = dates.size === 1 ? [...dates][0] : null;
      row.requires_confirmation = dates.size !== 1;
      row.resolution = !row.normalized_iso
        ? 'ambiguous'
        : new Set(row.readings.map(r => r.date)).size > 1
          ? 'column_order'
          : 'unambiguous';
    }
    return { results, summary: { total: indexes.length, singleOrder } };
  }

  function exportColumn(rows, format, includeInput, bom) {
    const separator = format === 'tsv' ? '\t' : ',';
    const cell = value => {
      let text = String(value);
      if (/^[\t\r]|^\s*[=+@-]/.test(text)) text = "'" + text;
      return /["\r\n]/.test(text) || text.includes(separator) ? '"' + text.replaceAll('"', '""') + '"' : text;
    };
    const header = includeInput ? ['input', 'iso', 'status'] : ['iso'];
    const records = rows.map(row => {
      const date = row.normalized_iso || '';
      const fields = includeInput ? [row.text, date, row.resolution === 'blank' ? '' : row.resolution] : [date];
      return fields.map(cell).join(separator);
    });
    return (bom ? '\uFEFF' : '') + [header.join(separator), ...records].join('\r\n') + '\r\n';
  }
`;
