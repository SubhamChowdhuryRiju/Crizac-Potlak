// ---------- State ----------
const TOKEN_KEY = 'potluck_token';
let session = null; // { role: 'admin' | 'member', name }
let myDish = null;
let editing = false;

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove('show'), 2600);
}

async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json' };
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`/api/${path}`, {
        method: options.method || 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    if (res.status === 401 && session && path !== 'login') {
        logout();
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
}

// ---------- Navigation ----------
const views = { menu: $('view-menu'), mine: $('view-mine'), admin: $('view-admin') };
const navs = { menu: $('nav-menu'), mine: $('nav-mine'), admin: $('nav-admin') };

function show(view) {
    Object.entries(views).forEach(([key, el]) => { el.hidden = key !== view; });
    Object.entries(navs).forEach(([key, el]) => el.classList.toggle('active', key === view));
    if (view === 'menu' || view === 'mine') loadMenu();
    if (view === 'mine') loadMyDish();
    if (view === 'admin') loadPeople();
}

navs.menu.addEventListener('click', () => show('menu'));
navs.mine.addEventListener('click', () => show('mine'));
navs.admin.addEventListener('click', () => show('admin'));

function renderAuth() {
    const loggedIn = !!session;
    $('nav-login').hidden = loggedIn;
    $('nav-logout').hidden = !loggedIn;
    navs.mine.hidden = !(session && session.role === 'member');
    navs.admin.hidden = !(session && session.role === 'admin');
    $('signed-in-box').hidden = !loggedIn;
    $('signed-in-name').textContent = loggedIn ? (session.role === 'admin' ? `${session.name} (admin)` : session.name) : '';
}

function logout() {
    localStorage.removeItem(TOKEN_KEY);
    session = null;
    myDish = null;
    renderAuth();
    show('menu');
}

$('nav-logout').addEventListener('click', logout);

// ---------- Login ----------
const loginModal = $('login-modal');

function openLogin() {
    $('login-error').textContent = '';
    $('login-form').reset();
    loginModal.style.display = 'flex';
    setTimeout(() => $('login-username').focus(), 50);
}

function closeLogin() {
    loginModal.style.display = 'none';
}

$('nav-login').addEventListener('click', openLogin);
$('login-close').addEventListener('click', closeLogin);
loginModal.addEventListener('click', (e) => { if (e.target === loginModal) closeLogin(); });

$('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('login-submit');
    button.disabled = true;
    $('login-error').textContent = '';
    try {
        const data = await api('login', {
            method: 'POST',
            body: { username: $('login-username').value, password: $('login-password').value },
        });
        localStorage.setItem(TOKEN_KEY, data.token);
        session = { role: data.role, name: data.name };
        closeLogin();
        renderAuth();
        show(data.role === 'admin' ? 'admin' : 'mine');
        toast(`Welcome, ${data.name}!`);
    } catch (err) {
        $('login-error').textContent = err.message;
    } finally {
        button.disabled = false;
    }
});

// ---------- Public menu ----------
async function loadMenu() {
    try {
        const data = await api('menu');
        const grid = $('menu-grid');
        grid.innerHTML = data.items.map((item) => `
            <article class="dish">
                <div class="plate"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.food_name)}" loading="lazy"></div>
                <h3 class="food-name">${escapeHtml(item.food_name)}</h3>
                <p class="dish-meta">${escapeHtml(item.quantity)}</p>
                <p class="participant-name">from ${escapeHtml(item.name)}</p>
            </article>
        `).join('');
        $('menu-empty').hidden = data.items.length > 0;
        $('stat-dishes').textContent = data.items.length;
        $('stat-members').textContent = data.member_count;
    } catch (err) {
        $('menu-grid').innerHTML = '';
        $('menu-empty').hidden = false;
        console.error(err);
    }
}

// ---------- Member: my dish ----------
let pendingImage = null;

async function loadMyDish() {
    try {
        const data = await api('dish');
        myDish = data.dish;
        editing = false;
        renderMyDish();
    } catch (err) {
        toast(err.message);
    }
}

