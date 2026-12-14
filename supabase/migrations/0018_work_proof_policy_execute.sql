-- Work-proof attempt policies call this scope predicate as the signed-in user.
grant execute on function public.can_manage_dispatch(uuid) to authenticated;

