// A member adds the dish they are bringing. They can change it once; after that it is locked.
// The admin (organiser) has a dish of their own and can change any dish at any time.
const { HttpError, db, requireRole, readBody, ensureAdminMember, handler } = require('./_lib');

const MAX_IMAGE_CHARS = 2_000_000; // ~1.5 MB once decoded; the page shrinks photos well below this
const IMAGE_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function shape(dish, admin) {
  if (!dish) return null;
  return {
    food_name: dish.food_name,
    quantity: dish.quantity,
    image: dish.image,
    edit_count: dish.edit_count,
    progress: dish.progress || 0,
    locked: !admin && dish.edit_count >= 1,
    used_change: dish.edit_count >= 1,
    updated_at: dish.updated_at,
  };
}

// Work out whose dish this request is about.
async function resolveTarget(session, requestedId) {
  if (session.role === 'member') {
    return { id: session.sub, name: session.name, self: true };
  }
  const me = await ensureAdminMember();
  if (!requestedId || requestedId === me.id) return { id: me.id, name: me.name, self: true };
  const rows = await db('GET', `members?select=id,name&id=eq.${encodeURIComponent(requestedId)}`);
  if (!rows || !rows.length) throw new HttpError(404, 'That person was not found.');
  return { id: rows[0].id, name: rows[0].name, self: false };
}

module.exports = handler({
  GET: async (req) => {
    const session = requireRole(req, 'member', 'admin');
    const admin = session.role === 'admin';
    const target = await resolveTarget(session, req.query && req.query.member_id);
    const rows = await db('GET', `dishes?select=*&member_id=eq.${encodeURIComponent(target.id)}`);
    return { member: target, dish: shape(rows && rows[0], admin) };
  },

  POST: async (req) => {
    const session = requireRole(req, 'member', 'admin');
    const admin = session.role === 'admin';
    const body = readBody(req);
    const target = await resolveTarget(session, body.member_id);

    const food = String(body.food_name || '').trim();
    const quantity = String(body.quantity || '').trim();
    const image = body.image ? String(body.image) : '';
    const displayName = admin && target.self ? String(body.display_name || '').trim() : '';

    if (!food) throw new HttpError(400, 'Enter the name of the food.');
    if (food.length > 80) throw new HttpError(400, 'Food name is too long.');
    if (!quantity) throw new HttpError(400, 'Enter the quantity.');
    if (quantity.length > 80) throw new HttpError(400, 'Quantity is too long.');
    if (image && (image.length > MAX_IMAGE_CHARS || !IMAGE_PATTERN.test(image))) {
      throw new HttpError(400, 'The photo must be a JPEG, PNG or WebP image under 1.5 MB.');
    }
    if (admin && target.self && body.display_name !== undefined) {
      if (!displayName) throw new HttpError(400, 'Enter your name.');
      if (displayName.length > 60) throw new HttpError(400, 'Name is too long.');
    }

    const memberId = encodeURIComponent(target.id);
    const existing = await db('GET', `dishes?select=edit_count&member_id=eq.${memberId}`);

    if (displayName && displayName !== target.name) {
      await db('PATCH', `members?id=eq.${memberId}`, { name: displayName });
    }

    // First time: create it. Food, quantity and photo are all required.
    if (!existing || !existing.length) {
      if (!image) throw new HttpError(400, 'Add a photo of the food.');
      const rows = await db(
        'POST',
        'dishes',
        { member_id: target.id, food_name: food, quantity, image, edit_count: 0 },
        'return=representation'
      );
      return { dish: shape(rows[0], admin) };
    }

    const update = { food_name: food, quantity, updated_at: new Date().toISOString() };
    if (image) update.image = image;

    // The organiser can change any dish at any time, and doing so doesn't use up the person's change.
    if (admin) {
      const rows = await db('PATCH', `dishes?member_id=eq.${memberId}`, update, 'return=representation');
      return { dish: shape(rows[0], admin) };
    }

    // A member's one allowed change. The edit_count=eq.0 filter makes this safe
    // even if two saves race each other.
    if (existing[0].edit_count >= 1) {
      throw new HttpError(403, 'Your dish is locked. It was already changed once.');
    }
    update.edit_count = 1;
    const rows = await db(
      'PATCH',
      `dishes?member_id=eq.${memberId}&edit_count=eq.0`,
      update,
      'return=representation'
    );
    if (!rows || !rows.length) throw new HttpError(403, 'Your dish is locked. It was already changed once.');
    return { dish: shape(rows[0], admin) };
  },
});