function renderMyDish() {
    const hasDish = !!myDish;
    const locked = hasDish && myDish.locked;
    const showForm = !hasDish || editing;

    $('mine-locked-note').hidden = !locked;
    $('mine-current').hidden = !hasDish || editing;
    $('mine-form').hidden = !showForm;
    $('mine-edit-btn').hidden = locked;
    $('mine-cancel').hidden = !editing;
    $('mine-error').textContent = '';

    if (hasDish) {
        $('mine-current-img').src = myDish.image;
        $('mine-current-food').textContent = myDish.food_name;
        $('mine-current-qty').textContent = myDish.quantity;
        $('mine-current-status').textContent = locked ? 'Final' : 'You can change this one time';
        $('mine-current-status').className = `lock-pill ${locked ? 'locked' : 'open'}`;
    }

    if (!hasDish) {
        $('mine-help').textContent = "Tell everyone what you're bringing. After saving, you can change it only once.";
        $('mine-form-warning').textContent = 'You can change your dish one time after saving. After that it is fixed.';
        $('mine-save').textContent = 'Save my dish';
        $('dish-photo-hint').textContent = 'Required.';
    } else if (editing) {
        $('mine-help').textContent = 'This is your one change.';
        $('mine-form-warning').textContent = 'This is your only change. After you save, your dish is locked for good.';
        $('mine-save').textContent = 'Save and lock';
        $('dish-photo-hint').textContent = 'Leave empty to keep your current photo.';
    } else {
        $('mine-help').textContent = locked ? 'Thanks! Your dish is final.' : 'Your dish is saved.';
    }
}

$('mine-edit-btn').addEventListener('click', () => {
    editing = true;
    $('dish-food').value = myDish.food_name;
    $('dish-qty').value = myDish.quantity;
    resetPhoto();
    renderMyDish();
});

$('mine-cancel').addEventListener('click', () => {
    editing = false;
    renderMyDish();
});

function resetPhoto() {
    pendingImage = null;
    $('dish-photo').value = '';
    $('dish-preview').hidden = true;
    document.querySelector('.file-drop-text').textContent = 'Choose a photo';
}

// Shrink the photo in the browser so it stays small to store and quick to load.
function resizeImage(file, maxSide = 900, quality = 0.75) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read that file.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('That file is not an image we can read.'));
            img.onload = () => {
                const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

$('dish-photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) { resetPhoto(); return; }
    try {
        pendingImage = await resizeImage(file);
        $('dish-preview').src = pendingImage;
        $('dish-preview').hidden = false;
        document.querySelector('.file-drop-text').textContent = 'Choose a different photo';
        $('mine-error').textContent = '';
    } catch (err) {
        resetPhoto();
        $('mine-error').textContent = err.message;
    }
});

$('mine-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const food = $('dish-food').value.trim();
    const quantity = $('dish-qty').value.trim();
    if (!myDish && !pendingImage) {
        $('mine-error').textContent = 'Add a photo of the food.';
        return;
    }
    if (editing && !confirm('This is your only change. After saving, your dish is locked. Continue?')) return;

    const button = $('mine-save');
    button.disabled = true;
    $('mine-error').textContent = '';
    try {
        const data = await api('dish', {
            method: 'POST',
            body: { food_name: food, quantity, image: pendingImage || undefined },
        });
        myDish = data.dish;
        editing = false;
        resetPhoto();
        renderMyDish();
        loadMenu();
        toast(myDish.locked ? 'Saved. Your dish is now locked.' : 'Saved! You can change it once if needed.');
    } catch (err) {
        $('mine-error').textContent = err.message;
        if (/locked/i.test(err.message)) loadMyDish();
    } finally {
        button.disabled = false;
    }
});

// ---------- Member: change password ----------
$('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const current = $('pw-current').value;
    const next = $('pw-new').value;
    $('pw-error').textContent = '';
    if (next !== $('pw-confirm').value) {
        $('pw-error').textContent = "The two new passwords don't match.";
        return;
    }
    const button = $('pw-save');
    button.disabled = true;
    try {
        await api('password', { method: 'POST', body: { current_password: current, new_password: next } });
        $('password-form').reset();
        $('password-panel').open = false;
        toast('Password changed. Use the new one next time you log in.');
    } catch (err) {
        $('pw-error').textContent = err.message;
    } finally {
        button.disabled = false;
    }
});

