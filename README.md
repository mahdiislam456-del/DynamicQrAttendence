<div align="center">

# Dynamic QR Attendance System
**Cryptographically Rotating Attendance Automation for Metropolitan University**

![Status](https://shields.io)
![Institution](https://shields.io)
![Security](https://shields.io)
![License](https://shields.io)


</div>

---

### 📖 Project Overview
The **Dynamic QR Attendance System** is an automated institutional software platform designed to modernize classroom attendance tracking at **Metropolitan University** (Sylhet, Bangladesh). Traditional manual roll calls consume 10–15 minutes of every lecture, while basic static QR systems are easily bypassed when students share QR screenshots over messaging apps. 

This system eliminates proxy attendance by generating cryptographically signed, time-sensitive QR codes that mutate every few seconds and bind each scan to a verified student device.

---

### 💻 Multi-Language Architecture & Tech Stack

| System Tier | Primary Language | Frameworks & Libraries | Core Responsibility |
| :--- | :--- | :--- | :--- |
| **Faculty Web Portal** | **TypeScript / JavaScript** | React.js, Tailwind CSS, `qrcode.react` | Displays the live, auto-refreshing QR stream on the classroom projector and provides real-time student check-in logs. |
| **Student Mobile Client** | **Dart** *(or Kotlin/Swift)* | Flutter, `mobile_scanner` | Cross-platform mobile app that scans the rotating QR code, attaches hardware device metadata, and submits encrypted payloads. |
| **Backend API & Auth** | **TypeScript (Node.js)** | Express.js, `crypto`, JSON Web Tokens (JWT) | Generates time-based cryptographic tokens, validates timestamps, enforces session locks, and prevents replay attacks. |
| **Database & Analytics** | **SQL / NoSQL** | PostgreSQL / Firebase Firestore | Stores immutable attendance records, course rosters, and compiles downloadable CSV/PDF semester reports. |

---

### 🔒 Multi-Layer Security & Anti-Proxy Architecture

| Security Layer | Technical Mechanism | Proxy Vulnerability Prevented |
| :--- | :--- | :--- |
| **1. Rotating TOTP Engine** | HMAC-SHA256 Time-Based Tokens | The QR payload expires and regenerates every **5 seconds**, making screenshots or photos sent to absent friends completely useless. |
| **2. Device Fingerprinting** | Hardware UUID + JWT Binding | Binds a student's login credentials to a single physical smartphone per session, preventing one student from scanning for multiple peers. |
| **3. Replay Attack Guard** | Single-Use Nonce Tracking | Each scanned token hash is cached in memory upon first use; any duplicate submission of the same token is immediately rejected. |
| **4. Campus Boundary Check** | Subnet IP / Geo-Fence Validation | Verifies that the incoming attendance request originates within the physical university classroom network or GPS radius. |

---

### 🔄 End-to-End System Workflow

```text
[Faculty Portal] ──(1. Starts Class Session)──> [Backend Server]
       ▲                                               │
       │                                (2. Generates 5s TOTP Hash)
(3. Projects Live QR)                                  ▼
       │                                      [Rotating QR Stream]
[Student Mobile App] ──(4. Scans QR + Attaches UUID)──> [Validation Engine]
                                                       │
                                      (5. Verifies Time, Device & Roster)
                                                       ▼
                                            [Attendance Database]
```

---

### 📂 Repository Structure

```text
Dynamic-QR-Attendance/
├── faculty-web/            # React + TypeScript projector UI & admin reporting dashboard
├── student-app/            # Flutter + Dart cross-platform QR scanner mobile client
├── server-api/             # Node.js + Express cryptographic TOTP generator & validator
└── database/               # Relational schemas, migration scripts & export templates
```

---

### 🚀 Local Setup & Deployment

```bash
# 1. Clone the repository
git clone https://github.com[your-username]/Dynamic-QR-Attendance.git
cd Dynamic-QR-Attendance

# 2. Configure and launch the Backend API
cd server-api
npm install
cp .env.example .env   # Set JWT_SECRET, TOTP_WINDOW=5, and DATABASE_URL
npm run dev

# 3. Launch the Faculty Web Portal
cd ../faculty-web
npm install
npm start
```

---

### 📜 Attribution & Usage Permissions
* **Architect & Developer:** Mahdi Islam Chowdhury (Department of Computer Science and Engineering, Metropolitan University)
* **Institutional Terms:** Engineered specifically for academic administration at **Metropolitan University**. Official university server integration, database deployment, or commercial white-labeling requires explicit written authorization from **Mahdi Islam Chowdhury**.
* **Academic Reference:** Source code and architectural diagrams are available for educational evaluation and peer review.


# DynamicQrAttendance

## Contributors

<a href="https://github.com/mahdiislam456-del/DynamicQrAttendence/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=mahdiislam456-del/DynamicQrAttendence" />
</a>
