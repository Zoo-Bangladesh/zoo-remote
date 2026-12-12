// Server-rendered pages. Every interpolation in html`` is escaped unless it is itself html``.

class Html {
  constructor(value) { this.value = value; }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const render = (v) =>
  v instanceof Html ? v.value
    : Array.isArray(v) ? v.map(render).join('')
    : v === null || v === undefined || v === false ? ''
    : String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);

export const html = (strings, ...values) =>
  new Html(strings.reduce((out, s, i) => out + render(values[i - 1]) + s));

export const CSS = `
:root{color-scheme:light dark;--bg:#f6f7f7;--card:#fff;--fg:#17201d;--muted:#55635e;--line:#d8dedc;--accent:#117058;--accent-fg:#fff;--link:#0d5c48;--danger:#a32121}
@media (prefers-color-scheme:dark){:root{--bg:#101413;--card:#181e1c;--fg:#e7ecea;--muted:#9fada8;--line:#2d3633;--link:#5cc2a6;--danger:#ff9a9a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
header{background:var(--card);border-bottom:3px solid var(--accent);padding:.75rem 1rem;display:flex;flex-wrap:wrap;gap:1rem;align-items:center}
header strong{margin-right:auto}
a{color:var(--link)}
nav{display:flex;flex-wrap:wrap;gap:1rem}
main{max-width:70rem;margin:0 auto;padding:1rem}
section{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:1rem;margin-bottom:1rem}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:.4rem .6rem;border-bottom:1px solid var(--line);vertical-align:top}
th,dt,.muted{color:var(--muted)}
dd{margin:0 0 .5rem}
label{display:block;margin:.5rem 0}
input,select,button{font:inherit;padding:.4rem .6rem;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg)}
button,.button{display:inline-block;background:var(--accent);border:1px solid var(--accent);color:var(--accent-fg);border-radius:6px;padding:.4rem .9rem;text-decoration:none;cursor:pointer}
button.secondary{background:transparent;color:var(--fg);border-color:var(--line)}
button.danger{background:transparent;color:var(--danger);border-color:var(--danger)}
form.inline{display:inline-flex;gap:.5rem;align-items:center;margin:0 .5rem .5rem 0;flex-wrap:wrap}
.status{font-weight:600}
.online{color:var(--link)}
.revoked{color:var(--danger)}
`;

export function layout(title, user, body) {
  return render(html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} - Zoo Remote</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css"></head>
<body><header><strong>Zoo Remote</strong><nav>${user ? html`
<a href="/">Devices</a><a href="/groups">Groups</a><a href="/history">Sessions</a><a href="/files">File transfers</a>
${user.admin ? html`<a href="/users">Users</a>` : ''}<a href="/account">Account</a>` : ''}<a href="/support">Support</a></nav></header>
<main><h1>${title}</h1>${body}</main></body></html>`);
}

const when = (ms) => (ms ? `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '-');
const deviceName = (d) => d.alias || d.hostname || d.rid;
const csrfField = (user) => html`<input type="hidden" name="csrf" value="${user.csrf}">`;

