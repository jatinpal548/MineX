import { Outlet } from '@tanstack/react-router';
import { Toaster } from '@/components/ui/toast';

export function RootLayout() {
  return (
    <>
      <Outlet />
      <Toaster />
    </>
  );
}
