import postgres from 'postgres';

export default {
  async fetch(_req, env) {
    // prepare: false — the transaction pooler (port 6543) does not keep prepared statements between transactions
    const sql = postgres(env.PROBE_DB_URL, { prepare: false, max: 1, connect_timeout: 10 });
    try {
      const [r] = await sql`select current_user as u, 1 as one`;
      return Response.json({ ok: true, user: r.u, one: r.one });
    } catch (e) {
      return Response.json({ ok: false, error: e.message }, { status: 500 });
    } finally {
      await sql.end({ timeout: 2 });
    }
  },
};
