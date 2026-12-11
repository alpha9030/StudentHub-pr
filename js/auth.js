// Simple Local Profile Manager for Student Hub (Name + Education Level, no email or sign-in required)
(function () {
    const STORAGE_KEYS = {
        name: 'studentName',
        grade: 'studentGrade',
        dept: 'studentDept'
    };

    const LEGACY_AUTH_KEYS = [
        'authToken',
        'refreshToken',
        'authAal',
        'mfaEnabled',
        'mfaPending',
        'emailVerified',
        'authProvider',
        'isLoggedIn',
        'studentEmail',
        'registeredUsers',
        'deletedUsers'
    ];

    const EDUCATION_LEVEL_LABELS = {
        high_school: 'High School',
        diploma: 'Diploma / Polytechnic',
        freshman: 'Undergraduate - 1st Year',
        sophomore: 'Undergraduate - 2nd Year',
        junior: 'Undergraduate - 3rd Year',
        senior: 'Undergraduate - 4th Year',
        postgraduate: 'Postgraduate / Masters',
        self_learner: 'Self-Learner / Professional'
    };

    function purgeLegacyAuthKeys() {
        LEGACY_AUTH_KEYS.forEach((key) => localStorage.removeItem(key));
    }

    function getProfile() {
        return {
            name: (localStorage.getItem(STORAGE_KEYS.name) || '').trim(),
            educationLevel: (localStorage.getItem(STORAGE_KEYS.grade) || '').trim(),
            dept: (localStorage.getItem(STORAGE_KEYS.dept) || '').trim()
        };
    }

    function hasProfile() {
        const { name, educationLevel } = getProfile();
        return Boolean(name && educationLevel && educationLevel !== 'unspecified');
    }

    function formatEducationLevel(level) {
        return EDUCATION_LEVEL_LABELS[level] || '';
    }

    function saveProfile(name, educationLevel) {
        const cleanName = (name || '').trim();
        const cleanLevel = (educationLevel || '').trim();
        if (!cleanName) {
            alert('Please enter your name.');
            return false;
        }
        if (!cleanLevel || cleanLevel === 'unspecified') {
            alert('Please select your education level.');
            return false;
        }

        purgeLegacyAuthKeys();
        localStorage.setItem(STORAGE_KEYS.name, cleanName);
        localStorage.setItem(STORAGE_KEYS.grade, cleanLevel);

        if (typeof window.updateUserSession === 'function') {
            window.updateUserSession();
        }
        return true;
    }

    function clearProfilePreservePrefs() {
        purgeLegacyAuthKeys();
        localStorage.removeItem(STORAGE_KEYS.name);
        localStorage.removeItem(STORAGE_KEYS.grade);
        if (typeof window.updateUserSession === 'function') {
            window.updateUserSession();
        }
    }

    function handleProfileSubmit(event) {
        if (event) event.preventDefault();
        const nameEl = document.getElementById('profile-input-name');
        const levelEl = document.getElementById('profile-input-level');
        const name = nameEl ? nameEl.value : '';
        const level = levelEl ? levelEl.value : '';

        if (!saveProfile(name, level)) return false;

        if (typeof window.showView === 'function') {
            window.showView('dashboard');
        } else {
            window.location.href = 'index.html#dashboard';
        }
        return false;
    }

    function saveProfileDropdownsShared() {
        const nameInput = document.getElementById('profile-name-edit');
        const gradeSelect = document.getElementById('profile-grade-select');
        const current = getProfile();

        const nextName = nameInput ? nameInput.value.trim() : current.name;
        const nextLevel = gradeSelect ? gradeSelect.value : current.educationLevel;

        if (!nextName) {
            alert('Name cannot be empty.');
            if (nameInput) nameInput.value = current.name;
            return;
        }
        if (!nextLevel || nextLevel === 'unspecified') {
            alert('Please select an education level.');
            return;
        }

        localStorage.setItem(STORAGE_KEYS.name, nextName);
        localStorage.setItem(STORAGE_KEYS.grade, nextLevel);

        if (typeof window.updateUserSession === 'function') {
            window.updateUserSession();
        }
    }

    window.StudentHubProfile = {
        EDUCATION_LEVEL_LABELS,
        getProfile,
        hasProfile,
        formatEducationLevel,
        saveProfile,
        clearProfilePreservePrefs,
        handleProfileSubmit,
        saveProfileDropdownsShared
    };

    // Compatibility shim in case any cached page references StudentHubAuth
    window.StudentHubAuth = {
        isUserAuthenticatedAndVerified: () => true,
        clearAuthSessionPreservePrefs: clearProfilePreservePrefs,
        saveProfileDropdownsShared
    };

    document.addEventListener('DOMContentLoaded', () => {
        purgeLegacyAuthKeys();
        if (typeof window.updateUserSession === 'function') {
            window.updateUserSession();
        }
    });
})();
