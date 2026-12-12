import { columnClient } from './column.ts';
import { catalog, localeTags, numberingSystems } from './lib/catalog.ts';
import { supportedCalendars, styles } from './lib/locales.ts';
import { timeZoneIds } from './lib/zones.ts';
import { openapi } from './openapi.ts';

const escape = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const calendarNames = new Intl.DisplayNames('en', { type: 'calendar' });
const option = (value: string, label = value, selected = false) =>
  `<option value="${escape(value)}" dir="auto"${selected ? ' selected' : ''}>${escape(label)}</option>`;
const localeOptions = catalog
  .map(item => option(item.tag, `${item.nativeName} · ${item.tag}`, item.tag === 'en-GB'))
  .join('');
const calendarOptions = supportedCalendars
  .map(id => option(id, `${calendarNames.of(id) ?? id} · ${id}`, id === 'gregory'))
  .join('');
const zoneGroups = [...new Set(timeZoneIds.map(id => (id.includes('/') ? id.split('/')[0] : 'Other')))];
const zoneOptions = zoneGroups
  .map(
    region =>
      `<optgroup label="${region}">${timeZoneIds
        .filter(id => (id.includes('/') ? id.split('/')[0] : 'Other') === region)
        .map(id => option(id, id, id === 'UTC'))
        .join('')}</optgroup>`,
  )
  .join('');
const localeControl = (id: string) =>
  `<div class="field"><label for="${id}">Locale</label><input type="search" id="${id}-filter" data-filter="${id}" aria-label="Filter locales" placeholder="Filter locales"><select id="${id}" name="locale" data-catalog="locales">${localeOptions}</select></div>`;
const formatControl = (id: string) => `<div class="field"><label for="${id}">Input format</label>
    <select id="${id}" name="input_format">${option('auto', 'Auto · protect ISO dates')}${option('iso', 'ISO only · YYYY-MM-DD')}${option('numeric', 'Numeric · try all orders')}</select></div>`;
const eraControl = (id: string) =>
  `<div class="field"><label for="${id}">Input era</label><select id="${id}" name="era">${option('auto', 'Auto detect')}${option('ce', 'Common Era (CE)')}${option('be', 'Buddhist Era (BE)')}</select></div>`;

const workControls = (mode: string) => `
  ${localeControl(mode + '-locale')}
  <div><label for="${mode}-weekend">Weekend</label>
    <select id="${mode}-weekend" name="weekend">
      ${option('locale', 'Use locale region')}${option('sat,sun', 'Saturday and Sunday')}${option('fri,sat', 'Friday and Saturday')}
      ${option('thu,fri', 'Thursday and Friday')}${option('sun', 'Sunday only')}${option('fri', 'Friday only')}${option('none', 'No weekend')}
    </select>
  </div>
  <div class="span-2"><label for="${mode}-holidays">Holidays (optional)</label>
    <input id="${mode}-holidays" name="holidays" dir="ltr" placeholder="2027-01-01,2027-01-04" aria-describedby="${mode}-hint">
    <p class="small" id="${mode}-hint">Up to 100 YYYY-MM-DD dates separated by commas.</p>
  </div>`;

interface DocOperation {
  summary: string;
  description: string;
  parameters: { name: string; required: boolean; description: string; schema: Record<string, unknown> }[];
  responses: { '200': { content: Record<string, { example?: unknown }> } };
  'x-example-request': { path: string; method?: string; body?: unknown };
  requestBody?: unknown;
}
const docPaths: Record<string, Record<string, DocOperation>> = openapi.paths;
function reference(): string {
  return Object.entries(docPaths)
    .map(([path, methods]) =>
      Object.entries(methods)
        .map(([method, operation]) => {
          const parameters = operation.parameters
            .map(param => {
              const schema = param.schema;
              const choices = Array.isArray(schema.enum)
                ? schema.enum.length > 12
                  ? 'See OpenAPI for supported values.'
                  : schema.enum.join(', ')
                : '';
              return `<tr><th scope="row"><code>${escape(param.name)}</code>${param.required ? ' <span class="tag">required</span>' : ''}</th><td>${escape(param.description)}${choices ? '<br><small>' + escape(choices) + '</small>' : ''}</td></tr>`;
            })
            .join('');
          const content = operation.responses['200'].content;
          const response = Object.values(content)[0]?.example;
          const request = operation['x-example-request'];
          const curl = request.body
            ? `curl -X POST "$BASE_URL${request.path}" -H 'Content-Type: application/json' -d '${JSON.stringify(request.body)}'`
            : `curl "$BASE_URL${request.path}"`;
          const excerpt = path === '/' || path === '/openapi.json';
          const example = typeof response === 'string' ? response : JSON.stringify(response, null, 2);
          const long = typeof response !== 'string' && example.length > 8000;
          const excerptLabel = excerpt ? ' · excerpt' : long ? ' · first entries' : '';
          const preview = long
            ? JSON.stringify(
                response,
                (_, value: unknown) => (Array.isArray(value) ? value.slice(0, 2) : value),
                2,
              )
            : example;
          const body = operation.requestBody
            ? `<details><summary>JSON request body schema</summary><pre dir="ltr">${escape(JSON.stringify(operation.requestBody, null, 2))}</pre></details>`
            : '';
          return `<details class="endpoint">
            <summary>
              <span class="method">${method.toUpperCase()}</span>
              <code>${escape(path)}</code>
              <span class="endpoint-title">${escape(operation.summary)}</span>
            </summary>
            <div class="endpoint-body">
              ${operation.description ? '<p>' + escape(operation.description) + '</p>' : ''}
              <div class="table-wrap" tabindex="0"><table><caption>Request parameters</caption><tbody>${parameters}</tbody></table></div>
              ${body}
              <h4>Example request</h4><pre dir="ltr">${escape(curl)}</pre>
              <h4>Example response${excerptLabel}</h4><pre dir="ltr">${escape(preview)}</pre>
              <p>Possible status codes include ${Object.keys(operation.responses).join(', ')}.
                <a href="/openapi.json">Complete schemas and headers</a>.</p>
            </div>
          </details>`;
        })
        .join(''),
    )
    .join('');
}

