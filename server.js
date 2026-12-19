const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET || 'zmien_ten_sekret_na_renderze';
const DB_FILE = path.join(__dirname, 'data.json');

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    const initial = {
      organizations: [],
      users: [],
      grades: [],
      notes: [],
      seq: { org: 1, user: 1, grade: 1, note: 1 }
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function saveDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

let db = loadDb();

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Brak tokena' });
  }
  const token = header.slice(7);
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Nieprawidlowy token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Brak uprawnien' });
    }
    next();
  };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.post('/api/organizations', async (req, res) => {
  const { orgName, directorName, email, password } = req.body;
  if (!orgName || !directorName || !email || !password) {
    return res.status(400).json({ error: 'Uzupelnij wszystkie pola' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  if (db.users.find(u => u.email === normalizedEmail)) {
    return res.status(409).json({ error: 'Taki email juz istnieje' });
  }

  const org = { id: db.seq.org++, name: String(orgName).trim() };
  db.organizations.push(org);

  const passwordHash = await bcrypt.hash(String(password), 10);
  const director = {
    id: db.seq.user++,
    orgId: org.id,
    name: String(directorName).trim(),
    email: normalizedEmail,
    passwordHash,
    role: 'director'
  };
  db.users.push(director);
  saveDb(db);

  const token = jwt.sign(
    { id: director.id, orgId: org.id, role: director.role, name: director.name },
    JWT_SECRET,
    { expiresIn: '7d' }
  );

  res.status(201).json({
    token,
    user: { id: director.id, orgId: org.id, name: director.name, email: director.email, role: director.role },
    organization: org
  });
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = db.users.find(u => u.email === normalizedEmail);
  if (!user) {
    return res.status(401).json({ error: 'Bledny email lub haslo' });
  }
  const ok = await bcrypt.compare(String(password || ''), user.passwordHash);
  if (!ok) {
    return res.status(401).json({ error: 'Bledny email lub haslo' });
  }
  const org = db.organizations.find(o => o.id === user.orgId);
  const token = jwt.sign(
    { id: user.id, orgId: user.orgId, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: '7d' }
  );

  res.json({
    token,
    user: { id: user.id, orgId: user.orgId, name: user.name, email: user.email, role: user.role },
    organization: org
  });
});

app.post('/api/users', authMiddleware, requireRole('director'), async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || !['teacher', 'student', 'director'].includes(role)) {
    return res.status(400).json({ error: 'Nieprawidlowe dane uzytkownika' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  if (db.users.find(u => u.email === normalizedEmail)) {
    return res.status(409).json({ error: 'Taki email juz istnieje' });
  }
  const passwordHash = await bcrypt.hash(String(password), 10);
  const newUser = {
    id: db.seq.user++,
    orgId: req.user.orgId,
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash,
    role
  };
  db.users.push(newUser);
  saveDb(db);
  res.status(201).json({ id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role });
});

app.get('/api/users', authMiddleware, requireRole('director', 'teacher'), (req, res) => {
  const orgUsers = db.users
    .filter(u => u.orgId === req.user.orgId)
    .map(u => ({ id: u.id, name: u.name, email: u.email, role: u.role }));
  res.json(orgUsers);
});

app.post('/api/grades', authMiddleware, requireRole('director', 'teacher'), (req, res) => {
  const { studentId, subject, value, comment } = req.body;
  const student = db.users.find(
    u => u.id === Number(studentId) && u.orgId === req.user.orgId && u.role === 'student'
  );
  if (!student || !subject || value === undefined || String(value).trim() === '') {
    return res.status(400).json({ error: 'Nieprawidlowe dane oceny' });
  }
  const grade = {
    id: db.seq.grade++,
    orgId: req.user.orgId,
    studentId: student.id,
    studentName: student.name,
    teacherId: req.user.id,
    teacherName: req.user.name,
    subject: String(subject).trim(),
    value: String(value).trim(),
    comment: String(comment || '').trim(),
    createdAt: new Date().toISOString()
  };
  db.grades.push(grade);
  saveDb(db);
  res.status(201).json(grade);
});

app.get('/api/grades', authMiddleware, (req, res) => {
  const studentIdFilter = req.query.studentId ? Number(req.query.studentId) : null;
  let list = db.grades.filter(g => g.orgId === req.user.orgId);
  if (req.user.role === 'student') {
    list = list.filter(g => g.studentId === req.user.id);
  } else if (studentIdFilter) {
    list = list.filter(g => g.studentId === studentIdFilter);
  }
  res.json(list);
});

app.post('/api/notes', authMiddleware, requireRole('director', 'teacher'), (req, res) => {
  const { studentId, type, text } = req.body;
  const student = db.users.find(
    u => u.id === Number(studentId) && u.orgId === req.user.orgId && u.role === 'student'
  );
  if (!student || !text || String(text).trim() === '') {
    return res.status(400).json({ error: 'Nieprawidlowe dane uwagi' });
  }
  const note = {
    id: db.seq.note++,
    orgId: req.user.orgId,
    studentId: student.id,
    studentName: student.name,
    teacherId: req.user.id,
    teacherName: req.user.name,
    type: ['info', 'positive', 'negative'].includes(type) ? type : 'info',
    text: String(text).trim(),
    createdAt: new Date().toISOString()
  };
  db.notes.push(note);
  saveDb(db);
  res.status(201).json(note);
});

app.get('/api/notes', authMiddleware, (req, res) => {
  const studentIdFilter = req.query.studentId ? Number(req.query.studentId) : null;
  let list = db.notes.filter(n => n.orgId === req.user.orgId);
  if (req.user.role === 'student') {
    list = list.filter(n => n.studentId === req.user.id);
  } else if (studentIdFilter) {
    list = list.filter(n => n.studentId === studentIdFilter);
  }
  res.json(list);
});
const path = require("path");
app.use(express.static(path.join(__dirname, "frontend")));
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "frontend", "index.html"));
});
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('API dziala na porcie ' + PORT);
});
const path = require("path");
app.use(express.static(path.join(__dirname, "frontend")));
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "frontend", "index.html"));
});
