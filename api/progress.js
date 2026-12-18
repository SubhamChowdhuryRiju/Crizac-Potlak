// Update how far along a dish is. This never counts as the one change to the dish itself.
// Members update their own; the organiser can update anyone's.
const { HttpError, db, requireRole, readBody, ensureAdminMember, handler } = require('./_lib');

const STAGES = [0, 25, 50, 75, 100];

module.exports = handler({
  POST: async (req) => {
    const session = requireRole(req, 'member', 'admin');
    const body = readBody(req);
    const progress = Number(body.progress);
    if (!STAGES.includes(progress)) throw new HttpError(400, 'Pick one of the progress steps.');

    let memberId = session.sub;
    if (session.role === 'admin') {
      memberId = body.member_id ? String(body.member_id) : (await ensureAdminMember()).id;
    }

    const rows = await db(
      'PATCH',
      `dishes?member_id=eq.${encodeURIComponent(memberId)}`,
      { progress },
      'return=representation'
    );
    if (!rows || !rows.length) throw new HttpError(404, 'Add the dish first, then update its progress.');
    return { progress: rows[0].progress };
  },
});