const client = String.raw`
(function () {
  'use strict';
  ${columnClient}
  const progressBar = document.getElementById('column-progress');
  const progressPanel = document.getElementById('progress-panel');
  const errorSummary = document.getElementById('form-error');
  const result = document.getElementById('result');
  const exportsPanel = document.getElementById('exports');
  function direction(locale) {
    const tag = new Intl.Locale(locale);
    return (
      (tag.getTextInfo?.() || tag.textInfo)?.direction ||
      (['Arab', 'Hebr', 'Thaa', 'Nkoo', 'Adlm', 'Syrc'].includes(tag.maximize().script) ? 'rtl' : 'ltr')
    );
  }
  function showError(form, error) {
    const control = field(form, error.field) || (form === forms.column && field(form, 'column'));
    errorSummary.textContent = error.message || 'The request could not be completed.';
    answer.textContent = '';
    if (control) {
      const advanced = control.closest('details');
      if (advanced) advanced.open = true;
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute(
        'aria-describedby',
        ((control.getAttribute('aria-describedby') || '') + ' form-error').trim(),
      );
      control.focus();
    } else errorSummary.focus();
  }
  const forms = {
    read: document.getElementById('read-form'),
    column: document.getElementById('column-form'),
    write: document.getElementById('write-form'),
    diff: document.getElementById('diff-form'),
    add: document.getElementById('add-form'),
  };
  const tabs = Array.from(document.querySelectorAll('[role=tab]'));
  let active = 'read',
    csvRows = [],
    copyCurl = '',
    copyJson = '',
    controller;
  const answer = document.getElementById('answer'),
    detail = document.getElementById('result-detail'),
    warnings = document.getElementById('warnings');
  const status = document.getElementById('copy-status');
  const initial = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (fragment.has('mode') || fragment.has('column')) {
    for (const [key, value] of fragment) initial.set(key, value);
  }
  if (location.search || fragment.has('mode') || fragment.has('column')) {
    history.replaceState(null, '', location.pathname);
  }
  const embedded = JSON.parse(document.getElementById('catalog-data').textContent);
  function field(form, name) {
    return form.elements.namedItem(name);
  }
  function set(form, name, value) {
    const control = field(form, name);
    if (!control || value === undefined || !control.name) return;
    if (control.tagName === 'SELECT' && !Array.from(control.options).some(option => option.value === value))
      return;
    control.value = value;
  }
  function browserLocale(tags) {
    const browser = Intl.getCanonicalLocales(navigator.language || 'en')[0];
    return tags.includes(browser)
      ? browser
      : tags.find(tag => new Intl.Locale(tag).language === new Intl.Locale(browser).language) || 'en-GB';
  }
  function replaceOptions(select, options) {
    const previous = select.value;
    select.replaceChildren();
    for (const item of options) {
      const option = document.createElement('option');
      option.value = item.value;
      option.dir = 'auto';
      option.textContent = item.label;
      select.append(option);
    }
    if (options.some(item => item.value === previous)) select.value = previous;
  }
  function buildLocales(tags) {
    if (!Intl.DisplayNames) return;
    const options = tags.map(tag => ({
      value: tag,
      label:
        (new Intl.DisplayNames(tag, { type: 'language' }).of(new Intl.Locale(tag).baseName) || tag) +
        ' · ' +
        tag,
    }));
    document.querySelectorAll('[data-catalog=locales]').forEach(select => {
      replaceOptions(select, options);
      select.value = browserLocale(tags);
    });
  }
  function buildZones() {
    if (!Intl.supportedValuesOf) return;
    const select = document.getElementById('read-tz');
    select.replaceChildren();
    const groups = new Map();
    const locale = navigator.language || 'en';
    for (const tz of ['UTC', ...Intl.supportedValuesOf('timeZone')]) {
      const region = tz.includes('/') ? tz.split('/')[0] : 'Other';
      let group = groups.get(region);
      if (!group) {
        group = document.createElement('optgroup');
        group.label = region;
        groups.set(region, group);
        select.append(group);
      }
      const option = document.createElement('option');
      option.value = tz;
      option.dir = 'auto';
      let name = tz;
      try {
        name = new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: 'longGeneric' })
          .formatToParts(new Date())
          .find(p => p.type === 'timeZoneName').value;
      } catch {}
      option.textContent = tz + ' · ' + name;
      group.append(option);
    }
    select.value = initial.get('tz') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    if (!select.value) select.value = 'UTC';
  }
  function share() {
    const params = new URLSearchParams({ mode: active });
    for (const [key, value] of new FormData(forms[active])) if (value !== '') params.set(key, value);
    const link = location.origin + location.pathname + '#' + params;
    if (link.length > 8192) {
      status.textContent = 'The link exceeds 8,192 characters. Copy JSON or CSV instead.';
      return;
    }
    if (
      confirm(
        'Anyone with this link can read all the dates and settings in this form. Links may remain in browser history. Only share non-sensitive data. Copy this link?',
      )
    ) {
      copy(link);
    }
  }
  function resetResult() {
    if (controller) controller.abort();
    progressPanel.hidden = true;
    errorSummary.textContent = '';
    document.querySelectorAll('[aria-invalid]').forEach(control => {
      control.removeAttribute('aria-invalid');
      const previous = control.getAttribute('aria-describedby').replace('form-error', '').trim();
      if (previous) control.setAttribute('aria-describedby', previous);
      else control.removeAttribute('aria-describedby');
    });
    document.getElementById('result').hidden = true;
    csvRows = [];
    copyCurl = '';
    copyJson = '';
    status.textContent = '';
    exportsPanel.hidden = true;
    detail.replaceChildren();
    warnings.replaceChildren();
    document.getElementById('json').textContent = '';
    document.getElementById('curl').textContent = '';
  }
  function activate(mode) {
    if (!Object.hasOwn(forms, mode)) mode = 'read';
    if (active !== mode) resetResult();
    active = mode;
    for (const [id, form] of Object.entries(forms)) form.closest('[role=tabpanel]').hidden = id !== mode;
    tabs.forEach(tab => {
      const selected = tab.dataset.mode === mode;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab.dataset.mode));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        tabs[next].focus();
        activate(tabs[next].dataset.mode);
      }
    });
  });
  const filters = document.querySelectorAll('[data-filter]');
  function filterOptions(input) {
    const select = document.getElementById(input.dataset.filter);
    const term = input.value.trim().toLocaleLowerCase();
    if (!select.dataset.fullList) select.dataset.fullList = select.innerHTML;
    const oldValue = select.value;
    select.innerHTML = select.dataset.fullList;
    for (const option of Array.from(select.options)) {
      if (term && option.value !== oldValue && !option.textContent.toLocaleLowerCase().includes(term))
        option.remove();
    }
    for (const group of select.querySelectorAll('optgroup')) if (!group.children.length) group.remove();
    select.value = oldValue;
  }
  filters.forEach(input => input.addEventListener('input', () => filterOptions(input)));
  function quote(value) {
    const q = String.fromCharCode(39);
    return (
      q +
      String(value)
        .split(q)
        .join(q + String.fromCharCode(92) + q + q) +
      q
    );
  }
  function requestFor(mode, form) {
    const values = Object.fromEntries(new FormData(form));
    for (const key of Object.keys(values)) if (values[key] === '') delete values[key];
    if (mode === 'column') return values;
    const path = { read: '/v1/interpret', write: '/v1/format', diff: '/v1/diff', add: '/v1/add' }[mode];
    return { path: path + '?' + new URLSearchParams(values).toString(), method: 'GET' };
  }
  function table(headers, rows) {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.tabIndex = 0;
    const table = document.createElement('table'),
      head = document.createElement('thead'),
      tr = document.createElement('tr');
    for (const label of headers) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      tr.append(th);
    }
    head.append(tr);
    table.append(head);
    const body = document.createElement('tbody');
    for (const row of rows) {
      const line = document.createElement('tr');
      for (const [index, value] of row.entries()) {
        const cell = document.createElement('td');
        cell.dir = 'auto';
        const caption = document.createElement('span');
        caption.className = 'cell-label';
        caption.setAttribute('aria-hidden', 'true');
        caption.textContent = headers[index];
        cell.append(caption);
        const isolated = document.createElement('bdi');
        isolated.dir = 'auto';
        isolated.textContent = String(value ?? '—');
        cell.append(isolated);
        line.append(cell);
      }
      body.append(line);
    }
    table.append(body);
    wrap.append(table);
    detail.append(wrap);
  }
  function warn(message) {
    const p = document.createElement('p');
    p.className = 'notice';
    p.textContent = message;
    warnings.append(p);
  }
  function showCalendar(data) {
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    warn(
      data.rule +
        ' Weekend: ' +
        (data.weekend.map(i => names[i - 1]).join(', ') || 'none') +
        '. Holidays applied: ' +
        data.holidays_applied +
        '.',
    );
  }
  function render(mode, data) {
    detail.replaceChildren();
    warnings.replaceChildren();
    csvRows = [];
    exportsPanel.hidden = true;
    if (mode === 'read') {
      const dates = [...new Set(data.readings.map(r => r.date))];
      const labels = [...new Set(data.readings.map(r => r.label))];
      answer.textContent = data.valid
        ? data.ambiguous
          ? labels.length === 2
            ? labels.map(label => '\u2068' + label + '\u2069').join(' or ')
            : dates.length + ' possible dates'
          : labels[0]
        : 'No valid calendar date.';
      table(
        ['Order / rule', 'Input era', 'Gregorian ISO', 'Weekday', 'Clear label'],
        data.readings.map(r => [
          ['NUMERIC_DATE', 'TEXTUAL_DATE'].includes(data.rule)
            ? r.order
            : data.rule.replaceAll('_', ' ').toLowerCase(),
          r.era,
          r.date,
          r.weekday,
          r.label,
        ]),
      );
      if (data.likely) {
        const p = document.createElement('p');
        const label = document.createElement('bdi');
        label.dir = 'auto';
        label.lang = data.locale;
        label.textContent = data.likely.label;
        p.append('Preferred reading: ', label, ' (' + data.likely.era + ' input).');
        detail.prepend(p);
      }
      if (data.time)
        table(
          ['Matched rule', 'Time', 'UTC offset', 'Instant'],
          [[data.rule, data.time, data.offset, data.instant]],
        );
      if (data.ambiguous || data.yearWindow) warn(data.confidence);
      for (const text of new Set(data.readings.map(r => r.explanation)))
        if (data.readings.some(r => r.era === 'BE') || !['NUMERIC_DATE', 'TEXTUAL_DATE'].includes(data.rule))
          warn(text);
      if (!data.valid)
        for (const item of data.invalidReadings) warn(item.order + ' / ' + item.era + ': ' + item.reason);
    }
    if (mode === 'column') {
      const resolved = data.results.filter(item => item.normalized_iso).length;
      answer.textContent = resolved + ' of ' + data.summary.total + ' rows resolved.';
      const p = document.createElement('p');
      p.textContent =
        'Detected column order: ' + (data.summary.singleOrder || 'not uniquely established') + '.';
      detail.append(p);
      table(
        ['Row', 'Original text', 'Gregorian ISO', 'Status'],
        data.results.map((item, i) => [
          i + 1,
          item.text,
          item.normalized_iso,
          item.error ? item.error.message : item.resolution.replaceAll('_', ' '),
        ]),
      );
      if (resolved < data.summary.total)
        warn(
          'Unresolved rows stay blank in the ISO column. Add a value that identifies the order, or confirm the source convention. Era ambiguity also requires a decision.',
        );
      csvRows = data.results;
      exportsPanel.hidden = false;
    }
    if (mode === 'write') {
      answer.textContent = data.formats ? data.formats.unambiguous : String(data.formatted);
      table(['Format', 'Value'], Object.entries(data.formats || { [data.style]: data.formatted }));
      const p = document.createElement('p');
      p.textContent = 'Gregorian input: ' + data.date + ' · Output calendar: ' + data.calendar;
      detail.prepend(p);
    }
    if (mode === 'diff') {
      answer.textContent = new Intl.NumberFormat(data.locale).format(data.days) + ' days between the dates.';
      table(
        ['Calendar years', 'Calendar months', 'Remaining days', 'Business days'],
        [[data.calendar.years, data.calendar.months, data.calendar.days, data.businessDays]],
      );
      showCalendar(data);
    }
    if (mode === 'add') {
      answer.textContent = data.formatted;
      table(
        ['Gregorian result', 'Months', 'Calendar days', 'Business days'],
        [[data.date, data.months, data.days, data.businessDays]],
      );
      showCalendar(data);
    }
  }
  async function submit(mode, reopening = false) {
    const form = forms[mode],
      button = form.querySelector('button[type=submit]');
    resetResult();
    controller = new AbortController();
    const current = controller;
    button.disabled = true;
    answer.textContent = 'Working…';
    document.getElementById('result').hidden = false;
    status.textContent = '';
    const commands = [],
      responses = [];
    async function send(req) {
      const url = location.origin + req.path;
      const response = await fetch(location.origin + req.path, {
        method: req.method,
        signal: current.signal,
        ...(req.body
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req.body) }
          : {}),
      });
      if (mode === 'column' && response.status === 429) return response;
      if (!response.headers.get('content-type')?.includes('application/json'))
        throw new Error('Service unavailable. Try again later.');
      const data = await response.json();
      current.signal.throwIfAborted();
      commands.push(
        'curl ' +
          (req.body ? '-X POST ' : '') +
          quote(url) +
          (req.body ? " -H 'Content-Type: application/json' -d " + quote(JSON.stringify(req.body)) : ''),
      );
      responses.push(data);
      return { data, ok: response.ok, status: response.status, headers: response.headers };
    }
    try {
      result.dir = direction(field(form, 'locale').value || 'en');
      const req = requestFor(mode, form);
      if (mode === 'column') {
        progressPanel.hidden = false;
        const data = await readColumn(
          req,
          send,
          (message, done, total) => {
            answer.textContent = message;
            if (total) {
              progressBar.max = total;
              progressBar.value = done;
            }
          },
          current.signal,
        );
        if (!current.signal.aborted) render(mode, data);
      } else {
        const response = await send(req);
        if (!response.ok) {
          showError(form, response.data.error);
          if (response.status === 429)
            warn('Wait ' + (response.headers.get('Retry-After') || '60') + ' seconds before retrying.');
          return;
        }
        render(mode, response.data);
      }
    } catch (error) {
      if (!current.signal.aborted) showError(form, error);
    } finally {
      if (!current.signal.aborted) {
        progressPanel.hidden = true;
        copyCurl = commands.join('\n');
        copyJson = JSON.stringify(responses.length === 1 ? responses[0] : responses, null, 2);
        document.getElementById('curl').textContent = copyCurl;
        document.getElementById('json').textContent = copyJson;
      }
      if (controller === current || forms[active] !== form) button.disabled = false;
      if (
        !errorSummary.textContent &&
        !reopening &&
        !current.signal.aborted &&
        controller === current &&
        answer.getBoundingClientRect().bottom > innerHeight
      ) {
        document.getElementById('result').scrollIntoView({ block: 'start' });
      }
    }
  }
  for (const [mode, form] of Object.entries(forms)) {
    form.addEventListener('invalid', event => {
      event.preventDefault();
      const invalid = form.querySelector(':invalid');
      if (event.target !== invalid) return;
      resetResult();
      showError(form, { field: invalid.name, message: invalid.validationMessage });
    }, true);
    form.addEventListener('submit', event => {
      event.preventDefault();
      submit(mode);
    });
    form.addEventListener('input', event => {
      if (event.target.name) {
        resetResult();
      }
    });
    form.addEventListener('change', event => {
      if (event.target.name) {
        resetResult();
      }
    });
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied.';
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      document.body.append(input);
      input.select();
      const success = document.execCommand('copy');
      input.remove();
      status.textContent = success ? 'Copied.' : 'Copy unavailable. Select the text and copy it manually.';
    }
  }
  document.getElementById('cancel-column').addEventListener('click', () => {
    resetResult();
    field(forms.column, 'column').focus();
  });
  document.getElementById('copy-link').addEventListener('click', share);
  document.getElementById('copy-curl').addEventListener('click', () => copy(copyCurl));
  document.getElementById('copy-json').addEventListener('click', () => copy(copyJson));
  const exportFormat = document.getElementById('export-format');
  function exported() {
    return exportColumn(
      csvRows,
      exportFormat.value,
      document.getElementById('export-fields').value === 'all',
      document.getElementById('export-bom').value === 'yes',
    );
  }
  exportFormat.addEventListener('change', () => {
    document.getElementById('copy-csv').textContent = 'Copy ' + exportFormat.value.toUpperCase();
  });
  document.getElementById('copy-csv').addEventListener('click', () => copy(exported()));
  document.getElementById('download').addEventListener('click', () => {
    const link = document.createElement('a');
    link.download = 'dates.' + exportFormat.value;
    const type = exportFormat.value === 'csv' ? 'text/csv' : 'text/tab-separated-values';
    link.href = URL.createObjectURL(new Blob([exported()], { type: type + ';charset=utf-8' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  const presets = {
    us: { mode: 'read', text: '03/04/2027', locale: 'en-GB' },
    japan: { mode: 'read', text: '令和9年4月3日', locale: 'ja-JP' },
    thai: { mode: 'read', text: '๓/๔/๒๕๗๐', locale: 'th-TH-u-nu-thai' },
    arabic: { mode: 'read', text: '٠٣/٠٤/٢٠٢٧', locale: 'ar-EG-u-nu-arab' },
    sheet: { mode: 'column', column: '03/04/2027\n04/05/2027\n25/03/2027', locale: 'en-GB' },
    excel: { mode: 'read', text: 'excel=46480', locale: 'en-GB' },
  };
  document.querySelectorAll('[data-preset]').forEach(button =>
    button.addEventListener('click', () => {
      const preset = presets[button.dataset.preset];
      activate(preset.mode);
      filters.forEach(input => {
        input.value = '';
        filterOptions(input);
      });
      set(forms.read, 'excel_system', '1900');
      set(forms.read, 'allow_timestamp', '0');
      document.getElementById('zone-hint').textContent = '';
      for (const [key, value] of Object.entries(preset))
        if (key !== 'mode') set(forms[preset.mode], key, value);
      set(forms[preset.mode], 'era', 'auto');
      set(forms[preset.mode], 'input_format', 'auto');
      set(forms[preset.mode], 'today', '2026-12-11');
      set(forms[preset.mode], 'tz', 'UTC');
      submit(preset.mode);
    }),
  );
  async function todayHere() {
    const tz = field(forms.read, 'tz').value;
    const previous = field(forms.read, 'today').value;
    const response = await fetch(
      location.origin +
        '/v1/now?' +
        new URLSearchParams({
          tz: field(forms.read, 'tz').value,
          locale: field(forms.read, 'locale').value,
        }),
    );
    const data = await response.json();
    if (!response.ok) throw new Error(data.error.message);
    if (
      active !== 'read' ||
      field(forms.read, 'tz').value !== tz ||
      field(forms.read, 'today').value !== previous
    )
      return;
    resetResult();
    set(forms.read, 'today', data.date);
    document.getElementById('zone-hint').textContent =
      data.date + ' ' + data.time + ' (UTC' + data.offset + ')';
  }
  document.getElementById('today-here').addEventListener('click', () =>
    todayHere().catch(error => {
      document.getElementById('zone-hint').textContent = error.message;
    }),
  );
  field(forms.read, 'tz').addEventListener('change', () => todayHere().catch(() => {}));
  field(forms.read, 'today').addEventListener('change', () => {
    document.getElementById('zone-hint').textContent = '';
  });
  buildLocales(embedded.locales);
  buildZones();
  activate(initial.get('mode') || 'read');
  for (const [key, value] of initial) set(forms[active], key, value);
  fetch(location.origin + '/v1/calendars?date=2027-04-03')
    .then(response => (response.ok ? response.json() : null))
    .then(data => {
      if (!data) return;
      const select = document.getElementById('write-calendar');
      const names = new Intl.DisplayNames(navigator.language, { type: 'calendar' });
      replaceOptions(
        select,
        data.calendars.map(item => ({
          value: item.calendar,
          label: (names.of(item.calendar) || item.calendar) + ' · ' + item.calendar,
        })),
      );
    })
    .catch(() => {});
  if (initial.has('mode')) {
    document.getElementById('shared-notice').hidden = false;
  } else {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: field(forms.read, 'tz').value,
    }).formatToParts(new Date());
    const date = Object.fromEntries(parts.map(p => [p.type, p.value]));
    for (const form of [forms.read, forms.column])
      set(form, 'today', date.year + '-' + date.month + '-' + date.day);
  }
})();
`;

