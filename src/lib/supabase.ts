import "server-only";
import postgres from "postgres";
import { env } from "./env";

let sql: postgres.Sql | undefined;

function db(): postgres.Sql {
  sql ??= postgres(env().SUPABASE_DB_URL, {
    max: 2,
    idle_timeout: 30,
    connect_timeout: 5,
    prepare: false,
  });
  return sql;
}

export type SupabaseOverview = {
  version: string;
  databaseBytes: number;
  connections: number;
  maxConnections: number;
  authUsers: number;
  schemas: { name: string; tables: number; bytes: number }[];
  largestTables: { schema: string; name: string; rows: number; bytes: number }[];
};

export async function supabaseOverview(): Promise<SupabaseOverview> {
  const q = db();
  const [meta] = await q<{ version: string; size: string; conns: number; max: string; users: number }[]>`
    select
      current_setting('server_version') as version,
      pg_database_size(current_database())::text as size,
      (select count(*)::int from pg_stat_activity where datname = current_database()) as conns,
      current_setting('max_connections') as max,
      (select count(*)::int from auth.users) as users
  `;
  const schemas = await q<{ name: string; tables: number; bytes: string }[]>`
    select n.nspname as name,
           count(c.oid)::int as tables,
           coalesce(sum(pg_total_relation_size(c.oid)), 0)::text as bytes
    from pg_namespace n
    join pg_class c on c.relnamespace = n.oid and c.relkind in ('r', 'p')
    where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
      and n.nspname not like 'pg\\_temp%'
    group by n.nspname
    order by sum(pg_total_relation_size(c.oid)) desc
  `;
  const tables = await q<{ schema: string; name: string; rows: string; bytes: string }[]>`
    select schemaname as schema, relname as name,
           n_live_tup::text as rows,
           pg_total_relation_size(relid)::text as bytes
    from pg_stat_user_tables
    order by pg_total_relation_size(relid) desc
    limit 8
  `;
  if (!meta) throw new Error("database returned no metadata");
  return {
    version: meta.version,
    databaseBytes: Number(meta.size),
    connections: meta.conns,
    maxConnections: Number(meta.max),
    authUsers: meta.users,
    schemas: schemas.map((s) => ({ name: s.name, tables: s.tables, bytes: Number(s.bytes) })),
    largestTables: tables.map((t) => ({
      schema: t.schema,
      name: t.name,
      rows: Number(t.rows),
      bytes: Number(t.bytes),
    })),
  };
}
