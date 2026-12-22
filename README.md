# 🎓 Student Hub
> **An Open, Privacy-First Computer Science Reference Portal & Study Workspace**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-studenthub--pr.onrender.com-6366f1?style=for-the-badge&logo=render)](https://studenthub-pr.onrender.com/)
[![CI Pipeline](https://github.com/alpha9030/StudentHub-pr/actions/workflows/ci.yml/badge.svg)](https://github.com/alpha9030/StudentHub-pr/actions/workflows/ci.yml)

---

## 🌐 Live Demo
Try the live website here:  
👉 **[studenthub-pr.onrender.com](https://studenthub-pr.onrender.com/)**

---

## 📌 Project Overview
**Student Hub** is a free, open public reference website built for Computer Science and engineering students. Visitors can browse all study guides, reference directories, curriculum roadmaps, and study tools immediately—without creating an account, sharing an email address, or setting a password.

To personalize the workspace, users simply enter their **Name** and **Education Level**, which are saved locally in their browser.

---

## ✨ Key Features
- **👤 Zero-Friction Local Profile:** Enter only your **Name** and **Education Level** (`High School`, `Diploma / Polytechnic`, `Undergraduate 1st–4th Year`, `Postgraduate / Masters`, or `Self-Learner / Professional`)—no sign-in, email ID, or password required.
- **📚 13 Core CS Subject Guides & Progress Tracker:** Study checklists and curated resources for C, Python, HTML, CSS, JavaScript, Java, SQL, DBMS, OS, Computer Networks, React.js, PostgreSQL, and DSA, with completion percentages and unlockable milestones.
- **📖 Public Reference Materials Directory:** Searchable catalog of official documentation, tutorials, coding practice sites, and interview prep resources ([reference.html](reference.html)).
- **🎓 Department Curriculum Explorer:** Filter recommended subjects by department (`CSE`, `IT`, `ECE`, `EEE`, `ME`, `CE`, `BCA`) and academic year.
- **📝 Pravio Digital Notes:** Take structured notes with rich-text formatting (interactive pixel font-size input, tables, and inline SVG shapes), sketch on a drawing canvas with freehand and geometric shape tools (Line, Arrow, Rectangle, Circle, Triangle, Rhombus), build flowcharts, and practice with flashcards and quizzes.
- **⏱️ Study Utilities:** Customizable Pomodoro focus timer, stopwatch with lap history, personal study milestone checklist, and a Daily CS Trivia Challenge.
- **🌓 Display & Accessibility Controls:** Light/Dark/System themes and adjustable font sizes.

---

## 🛠️ Technology Stack
- **Frontend:** HTML5, CSS3, Vanilla JavaScript (responsive UI with local state persisted in browser `localStorage`)
- **Backend:** Python & Flask (lightweight static web server with browser security headers and sensitive-file access blocking)
- **Deployment:** Render (Cloud hosting)

---

## ⚙️ How It Works
1. **Open & Browse Immediately:** Visit any page—Home, Study Workspace, Reference Directory, Subject Guides, or Pravio Notes—with no login gate.
2. **Set Your Profile (Optional):** Enter your **Name** and **Education Level** on the Profile tab ([account.html](account.html)) to personalize your dashboard greeting and curriculum alignment.
3. **Track Topics & Practice:** Check off syllabus checkpoints, use the Pomodoro/Stopwatch timers, and organize notes locally in your browser.

---

## 🚀 Getting Started

### Prerequisites
- [Python 3.10 or higher](https://www.python.org/)
- Any modern web browser (Chrome, Edge, Brave, Firefox)

### Run Locally
1. **Clone the repository:**
   ```bash
   git clone https://github.com/alpha9030/StudentHub-pr.git
   cd StudentHub-pr
   ```

2. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

3. **Start the server:**
   ```bash
   python app.py
   ```
   *(Or open `index.html` directly in your browser for static local use.)*

4. **Open in browser:**
   ```text
   http://localhost:5000/
   ```

### Run Tests
```bash
pytest tests/ -v
```
*(Or `python tests/test_app.py` using Python's built-in `unittest` runner.)*

---

## 📂 Project Highlights
- **Privacy First:** Collects no email addresses, passwords, or personal accounts on any server.
- **Zero Setup:** No database provisioning, SMTP configuration, or API keys required to run locally or deploy.
- **Hardened Static Serving:** Flask adds standard security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`) and blocks access to sensitive extensions and hidden files.

---

## 👨‍💻 Contributors
Developed as an academic project.

---

## 📄 License
This project is developed for academic and educational purposes.
