import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const schemaMigration = readFileSync(new URL('../neon/migrations/202611260001_esghub_phase1.sql',import.meta.url),'utf8');

test('schema migration gives setup guidance before creating objects when the Data API is missing', async () => {
  const db = new PGlite();
  try {
    await assert.rejects(db.exec(schemaMigration), /Neon Data API prerequisites are missing/);
    await db.exec('rollback');
    assert.deepEqual((await db.query("select to_regclass('public.user_profiles') as profiles")).rows,[{profiles:null}]);
  } finally {await db.close();}
});

test('migrations, report access, database validation and audit', async () => {
  const db = new PGlite();
  const editor = '00000000-0000-4000-8000-000000000001';
  const viewer = '00000000-0000-4000-8000-000000000002';
  const unapproved = '00000000-0000-4000-8000-000000000003';
  try {
    await db.exec(`
      create role anonymous;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to anonymous, authenticated;
      create function auth.user_id() returns text language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'');
      $$;
    `);
    await db.exec(schemaMigration);
    await db.exec(readFileSync(new URL('../neon/migrations/202611260002_fy2026_catalog.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202611260003_aggregate_csv_import.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202612030002_distinct_participants.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202612040001_people_once_per_year.sql',import.meta.url),'utf8'));
    const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));
    assert.deepEqual((await db.query('select definition from public.metric_definitions order by metric_id')).rows.map((r: {definition: unknown}) => r.definition),
      [...catalog.metrics].sort((a,b) => a.id < b.id ? -1 : 1));
    assert.deepEqual((await db.query('select definition from public.narrative_definitions order by record_type')).rows.map((r: {definition: unknown}) => r.definition),
      [...catalog.records].sort((a,b) => a.id < b.id ? -1 : 1));
    await db.exec(`insert into public.user_profiles values ('${editor}','editor'),('${viewer}','viewer')`);
    const read = 'select * from public.metric_values';
    const add = (id: string, period: number, value: number | null, source = 'Test evidence') =>
      `insert into public.metric_values(year,catalog_version,scope,metric_id,period,value,source)
        values (2026,1,'community_care','${id}',${period},${value ?? 'null'},'${source}')`;
    const role = async (uid: string) => db.exec(`set role authenticated; set request.jwt.claim.sub = '${uid}';`);
    await db.exec('set role anonymous');
    await assert.rejects(db.query(read), /permission denied/);
    await role(unapproved);
    assert.equal((await db.query('select * from public.reporting_years')).rows.length,0);
    await assert.rejects(db.exec(add('programmes',1,1)), /Editor permission required|row-level security/);
    await role(editor);
    await db.exec(add('programmes',1,0));
    await db.exec(add('programmes',2,null,''));
    await db.exec(add('volunteer_hours',1,1.25));
    await db.exec(add('channel_0_used',0,0));
    await assert.rejects(db.exec(add('programmes',1,1)), /duplicate key/);
    for (const input of [
      add('programmes',3,1.25),add('programmes',3,-1),add('programmes',3,0,''),
      add('channel_0_used',0,2),add('channel_1_used',1,1),add('recyclables_total',1,1),add('active_volunteers',0,5),
    ]) await assert.rejects(db.exec(input), /violates check|invalid/);
    await db.exec(`insert into public.narrative_records (year,catalog_version,scope,record_type,slot,fields)
      values (2026,1,'community_care','list_1',1,'["12.5",null]')`);
    await assert.rejects(db.exec(`update public.narrative_records set fields='["12.5","changed"]'`), /Fixed workbook field/);
    await assert.rejects(db.exec(`update public.narrative_records set fields='["-10",null]'`), /Invalid field/);
    await assert.rejects(db.exec(`update public.user_profiles set role='editor'`), /permission denied/);
    await assert.rejects(db.exec('select * from public.change_audit'), /permission denied/);
    await role(viewer);
    assert.equal((await db.query(read)).rows.length,4);
    await assert.rejects(db.exec(add('programmes',4,0)), /Editor permission required|row-level security/);
    assert.equal((await db.query('update public.metric_values set value=9 returning value')).rows.length,0);
    await role(unapproved);
    assert.equal((await db.query(read)).rows.length,0);
    await db.exec('reset role');
    const audit = await db.query('select actor from public.change_audit where table_name = $1',['metric_values']);
    assert.equal(audit.rows.length,4);
    assert.ok(audit.rows.every((row: {actor: string}) => row.actor === editor));
    const importRows = (entries: object[]) => db.query('select public.import_metric_values(2026,1,$1::jsonb) as saved',[JSON.stringify(entries)]);
    const incoming = (metric_id: string, period: number, value: number, expected_updated_at: string | null = null) =>
      ({metric_id,period,value,source:'CSV evidence',remarks:'',expected_updated_at});
    await role(viewer);
    await assert.rejects(importRows([incoming('programmes',4,0)]), /Editor permission required/);
    await role(editor);
    await assert.rejects(importRows([incoming('programmes',4,0),incoming('programmes',4,1)]), /Duplicate metric/);
    await assert.rejects(importRows([incoming('programmes',4,0),incoming('volunteer_hours',1,3)]), /changed after preview/);
    assert.equal((await db.query("select * from public.metric_values where metric_id='programmes' and period=4")).rows.length,0);
    const current = (await db.query<{stamp:string}>("select updated_at::text as stamp from public.metric_values where metric_id='programmes' and period=1")).rows[0];
    assert.deepEqual((await importRows([incoming('programmes',1,8,current.stamp),incoming('programmes',4,0)])).rows,[{saved:2}]);
    await assert.rejects(importRows([incoming('programmes',1,8,current.stamp)]), /changed after preview/);
    assert.deepEqual((await db.query("select period,value::text from public.metric_values where metric_id='programmes' and period in (1,4) order by period")).rows,
      [{period:1,value:'8'},{period:4,value:'0'}]);
    await db.exec('reset role');
    assert.equal((await db.query("select * from public.change_audit where table_name='metric_values'")).rows.length,6);
    await db.exec(`delete from public.user_profiles where user_id = '${editor}'`);
    await role(editor);
    assert.equal((await db.query(read)).rows.length,0);
    await assert.rejects(db.exec(add('programmes',4,0)), /Editor permission required|row-level security/);
  } finally {await db.close();}
});