function table(headings, rows, empty) {
  if (!rows.length) return html`<p class="muted">${empty}</p>`;
  return html`<div class="scroll"><table><thead><tr>${headings.map((h) => html`<th>${h}</th>`)}</tr></thead>
<tbody>${rows.map((cells) => html`<tr>${cells.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>`;
}

function status(device, onlineSince) {
  if (device.status === 'revoked') return html`<span class="status revoked">Revoked</span>`;
  return device.last_seen > onlineSince
    ? html`<span class="status online">Online</span>`
    : html`<span class="status muted">Offline</span>`;
}

export const pages = {
  signIn: () => html`<section><p>Sign in with your Zoo account to see your devices and session history.</p>
<p><a class="button" href="/auth/login">Sign in with Zoo</a></p></section>`,

  message: (message) => html`<section><p>${message}</p><p><a href="/">Go to the start page</a></p></section>`,

  confirmDevice: (flow) => html`<section>
<p><strong>A Zoo Remote app is asking to sign in as you.</strong> Confirm only if you just started sign-in yourself,
and the Device ID below matches the one in that app's window. If someone sent you a link, cancel.</p>
<dl><dt>Device name</dt><dd>${flow.device.name || '(not given)'}</dd>
<dt>Operating system</dt><dd>${flow.device.os || '(not given)'}</dd>
<dt>Device ID</dt><dd><strong>${flow.rid}</strong></dd>
<dt>Your account</dt><dd>${flow.identity.email}</dd></dl>
<form method="post" action="/auth/confirm"><input type="hidden" name="csrf" value="${flow.csrf}">
<label>Register this device to organization
<select name="org">${flow.identity.orgs.map((o) => html`<option value="${o}">${o}</option>`)}</select></label>
<button name="decision" value="approve">Confirm and sign in this device</button>
<button class="secondary" name="decision" value="deny">Cancel</button></form></section>`,

  chooseOrg: (flow) => html`<section><form method="post" action="/auth/org">
<input type="hidden" name="csrf" value="${flow.csrf}">
<label>Organization <select name="org">${flow.identity.orgs.map((o) => html`<option value="${o}">${o}</option>`)}</select></label>
<button>Continue</button></form></section>`,

  devices: (user, devices, onlineSince) => html`<section>
<p class="muted">${user.admin ? 'All devices' : 'Your devices'} in ${user.org}.
${devices.filter((d) => d.status === 'active' && d.last_seen > onlineSince).length} online, ${devices.length} listed.</p>
${table(['Status', 'Device', 'Device ID', 'System', 'Owner', 'Group', 'Last seen'],
    devices.map((d) => [status(d, onlineSince), html`<a href="/devices/${d.id}">${deviceName(d)}</a>`, d.rid, d.os,
      d.owner_name, d.group_name ?? '-', when(d.last_seen)]),
    'No devices yet. Sign in from the Zoo Remote app to register one.')}</section>`,

  device: (user, d, groups, onlineSince) => html`<section><dl>
<dt>Status</dt><dd>${status(d, onlineSince)}</dd><dt>Device ID</dt><dd>${d.rid}</dd>
<dt>Host name</dt><dd>${d.hostname || '-'}</dd><dt>System</dt><dd>${d.os || '-'}</dd>
<dt>Processor</dt><dd>${d.cpu || '-'}</dd><dt>Memory</dt><dd>${d.memory || '-'}</dd>
<dt>Computer user</dt><dd>${d.os_user || '-'}</dd><dt>App version</dt><dd>${d.version || '-'}</dd>
<dt>Owner</dt><dd>${d.owner_name} (${d.owner_username})</dd><dt>Group</dt><dd>${d.group_name ?? '-'}</dd>
<dt>Last seen</dt><dd>${when(d.last_seen)}</dd></dl></section>
${d.status === 'active' ? html`<section><h2>Edit</h2><form method="post" action="/devices/${d.id}">${csrfField(user)}
<label>Display name <input name="alias" maxlength="100" value="${d.alias}"></label>
${user.admin ? html`<label>Group <select name="group"><option value="">No group</option>${groups.map((g) =>
    html`<option value="${g.id}"${g.id === d.group_id ? html` selected` : ''}>${g.name}</option>`)}</select></label>` : ''}
<button>Save</button></form></section>` : html`<section><p>This device has been revoked. Signing in from the app again registers it anew.</p></section>`}
${user.admin && d.status === 'active' ? html`<section><h2>Revoke device</h2>
<p>Signs the app out, ends its active sessions at the next check-in, and releases the Device ID.</p>
<form method="post" action="/devices/${d.id}/revoke">${csrfField(user)}
<label><input type="checkbox" name="confirm" value="yes" required> Yes, revoke this device</label>
<button class="danger">Revoke</button></form></section>` : ''}`,

  groups: (user, groups) => html`<section>${user.admin ? html`
<form class="inline" method="post" action="/groups">${csrfField(user)}
<input name="name" maxlength="100" required placeholder="Department name" aria-label="Department name">
<button>Create group</button></form>
<p class="muted">Assign devices to a group from the device page.</p>` : ''}
${table(user.admin ? ['Group', 'Actions'] : ['Group'], groups.map((g) => user.admin ? [g.name, html`
<form class="inline" method="post" action="/groups/${g.id}">${csrfField(user)}
<input name="name" maxlength="100" required value="${g.name}" aria-label="New name">
<button>Rename</button></form>
<form class="inline" method="post" action="/groups/${g.id}/delete">${csrfField(user)}
<button class="danger">Delete</button></form>`] : [g.name]), 'No device groups.')}</section>`,

  history: (user, sessions, alarms, onlineRids) => html`<section>
${table(['Started', 'Ended', 'Device', 'Connected from', 'Type', 'Address', 'Note'],
    sessions.map((s) => [when(s.started),
      s.ended ? when(s.ended) : onlineRids.has(s.rid) ? 'Open' : 'No end recorded',
      deviceName(s), s.peer_id ? `${s.peer_name} (${s.peer_id})` : 'Not authenticated',
      ['Remote desktop', 'File transfer', 'Port forward', 'View camera', 'Terminal'][s.conn_type] ?? '-',
      s.ip, s.note]),
    'No sessions recorded.')}</section>
<section><h2>Security alarms</h2>${table(['Time', 'Device', 'Alarm', 'Details'],
    alarms.map((a) => [when(a.at), deviceName(a), ALARMS[a.typ] ?? `Type ${a.typ}`, a.info]),
    'No alarms recorded.')}</section>`,

  files: (files) => html`<section>${table(['Time', 'Device', 'Peer', 'Direction', 'Path', 'Files'],
    files.map((f) => [when(f.at), deviceName(f), `${f.peer_name} (${f.peer_id})`,
      f.direction === 1 ? 'Received by device' : 'Sent from device', f.path,
      html`${f.num} file(s)${JSON.parse(f.files).filter(([n]) => n).map(([n, size]) => html`<br>${n} (${size} bytes)`)}`]),
    'No file transfers recorded.')}</section>`,

  users: (user, users) => html`<section><p>Members of ${user.org} who have signed in. Revoking ends every app and portal
session they have in this organization. To stop them signing in again, remove them in Zoo IAM.</p>
${table(['Name', 'User name', 'Devices', 'Actions'], users.map((u) => [u.name, u.username, u.devices, html`
<form class="inline" method="post" action="/users/revoke">${csrfField(user)}
<input type="hidden" name="username" value="${u.username}"><button class="danger">Revoke all sessions</button></form>`]),
    'No users.')}</section>`,

  account: (user) => html`<section><dl><dt>Name</dt><dd>${user.name}</dd><dt>User name</dt><dd>${user.username}</dd>
<dt>Email</dt><dd>${user.email}</dd><dt>Organization</dt><dd>${user.org}</dd>
<dt>Role</dt><dd>${user.admin ? 'Administrator' : 'Member'}</dd></dl>
<p class="muted">These details come from Zoo IAM and are changed there.</p></section>
<section><h2>Sign out</h2>
<p>Sign out of this portal only:</p>
<form method="post" action="/signout">${csrfField(user)}<button class="secondary">Sign out here</button></form>
<p>Sign out of every Zoo Remote app and portal session, and end your Zoo IAM sign-in:</p>
<form method="post" action="/signout/all">${csrfField(user)}<button class="danger">Sign out everywhere</button></form></section>`,

  support: (config) => html`<section><p>${config.supportText}</p>
${config.supportUrl ? html`<p><a href="${config.supportUrl}" rel="noreferrer">Support site</a></p>` : ''}
<p>When asking for help, include your Device ID, shown in the Zoo Remote app window.</p></section>`,
};

const ALARMS = {
  0: 'Blocked by IP allow-list', 1: 'More than 30 attempts', 2: 'Six attempts within a minute',
  6: 'Too many attempts from IPv6 prefix', 7: 'Terminal login backoff', 8: 'Terminal login concurrency',
  9: 'Session permission violation', 10: 'Blocked by ID allow-list',
};
