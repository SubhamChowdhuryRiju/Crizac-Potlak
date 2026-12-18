// Member only: change your own password.
const { HttpError, db, hashPassword, verifyPassword, requireRole, readBody, handler } = require('./_lib');

module.exports = handler({
  POST: async (req) => {
    const session = requireRole(req, 'member');
    const body = readBody(req);
    const current = String(body.current_password || '');
    const next = String(body.new_password || '');

    if (!current || !next) throw new HttpError(400, 'Enter your current password and a new one.');
    if (next.length < 6) throw new HttpError(400, 'The new password needs at least 6 characters.');
    if (next.length > 100) throw new HttpError(400, 'The new password is too long.');

    const id = encodeURIComponent(session.sub);
    const rows = await db('GET', `members?select=password_hash&id=eq.${id}`);
    if (!rows || !rows.length) throw new HttpError(401, 'Please log in again.');
    if (!verifyPassword(current, rows[0].password_hash)) {
      throw new HttpError(400, 'Your current password is wrong.');
    }

    await db('PATCH', `members?id=eq.${id}`, { password_hash: hashPassword(next) });
    return { ok: true };
  },
});
