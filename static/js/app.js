const API_BASE_URL = '/api';

document.addEventListener('DOMContentLoaded', () => {
    // --- View and Form Elements ---
    const authContainer = document.getElementById('auth-container');
    const appContainer = document.getElementById('app-container'); // On index.html
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    const taskForm = document.getElementById('task-form'); // On index.html
    const pendingTasksList = document.getElementById('pending-tasks-list'); // On index.html

    // --- Buttons and Links ---
    const logoutBtn = document.getElementById('logout-btn'); // On index.html

    // --- Calendar Elements ---
    const calendarYearEl = document.getElementById('calendar-year'); // On index.html
    const prevYearBtn = document.getElementById('prev-year-btn'); // On index.html
    const nextYearBtn = document.getElementById('next-year-btn'); // On index.html
    const monthTabsContainer = document.getElementById('month-tabs-container'); // On index.html

    // --- Modal Elements ---
    const editModalEl = document.getElementById('edit-task-modal');
    const editModal = editModalEl ? new bootstrap.Modal(editModalEl) : null;
    const editForm = document.getElementById('edit-task-form');
    const editTaskIdInput = document.getElementById('edit-task-id');
    const editTaskTitleInput = document.getElementById('edit-task-title');
    const editTaskScoreInput = document.getElementById('edit-task-push-score');

    const deleteConfirmModalEl = document.getElementById('delete-confirm-modal');
    const deleteConfirmModal = deleteConfirmModalEl ? new bootstrap.Modal(deleteConfirmModalEl) : null;



    // --- State Management ---
    function getToken() {
        return localStorage.getItem('accessToken');
    }

    function setToken(token) {
        localStorage.setItem('accessToken', token);
    }

    function clearToken() {
        localStorage.removeItem('accessToken');
    }

    // --- View Toggling ---
    function showAppView() {
        // This function is now implicitly called by loading index.html when logged in.
        // The main app logic will run if appContainer exists.
        if (appContainer) {
            initializeMonthlyPlanner(); // This will now also trigger the initial fetch
        }
    }

    function showAuthView() {
        // Redirect to login page
        window.location.href = '/login';
    }

    // --- Event Listeners ---
    if (signupForm) {
        signupForm.addEventListener('submit', handleSignup);
    }
    if (loginForm) {
        loginForm.addEventListener('submit', handleLogin);
    }
    if (logoutBtn) {
        logoutBtn.addEventListener('click', handleLogout);
    }
    if (taskForm) {
        taskForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            await addTask();
        });
    }
    if (prevYearBtn && nextYearBtn) {
        prevYearBtn.addEventListener('click', () => updateCalendarYear(-1));
        nextYearBtn.addEventListener('click', () => updateCalendarYear(1));
    }

    // --- Validation and UI Feedback ---
    function showToast(message, type = 'info') {
        const toastContainer = document.querySelector('.toast-container');
        if (!toastContainer) return;

        const toastId = 'toast-' + Date.now();
        const toastBG = type === 'danger' ? 'bg-danger' : (type === 'success' ? 'bg-success' : 'bg-primary');

        const toastHTML = `
            <div id="${toastId}" class="toast align-items-center text-white ${toastBG} border-0" role="alert" aria-live="assertive" aria-atomic="true">
                <div class="d-flex">
                    <div class="toast-body">
                        ${message}
                    </div>
                    <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
                </div>
            </div>
        `;

        toastContainer.insertAdjacentHTML('beforeend', toastHTML);

        const toastElement = document.getElementById(toastId);
        const toast = new bootstrap.Toast(toastElement, {
            delay: 5000 // 5 seconds
        });

        toast.show();
        // Remove the toast from DOM after it's hidden
        toastElement.addEventListener('hidden.bs.toast', () => toastElement.remove());
    }

    // --- Authentication Functions ---
    async function handleSignup(e) {
        e.preventDefault();
        const form = e.target;
        const button = form.querySelector('button[type="submit"]');
        const buttonText = button.querySelector('.button-text');
        const spinner = button.querySelector('.spinner-border');

        const email = document.getElementById('signup-email').value;
        const password = document.getElementById('signup-password').value;
        try {
            // --- Client-side validation ---
            if (!email && !password) {
                showToast('Email and password are required.', 'danger');
                return;
            }
            if (!email) {
                showToast('Email is required.', 'danger');
                return;
            }
            if (!password) {
                showToast('Password is required.', 'danger');
                return;
            }
            if (password.length < 6) {
                showToast('Password must be at least 6 characters long.', 'danger');
                return;
            }

            // Show spinner and disable button
            button.disabled = true;
            buttonText.style.display = 'none';
            spinner.style.display = 'inline-block';

            const response = await fetch(`${API_BASE_URL}/auth/signup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Signup failed');
            showToast('Signup successful! Redirecting to login...', 'success');
            setTimeout(() => {
                window.location.href = '/login'; // Redirect to login page
            }, 2000); // Wait 2 seconds for user to see the toast
        } catch (error) {
            showToast(error.message, 'danger');
        } finally {
            // Hide spinner and re-enable button
            button.disabled = false;
            buttonText.style.display = 'inline-block';
            spinner.style.display = 'none';
        }
    }

    async function handleLogin(e) {
        e.preventDefault();
        const form = e.target;
        const button = form.querySelector('button[type="submit"]');
        const buttonText = button.querySelector('.button-text');
        const spinner = button.querySelector('.spinner-border');

        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        try {
            // --- Client-side validation ---
            if (!email && !password) {
                showToast('Email and password are required.', 'danger');
                return;
            }
            if (!email) {
                showToast('Email is required.', 'danger');
                return;
            }
            if (!password) {
                showToast('Password is required.', 'danger');
                return;
            }

            // Show spinner and disable button
            button.disabled = true;
            buttonText.style.display = 'none';
            spinner.style.display = 'inline-block';

            const response = await fetch(`${API_BASE_URL}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Login failed');

            setToken(data.access_token);
            showToast('Login successful! Loading your dashboard...', 'success');
            setTimeout(() => {
                window.location.href = '/dashboard'; // Redirect to dashboard page
            }, 1500);
        } catch (error) {
            showToast(error.message, 'danger');
            // Hide spinner and re-enable button on error
            button.disabled = false;
            buttonText.style.display = 'inline-block';
            spinner.style.display = 'none';
        }
    }

    function handleLogout() {
        clearToken();
        showAuthView();
    }

    // --- Task Management Functions ---

    async function addTask() {
        const titleInput = document.getElementById('task-title');
        const pushScoreInput = document.getElementById('task-push-score');
        const dateInput = document.getElementById('task-date');

        const taskData = {
            title: titleInput.value,
            pushScore: parseInt(pushScoreInput.value, 10),
            scheduledFor: dateInput.value || null // Send date string or null
        };

        try {
            const response = await fetchWithAuth(`${API_BASE_URL}/tasks`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(taskData),
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Failed to create task');
            }

            const newTask = await response.json();
            showToast('Challenge added successfully!', 'success');

            titleInput.value = '';
            pushScoreInput.value = '';
            dateInput.value = '';

            await fetchAndDisplayTasks(); // Refresh the list
            // No need to refresh progress here, as it's on a different page
        } catch (error) {
            console.error('Error adding task:', error);
            showToast(`Error: ${error.message}`, 'danger');
        }
    }

    async function fetchAndDisplayTasks(year, month) {
        let url = `${API_BASE_URL}/tasks`;
        if (year && month) {
            document.getElementById('task-list-heading').textContent = `Challenges for ${new Date(year, month - 1).toLocaleString('default', { month: 'long' })} ${year}`;
            url += `?year=${year}&month=${month}`;
        }

        try {
            const response = await fetchWithAuth(url);
            if (!response.ok) {
                throw new Error('Failed to fetch tasks');
            }
            const tasks = await response.json();

            pendingTasksList.innerHTML = ''; // Clear existing tasks
            if (tasks.length === 0) {
                pendingTasksList.innerHTML = '<p>No challenges found for this period.</p>';
                return;
            }

            // Group tasks by date
            const tasksByDate = tasks.reduce((acc, task) => {
                const dateKey = task.scheduledFor ? new Date(task.scheduledFor).toISOString().split('T')[0] : 'Unscheduled';
                if (!acc[dateKey]) {
                    acc[dateKey] = [];
                }
                acc[dateKey].push(task);
                return acc;
            }, {});

            // Render grouped tasks
            // Use event delegation for task actions
            pendingTasksList.addEventListener('click', (event) => {
                const target = event.target;
                const listItem = target.closest('li[data-id]');
                if (!listItem) return;

                const taskId = listItem.dataset.id;

                if (target.matches('.complete-checkbox')) {
                    markTaskComplete(taskId);
                } else if (target.matches('.edit-btn')) {
                    showEditForm(taskId, target.dataset.title, target.dataset.score);
                } else if (target.matches('.delete-btn')) {
                    deleteTask(taskId);
                }
            });

            for (const dateKey in tasksByDate) {
                const dateHeader = document.createElement('li');
                dateHeader.className = 'date-group-header';
                const displayDate = new Date(dateKey).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
                dateHeader.textContent = dateKey === 'Unscheduled' ? 'Unscheduled' : displayDate;
                pendingTasksList.appendChild(dateHeader);

                // Sort tasks within the group so pending ones appear before completed ones
                tasksByDate[dateKey].sort((a, b) => {
                    if (a.status === b.status) return 0;
                    return a.status === 'pending' ? -1 : 1;
                });
                tasksByDate[dateKey].forEach(task => {

                    const listItem = document.createElement('li');
                    let scheduledDateHtml = '';
                    if (task.scheduledFor) {
                        // Format date to be more readable, assuming UTC date from backend
                        const date = new Date(task.scheduledFor);
                        const formattedDate = date.toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' });
                        scheduledDateHtml = `<span class="scheduled-date">${formattedDate}</span>`;
                    }

                    listItem.innerHTML = `
                <div class="task-main-content">
                    <input type="checkbox" class="complete-checkbox" data-id="${task._id}" title="Mark as complete" ${task.status === 'completed' ? 'checked disabled' : ''}>
                    <div class="task-details">
                        <span class="title">${task.title}</span>
                        <span class="score">Push Score: ${task.pushScore}</span>
                    </div>
                </div>
                ${scheduledDateHtml}
                <div class="task-details">
                    <button class="edit-btn" data-id="${task._id}" data-title="${task.title}" data-score="${task.pushScore}" ${task.status === 'completed' ? 'style="display:none;"' : ''}>Edit</button>
                    <button class="delete-btn" data-id="${task._id}" ${task.status === 'completed' ? 'style="display:none;"' : ''}>Delete</button>
                </div>
            `;
                    listItem.dataset.id = task._id; // Add task id to the li for easy selection
                    if (task.status === 'completed') {
                        listItem.classList.add('completed');
                    }

                    pendingTasksList.appendChild(listItem);
                });
            }
        } catch (error) {
            console.error('Error fetching tasks:', error);
            pendingTasksList.innerHTML = `<p style="color: red;">Error loading tasks: ${error.message}</p>`;
        }
    }

    async function markTaskComplete(taskId) {
        try {
            const response = await fetchWithAuth(`${API_BASE_URL}/tasks/${taskId}/complete`, {
                method: 'PUT',
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Failed to complete task');
            }
            showToast('Challenge completed! Great job!', 'success');
            // Refresh the current view, respecting the selected month/year
            const activeTab = document.querySelector('.month-tab.active');
            const year = activeTab ? activeTab.dataset.year : undefined;
            const month = activeTab ? activeTab.dataset.month : undefined;
            await fetchAndDisplayTasks(year, month);
            // Progress is on another page, no need to refresh it here
        } catch (error) {
            console.error('Error completing task:', error);
            showToast(`Error: ${error.message}`, 'danger');
        }
    }

    async function deleteTask(taskId) {
        openDeleteConfirmModal(async () => {
            try {
                const response = await fetchWithAuth(`${API_BASE_URL}/tasks/${taskId}`, {
                    method: 'DELETE',
                });

                if (!response.ok) {
                    const errorData = await response.json();
                    throw new Error(errorData.error || 'Failed to delete task');
                }
                showToast('Challenge deleted.', 'info');
                // Refresh the current view
                const activeTab = document.querySelector('.month-tab.active');
                const year = activeTab ? activeTab.dataset.year : undefined;
                const month = activeTab ? activeTab.dataset.month : undefined;
                await fetchAndDisplayTasks(year, month);
            } catch (error) {
                console.error('Error deleting task:', error);
                showToast(`Error: ${error.message}`, 'danger');
            }
        });
    }

    function showEditForm(taskId, currentTitle, currentScore) {
        if (!editModal) return;

        // Populate the modal form
        editTaskIdInput.value = taskId;
        editTaskTitleInput.value = currentTitle;
        editTaskScoreInput.value = currentScore;

        // Show the modal
        editModal.show();

        // Handle form submission
        editForm.onsubmit = async (e) => {
            e.preventDefault();
            const newTitle = editTaskTitleInput.value;
            const newScore = parseInt(editTaskScoreInput.value, 10);

            await editTask(taskId, newTitle, newScore);
        };
    }

    async function editTask(taskId, title, pushScore) {
        try {
            const response = await fetchWithAuth(`${API_BASE_URL}/tasks/${taskId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ title, pushScore }),
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Failed to update task');
            }

            showToast('Challenge updated successfully!', 'success');
            closeEditModal();
            // Refresh the current view
            const activeTab = document.querySelector('.month-tab.active');
            const year = activeTab ? activeTab.dataset.year : undefined;
            const month = activeTab ? activeTab.dataset.month : undefined;
            await fetchAndDisplayTasks(year, month);
        } catch (error) {
            console.error('Error updating task:', error);
            showToast(`Error: ${error.message}`, 'danger');
        }
    }

    // --- Modal Control Functions ---
    function closeEditModal() {
        if (editModal) editModal.hide();
    }

    function openDeleteConfirmModal(onConfirm) {
        if (!deleteConfirmModal) return; // Should be deleteConfirmModal instance
        deleteConfirmModal.show();

        const confirmBtn = document.getElementById('confirm-delete-btn');
        const cancelBtn = document.getElementById('cancel-delete-btn');

        // Clone and replace to remove old event listeners
        const newConfirmBtn = confirmBtn.cloneNode(true);
        confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);

        newConfirmBtn.onclick = () => {
            onConfirm();
            closeDeleteConfirmModal();
        };

        cancelBtn.onclick = closeDeleteConfirmModal;
    }

    function closeDeleteConfirmModal() {
        if (deleteConfirmModal) deleteConfirmModal.hide();
    }

    async function fetchAndDisplayDetailedStats() {
        try {
            const response = await fetchWithAuth(`${API_BASE_URL}/progress/stats`);
            if (!response.ok) {
                throw new Error('Failed to fetch detailed stats');
            }
            const stats = await response.json();

            document.getElementById('avg-push-score').textContent = stats.averagePushScore;
            document.getElementById('busiest-day').textContent = stats.busiestDay;

        } catch (error) {
            console.error('Error fetching detailed stats:', error);
            document.getElementById('all-time-stats-section').innerHTML = `<p style="color: red;">Error loading stats: ${error.message}</p>`;
        }
    }
    // --- Progress Display Functions ---

    async function fetchAndDisplayProgress() {
        try {
            const response = await fetchWithAuth(`${API_BASE_URL}/progress`);
            if (!response.ok) {
                throw new Error('Failed to fetch progress data');
            }
            const progress = await response.json();
            console.log('Progress data:', progress);

            updateProgressCard('daily', progress.daily);
            updateProgressCard('weekly', progress.weekly);
            updateProgressCard('monthly', progress.monthly);

            // Also fetch the new detailed stats
            await fetchAndDisplayDetailedStats();

        } catch (error) {
            console.error('Error fetching progress:', error);
            document.querySelector('.progress-section').innerHTML = `<p style="color: red;">Error loading progress: ${error.message}</p>`;
        }
    }

    function updateProgressCard(period, data) {
        document.getElementById(`${period}-score`).textContent = data.currentScore;
        document.getElementById(`${period}-goal`).textContent = data.goal;
        document.getElementById(`${period}-percentage`).textContent = `${data.currentPercentage}%`;

        const comparisonElement = document.getElementById(`${period}-comparison`);
        comparisonElement.textContent = `${data.comparisonPercentage}%`;

        // Add color based on comparison
        if (data.comparisonPercentage > 0) {
            comparisonElement.style.color = 'green';
        } else if (data.comparisonPercentage < 0) {
            comparisonElement.style.color = 'red';
        } else {
            comparisonElement.style.color = '#666'; // Neutral
        }
    }

    // --- Calendar Functions ---
    let currentCalendarYear = new Date().getFullYear();

    function initializeMonthlyPlanner() {
        if (calendarYearEl) {
            calendarYearEl.textContent = currentCalendarYear;
        }
        renderMonthTabs(currentCalendarYear);
    }

    async function updateCalendarYear(change) {
        currentCalendarYear += change;
        if (calendarYearEl) {
            calendarYearEl.textContent = currentCalendarYear;
        }
        renderMonthTabs(currentCalendarYear);
    }

    function renderMonthTabs(year) {
        monthTabsContainer.innerHTML = '';

        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        const yearSuffix = String(year).slice(-2);

        monthNames.forEach((monthName, index) => {
            const month = index + 1; // 1-indexed month

            const tab = document.createElement('button');
            tab.className = 'month-tab';
            tab.textContent = `${monthName.substring(0, 3)}${yearSuffix}`;
            tab.dataset.month = month;
            tab.dataset.year = year;

            tab.addEventListener('click', () => {
                // De-select other tabs
                document.querySelectorAll('.month-tab').forEach(t => t.classList.remove('active'));
                // Select this tab
                tab.classList.add('active');
                // Fetch tasks for the selected month and year
                fetchAndDisplayTasks(year, month);
            });

            monthTabsContainer.appendChild(tab);

            // If this is the current month, automatically click it to load its tasks.
            const today = new Date();
            if (year === today.getFullYear() && month === today.getMonth() + 1) {
                tab.click();
            }
        });
    }

    // --- Dashboard Chart Functions ---
    async function initializeDashboard() {
        try {
            const response = await fetchWithAuth(`${API_BASE_URL}/progress/chart-data`);
            if (!response.ok) {
                throw new Error('Failed to fetch chart data');
            }
            const chartData = await response.json();
            renderMonthlyChart(chartData.monthly);
            renderDailyChart(chartData.daily);
        } catch (error) {
            console.error('Error initializing dashboard:', error);
            document.querySelector('.charts-container').innerHTML = `<p style="color: red;">Error loading charts: ${error.message}</p>`;
        }
    }

    function renderMonthlyChart(monthlyData) {
        const ctx = document.getElementById('monthly-chart')?.getContext('2d');
        if (!ctx) return;

        new Chart(ctx, {
            type: 'bar',
            data: {
                labels: monthlyData.labels,
                datasets: [{
                    label: 'Total Push Score',
                    data: monthlyData.data,
                    backgroundColor: 'rgba(40, 167, 69, 0.7)',
                    borderColor: 'rgba(40, 167, 69, 1)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                scales: {
                    y: {
                        beginAtZero: true,
                        title: { display: true, text: 'Push Score' }
                    }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });
    }

    function renderDailyChart(dailyData) {
        const ctx = document.getElementById('daily-chart')?.getContext('2d');
        if (!ctx) return;

        new Chart(ctx, {
            type: 'line',
            data: {
                labels: dailyData.labels.map(d => d.substring(5)), // Show only MM-DD
                datasets: [{
                    label: 'Daily Push Score',
                    data: dailyData.data,
                    fill: true,
                    backgroundColor: 'rgba(0, 123, 255, 0.2)',
                    borderColor: 'rgba(0, 123, 255, 1)',
                    tension: 0.1
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { display: false } }
            }
        });
    }

    // --- API Helper with Auth ---
    async function fetchWithAuth(url, options = {}) {
        const token = getToken();
        const headers = {
            ...options.headers,
        };

        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(url, { ...options, headers });

        if (response.status === 401) { // Unauthorized
            handleLogout();
            throw new Error('Session expired. Please log in again.');
        }
        return response;
    }

    // --- Initial Load ---
    // Determine which page we are on and run the appropriate logic
    if (['/login', '/signup'].includes(window.location.pathname)) {
        // On auth pages, do nothing, just wait for user interaction.
    } else if (getToken()) { // If a token exists, we are on an authenticated page.
        if (window.location.pathname === '/') {
            // Only run the main app logic if we are on the goal-setting page.
            showAppView();
        } else if (window.location.pathname === '/dashboard') {
            initializeDashboard();
        } else if (window.location.pathname === '/calendar') {
            // Only run the progress logic if we are on the progress page.
            fetchAndDisplayProgress();
        }
    } else {
        showAuthView();
    }
});
