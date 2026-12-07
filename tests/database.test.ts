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
  const stranger = '00000000-0000-4000-8000-000000000004';
  const admin = '00000000-0000-4000-8000-000000000005';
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
    await db.exec(readFileSync(new URL('../neon/migrations/202612070001_settings_accounts.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202612070002_financial_year.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../neon/migrations/202612070003_roles_admin_create.sql',import.meta.url),'utf8'));
    const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));
    assert.deepEqual((await db.query('select definition from public.metric_definitions order by metric_id')).rows.map((r: {definition: unknown}) => r.definition),
      [...catalog.metrics].sort((a,b) => a.id < b.id ? -1 : 1));
    assert.deepEqual((await db.query('select definition from public.narrative_definitions order by record_type')).rows.map((r: {definition: unknown}) => r.definition),
      [...catalog.records].sort((a,b) => a.id < b.id ? -1 : 1));
    await db.exec(`insert into public.user_profiles (user_id,role,email,name,invited_role) values
      ('${admin}','admin','admin@tzuchi.org.sg','Amy Admin',null),
      ('${editor}','editor','editor@tzuchi.org.sg','Edith Editor',null),
      ('${viewer}','viewer','viewer@tzuchi.org.sg','Victor Viewer',null)`);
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
    // Admins manage accounts: promoting the viewer succeeds, demoting
    // themself is refused by row-level security, and an editor cannot change
    // or remove any account. (An RLS "using" refusal skips the row instead
    // of raising, so the editor checks assert the unchanged value, not a
    // rejection.)
    await role(admin);
    await db.exec(`update public.user_profiles set role='editor' where user_id='${viewer}'`);
    assert.equal((await db.query(`select role from public.user_profiles where user_id='${viewer}'`)).rows[0].role,'editor');
    await db.exec(`update public.user_profiles set role='viewer' where user_id='${viewer}'`);
    await assert.rejects(db.exec(`update public.user_profiles set role='editor' where user_id='${admin}'`), /row-level security/);
    // An admin cannot remove themself either: the delete matches no row.
    await db.exec(`delete from public.user_profiles where user_id='${admin}'`);
    assert.equal((await db.query(`select count(*)::text as n from public.user_profiles where user_id='${admin}'`)).rows[0].n,'1');
    await role(editor);
    await db.exec(`update public.user_profiles set role='admin' where user_id='${viewer}'`);
    await db.exec(`delete from public.user_profiles where user_id='${viewer}'`);
    // Verify as the admin: an editor cannot even list other accounts.
    await role(admin);
    assert.equal((await db.query(`select role from public.user_profiles where user_id='${viewer}'`)).rows[0].role,'viewer');
    assert.equal((await db.query(`select count(*)::text as n from public.user_profiles where user_id='${viewer}'`)).rows[0].n,'1');
    await role(viewer);
    await db.exec(`update public.user_profiles set role='editor' where user_id='${viewer}'`);
    assert.equal((await db.query(`select role from public.user_profiles where user_id='${viewer}'`)).rows[0].role,'viewer');
    await assert.rejects(db.exec('select * from public.change_audit'), /permission denied/);
    await role(viewer);
    assert.equal((await db.query(read)).rows.length,4);
    await assert.rejects(db.exec(add('programmes',4,0)), /Editor permission required|row-level security/);
    assert.equal((await db.query('update public.metric_values set value=9 returning value')).rows.length,0);
    await role(unapproved);
    assert.equal((await db.query(read)).rows.length,0);
    // A new sign-up registers only themself, only as pending, with an
    // email — and a pending account still reads nothing.
    await db.exec(`insert into public.user_profiles (user_id,email,role) values ('${unapproved}','new@tzuchi.org.sg','pending')`);
    assert.equal((await db.query(read)).rows.length,0);
    assert.equal((await db.query(`select role from public.user_profiles where user_id='${unapproved}'`)).rows[0].role,'pending');
    await assert.rejects(db.exec(`insert into public.user_profiles (user_id,email,role) values ('${stranger}','other@tzuchi.org.sg','pending')`), /row-level security/);
    await db.exec('reset role');
    await db.exec(`delete from public.user_profiles where user_id='${unapproved}'`);
    await role(unapproved);
    await assert.rejects(db.exec(`insert into public.user_profiles (user_id,email,role) values ('${unapproved}','second@tzuchi.org.sg','viewer')`), /row-level security/);
    await assert.rejects(db.exec(`insert into public.user_profiles (user_id,email,role) values ('${unapproved}',null,'pending')`), /row-level security/);
    // A self-sign-up may record the role they were invited as, but no
    // other role: 'pending' is not an invited role.
    await db.exec(`insert into public.user_profiles (user_id,email,role,invited_role) values ('${unapproved}','new@tzuchi.org.sg','pending','editor')`);
    assert.equal((await db.query(`select invited_role from public.user_profiles where user_id='${unapproved}'`)).rows[0].invited_role,'editor');
    await db.exec('reset role');
    await db.exec(`delete from public.user_profiles where user_id='${unapproved}'`);
    await role(unapproved);
    await assert.rejects(db.exec(`insert into public.user_profiles (user_id,email,role,invited_role) values ('${unapproved}','new@tzuchi.org.sg','pending','pending')`), /row-level security|violates check/);
    await db.exec(`insert into public.user_profiles (user_id,email,role,invited_role) values ('${unapproved}','new@tzuchi.org.sg','pending','editor')`);
    // The admin approves the pending account as its invited role, and it can read.
    await role(admin);
    await db.exec(`update public.user_profiles set role='editor' where user_id='${unapproved}'`);
    await role(unapproved);
    assert.equal((await db.query(read)).rows.length,4);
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


