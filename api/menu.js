// Public: what everyone is bringing. Shows only names, food, quantity and photo.
const { db, handler } = require('./_lib');

module.exports = handler({
  GET: async () => {
    const members = await db('GET', 'members?select=id,name&order=created_at.asc');
    const dishes = await db('GET', 'dishes?select=*');
    const names = new Map((members || []).map((m) => [m.id, m.name]));
    const items = (dishes || [])
      .filter((d) => names.has(d.member_id))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((d) => ({
        name: names.get(d.member_id),
        food_name: d.food_name,
        quantity: d.quantity,
        image: d.image,
        final: d.edit_count >= 1 && !d.change_requested,
        progress: d.progress || 0,
      }));
    const withDish = new Set((dishes || []).map((d) => d.member_id));
    const people = (members || []).map((m) => ({ name: m.name, has_dish: withDish.has(m.id) }));
    return { items, member_count: names.size, people };
  },
});
