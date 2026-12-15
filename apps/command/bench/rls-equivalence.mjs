// RLS equivalence check: prints, for every demo account and every RLS-protected table, the number of
// visible rows and an md5 of their ids. Run before and after a policy migration and diff the output:
// identical output = identical visibility.
//
//   node apps/command/bench/rls-equivalence.mjs > before.txt   (then apply migration)
//   node apps/command/bench/rls-equivalence.mjs > after.txt && diff before.txt after.txt
//
// Requires the local stack (docker container supabase_db_coalguard). Never point at production.
import { execFileSync } from 'node:child_process';

const TABLES = [
  'inspections', 'inspection_items', 'observations', 'corrective_actions', 'evidence', 'incidents', 'grievances',
  'attendance', 'compliance_records', 'compliance_documents', 'environmental_readings', 'equipment',
  'maintenance_records', 'contractors', 'workers', 'contractor_workers', 'notifications', 'audit_logs', 'ai_analyses',
  'profiles', 'role_assignments', 'work_proof_attempts', 'dispatch_rounds', 'inspection_templates',
  'inspection_checklist_items', 'mines', 'departments', 'compliance_requirements',
];
const psql = (sql) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_coalguard', 'psql', '-U', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], {
    input: sql,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

const users = psql(`select id || '|' || email from public.profiles where email like '%@coalguard.demo' order by email;`)
  .trim()
  .split('\n')
  .map((l) => l.split('|'));

const only = process.env.RLS_USERS?.split(',');
for (const [id, email] of users.filter(([, e]) => !only || only.some((o) => e.startsWith(o)))) {
  const selects = TABLES.map(
    (t) => `select '${t}', count(*), md5(coalesce(string_agg(${t === 'dispatch_rounds' ? 'id::text' : 'id::text'}, ',' order by id), '')) from public.${t}`,
  ).join(' union all ');
  // --original: evaluate with the pre-0020 policy expressions (restored inside this transaction only).
  const restore = process.argv.includes('--original')
    ? `do $r$ declare b record; stmt text; begin
         for b in select * from public._policy_backup_0020 loop
           if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = b.tablename and p.policyname = b.policyname) then continue; end if;
           stmt := format('alter policy %I on public.%I', b.policyname, b.tablename);
           if b.qual is not null then stmt := stmt || format(' using (%s)', b.qual); end if;
           if b.with_check is not null then stmt := stmt || format(' with check (%s)', b.with_check); end if;
           execute stmt;
         end loop; end $r$;`
    : '';
  const out = psql(`begin;
${restore}
select set_config('request.jwt.claims', json_build_object('sub','${id}','role','authenticated')::text, true);
set local role authenticated;
set local statement_timeout = 0;
${selects};
rollback;`);
  const rows = out
    .split('\n')
    .filter((l) => l.includes('|') && !l.includes('"sub"'))
    .map((l) => `${email.padEnd(36)} ${l}`);
  process.stdout.write(rows.join('\n') + '\n');
}
