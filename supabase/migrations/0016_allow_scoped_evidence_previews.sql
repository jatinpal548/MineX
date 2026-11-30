begin;

-- The restrictive attachment policy in 0014 also requires a permissive
-- SELECT policy. Some live projects never received the original bucket policy.
drop policy if exists minex_scoped_evidence_preview on storage.objects;
create policy minex_scoped_evidence_preview on storage.objects
  as permissive for select to authenticated
  using (
    bucket_id = 'evidence'
    and (
      owner = (select auth.uid())
      or exists (
        select 1 from public.evidence e
        where e.storage_path = objects.name
          and split_part(objects.name, '/', 1) = e.mine_id::text
          and public.has_mine_scope(e.mine_id)
      )
    )
  );

commit;