test('roles migration promotes existing editors to admin', async () => {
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
    await db.exec(readFileSync(new URL('../neon/migrations/202612070001_settings_accounts.sql',import.meta.url),'utf8'));
    await db.exec(`insert into public.user_profiles (user_id,role,email) values ('${editor}','editor','editor@tzuchi.org.sg')`);
    await db.exec(readFileSync(new URL('../neon/migrations/202612070003_roles_admin_create.sql',import.meta.url),'utf8'));
    assert.equal((await db.query(`select role from public.user_profiles where user_id='${editor}'`)).rows[0].role,'admin');
    assert.deepEqual((await db.query(`select column_name from information_schema.columns where table_schema='public' and table_name='user_profiles' and column_name in ('name','invited_role') order by column_name`)).rows,
      [{column_name:'invited_role'},{column_name:'name'}]);
    assert.deepEqual((await db.query(`select policyname from pg_policies where tablename='user_profiles' order by policyname`)).rows.map((r: {policyname: string}) => r.policyname),
      ['admin_delete_profiles','admin_insert_profiles','admin_profiles','admin_update_profiles','self_profile','self_register']);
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

test('financial year migration remaps periods to April–March', async () => {
  const db = new PGlite();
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
    await db.exec(readFileSync(new URL('../neon/migrations/202612070001_settings_accounts.sql',import.meta.url),'utf8'));
    // Calendar-year rows, as they exist in production today.
    const seed = (id: string, period: number, value: number) =>
      `insert into public.metric_values(year,catalog_version,scope,metric_id,period,value,source)
        values (2026,1,'community_care','${id}',${period},${value},'Test evidence')`;
    for (const [id, period, value] of [
      ['programmes',1,10],['programmes',2,20],['programmes',3,30],
      ['programmes',4,40],['programmes',9,90],['programmes',12,120],
      ['volunteer_hours',1,100],['volunteer_hours',12,50],
      ['active_volunteers',12,448],
      ['volunteer_age_4_female',12,193],['volunteer_age_4_male',12,73],
      ['beneficiary_people',0,100],['outreach',0,100],
      ['beneficiary_people_male',0,40],['outreach_age_4',0,60],
      ['advocacy_reach',0,11],
    ] as const) await db.exec(seed(id,period,value));
    await db.exec(`insert into public.narrative_records (year,catalog_version,scope,record_type,slot,fields)
      values (2026,1,'community_care','list_1',1,'["12.5",null]')`);
    assert.equal((await db.query('select count(*)::text as n from public.metric_values')).rows[0].n,'16');

    await db.exec(readFileSync(new URL('../neon/migrations/202612070002_financial_year.sql',import.meta.url),'utf8'));

    // FY2025 exists now, alongside FY2026.
    assert.deepEqual((await db.query('select year from public.reporting_years order by year')).rows,
      [{year:2025},{year:2026}]);
    // Jan–Mar 2026 moved to FY2025 months 10–12.
    assert.deepEqual((await db.query("select period,value::text from public.metric_values where year=2025 order by metric_id,period")).rows,
      [{period:10,value:'10'},{period:11,value:'20'},{period:12,value:'30'},{period:10,value:'100'}]);
    // Apr–Dec 2026 shifted to FY2026 months 1–9. The period-9 seed row
    // is the collision case: a single-step shift would move the
    // period-12 row onto it and abort on the primary key.
    assert.deepEqual((await db.query("select metric_id,period,value::text from public.metric_values where year=2026 and period<>0 order by metric_id,period")).rows,
      [{metric_id:'programmes',period:1,value:'40'},{metric_id:'programmes',period:6,value:'90'},{metric_id:'programmes',period:9,value:'120'},
       {metric_id:'volunteer_hours',period:9,value:'50'}]);
    // December snapshots are deleted, not shifted; no period-12 snapshot rows remain.
    assert.equal((await db.query("select count(*)::text as n from public.metric_values where metric_id in ('active_volunteers','volunteer_age_4_female','volunteer_age_4_male')")).rows[0].n,'0');
    assert.equal((await db.query("select count(*)::text as n from public.metric_values where year=2026 and period=12")).rows[0].n,'0');
    // Annual people/outreach rows are deleted; other annual rows survive.
    assert.equal((await db.query("select count(*)::text as n from public.metric_values where year=2026 and period=0 and metric_id in ('beneficiary_people','outreach','beneficiary_people_male','outreach_age_4')")).rows[0].n,'0');
    assert.deepEqual((await db.query("select value::text from public.metric_values where metric_id='advocacy_reach'")).rows,
      [{value:'11'}]);
    // Narratives are untouched, still in year 2026.
    assert.equal((await db.query('select count(*)::text as n from public.narrative_records')).rows[0].n,'1');
    assert.deepEqual((await db.query('select year from public.narrative_records')).rows,[{year:2026}]);
    // The snapshot definitions now say year_end.
    assert.deepEqual((await db.query("select metric_id, definition->>'rule' as rule from public.metric_definitions where metric_id in ('eco_points','active_volunteers') order by metric_id")).rows,
      [{metric_id:'active_volunteers',rule:'year_end'},{metric_id:'eco_points',rule:'year_end'}]);
    // Row counts: 16 seeded - 3 snapshots - 4 annual people = 9 left.
    assert.equal((await db.query('select count(*)::text as n from public.metric_values')).rows[0].n,'9');
  } finally {await db.close();}
});