export const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DateClear — read, format and compare dates</title>
<meta name="description" content="Read ambiguous dates, fix spreadsheet columns, write dates in any calendar and calculate date differences. Free public date API."><meta property="og:title" content="DateClear — read, format and compare dates"><meta property="og:description" content="Understand dates across languages, calendars and spreadsheets. Free, no key required."><meta name="theme-color" content="#b45309">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23b45309'/%3E%3Ctext x='32' y='45' text-anchor='middle' font-family='system-ui' font-size='44' font-weight='700' fill='white'%3ED%3C/text%3E%3C/svg%3E">
<style>
:root {
  color-scheme: light dark;
  --bg: #f8fafc;
  --card: #fff;
  --text: #17212f;
  --muted: #526174;
  --line: #d6dee8;
  --accent: #b45309;
  --tint: #fff7ed;
  --notice: #7c3609;
  --shadow: 0 8px 32px #17212f08;
}
* {
  box-sizing: border-box;
}
html {
  scroll-behavior: smooth;
  scroll-padding-top: 24px;
}
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font:
    16px/1.6 -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    sans-serif;
}
main,
footer,
.header {
  max-width: 1100px;
  margin: auto;
  padding: 32px 24px;
}
header {
  border-bottom: 1px solid var(--line);
  background: var(--card);
}
.brand {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.mark {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  background: var(--accent);
  color: #fff;
  border-radius: 12px;
  font-size: 28px;
  font-weight: 750;
}
.brand h1 {
  font-size: 28px;
  letter-spacing: -0.04em;
  margin: 0;
}
.version,
.tag {
  font-size: 12px;
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 2px 8px;
  color: var(--muted);
}
.tagline {
  font-size: 18px;
  color: var(--muted);
  margin: 16px 0 24px;
  max-width: 75ch;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
}
a {
  color: var(--accent);
  text-underline-offset: 3px;
}
nav a {
  font-size: 14px;
  font-weight: 600;
}
h2 {
  font-size: 26px;
  line-height: 1.3;
  letter-spacing: -0.025em;
  margin: 0 0 16px;
}
h3 {
  font-size: 19px;
  margin: 24px 0 8px;
}
h4 {
  margin: 24px 0 8px;
}
p {
  margin: 0 0 16px;
  max-width: 82ch;
}
.eyebrow {
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  color: var(--muted);
  font-weight: 700;
  margin-bottom: 8px;
}
.card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: var(--shadow);
  padding: 24px;
}
.tool {
  padding: 0;
  overflow: hidden;
}
.tool-head {
  padding: 24px 24px 16px;
}
.tabs {
  display: flex;
  overflow: auto;
  border-bottom: 1px solid var(--line);
  padding: 0 16px;
  gap: 8px;
}
.tabs button {
  white-space: nowrap;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  padding: 16px 8px;
  background: transparent;
  color: var(--muted);
  font-weight: 600;
}
.tabs button[aria-selected='true'] {
  border-bottom-color: var(--accent);
  color: var(--accent);
}
.tool-panel {
  padding: 24px;
}
.fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}
.field {
  min-width: 0;
}
.span-2 {
  grid-column: span 2;
}
.full {
  grid-column: 1/-1;
}
label {
  font-weight: 600;
  display: block;
  margin-bottom: 8px;
  font-size: 14px;
}
input,
select,
textarea,
button {
  font: inherit;
  max-width: 100%;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--card);
  color: var(--text);
}
input,
select,
textarea {
  width: 100%;
  padding: 8px 16px;
  min-height: 48px;
}
input[type='search'] {
  min-height: 40px;
  margin-bottom: 8px;
  font-size: 14px;
  background: var(--bg);
}
textarea {
  resize: vertical;
  min-height: 176px;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
button {
  padding: 8px 16px;
  min-height: 40px;
  cursor: pointer;
  font-weight: 600;
}
.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
  min-height: 48px;
}
.actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 24px;
}
.small {
  font-size: 13px;
  color: var(--muted);
}
.advanced {
  margin-top: 24px;
}
.advanced .fields {
  margin-top: 16px;
}
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 0;
}
.presets button {
  font-size: 13px;
  font-weight: 500;
  background: var(--tint);
  border-color: transparent;
  color: var(--notice);
}
button:disabled {
  cursor: wait;
  opacity: 0.6;
}
:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 3px;
}
section {
  margin: 0 0 48px;
}
.result {
  margin-top: 24px;
}
.answer {
  font-size: clamp(24px, 4vw, 32px);
  letter-spacing: -0.025em;
  line-height: 1.35;
  font-weight: 650;
  overflow-wrap: anywhere;
  max-width: none;
}
.notice {
  background: var(--tint);
  color: var(--notice);
  border-left: 3px solid var(--accent);
  padding: 16px;
  border-radius: 4px;
  font-size: 14px;
  margin: 16px 0;
}
.table-wrap {
  overflow: auto;
  margin: 16px 0;
}
table {
  border-collapse: collapse;
  min-width: 100%;
  font-size: 14px;
  text-align: left;
}
caption {
  text-align: left;
  font-weight: 650;
  padding: 8px 0;
}
th,
td {
  border-bottom: 1px solid var(--line);
  padding: 16px;
  vertical-align: top;
}
th {
  font-weight: 650;
}
td {
  overflow-wrap: anywhere;
}
code,
pre {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 13px;
}
pre {
  background: var(--bg);
  border: 1px solid var(--line);
  padding: 16px;
  border-radius: 8px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 480px;
}
details > summary {
  cursor: pointer;
  font-weight: 600;
}
details.request {
  margin-top: 24px;
  border-top: 1px solid var(--line);
  padding-top: 24px;
}
.copy-row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: center;
}
.copy-row h4 {
  margin: 16px 0 8px;
}
.endpoint {
  border: 1px solid var(--line);
  border-radius: 12px;
  margin: 8px 0;
  background: var(--card);
}
.endpoint summary {
  padding: 16px;
  display: flex;
  gap: 8px;
  align-items: baseline;
  flex-wrap: wrap;
}
.method {
  font-size: 11px;
  color: var(--accent);
  font-weight: 750;
  min-width: 40px;
}
.endpoint-title {
  font-size: 13px;
  font-weight: 400;
  color: var(--muted);
}
.endpoint-body {
  padding: 0 16px 16px;
}
.endpoint-body p {
  font-size: 14px;
  margin-top: 16px;
}
.doc-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
}
.doc-grid section {
  margin: 0;
}
.doc-grid .card {
  height: 100%;
}
ul {
  padding-left: 24px;
}
li {
  margin: 8px 0;
}
footer {
  border-top: 1px solid var(--line);
  font-size: 14px;
  color: var(--muted);
  padding-bottom: 48px;
}
.footer-links {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 8px;
}
.skip {
  position: absolute;
  left: -9999px;
}
.skip:focus {
  left: 16px;
  top: 16px;
  background: var(--card);
  padding: 16px;
  z-index: 2;
}
[hidden] {
  display: none !important;
}
@media (max-width: 720px) {
  main,
  footer,
  .header {
    padding: 24px 16px;
  }
  .fields {
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  .span-2 {
    grid-column: span 2;
  }
  .full {
    grid-column: 1/-1;
  }
  .tool-panel,
  .tool-head,
  .card {
    padding: 16px;
  }
  .tool {
    padding: 0;
  }
  .doc-grid {
    grid-template-columns: 1fr;
  }
  .endpoint-title {
    flex-basis: 100%;
  }
  .tabs {
    padding: 0 8px;
  }
  .tabs button {
    font-size: 14px;
  }
  section {
    margin-bottom: 32px;
  }
}
@media (max-width: 420px) {
  .fields {
    grid-template-columns: 1fr;
  }
  .span-2 {
    grid-column: span 1;
  }
  nav {
    gap: 8px 16px;
  }
  .brand {
    gap: 8px;
  }
  .brand h1 {
    font-size: 26px;
  }
  th,
  td {
    padding: 8px;
  }
}
@media (prefers-color-scheme:dark) {
  :root {
    --bg: #10141c;
    --card: #181e29;
    --text: #eef2f7;
    --muted: #b5c0cf;
    --line: #384354;
    --accent: #fbbf24;
    --tint: #30271a;
    --notice: #fde6b5;
    --shadow: none;
  }
  .primary,
  .mark {
    background: #b45309;
    border-color: #b45309;
    color: #fff;
  }
}

.header {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 8px 24px;
  padding-block: 24px;
}
.header nav {
  grid-column: 2;
  grid-row: 1;
  justify-content: flex-end;
  gap: 8px 16px;
}
.header nav a {
  text-decoration: none;
  color: var(--text);
}
.header nav a:hover {
  text-decoration: underline;
  color: var(--accent);
}
.tagline {
  grid-column: 1/-1;
  font-size: 16px;
  margin: 0;
}
.tool-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 32px;
  background: linear-gradient(115deg, var(--card) 40%, var(--tint));
}
.tool-head h2 {
  font-size: clamp(28px, 4vw, 40px);
  letter-spacing: -0.04em;
  margin: 0 0 8px;
}
.tool-head p {
  color: var(--muted);
  margin-bottom: 0;
}
.tool-head .eyebrow {
  color: var(--accent);
  margin-bottom: 8px;
}
.comparison {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-inline: 24px;
}
.date-slip {
  width: 80px;
  text-align: center;
  border: 1px solid var(--line);
  background: var(--card);
  border-radius: 12px;
  box-shadow: 0 4px 8px #78350f0d;
  overflow: hidden;
  line-height: 1.25;
}
.date-slip b {
  display: block;
  background: #b45309;
  color: white;
  padding: 4px;
  font-size: 13px;
  letter-spacing: 0.1em;
}
.date-slip strong {
  display: block;
  font-size: 32px;
  padding-top: 4px;
  font-variant-numeric: tabular-nums;
}
.date-slip small {
  display: block;
  padding-bottom: 8px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
}
.or {
  color: var(--muted);
  font-size: 14px;
}
.tabs {
  padding-inline: 24px;
  gap: 16px;
}
.tabs button {
  padding: 16px 8px;
}
.tabs button:focus-visible {
  outline-offset: -4px;
}
.tool-panel {
  padding: 24px 32px 32px;
}
#read-text {
  font-size: 20px;
  font-weight: 550;
  letter-spacing: 0.02em;
  padding-block: 8px;
}
#input-hint {
  margin: 8px 0 0;
}
#today-here {
  padding: 0 8px;
  border: 0;
  text-decoration: underline;
  text-underline-offset: 3px;
  font-size: 14px;
  color: var(--accent);
}
.presets {
  align-items: center;
}
.presets strong {
  font-size: 14px;
  color: var(--muted);
  width: 100%;
}
.presets button {
  border-color: var(--line);
  background: var(--card);
  color: var(--text);
}
button:hover:not(:disabled) {
  border-color: var(--accent);
}
.primary:hover {
  background: #92400e;
}
.endpoint summary:after {
  content: '+';
  margin-left: auto;
  font-size: 18px;
  color: var(--accent);
}
.endpoint[open] summary:after {
  content: '−';
}
.field,
.doc-grid > *,
.doc-grid .card,
.endpoint-body,
.table-wrap {
  min-width: 0;
}
.table-wrap table {
  min-width: 100%;
  width: max-content;
  max-width: 100%;
}
td,
th {
  min-width: 96px;
  overflow-wrap: anywhere;
}
code {
  overflow-wrap: anywhere;
}
@media (max-width: 920px) {
  .header {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .header nav {
    margin-top: 8px;
    justify-content: flex-start;
  }
  .comparison {
    margin: 0;
  }
  .tabs {
    font-size: 14px;
    gap: 8px;
  }
}
@media (max-width: 720px) {
  .comparison {
    display: none;
  }
  .tool-head,
  .tool-panel {
    padding: 24px 16px;
  }
  .tabs {
    padding: 0 8px;
    flex-wrap: wrap;
    gap: 0 8px;
  }
  .tabs button {
    padding: 8px;
  }
  .tabs button[aria-selected='true'] {
    background: var(--tint);
  }
  .header nav {
    gap: 8px 16px;
  }
  .endpoint summary:after {
    display: none;
  }
  .primary {
    width: 100%;
  }
  .tool-head p:not(.eyebrow) {
    font-size: 14px;
  }
}
@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }
}
#form-error:not(:empty) { padding:16px; color:var(--notice); background:var(--tint); border-inline-start:4px solid var(--accent); }
[aria-invalid=true] { border:2px solid var(--accent); }
a,summary,button { min-block-size:24px; min-inline-size:24px; }
a { display:inline-block; max-width:100%; }
main,section,.fields > *, .card,form,details,.doc-grid > *, .endpoint summary > * { min-inline-size:0; overflow-wrap:anywhere; }
input,textarea,select,progress,pre,.table-wrap {max-inline-size:100%}
::placeholder {color:var(--muted);opacity:1}
.result table {text-align:start}
.cell-label {display:none}
input,textarea,select {border-color:var(--muted)}
input,select,textarea {min-inline-size:24px}
@media (forced-colors:active) {
  :focus-visible {outline-color:Highlight}
  [aria-selected=true] {text-decoration:underline}
}
.result .table-wrap { max-height:60vh; }
.result .notice {border-left:0; border-inline-start:3px solid var(--accent)}
@media (max-width:420px) {
  .fields,.doc-grid,.header {grid-template-columns:minmax(0,1fr)}
  .tabs,.actions,.presets,.copy-row,.brand {flex-wrap:wrap}
  .tool-panel,.card,.endpoint-body {padding-inline:12px}
  .result table,.result tbody,.result tr,.result td {display:block; width:100%;min-width:0}
  .result thead {position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)}
  .result tr {border-block-start:2px solid var(--line)}
  .result .cell-label {display:block; color:var(--muted); font-weight:600; font-size:13px}
  .tabs button {white-space:normal}
  .tool {padding-inline:0}
  .endpoint summary {flex-wrap:wrap}
  pre {white-space:pre-wrap;overflow-wrap:anywhere}
}
</style></head><body>
<a class="skip" href="#try">Skip to date tools</a>
<header>
  <div class="header">
    <div class="brand">
      <span class="mark" aria-hidden="true">D</span>
      <h1>DateClear</h1>
      <span class="version">${openapi.info.version}</span>
    </div>
    <p class="tagline">Read, format and compare dates across languages and calendars.</p>
    <nav aria-label="Page navigation">
      <a href="#try">Try it</a>
      <a href="#endpoints">Endpoints</a>
      <a href="#examples">Examples</a>
      <a href="#limits">Limits</a>
      <a href="#errors">Errors</a>
      <a href="#privacy">Privacy</a>
      <a href="#sources">Sources</a>
      <a href="https://github.com/nuttakulsv/dateclear">GitHub</a>
    </nav>
  </div>
