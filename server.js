const path = require('path');
const http = require('http');
const express = require('express');
const session = require('express-session');
const { Server } = require('socket.io');

const { initDatabase } = require('./database/db');
const { seedDatabase } = require('./database/seed');
const { requireAuthPage, redirectIfAuthenticated } = require('./middleware/authMiddleware');
const { setupSocketHandlers } = require('./sockets/chatSocket');

const authRoutes = require('./routes/authRoutes');
const profileRoutes = require('./routes/profileRoutes');
const developerRoutes = require('./routes/developerRoutes');
const availabilityRoutes = require('./routes/availabilityRoutes');
const projectRoutes = require('./routes/projectRoutes');
const chatRoutes = require('./routes/chatRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');

// Initialize SQLite schema and seed sample data if empty
initDatabase();
seedDatabase(false);

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const onlineUsers = new Set();
app.set('io', io);
app.set('onlineUsers', onlineUsers);

const sessionMiddleware = session({
  name: 'devconnect.sid',
  secret: process.env.SESSION_SECRET || 'devconnect-internal-secret-key-2026',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7 // 7 days
  }
});

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(sessionMiddleware);

// Share session with Socket.IO
io.engine.use(sessionMiddleware);
setupSocketHandlers(io, onlineUsers);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/developers', developerRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Protected Dashboard HTML Pages
const PROTECTED_PAGES = [
  '/dashboard.html',
  '/developers.html',
  '/availability.html',
  '/projects.html',
  '/messages.html',
  '/notifications.html',
  '/profile.html'
];

PROTECTED_PAGES.forEach((pagePath) => {
  app.get(pagePath, requireAuthPage, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', pagePath.slice(1)));
  });
});

// Redirect authenticated users away from login/register
app.get('/login.html', redirectIfAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/register.html', redirectIfAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'register.html'));
});

app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard.html');
  }
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Static assets (CSS, JS, images)
app.use(express.static(path.join(__dirname, 'public')));

// 404 handler for API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`DevConnect server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, server, io };
