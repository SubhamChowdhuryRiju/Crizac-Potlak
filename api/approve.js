// Organiser only: allow (or turn down) a person's request to change their dish.
const { HttpError, db, requireRole, readBody, handler } = require('./_lib');

module.exports = handler({
  POST: async (req) => {
    requireRole(req, 'admin');
    const body = readBody(req);
    const id = String(body.member_id || '');
    if (!id) throw new HttpError(400, 'Missing member id.');
    const allow = body.allow !== false;

    const update = allow ? { edit_count: 0, change_requested: false } : { change_requested: false };
    const rows = await db(
      'PATCH',
      `dishes?member_id=eq.${encodeURIComponent(id)}`,
      update,
      'return=representation'
    );
    if (!rows || !rows.length) throw new HttpError(404, "This person hasn't added a dish yet.");
    return { allowed: allow };
  },
});
