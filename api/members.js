// Admin only: add people, list them, reset their password, remove them.
const {
  HttpError,
  db,
  hashPassword,
  generatePassword,
  requireRole,
  readBody,
  adminUsername,
  ensureAdminMember,
  handler,
} = require('./_lib');

async function refuseAdminRow(id) {
  const rows = await db('GET', `members?select=username&id=eq.${encodeURIComponent(id)}`);
  if (rows && rows[0] && rows[0].username === adminUsername()) {
    throw new HttpError(400, 'This is your own entry. Your login is set in Vercel.');
  }
}

function makeUsername(name) {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20);
  return base || 'member';
}

async function uniqueUsername(name) {
  const base = makeUsername(name);
  const rows = await db('GET', `members?select=username&username=like.${encodeURIComponent(base)}*`);
  const taken = new Set((rows || []).map((r) => r.username));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i += 1) {
    if (!taken.has(`${base}${i}`)) return `${base}${i}`;
  }
}

module.exports = handler({
  GET: async (req) => {
    requireRole(req, 'admin');
    await ensureAdminMember();
    const members = await db('GET', 'members?select=id,name,username,created_at&order=created_at.asc');
    const dishes = await db('GET', 'dishes?select=*');
    const byMember = new Map((dishes || []).map((d) => [d.member_id, d]));
    return {
      members: (members || []).map((m) => {
        const dish = byMember.get(m.id);
        return {
          ...m,
          is_admin: m.username === adminUsername(),
          dish: dish
            ? { food_name: dish.food_name, quantity: dish.quantity, locked: dish.edit_count >= 1, can_change: dish.edit_count === 0, change_requested: !!dish.change_requested, progress: dish.progress || 0 }
            : null,
        };
      }),
    };
  },

  // Add a person. The plain password is returned once so the admin can share it.
  POST: async (req) => {
    requireRole(req, 'admin');
    const name = String(readBody(req).name || '').trim();
    if (!name) throw new HttpError(400, 'Enter a name.');
    if (name.length > 60) throw new HttpError(400, 'Name is too long.');

    const username = await uniqueUsername(name);
    const password = generatePassword();
    const rows = await db(
      'POST',
      'members',
      { name, username, password_hash: hashPassword(password) },
      'return=representation'
    );
    const member = rows[0];
    return { member: { id: member.id, name: member.name, username: member.username }, password };
  },

  // Reset a person's password and return the new one.
  PATCH: async (req) => {
    requireRole(req, 'admin');
    const id = String(readBody(req).id || '');
    if (!id) throw new HttpError(400, 'Missing member id.');
    await refuseAdminRow(id);
    const password = generatePassword();
    const rows = await db(
      'PATCH',
      `members?id=eq.${encodeURIComponent(id)}`,
      { password_hash: hashPassword(password) },
      'return=representation'
    );
    if (!rows || !rows.length) throw new HttpError(404, 'Member not found.');
    return { member: { id: rows[0].id, name: rows[0].name, username: rows[0].username }, password };
  },

  DELETE: async (req) => {
    requireRole(req, 'admin');
    const id = String((req.query && req.query.id) || readBody(req).id || '');
    if (!id) throw new HttpError(400, 'Missing member id.');
    await refuseAdminRow(id);
    await db('DELETE', `dishes?member_id=eq.${encodeURIComponent(id)}`);
    await db('DELETE', `members?id=eq.${encodeURIComponent(id)}`);
    return { ok: true };
  },
});
