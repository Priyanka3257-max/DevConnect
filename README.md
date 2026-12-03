# DevConnect – Developer Collaboration Platform

DevConnect is a full-stack developer collaboration platform designed to help employees and developers within an organization discover skilled professionals, manage availability, build project teams, and communicate through real-time messaging.

The platform provides a centralized workspace where developers can showcase their technical skills, explore collaboration opportunities, create projects, invite team members, and track project activities.

It combines RESTful APIs for standard application operations with Socket.IO for real-time communication and updates.

---

## 1. Key Features

### Authentication and Authorization
- User registration and login.
- Secure password hashing using bcrypt.
- Session-based authentication using express-session.
- Protected application pages and API endpoints.
- Support for email and employee ID login.

### Developer Profile Management
- Create and update developer profiles.
- Manage programming languages, frameworks, and tools.
- Store professional experience and biography.
- Maintain normalized skill information.

### Developer Discovery
- Search developers by name, employee ID, or technical skills.
- Filter developers by department and experience.
- Filter based on availability.
- View online status and active project information.
- Prioritize developers based on availability.

### Availability Management
- Track developer availability in real time.
- Four availability states:
  - Available
  - Busy
  - Partially Available
  - Unavailable
- Manage weekly available working hours.
- Broadcast availability changes using Socket.IO.

### Project Management
- Create and manage collaboration projects.
- Define project requirements and required skills.
- Specify deadlines, duration, and team size.
- Discover candidates based on skill matching.
- Invite developers to projects.
- Accept or reject project invitations.
- Manage project members and team roles.
- Automatically create project group conversations.

### Real-Time Communication
- One-to-one messaging.
- Project group messaging.
- Live typing indicators.
- Online/offline presence tracking.
- Message history persistence.
- Read status tracking.
- Real-time message delivery using Socket.IO.

### Notification Management
- Project invitation notifications.
- Collaboration request notifications.
- Invitation response notifications.
- New message notifications.
- Team update notifications.
- Unread notification counters.
- Mark individual or all notifications as read.

### Dashboard
- Total developer statistics.
- Developer availability statistics.
- Active project count.
- Pending invitation count.
- Recent conversations.
- Recent notifications.
- Active project information.

---

## 2. Technology Stack

| Category | Technologies |
|---|---|
| Backend Runtime | Node.js v24.11.0 |
| Backend Framework | Express.js ^4.21.2 |
| Frontend | HTML5, CSS3, Vanilla JavaScript (ES6+) |
| Database | SQLite |
| Database Module | node:sqlite (DatabaseSync) |
| Real-Time Communication | Socket.IO ^4.8.1 |
| Authentication | express-session ^1.18.1 |
| Password Security | bcrypt ^5.1.1 |
| API Communication | Fetch API, REST APIs |
| Server | Node.js HTTP Module |

---

## 3. System Architecture

DevConnect follows a multi-page hybrid architecture consisting of a frontend presentation layer, REST API layer, authentication middleware, real-time communication layer, and relational database.

### Architecture Flow

```text
                 CLIENT
                   |
                   v
          PRESENTATION LAYER
           HTML + CSS + JS
                   |
          +--------+--------+
          |                 |
          v                 v
       FETCH API        SOCKET.IO
          |                 |
          v                 v
      EXPRESS.JS       SOCKET HANDLER
          |                 |
          v                 |
    AUTH MIDDLEWARE          |
          |                 |
          v                 |
       API ROUTES             |
          |                 |
          +--------+--------+
                   |
                   v
                NODE.JS
                   |
                   v
               SQLITE DB
                   |
                   v
             DATA RESPONSE
                   |
          +--------+--------+
          |                 |
          v                 v
       HTTP RESPONSE    SOCKET EVENTS
          |                 |
          v                 v
       CLIENT UI         LIVE UPDATES
