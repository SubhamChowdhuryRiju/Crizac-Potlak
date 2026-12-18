const {
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
  HttpError,
  db,
  verifyPassword,
  safeEqual,
  sign,
  getSession,
  readBody,
  handler,
} = require('./_lib');

module.exports = handler({
  // Who am I? Used by the page to restore a saved session.
  GET: async (req) => {
    const session = getSession(req);
    if (!session) throw new HttpError(401, 'Not logged in.');
    return { role: session.role, name: session.name };
  },

  POST: async (req) => {
    const { username, password } = readBody(req);
    const user = String(username || '').trim();
    const pass = String(password || '');
    if (!user || !pass) throw new HttpError(400, 'Enter your username and password.');

    if (ADMIN_USERNAME && ADMIN_PASSWORD && user.toLowerCase() === ADMIN_USERNAME.toLowerCase()) {
      if (!safeEqual(pass, ADMIN_PASSWORD)) throw new HttpError(401, 'Wrong username or password.');
      return { token: sign({ role: 'admin', name: ADMIN_USERNAME }), role: 'admin', name: ADMIN_USERNAME };
    }

    const rows = await db(
      'GET',
      `members?select=id,name,password_hash&username=eq.${encodeURIComponent(user.toLowerCase())}`
    );
    const member = rows && rows[0];
    if (!member || !verifyPassword(pass, member.password_hash)) {
      throw new HttpError(401, 'Wrong username or password.');
    }
    return {
      token: sign({ role: 'member', sub: member.id, name: member.name }),
      role: 'member',
      name: member.name,
    };
  },
});
