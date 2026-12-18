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
    document.body.dataset.view = view;
    Object.entries(views).forEach(([key, el]) => { el.hidden = key !== view; });
    Object.entries(navs).forEach(([key, el]) => el.classList.toggle('active', key === view));
    if (view === 'menu' || view === 'mine') loadMenu();
    if (view === 'mine') {
        ['mine-current', 'mine-form', 'mine-locked-note'].forEach((id) => { $(id).hidden = true; });
        loadMyDish();
    }
    if (view === 'admin') loadPeople();
}

navs.menu.addEventListener('click', () => show('menu'));
navs.mine.addEventListener('click', () => { dishTarget = null; show('mine'); });
navs.admin.addEventListener('click', () => show('admin'));

function renderAuth() {
    document.body.dataset.auth = session ? session.role : 'none';
    const loggedIn = !!session;
    $('nav-login').hidden = loggedIn;
    $('nav-logout').hidden = !loggedIn;
    navs.mine.hidden = !session;
    navs.admin.hidden = !(session && session.role === 'admin');
    $('signed-in-box').hidden = !loggedIn;
    $('signed-in-name').textContent = loggedIn ? (session.role === 'admin' ? `${session.name} (admin)` : session.name) : '';
}

function logout() {
    localStorage.removeItem(TOKEN_KEY);
    session = null;
    myDish = null;
    dishTarget = null;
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

// ---------- Cooking progress ----------
const STAGES = [
    { value: 0, label: 'Not started' },
    { value: 25, label: 'Shopping done' },
    { value: 50, label: 'Preparing' },
    { value: 75, label: 'Cooking' },
    { value: 100, label: 'Ready' },
];
const stageLabel = (value) => (STAGES.find((s) => s.value === value) || STAGES[0]).label;

function progressBar(value) {
    return `
        <div class="dish-progress${value === 100 ? ' is-ready' : ''}">
            <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}" aria-label="Cooking progress">
                <div class="bar-fill" style="width:${value}%"></div>
            </div>
            <span class="stage-text">${stageLabel(value)}</span>
        </div>`;
}

function finalBadge(item) {
    return item.final
        ? '<span class="final-badge" title="Confirmed. This dish is locked.">Final</span>'
        : '<span class="final-badge pending" title="This dish may still change.">May change</span>';
}

// ---------- Public menu ----------
async function loadMenu() {
    try {
        const data = await api('menu');
        menuData = data;
        const grid = $('menu-grid');
        grid.innerHTML = data.items.map((item) => `
            <article class="dish">
                <div class="plate-wrap">
                    <div class="plate"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.food_name)}" loading="lazy"></div>
                    ${finalBadge(item)}
                </div>
                <h3 class="food-name">${escapeHtml(item.food_name)}</h3>
                <p class="dish-meta">${escapeHtml(item.quantity)}</p>
                ${progressBar(item.progress)}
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

// ---------- My dish (members, and the organiser) ----------
let pendingImage = null;
let dishTarget = null;   // admin only: id of the person whose dish is open, null for their own
let dishMember = null;   // { id, name, self }

const isAdmin = () => !!(session && session.role === 'admin');

async function loadMyDish() {
    try {
        const query = dishTarget ? `?member_id=${encodeURIComponent(dishTarget)}` : '';
        const data = await api(`dish${query}`);
        myDish = data.dish;
        dishMember = data.member;
        editing = false;
        if (!myDish) {
            $('dish-food').value = '';
            $('dish-qty').value = '';
            resetPhoto();
        }
        $('dish-name').value = dishMember ? dishMember.name : '';
        renderMyDish();
    } catch (err) {
        toast(err.message);
    }
}

function openDishFor(memberId) {
    dishTarget = memberId;
    show('mine');
}

function renderMyDish() {
    const admin = isAdmin();
    const own = !dishMember || dishMember.self;
    const hasDish = !!myDish;
    const locked = hasDish && myDish.locked;
    const requested = hasDish && myDish.change_requested;
    const showForm = !hasDish || editing;

    $('mine-title').textContent = own ? 'My dish' : `${dishMember.name}'s dish`;
    $('mine-back').hidden = own;
    $('password-panel').hidden = admin;
    $('name-group').hidden = !(admin && own && showForm);
    $('mine-locked-note').hidden = true;
    $('mine-current').hidden = !hasDish || editing;
    $('mine-form').hidden = !showForm;
    $('mine-edit-btn').hidden = locked;
    $('mine-request-btn').hidden = admin || !locked || requested;
    $('mine-allow-btn').hidden = !(admin && !own && hasDish && myDish.edit_count >= 1);
    $('mine-cancel').hidden = !editing;
    $('mine-error').textContent = '';

    if (hasDish) {
        $('mine-current-img').src = myDish.image;
        $('mine-current-food').textContent = myDish.food_name;
        $('mine-current-qty').textContent = myDish.quantity;
        let status;
        let open;
        if (admin && own) { status = 'You can change this any time'; open = true; }
        else if (requested) { status = admin ? 'Asking to change their dish' : 'Change requested. Waiting for the organiser.'; open = true; }
        else if (myDish.can_change) { status = admin ? 'Allowed to change it once' : 'The organiser let you change this once'; open = true; }
        else { status = 'Locked'; open = false; }
        $('mine-current-status').textContent = status;
        $('mine-current-status').className = `lock-pill ${open ? 'open' : 'locked'}`;
        $('mine-edit-btn').textContent = admin ? 'Edit dish' : 'Change my dish';
        $('mine-allow-btn').textContent = requested ? 'Allow their change' : 'Let them change it';
        renderProgress(myDish.progress || 0);
    }

    const warning = $('mine-form-warning');
    if (admin) {
        warning.hidden = own;
        warning.textContent = `You're editing ${dishMember ? dishMember.name : 'this person'}'s dish as the organiser.`;
        $('mine-help').textContent = own
            ? "What you're bringing. As the organiser you can change it any time."
            : 'As the organiser you can change this dish any time.';
        $('mine-save').textContent = 'Save dish';
    } else if (!hasDish) {
        warning.hidden = false;
        warning.textContent = 'After you save, your dish is locked. To change it later, ask the organiser.';
        $('mine-help').textContent = "Tell everyone what you're bringing.";
        $('mine-save').textContent = 'Save my dish';
    } else if (editing) {
        warning.hidden = false;
        warning.textContent = 'After you save, your dish locks again. Another change needs the organiser\'s OK.';
        $('mine-help').textContent = 'The organiser allowed this change.';
        $('mine-save').textContent = 'Save and lock';
    } else if (requested) {
        $('mine-help').textContent = "You've asked to change your dish. You'll be able to edit it once the organiser allows it.";
    } else if (locked) {
        $('mine-help').textContent = 'Your dish is locked. Need to change it? Ask the organiser.';
    } else {
        $('mine-help').textContent = 'The organiser allowed you to change your dish once.';
    }
    $('dish-photo-hint').textContent = hasDish && editing ? 'Tap the photo to replace it.' : '';
}

$('mine-request-btn').addEventListener('click', async () => {
    if (!confirm('Ask the organiser to let you change your dish?')) return;
    try {
        const data = await api('dish', { method: 'POST', body: { action: 'request_change' } });
        myDish = data.dish;
        renderMyDish();
        toast('Request sent to the organiser.');
    } catch (err) {
        toast(err.message);
    }
});

$('mine-allow-btn').addEventListener('click', async () => {
    try {
        await api('approve', { method: 'POST', body: { member_id: dishTarget, allow: true } });
        toast(`${dishMember.name} can now change their dish once.`);
        loadMyDish();
    } catch (err) {
        toast(err.message);
    }
});

function renderProgress(value) {
    $('progress-label').textContent = stageLabel(value);
    $('progress-fill').style.width = `${value}%`;
    $('progress-fill').parentElement.classList.toggle('is-ready', value === 100);
    $('stage-picker').innerHTML = STAGES.map((s) => `
        <button type="button" class="stage${s.value === value ? ' current' : ''}${s.value < value ? ' done' : ''}"
            data-progress="${s.value}" aria-pressed="${s.value === value}">${s.label}</button>`).join('');
}

$('stage-picker').addEventListener('click', async (e) => {
    const button = e.target.closest('[data-progress]');
    if (!button || !myDish) return;
    const value = Number(button.dataset.progress);
    const previous = myDish.progress || 0;
    if (value === previous) return;
    myDish.progress = value;
    renderProgress(value);
    try {
        await api('progress', { method: 'POST', body: { progress: value, member_id: dishTarget || undefined } });
        toast(`Progress updated: ${stageLabel(value)}`);
        loadMenu();
    } catch (err) {
        myDish.progress = previous;
        renderProgress(previous);
        toast(err.message);
    }
});

$('mine-back').addEventListener('click', () => {
    dishTarget = null;
    show('admin');
});

$('mine-edit-btn').addEventListener('click', () => {
    editing = true;
    $('dish-food').value = myDish.food_name;
    $('dish-qty').value = myDish.quantity;
    $('dish-name').value = dishMember ? dishMember.name : '';
    resetPhoto();
    // Show the current photo so every field is visibly filled in.
    $('dish-preview').src = myDish.image;
    $('dish-preview').hidden = false;
    document.querySelector('.file-drop-text').textContent = 'Choose a different photo';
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
    const ownAdmin = isAdmin() && (!dishMember || dishMember.self);
    if (ownAdmin && !$('dish-name').value.trim()) {
        $('mine-error').textContent = 'Enter your name.';
        return;
    }
    if (!food || !quantity) {
        $('mine-error').textContent = 'Fill in the food name and quantity.';
        return;
    }
    if (!myDish && !pendingImage) {
        $('mine-error').textContent = 'Add a photo of the food.';
        return;
    }
    if (!isAdmin() && !confirm('After saving, your dish is locked. To change it again you will need the organiser\'s OK. Save?')) return;

    const button = $('mine-save');
    button.disabled = true;
    $('mine-error').textContent = '';
    try {
        const data = await api('dish', {
            method: 'POST',
            body: {
                food_name: food,
                quantity,
                image: pendingImage || undefined,
                member_id: dishTarget || undefined,
                display_name: ownAdmin ? $('dish-name').value.trim() : undefined,
            },
        });
        myDish = data.dish;
        editing = false;
        resetPhoto();
        renderMyDish();
        loadMenu();
        if (ownAdmin && dishMember) dishMember.name = $('dish-name').value.trim();
        renderMyDish();
        if (isAdmin()) toast('Dish saved.');
        else toast('Saved. Your dish is now locked.');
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
                ? `${escapeHtml(m.dish.food_name)} <span class="muted">(${escapeHtml(m.dish.quantity)})</span> ${m.is_admin ? '' : m.dish.change_requested ? '<span class="tag tag-ask">wants to change</span>' : m.dish.can_change ? '<span class="tag tag-you">can change</span>' : ''}<div class="table-stage">${stageLabel(m.dish.progress)}</div>`
                : '<span class="muted">Not added yet</span>';
            return `
                <tr>
                    <td>${escapeHtml(m.name)}${m.is_admin ? ' <span class="tag tag-you">you</span>' : ''}</td>
                    <td><code>${escapeHtml(m.username)}</code></td>
                    <td>${dish}</td>
                    <td class="row-actions">
                        <button class="link-btn" data-edit="${escapeHtml(m.id)}" data-self="${m.is_admin ? '1' : ''}">${m.dish ? 'Edit dish' : 'Add dish'}</button>
                        ${m.dish && m.dish.change_requested ? `<button class="link-btn" data-allow="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name)}">Allow change</button><button class="link-btn danger" data-decline="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name)}">Decline</button>` : ''}
                        ${m.is_admin ? '' : `<button class="link-btn" data-reset="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name)}">Reset password</button>
                        <button class="link-btn danger" data-remove="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name)}">Remove</button>`}
                    </td>
                </tr>`;
        }).join('');
        $('people-empty').hidden = data.members.length > 0;
        const asking = data.members.filter((m) => m.dish && m.dish.change_requested).length;
        $('requests-note').hidden = asking === 0;
        $('requests-note').textContent = asking === 1
            ? '1 person is asking to change their dish. Use Allow change or Decline below.'
            : `${asking} people are asking to change their dish. Use Allow change or Decline below.`;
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
    if (e.target.dataset.edit) {
        openDishFor(e.target.dataset.self ? null : e.target.dataset.edit);
        return;
    }
    if (e.target.dataset.allow || e.target.dataset.decline) {
        const allow = !!e.target.dataset.allow;
        try {
            await api('approve', { method: 'POST', body: { member_id: e.target.dataset.allow || e.target.dataset.decline, allow } });
            toast(allow ? `${e.target.dataset.name} can now change their dish once.` : `Request from ${e.target.dataset.name} declined.`);
            loadPeople();
        } catch (err) {
            $('admin-error').textContent = err.message;
        }
        return;
    }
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
// Lunch on Monday 21 December 2026, 1:00 PM India time (UTC+5:30).
const EVENT_START = Date.parse('2026-12-21T13:00:00+05:30');
const EVENT_END = EVENT_START + 4 * 3600 * 1000;

function renderCountdown() {
    const el = $('countdown');
    const now = Date.now();
    if (now >= EVENT_END) {
        el.innerHTML = '<span class="count-big">Thank you</span><span class="count-label">for a lovely potluck</span>';
        return false;
    }
    if (now >= EVENT_START) {
        el.innerHTML = '<span class="count-big">It\'s on!</span><span class="count-label">Grab a plate</span>';
        return true;
    }
    let left = Math.floor((EVENT_START - now) / 1000);
    const days = Math.floor(left / 86400); left %= 86400;
    const hours = Math.floor(left / 3600); left %= 3600;
    const mins = Math.floor(left / 60);
    const secs = left % 60;
    const unit = (n, label) => `<div class="unit"><span class="unit-num">${String(n).padStart(2, '0')}</span><span class="unit-label">${label}</span></div>`;
    el.innerHTML = `
        <div class="units">${unit(days, days === 1 ? 'day' : 'days')}${unit(hours, 'hrs')}${unit(mins, 'min')}${unit(secs, 'sec')}</div>
        <span class="count-label">until lunch, 21 Dec, 1:00 PM</span>`;
    return true;
}

function startCountdown() {
    if (renderCountdown()) setInterval(renderCountdown, 1000);
}

// ---------- Dishes / people details ----------
let menuData = { items: [], people: [] };
const detailsModal = $('details-modal');

function openDetails(kind) {
    const body = $('details-body');
    if (kind === 'dishes') {
        const finals = menuData.items.filter((i) => i.final).length;
        $('details-heading').textContent = `Dishes (${menuData.items.length})`;
        body.innerHTML = menuData.items.length
            ? `<p class="muted detail-summary">${finals} of ${menuData.items.length} confirmed as final.</p>
               <ul class="detail-list">${menuData.items.map((item) => `
                <li>
                    <img src="${escapeHtml(item.image)}" alt="" class="detail-thumb">
                    <div class="detail-main">
                        <strong>${escapeHtml(item.food_name)} ${finalBadge(item)}</strong>
                        <span class="muted">${escapeHtml(item.quantity)} · from ${escapeHtml(item.name)}</span>
                        ${progressBar(item.progress)}
                    </div>
                </li>`).join('')}</ul>`
            : '<p class="muted">No dishes yet.</p>';
    } else {
        const people = menuData.people || [];
        const pending = people.filter((p) => !p.has_dish).length;
        $('details-heading').textContent = `People (${people.length})`;
        body.innerHTML = people.length
            ? `<p class="muted detail-summary">${people.length - pending} have added a dish${pending ? `, ${pending} still to go` : ''}.</p>
               <ul class="detail-list people-list">${people.map((p) => `
                <li>
                    <span class="avatar" aria-hidden="true">${escapeHtml(p.name.trim().charAt(0).toUpperCase())}</span>
                    <strong>${escapeHtml(p.name)}</strong>
                    <span class="tag ${p.has_dish ? 'tag-done' : 'tag-wait'}">${p.has_dish ? 'Dish added' : 'Not added yet'}</span>
                </li>`).join('')}</ul>`
            : '<p class="muted">No one has been added yet.</p>';
    }
    detailsModal.style.display = 'flex';
    $('details-close').focus();
}

function closeDetails() { detailsModal.style.display = 'none'; }
$('tally-dishes').addEventListener('click', () => openDetails('dishes'));
$('tally-people').addEventListener('click', () => openDetails('people'));
$('details-close').addEventListener('click', closeDetails);
detailsModal.addEventListener('click', (e) => { if (e.target === detailsModal) closeDetails(); });
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeDetails(); closeLogin(); }
});

// ---------- Start ----------
async function init() {
    startCountdown();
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
