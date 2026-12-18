# Crizac Year-End Potluck · 21 Dec

A small portal for the office potluck.

- **Admin** logs in, adds people, and gets a username and password to share with each person.
- **People** log in and add the food they're bringing: name, photo and quantity (all required).
  Once saved the dish is **locked**. To change it they tap *Ask to change my dish*; the admin sees the request
  under People and taps *Allow change*. They can then edit it once, and it locks again (enforced on the server).
- People can change their own password from the My dish page.
- Everyone updates a **cooking progress** bar (Not started → Ready) from home; it shows on the menu and never needs approval.
- The **admin** has their own dish too (My dish), can change it any time, and can add or edit anyone's dish from People, even after it's locked.

If you ran `setup.sql` before progress and approvals existed, run [`supabase/add-approvals.sql`](supabase/add-approvals.sql) once.
- **Everyone** can see the menu on the home page.

## Setup (one time)

1. **Supabase:** open the SQL Editor and run [`supabase/setup.sql`](supabase/setup.sql).
   This deletes the old `progress` table and creates the `members` and `dishes` tables.
2. **Vercel → Settings → Environment Variables**, then redeploy:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Your Supabase project URL (the old `NEXT_PUBLIC_CRIZAC_POTLACKSUPABASE_URL` also works) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` key. Keep it secret: it's only used on the server. |
| `ADMIN_USERNAME` | The username you'll log in with as admin, e.g. `admin` |
| `ADMIN_PASSWORD` | A strong password for the admin login |
| `SESSION_SECRET` | Any long random string (optional, but recommended) |

## Notes

- Passwords are stored hashed, so they're shown only once. Use **Reset password** to make a new one.
- Photos are shrunk in the browser (max 900px JPEG) and stored in the `dishes` table.
