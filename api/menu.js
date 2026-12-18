// Public: what everyone is bringing. Shows only names, food, quantity and photo.
const { db, handler } = require('./_lib');

module.exports = handler({
  GET: async () => {
    const members = await db('GET', 'members?select=id,name&order=created_at.asc');
    const dishes = await db('GET', 'dishes?select=member_id,food_name,quantity,image,edit_count,created_at');
    const names = new Map((members || []).map((m) => [m.id, m.name]));
    const items = (dishes || [])
      .filter((d) => names.has(d.member_id))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((d) => ({
        name: names.get(d.member_id),
        food_name: d.food_name,
        quantity: d.quantity,
        image: d.image,
        locked: d.edit_count >= 1,
      }));
    return { items, member_count: names.size };
  },
});
