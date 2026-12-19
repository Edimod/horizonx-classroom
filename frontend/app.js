const DEFAULT_API_URL = 'http://localhost:3000/api';

let apiUrl = localStorage.getItem('edziennik_api_url') || DEFAULT_API_URL;
let token = localStorage.getItem('edziennik_token') || null;
let currentUser = JSON.parse(localStorage.getItem('edziennik_user') || 'null');
let currentOrg = JSON.parse(localStorage.getItem('edziennik_org') || 'null');

document.getElementById('apiUrlInput').value = apiUrl;

function setStatus(msg) {
  document.getElementById('statusMsg').textContent = msg;
}

function saveApiUrl() {
  apiUrl = document.getElementById('apiUrlInput').value.trim().replace(/\/+$/, '');
  localStorage.setItem('edziennik_api_url', apiUrl);
  setStatus('Zapisano adres API: ' + apiUrl);
}

async function checkHealth() {
  saveApiUrl();
  try {
    const res = await fetch(apiUrl + '/health');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    setStatus('Polaczenie OK');
  } catch (err) {
    setStatus('Brak polaczenia z API: ' + err.message);
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

async function api(path, method = 'GET', body = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;

  const res = await fetch(apiUrl + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Blad serwera');
  return data;
}

function saveSession(data) {
  token = data.token;
  currentUser = data.user;
  currentOrg = data.organization;
  localStorage.setItem('edziennik_token', token);
  localStorage.setItem('edziennik_user', JSON.stringify(currentUser));
  localStorage.setItem('edziennik_org', JSON.stringify(currentOrg));
}

function logout() {
  token = null;
  currentUser = null;
  currentOrg = null;
  localStorage.removeItem('edziennik_token');
  localStorage.removeItem('edziennik_user');
  localStorage.removeItem('edziennik_org');
  render();
}

async function loadData() {
  const filterSelect = document.getElementById('studentFilter');
  const filterVal = filterSelect ? filterSelect.value : '';
  const query = filterVal ? `?studentId=${encodeURIComponent(filterVal)}` : '';

  const grades = await api('/grades' + query);
  const notes = await api('/notes' + query);

  const gradesBody = document.getElementById('gradesTable');
  gradesBody.innerHTML = grades.map(g => `
    <tr>
      <td>${escapeHtml(g.studentName)}</td>
      <td>${escapeHtml(g.subject)}</td>
      <td>${escapeHtml(g.value)}</td>
      <td>${escapeHtml(g.comment)}</td>
      <td>${escapeHtml(g.teacherName)}</td>
    </tr>
  `).join('');

  const notesBody = document.getElementById('notesTable');
  notesBody.innerHTML = notes.map(n => `
    <tr>
      <td>${escapeHtml(n.studentName)}</td>
      <td>${escapeHtml(n.type)}</td>
      <td>${escapeHtml(n.text)}</td>
      <td>${escapeHtml(n.teacherName)}</td>
    </tr>
  `).join('');

  if (currentUser.role === 'director' || currentUser.role === 'teacher') {
    const users = await api('/users');

    document.getElementById('usersTable').innerHTML = users.map(u => `
      <tr>
        <td>${u.id}</td>
        <td>${escapeHtml(u.name)}</td>
        <td>${escapeHtml(u.email)}</td>
        <td>${escapeHtml(u.role)}</td>
      </tr>
    `).join('');

    const students = users.filter(u => u.role === 'student');
    const options = students
      .map(s => `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.email)})</option>`)
      .join('');

    document.getElementById('gradeStudent').innerHTML = options;
    document.getElementById('noteStudent').innerHTML = options;

    const currentFilter = filterSelect.value;
    filterSelect.innerHTML = '<option value="">Wszyscy uczniowie</option>' + options;
    filterSelect.value = currentFilter;
  }
}

async function render() {
  const authSection = document.getElementById('authSection');
  const appSection = document.getElementById('appSection');
  const logoutBtn = document.getElementById('logoutBtn');
  const userInfo = document.getElementById('userInfo');

  if (!token || !currentUser) {
    authSection.classList.remove('hidden');
    appSection.classList.add('hidden');
    logoutBtn.classList.add('hidden');
    userInfo.textContent = '';
    return;
  }

  authSection.classList.add('hidden');
  appSection.classList.remove('hidden');
  logoutBtn.classList.remove('hidden');
  userInfo.textContent = `${currentOrg ? currentOrg.name + ' | ' : ''}${currentUser.name} [${currentUser.role}]`;

  const isStaff = ['director', 'teacher'].includes(currentUser.role);
  document.getElementById('directorPanel').classList.toggle('hidden', currentUser.role !== 'director');
  document.getElementById('staffUsersBox').classList.toggle('hidden', !isStaff);
  document.getElementById('staffPanel').classList.toggle('hidden', !isStaff);
  document.getElementById('filterBox').classList.toggle('hidden', !isStaff);

  try {
    await loadData();
    setStatus('');
  } catch (err) {
    setStatus(err.message);
  }
}

document.getElementById('orgForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  saveApiUrl();
  try {
    const data = await api('/organizations', 'POST', {
      orgName: document.getElementById('orgName').value,
      directorName: document.getElementById('directorName').value,
      email: document.getElementById('directorEmail').value,
      password: document.getElementById('directorPassword').value
    });
    saveSession(data);
    render();
  } catch (err) {
    setStatus(err.message);
  }
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  saveApiUrl();
  try {
    const data = await api('/login', 'POST', {
      email: document.getElementById('loginEmail').value,
      password: document.getElementById('loginPassword').value
    });
    saveSession(data);
    render();
  } catch (err) {
    setStatus(err.message);
  }
});

document.getElementById('addUserForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/users', 'POST', {
      name: document.getElementById('newUserName').value,
      email: document.getElementById('newUserEmail').value,
      password: document.getElementById('newUserPassword').value,
      role: document.getElementById('newUserRole').value
    });
    e.target.reset();
    setStatus('Dodano uzytkownika');
    await loadData();
  } catch (err) {
    setStatus(err.message);
  }
});

document.getElementById('gradeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/grades', 'POST', {
      studentId: document.getElementById('gradeStudent').value,
      subject: document.getElementById('gradeSubject').value,
      value: document.getElementById('gradeValue').value,
      comment: document.getElementById('gradeComment').value
    });
    e.target.reset();
    setStatus('Ocena zapisana');
    await loadData();
  } catch (err) {
    setStatus(err.message);
  }
});

document.getElementById('noteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/notes', 'POST', {
      studentId: document.getElementById('noteStudent').value,
      type: document.getElementById('noteType').value,
      text: document.getElementById('noteText').value
    });
    e.target.reset();
    setStatus('Uwaga zapisana');
    await loadData();
  } catch (err) {
    setStatus(err.message);
  }
});

render();