</header>
<main>
  <section id="try" tabindex="-1" aria-labelledby="tools-title">
    <p class="notice" id="shared-notice" hidden>Shared settings loaded. Review them before submitting this form to the API.</p>
    <div class="card tool">
      <div class="tool-head">
        <div>
          <p class="eyebrow">Free date tools · No API key</p>
          <h2 id="tools-title">Which date did they mean?</h2>
          <p>Check every reading before you book a trip, import a column or send a deadline.</p>
        </div>
        <div class="comparison" aria-label="03/04/2027 means March 4 in the US and April 3 in the UK">
          <span class="date-slip">
            <b>MAR</b>
            <strong>04</strong>
            <small>US</small>
          </span>
          <span class="or">or</span>
          <span class="date-slip">
            <b>APR</b>
            <strong>03</strong>
            <small>UK</small>
          </span>
        </div>
      </div>
      <div class="tabs" role="tablist" aria-label="Date tools">${[
        ['read', 'Read a date'],
        ['column', 'Fix a column'],
        ['write', 'Write a date'],
        ['diff', 'Between two dates'],
        ['add', 'Add to a date'],
      ]
        .map(
          ([id, label]) =>
            `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${id === 'read'}" data-mode="${id}">${label}</button>`,
        )
        .join('')}</div>
      <div class="tool-panel" id="panel-read" role="tabpanel" aria-labelledby="tab-read">
        <form id="read-form" action="/v1/interpret">
          <div class="fields">
            <div class="field span-2">
              <label for="read-text">Date as written</label>
              <input
                id="read-text" dir="auto"
                name="text"
                value="03/04/2027"
                maxlength="96"
                required
                aria-describedby="input-hint"
              />
              <p class="small" id="input-hint">
                Try numeric, named-month, ISO week, date-time, era or spreadsheet formats.
              </p>
            </div>
            ${eraControl('read-era')}${formatControl('read-format')}${localeControl('read-locale')}
            <div class="field">
              <label for="read-today">Reference date for two-digit years</label>
              <input type="date" id="read-today" name="today" value="2026-12-11" required />
              <button type="button" id="today-here">Use today in this zone</button>
            </div>
            <div class="field">
              <label for="read-tz">Time zone for today</label>
              <input
                type="search"
                data-filter="read-tz"
                aria-label="Filter time zones"
                placeholder="Filter time zones"
              />
              <select id="read-tz" name="tz" data-catalog="timezones">
                ${zoneOptions}
              </select>
              <p id="zone-hint" class="small" aria-live="polite"></p>
            </div>
          </div>
          <details class="advanced">
            <summary>Timestamp and spreadsheet options</summary>
            <div class="fields">
              <div>
                <label for="read-timestamp">Bare 10/13-digit timestamps</label>
                <select id="read-timestamp" name="allow_timestamp">
                  ${option('0', 'Require explicit unix= prefix')}${option('1', 'Allow bare timestamps')}
                </select>
              </div>
              <div>
                <label for="read-system">Spreadsheet date system</label>
                <select id="read-system" name="excel_system">
                  ${option('1900', '1900 · Excel / modern Sheets')}${option('1904', '1904 · older workbooks')}
                </select>
              </div>
            </div>
          </details>
          <div class="actions">
            <button class="primary" type="submit">
              Show every reading
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>
      </div>
      <div class="tool-panel" id="panel-column" hidden role="tabpanel" aria-labelledby="tab-column">
        <form id="column-form">
          <div class="fields">
            <div class="field full">
              <label for="column-text">Date column · one value per line</label>
              <textarea id="column-text" name="column" dir="auto" aria-describedby="column-hint" required>
