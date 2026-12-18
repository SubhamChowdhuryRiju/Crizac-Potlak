// Member only: add the dish you are bringing. You can change it once; after that it is locked.
const { HttpError, db, requireRole, readBody, handler } = require('./_lib');

const MAX_IMAGE_CHARS = 2_000_000; // ~1.5 MB once decoded; the page shrinks photos well below this
const IMAGE_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function shape(dish) {
  if (!dish) return null;
  return {
    food_name: dish.food_name,
    quantity: dish.quantity,
    image: dish.image,
    edit_count: dish.edit_count,
    locked: dish.edit_count >= 1,
    updated_at: dish.updated_at,
  };
}

module.exports = handler({
  GET: async (req) => {
    const session = requireRole(req, 'member');
    const rows = await db('GET', `dishes?select=*&member_id=eq.${encodeURIComponent(session.sub)}`);
    return { dish: shape(rows && rows[0]) };
  },

  POST: async (req) => {
    const session = requireRole(req, 'member');
    const body = readBody(req);
    const food = String(body.food_name || '').trim();
    const quantity = String(body.quantity || '').trim();
    const image = body.image ? String(body.image) : '';

    if (!food) throw new HttpError(400, 'Enter the name of the food.');
    if (food.length > 80) throw new HttpError(400, 'Food name is too long.');
    if (!quantity) throw new HttpError(400, 'Enter the quantity.');
    if (quantity.length > 80) throw new HttpError(400, 'Quantity is too long.');
    if (image && (image.length > MAX_IMAGE_CHARS || !IMAGE_PATTERN.test(image))) {
      throw new HttpError(400, 'The photo must be a JPEG, PNG or WebP image under 1.5 MB.');
    }

    const memberId = encodeURIComponent(session.sub);
    const existing = await db('GET', `dishes?select=edit_count&member_id=eq.${memberId}`);

    // First time: create it.
    if (!existing || !existing.length) {
      if (!image) throw new HttpError(400, 'Add a photo of the food.');
      const rows = await db(
        'POST',
        'dishes',
        { member_id: session.sub, food_name: food, quantity, image, edit_count: 0 },
        'return=representation'
      );
      return { dish: shape(rows[0]) };
    }

    // Second time: the one allowed change. The edit_count=eq.0 filter makes this safe
    // even if two saves race each other.
    if (existing[0].edit_count >= 1) {
      throw new HttpError(403, 'Your dish is locked. It was already changed once.');
    }
    const update = { food_name: food, quantity, edit_count: 1, updated_at: new Date().toISOString() };
    if (image) update.image = image;
    const rows = await db(
      'PATCH',
      `dishes?member_id=eq.${memberId}&edit_count=eq.0`,
      update,
      'return=representation'
    );
    if (!rows || !rows.length) throw new HttpError(403, 'Your dish is locked. It was already changed once.');
    return { dish: shape(rows[0]) };
  },
});