// ---------- Admin: people ----------
async function loadPeople() {
    try {
        const data = await api('members');
        const body = $('people-body');
        body.innerHTML = data.members.map((m) => {
            const dish = m.dish
                ? `${escapeHtml(m.dish.food_name)} <span class="muted">(${escapeHtml(m.dish.quantity)})</span> ${m.dish.locked ? '<span class="tag">final</span>' : ''}`
                : '<span class="muted">Not added yet</span>';
            return `
                <tr>
                    <td>${escapeHtml(m.name)}</td>
                    <td><code>${escapeHtml(m.username)}</code></td>
                    <td>${dish}</td>
                    <td class="row-actions">
                        <button class="link-btn" data-reset="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name)}">Reset password</button>
                        <button class="link-btn danger" data-remove="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name)}">Remove</button>
                    </td>
                </tr>`;
        }).join('');
        $('people-empty').hidden = data.members.length > 0;
    } catch (err) {
        $('admin-error').textContent = err.message;
    }
}

function showCredentials(title, member, password) {
    const message =
        `Hi ${member.name}! You're in for the Crizac Year-End Potluck on 21 Dec 🎉\n` +
        `Log in at ${location.origin} and add what you're bringing.\n\n` +
        `Username: ${member.username}\n` +
        `Password: ${password}`;
    $('credential-title').textContent = title;
    $('credential-text').textContent = message;
    $('credential-card').hidden = false;
    $('credential-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

$('credential-close').addEventListener('click', () => { $('credential-card').hidden = true; });
$('credential-copy').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText($('credential-text').textContent);
        toast('Copied. Paste it to them on WhatsApp or chat.');
    } catch {
        toast('Copy failed. Select the text and copy it yourself.');
    }
});

$('add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('add-btn');
    button.disabled = true;
    $('admin-error').textContent = '';
    try {
        const data = await api('members', { method: 'POST', body: { name: $('add-name').value } });
        $('add-name').value = '';
        showCredentials(`${data.member.name} added`, data.member, data.password);
        loadPeople();
    } catch (err) {
        $('admin-error').textContent = err.message;
    } finally {
        button.disabled = false;
    }
});

$('people-body').addEventListener('click', async (e) => {
    const resetId = e.target.dataset.reset;
    const removeId = e.target.dataset.remove;
    const name = e.target.dataset.name;
    try {
        if (resetId) {
            if (!confirm(`Make a new password for ${name}? Their old one will stop working.`)) return;
            const data = await api('members', { method: 'PATCH', body: { id: resetId } });
            showCredentials(`New password for ${data.member.name}`, data.member, data.password);
        } else if (removeId) {
            if (!confirm(`Remove ${name} and their dish? This cannot be undone.`)) return;
            await api(`members?id=${encodeURIComponent(removeId)}`, { method: 'DELETE' });
            toast(`${name} removed.`);
            loadPeople();
        }
    } catch (err) {
        $('admin-error').textContent = err.message;
    }
});

// ---------- Countdown ----------
function renderCountdown() {
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((Date.UTC(2026, 11, 21) - today) / 86400000);
    const el = $('countdown');
    if (days > 1) el.innerHTML = `<span class="count-num">${days}</span><span class="count-label">days to go</span>`;
    else if (days === 1) el.innerHTML = '<span class="count-num">1</span><span class="count-label">day to go</span>';
    else if (days === 0) el.innerHTML = '<span class="count-num">Today</span><span class="count-label">see you at lunch</span>';
    else el.innerHTML = '<span class="count-num">Thank you</span><span class="count-label">for a lovely potluck</span>';
}

// ---------- Start ----------
async function init() {
    renderCountdown();
    renderAuth();
    if (localStorage.getItem(TOKEN_KEY)) {
        try {
            const me = await api('login');
            session = { role: me.role, name: me.name };
            renderAuth();
        } catch {
            localStorage.removeItem(TOKEN_KEY);
        }
    }
    show('menu');
}

init();