03/04/2027
04/05/2027
25/03/2027</textarea>
              <p class="small" id="column-hint">Up to 2,000 rows with 96 characters each. Blank rows stay in place. Groups of 100 run one at a time. Paste original text before a spreadsheet changes it.</p>
            </div>
            ${localeControl('column-locale')}${eraControl('column-era')}${formatControl('column-format')}
            <div>
              <label for="column-today">Reference date</label>
              <input type="date" id="column-today" name="today" value="2026-12-11" required />
            </div>
          </div>
          <div class="actions"><button class="primary" type="submit">Fix the column</button></div>
          <div id="progress-panel" class="actions" hidden>
            <label for="column-progress">Nonblank rows checked</label>
            <progress id="column-progress" max="2000" value="0"></progress>
            <button id="cancel-column" type="button">Cancel</button>
          </div>
        </form>
      </div>
      <div class="tool-panel" id="panel-write" hidden role="tabpanel" aria-labelledby="tab-write">
        <form id="write-form" action="/v1/format">
          <div class="fields">
            <div>
              <label for="write-date">Gregorian date</label>
              <input id="write-date" type="date" name="date" value="2027-04-03" required />
            </div>
            ${localeControl('write-locale')}
            <div>
              <label for="write-calendar">Output calendar</label>
              <select id="write-calendar" name="calendar" data-catalog="calendars">
                ${calendarOptions}
              </select>
            </div>
            <div>
              <label for="write-style">Output style</label>
              <select id="write-style" name="style">
                ${styles.map(id => option(id, id, id === 'all')).join('')}
              </select>
            </div>
            <div>
              <label for="write-numbering">Numbering system</label>
              <input
                type="search"
                data-filter="write-numbering"
                aria-label="Filter numbering systems"
                placeholder="Filter digit systems"
              />
              <select id="write-numbering" name="numbering_system">
                ${option('', 'Locale default')}${numberingSystems.map(id => option(id)).join('')}
              </select>
            </div>
          </div>
          <div class="actions"><button class="primary" type="submit">Write the date</button></div>
        </form>
      </div>
      <div class="tool-panel" id="panel-diff" hidden role="tabpanel" aria-labelledby="tab-diff">
        <form id="diff-form" action="/v1/diff">
          <div class="fields">
            <div>
              <label for="diff-from">From date</label>
              <input id="diff-from" name="from" type="date" value="2026-12-11" required />
            </div>
            <div>
              <label for="diff-to">To date</label>
              <input id="diff-to" name="to" type="date" value="2027-04-03" required />
            </div>
            ${workControls('diff')}
          </div>
          <div class="actions"><button class="primary" type="submit">Compare dates</button></div>
        </form>
      </div>
      <div class="tool-panel" id="panel-add" hidden role="tabpanel" aria-labelledby="tab-add">
        <form id="add-form" action="/v1/add">
          <div class="fields">
            <div>
              <label for="add-date">Starting date</label>
              <input id="add-date" name="date" type="date" value="2027-01-31" required />
            </div>
            <div>
              <label for="add-months">Months to add</label>
              <input
                id="add-months"
                name="months"
                type="number"
                min="-120000"
                max="120000"
                step="1"
                value="1"
                required
              />
            </div>
            <div>
              <label for="add-days">Calendar days to add</label>
              <input
                id="add-days"
                name="days"
                type="number"
                min="-3660000"
                max="3660000"
                step="1"
                value="0"
                required
              />
            </div>
            <div>
              <label for="add-business">Business days to add</label>
              <input
                id="add-business"
                name="business_days"
                type="number"
                min="-3660000"
                max="3660000"
                step="1"
                value="0"
                required
              />
            </div>
            ${workControls('add')}
          </div>
          <div class="actions">
            <button class="primary" type="submit">Calculate date</button>
            <span class="small">Months first, then days, then business days. Negative values subtract.</span>
          </div>
        </form>
      </div>
    </div>
    <div class="presets" aria-label="Worldwide examples">
      <strong>Try an example</strong>
      <button data-preset="us">US vs UK 03/04/2027</button>
      <button data-preset="japan">Japanese era <bdi dir="auto" lang="ja">令和9年4月3日</bdi></button>
      <button data-preset="thai">Thai Buddhist <bdi dir="auto" lang="th">๓/๔/๒๕๗๐</bdi></button>
      <button data-preset="arabic">Arabic digits <bdi dir="auto" lang="ar">٠٣/٠٤/٢٠٢٧</bdi></button>
      <button data-preset="sheet">Spreadsheet column with one 25/03</button>
      <button data-preset="excel">Excel serial 46480</button>
    </div>
    <noscript>
      <p class="notice">
        The interactive tools need JavaScript. The full reference, examples and calendar rules below are readable
        without it.
      </p>
    </noscript>
    <p role="alert" aria-live="assertive" id="form-error" tabindex="-1"></p>
    <div id="result" dir="ltr" class="card result" hidden>
      <p class="eyebrow">Result</p>
      <p class="answer" id="answer" aria-live="polite" aria-atomic="true" dir="auto"></p>
      <div id="result-detail"></div>
      <div id="warnings"></div>
      <div id="exports" hidden>
        <div class="fields">
          <div><label for="export-format">File format</label><select id="export-format" name="export_format">${option('csv', 'CSV')}${option('tsv', 'TSV')}</select></div>
          <div><label for="export-fields">Columns</label><select id="export-fields" name="export_fields">${option('iso', 'ISO only')}${option('all', 'Input, ISO and status')}</select></div>
          <div><label for="export-bom">UTF-8 byte order mark</label><select id="export-bom" name="export_bom">${option('no', 'Without BOM')}${option('yes', 'With BOM for Excel')}</select></div>
        </div>
        <div class="actions"><button id="copy-csv" type="button">Copy CSV</button><button id="download" type="button">Download file</button></div>
      </div>
      <div class="actions">
        <button id="copy-link" type="button">Share dates…</button>
      </div>
      <details class="request">
        <summary>Request &amp; response</summary>
        <div class="copy-row">
          <h4>Exact curl request</h4>
          <button id="copy-curl" type="button">Copy curl</button>
        </div>
        <pre dir="ltr" id="curl"></pre>
        <div class="copy-row">
          <h4>JSON response</h4>
          <button id="copy-json" type="button">Copy JSON</button>
        </div>
        <pre dir="ltr" id="json"></pre>
      </details>
      <p id="copy-status" role="status" class="small"></p>
    </div>
  </section>
  <section id="endpoints">
    <p class="eyebrow">Developer reference</p>
    <h2>Endpoints</h2>
    <p>
      Use
      <code>BASE_URL="${openapi.servers[0].url}"</code>
      for the commands below. All data endpoints return JSON, support CORS and accept
      <code>pretty=1</code>
      . This reference is rendered directly from
      <a href="/openapi.json">OpenAPI 3.1</a>
      .
      <a href="/llms.txt">Plain-text summary</a>
      .
    </p>
    ${reference()}
  </section>
  <section id="examples">
    <h2>Examples and calendar rules</h2>
    <div class="doc-grid">
      <div class="card">
        <h3>Read worldwide dates</h3>
        <p>
          Auto reads YYYY-MM-DD as strict Gregorian ISO. An impossible ISO date is rejected.
          Select Numeric to try alternative orders. Both ends of 27 Apr 03 could be the year.
          The month listopad means November in Polish and October in Croatian. Choose a source locale to distinguish them.
          Other numeric dates consider DMY, MDY, YMD and YDM. Separators: /, -, . or spaces; compact dates have exactly 6
          or 8 digits. Unicode digits and month/weekday names from every curated locale are recognized, including
          abbreviations and grammatical forms.
        </p>
        <p>
          Examples: 3 avril 2027; 3. März 2027; 3 de abril de 2027; 2027-W13-6; 2027-093; 令和9年4月3日; R9.4.3;
          H31.4.30; 民國116年4月3日; excel=46480; unix=1806710400.
        </p>
        <p>
          ISO date-times retain the written date. Time and offset are separate; an instant is included when an
          offset exists. RFC dates accept numeric offsets or GMT/UTC; HTTP includes legacy date shapes. Weekdays
          must agree. Times use 00–23 hours and 00–59 seconds.
        </p>
      </div>
      <div class="card">
        <h3>Centuries and eras</h3>
        <p>
          Two-digit years use a 100-year CE window starting at pivot. By default it begins 50 years before today,
          clamped to 1–9900. Set today to reproduce a result; otherwise tz chooses the current reference date.
        </p>
        <p>
          Auto mode retains CE and tries BE for years at least 2400 with Thai digits, an Intl Thai month name or a
          th-language locale. BE subtracts 543 and is preferred for Thai input. Explicit era=ce or be removes that
          era ambiguity. Two-digit BE years use the CE window shifted by 543 first. Japanese and ROC syntax names
          its own era; Japanese transitions are checked with Intl.
        </p>
      </div>
      <div class="card">
        <h3>Spreadsheet and export rules</h3>
        <p>
          A value such as 25/03/2027 can establish DMY for an entire column. A shared order does not settle era
          ambiguity. Inferred centuries, conflicting orders and unresolved dates require review. The ISO column leaves those cells blank. Export CSV or TSV with ISO dates only, or include the original text and status. Formula-like cells receive a leading apostrophe. Choose a UTF-8 BOM for Excel if needed.
        </p>
        <p>
          Excel 1900 serial 1 is 1900-01-01; 59 is 1900-02-28; 60 is rejected because its leap day does not exist;
          61 is 1900-03-01. The 1904 system starts at serial 0 = 1904-01-01. Fractions represent time. Modern Sheets
          agrees after serial 60; early Sheets dates have a different epoch. Serial arithmetic supports negative
          values when the result stays within Gregorian years 1–9999.
        </p>
        <p>
          Choose
          <code>style=all</code>
          to include Gregorian ISO, RFC 2822 at UTC midnight, Excel 1900 serial and Unix seconds. Calendar output
          retains native year and era fields.
        </p>
      </div>
      <div class="card">
        <h3>Calendar arithmetic</h3>
        <p>
          Gregorian date-only calculations use UTC. Add months with month-end clamping, then calendar days, then
          business days. Jan 31 + one month is Feb 28 in 2027. Business-day addition excludes the starting day and
          skips the regional weekend and any holidays you supply. A holiday counts once if it replaces a working day.
        </p>
        <p>
          Diff describes the earlier-to-later calendar span. Years and months are applied together before remaining
          days. Signed business-day counts use [earlier,later). ISO weeks start Monday; locale first-weekday
          metadata comes from Intl.Locale or an explicit Monday fallback.
        </p>
        <p>
          Time-zone lists show current offsets, including daylight-saving changes. Zone catalogs show a snapshot for the current minute. The current time uses no-store.
        </p>
      </div>
    </div>
  </section>
  <section id="limits">
    <h2>Limits and fair use</h2>
    <div class="card">
      <p>
        120 requests per minute per IP address, counted separately in each Cloudflare location; over the limit you
        get 429 with Retry-After. Retry-After is 60 seconds. Limited responses use no-store. GET /v1/health and
        OPTIONS preflight are exempt. Missing or failing limiter bindings allow requests.
      </p>
      <p>
        Gregorian years 1–9999. Up to 96 UTF-16 code units per date text, 100 per locale, 100 rows per batch, 102400
        bytes per request body. Unknown fields and duplicate query parameters are rejected. Hosting account limits
        also apply; the limiter runs inside the Worker and is not a daily account quota cap.
      </p>
      <p>
        Health, POST, errors, date calculations and current time use no-store. Locale and calendar catalogs cache for an hour. Public documentation caches for five minutes. Public references support ETags and revalidation.
        Unsupported locale subtags are removed until a match is found, with English as the final fallback. Check locale and locale_requested.
      </p>
      <h3 id="errors">Errors</h3>
      <p>Each error has a code, message, field, pointer and docs link. The pointer identifies the query parameter or JSON body location, or is null if neither applies.</p>
      <p>400 malformed input, 404 route, 405 method, 413 size, 415 content type, 422 date, range or work limit, 429 rate limit, 500 internal error. Validation
        returns valid=false with HTTP 200 for a supplied invalid ISO date.
      </p>
    </div>
  </section>
  <div class="doc-grid">
    <section id="privacy">
      <div class="card">
        <h2>Privacy</h2>
        <p>
          No key, account, cookies or tracking. The application processes requests in memory. It does not write submitted data or IP addresses to an application database or application logs. Your IP address is used for short-lived rate limiting. Cloudflare, our infrastructure provider, may process network and request metadata under its own privacy and security policies. Avoid including sensitive information in URLs.
        </p>
        <p>
          The page keeps form values out of the address bar. Share dates creates a link only after confirmation.
          Its fragment contains the entire form and may appear in browser history. Opening a link loads the form
          for review. Submitting it sends dates to the API in GET URLs or a POST body for columns.
        </p>
      </div>
    </section>
    <section id="sources">
      <div class="card">
        <h2>Sources and licenses</h2>
        <p>
          Locale labels, numeric order, calendars, eras and time-zone names come from
          <a href="https://tc39.es/ecma402/">ECMAScript Intl</a>
          , backed by
          <a href="https://cldr.unicode.org/">Unicode CLDR</a>
          and ICU. See the
          <a href="https://www.unicode.org/license.txt">Unicode License</a>
          and
          <a href="https://github.com/unicode-org/icu/blob/main/LICENSE">ICU notices</a>
          . Date dictionaries and zone names are snapshots of Intl data. Regional weekends use Intl week information or CLDR weekData. Exact labels can vary by runtime.
        </p>
        <p>
          Internet date syntax:
          <a href="https://www.rfc-editor.org/rfc/rfc9110.html#name-date-time-formats">RFC 9110</a>
          and
          <a href="https://www.rfc-editor.org/rfc/rfc2822.html#section-3.3">RFC 2822</a>
          . Spreadsheet leap-day behavior:
          <a
            href="https://learn.microsoft.com/en-us/troubleshoot/microsoft-365-apps/excel/wrongly-assumes-1900-is-leap-year"
          >
            Microsoft documentation
          </a>
          . No external date-data requests are made by the API.
        </p>
      </div>
    </section>
  </div>