test('centre scopes migration moves legacy data and gates the import RPC', async () => {
  const db = new PGlite();
  const editor = '00000000-0000-4000-8000-000000000001';
  try {
    await db.exec(`
      create role anonymous;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to anonymous, authenticated;
      create function auth.user_id() returns text language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'');
      $$;
    `);
    await db.exec(schemaMigration);
    await db.exec(readFileSync(new URL('../neon/migrations/202611260002_fy2026_catalog.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202611260003_aggregate_csv_import.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202612020001_trigger_security_definer.sql',import.meta.url),'utf8'));
    await db.exec(`insert into public.user_profiles values ('${editor}','editor')`);
    const role = async (uid: string) => db.exec(`set role authenticated; set request.jwt.claim.sub = '${uid}';`);
    await role(editor);
    // Legacy rows, as they exist in production today.
    await db.exec(`insert into public.metric_values(year,catalog_version,scope,metric_id,period,value,source)
      values (2026,1,'community_care','programmes',4,113,'GlowBB BB')`);
    await db.exec(`insert into public.narrative_records(year,catalog_version,scope,record_type,slot,fields)
      values (2026,1,'community_care','list_0',1,'["Share with Tzu Chi",null,null,null,null,null]')`);
    // change_audit has RLS with no policy, so only the owner can read it.
    await db.exec('reset role');
    const auditBefore = (await db.query("select * from public.change_audit where table_name='metric_values'")).rows.length;
    assert.equal(auditBefore,1);

    // Migrations run as the table owner, not as the app role — ALTER TABLE
    // needs ownership, so the migration is applied with the role reset.
    await db.exec(readFileSync(new URL('../neon/migrations/202612020002_centre_scopes.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202612030001_import_rpc_scope_param.sql',import.meta.url),'utf8'));
    // The app calls the RPC with named arguments (Dashboard.tsx), and
    // PostgREST matches RPCs by parameter name — a renamed parameter
    // silently breaks every import (PGRST202), so pin the names here.
    assert.deepEqual((await db.query("select proargnames from pg_proc where proname='import_metric_values'")).rows,
      [{proargnames: ['report_year','version','scope','entries']}]);

    // The legacy rows moved under Bukit Batok; nothing was deleted.
    assert.deepEqual((await db.query('select scope from public.metric_values')).rows,[{scope:'bukit_batok'}]);
    assert.deepEqual((await db.query('select scope from public.narrative_records')).rows,[{scope:'bukit_batok'}]);
    // The move itself was audit-logged, and the original insert history is intact.
    await db.exec('reset role');
    const audit = (await db.query("select operation, old_record->>'scope' as old_scope, new_record->>'scope' as new_scope from public.change_audit where table_name='metric_values' order by id")).rows;
    await role(editor);
    assert.deepEqual(audit,[
      {operation:'INSERT',old_scope:null,new_scope:'community_care'},
      {operation:'UPDATE',old_scope:'community_care',new_scope:'bukit_batok'},
    ]);
    // The legacy scope can never be written again.
    await assert.rejects(db.exec(`insert into public.metric_values(year,catalog_version,scope,metric_id,period,value,source)
      values (2026,1,'community_care','programmes',5,1,'Test')`), /violates check constraint/);
    await assert.rejects(db.exec(`insert into public.narrative_records(year,catalog_version,scope,record_type,slot,fields)
      values (2026,1,'community_care','list_0',2,'[null,null,null,null,null,null]')`), /violates check constraint/);
    // The second centre works.
    await db.exec(`insert into public.metric_values(year,catalog_version,scope,metric_id,period,value,source)
      values (2026,1,'nanyang','programmes',4,22,'GlowBB NY')`);
    assert.deepEqual((await db.query("select scope,value::text from public.metric_values order by scope")).rows,
      [{scope:'bukit_batok',value:'113'},{scope:'nanyang',value:'22'}]);
    // The import RPC now takes the centre scope — and rejects anything else.
    const importRows = (scope: string, entries: object[]) =>
      db.query('select public.import_metric_values(2026,1,$1::text,$2::jsonb) as saved',[scope,JSON.stringify(entries)]);
    const incoming = (metric_id: string, period: number, value: number) =>
      ({metric_id,period,value,source:'CSV evidence',remarks:'',expected_updated_at:null});
    assert.deepEqual((await importRows('nanyang',[incoming('programmes',5,28)])).rows,[{saved:1}]);
    await assert.rejects(importRows('community_care',[incoming('programmes',5,28)]), /Unknown centre scope/);
    await assert.rejects(db.query("select public.import_metric_values(2026,1,'[]'::jsonb)"), /does not exist/);
  } finally {await db.close();}
});