</main>
<footer>
  <p>
    DateClear ${openapi.info.version} ·
    <a href="https://github.com/nuttakulsv/dateclear/blob/main/LICENSE">MIT license</a>
    ·
    <a href="https://github.com/nuttakulsv/dateclear">Source on GitHub</a>
  </p>
  <p>More free APIs by nuttakulsv:</p>
  <div class="footer-links">
    <a href="https://unitprice.nuttakul-sv.workers.dev">UnitPrice</a>
    <a href="https://fairbill.nuttakul-sv.workers.dev">FairBill</a>
    <a href="https://shelfdays.nuttakul-sv.workers.dev">ShelfDays</a>
  </div>
</footer>
<script id="catalog-data" type="application/json">${JSON.stringify({ locales: localeTags }).replace(/</g, '\\u003c')}</script><script>${client}</script></body></html>`;

let policy: string | undefined;

async function hashSource(source: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return "'sha256-" + btoa(String.fromCharCode(...new Uint8Array(digest))) + "'";
}

export async function pagePolicy(): Promise<string> {
  if (policy) return policy;
  // The embedded inventory depends on the isolate's Intl support.
  const styles = page.match(/<style>([\s\S]*?)<\/style>/)![1];
  const scripts = Array.from(page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g), match => match[1]);
  const [style, ...hashes] = await Promise.all([styles, ...scripts].map(hashSource));
  policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    "connect-src 'self'",
    'img-src data:',
    'style-src ' + style,
    'script-src ' + hashes.join(' '),
  ].join('; ');
  return policy;
}
